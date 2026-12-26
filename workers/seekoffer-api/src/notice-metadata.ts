import type { CollegeNoticeStats } from '../../../lib/notice-analytics';
import type { PublicNoticeProject } from '../../../lib/application-model';
import { getNoticeRegionOptions } from '../../../lib/notice-analytics';
import { getDisplaySchoolName } from '../../../lib/notice-display';
import { publicVisibility } from './notice-sql.ts';
import { liveSummary, type NoticeProjection } from './notice-projection.ts';

const chineseOrder = new Intl.Collator('zh-CN');
const visible = publicVisibility + ' AND n.catalog_projection IS NOT NULL';
const day = 86400000;
const sideLimit = 5;

// A single JSON path list keeps long URLs, notice text, tags and search fields
// out of Worker memory. Never split this into one full scan per metric.
export const metadataSql = `SELECT /* notice-dimensions-v1 */ n.id, n.year, n.publish_date,
  json_extract(n.catalog_projection, '$.schoolName', '$.category', '$.discipline', '$.region',
    '$.deadlineMs', '$.type', '$.rawStatus', '$.sourceRank') AS dimensions
  FROM main__notices n WHERE ${visible}`;

type DimensionRow = { id: string; year: number; publish_date: string; dimensions: string };
type Ranked = { id: string; rank: number; date: string; deadline: number | null };

function keepFive(rows: Ranked[], item: Ranked, order: (a: Ranked, b: Ranked) => number) {
  if (rows.length === sideLimit && order(item, rows[sideLimit - 1]) >= 0) return;
  const index = rows.findIndex((row) => order(item, row) < 0);
  rows.splice(index < 0 ? rows.length : index, 0, item);
  if (rows.length > sideLimit) rows.pop();
}

const byDeadline = (a: Ranked, b: Ranked) => Number(a.deadline) - Number(b.deadline) || a.rank - b.rank;
const byDate = (a: Ranked, b: Ranked) => b.date.localeCompare(a.date) || a.rank - b.rank;

export async function readNoticeMetadata(db: D1Database, now: number) {
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const rows = (await db.prepare(metadataSql).all<DimensionRow>()).results;
  const schools = new Map<string, CollegeNoticeStats>(),
    categories = new Set<string>();
  const disciplines = new Set<string>(),
    regions = new Set<string>();
  const latest: Ranked[] = [],
    urgent: Ranked[] = [];
  const todaySchools = new Map<string, number>(),
    latestSchools = new Map<string, number>();
  let total2026 = 0,
    todayUpdates = 0,
    deadlineWithin3Days = 0,
    latestPublishDate = '';

  for (const row of rows) {
    const [school, category, discipline, region, deadline, type, status, rank] = JSON.parse(row.dimensions) as [
      string,
      string,
      string,
      string,
      number | null,
      string,
      string,
      number
    ];
    const name = getDisplaySchoolName(school || ''),
      date = row.publish_date;
    if (row.year === 2026) total2026++;
    if (date === today) {
      todayUpdates++;
      todaySchools.set(name, (todaySchools.get(name) ?? 0) + 1);
    }
    if (date > latestPublishDate) {
      latestPublishDate = date;
      latestSchools.clear();
    }
    if (date && date === latestPublishDate) latestSchools.set(name, (latestSchools.get(name) ?? 0) + 1);
    const active = deadline === null || deadline > now;
    const near = deadline !== null && deadline > now && deadline <= now + 7 * day;
    if (deadline !== null && deadline > now && deadline <= now + 3 * day) deadlineWithin3Days++;
    // Publication recency and application eligibility are independent.
    const item = { id: row.id, date, deadline, rank };
    if (date) keepFive(latest, item, byDate);
    if (near) keepFive(urgent, item, byDeadline);
    if (category) categories.add(category);
    if (discipline) disciplines.add(discipline);
    if (region) regions.add(region);
    if (!name || name === '待识别院校') continue;
    let college = schools.get(name);
    if (!college) {
      college = {
        schoolName: name,
        total: 0,
        active: 0,
        summer: 0,
        pre: 0,
        push: 0,
        nearDeadline: 0,
        latestPublishDate: ''
      };
      schools.set(name, college);
    }
    college.total++;
    // Match the public directory's effective status for the same point in time.
    const effectiveStatus = near ? '即将截止' : status || '报名中';
    if (active && (effectiveStatus === '报名中' || effectiveStatus === '即将截止')) college.active++;
    if (type === '夏令营') college.summer++;
    if (type === '预推免') college.pre++;
    if (type === '推免') college.push++;
    if (near) college.nearDeadline++;
    if (date > college.latestPublishDate) college.latestPublishDate = date;
  }
  const collegeStats = [...schools.values()].sort(
    (a, b) =>
      b.active - a.active ||
      b.total - a.total ||
      b.latestPublishDate.localeCompare(a.latestPublishDate) ||
      chineseOrder.compare(a.schoolName, b.schoolName)
  );
  const updates = todayUpdates ? todaySchools : latestSchools;
  const expiresAt = Math.min(now + 3600000, Date.parse(today + 'T00:00:00+08:00') + day);
  return {
    stats: { total2026, todayUpdates, deadlineWithin3Days },
    sideData: {
      urgentIds: urgent.map((item) => item.id),
      latestIds: latest.map((item) => item.id),
      latestPublishDate,
      todaySchoolUpdates: {
        date: todayUpdates ? today : latestPublishDate,
        hasTodayRows: todayUpdates > 0,
        rows: [...updates.entries()].sort((a, b) => b[1] - a[1]).slice(0, sideLimit)
      },
      topColleges: collegeStats.slice(0, 6)
    },
    facets: {
      regions: getNoticeRegionOptions([...regions].map((value) => ({ tags: [value] }) as PublicNoticeProject)),
      schools: [...schools.keys()].sort(chineseOrder.compare),
      categories: [...categories],
      disciplines: [...disciplines],
      collegeStats
    },
    expiresAt
  };
}

type SideData = Awaited<ReturnType<typeof readNoticeMetadata>>['sideData'];

export async function readNoticeHighlights(db: D1Database, data: SideData, now: number) {
  const { urgentIds = [], latestIds = [], ...sideData } = data;
  const ids = [...new Set([...urgentIds, ...latestIds])];
  const found = new Map<string, ReturnType<typeof liveSummary>>();
  const dueSoon = new Set<string>();
  if (ids.length) {
    // Moderation can revoke an item during the aggregate TTL. Revalidate only
    // the ten candidates by primary key before returning any public content.
    const rows = await db
      .prepare(
        `SELECT n.id,n.catalog_projection FROM main__notices n
      INDEXED BY sqlite_autoindex_main__notices_1
      WHERE n.id IN (${ids.map(() => '?').join(',')}) AND ${visible}`
      )
      .bind(...ids)
      .all<{ id: string; catalog_projection: string }>();
    for (const row of rows.results) {
      const item = JSON.parse(row.catalog_projection) as NoticeProjection;
      if (item.deadlineMs !== null && item.deadlineMs > now && item.deadlineMs <= now + 7 * day) {
        dueSoon.add(row.id);
      }
      found.set(row.id, liveSummary(item, now));
    }
  }
  const collect = (keys: string[]) => keys.flatMap((id) => found.get(id) ?? []);
  return {
    ...sideData,
    urgentProjects: collect(urgentIds.filter((id) => dueSoon.has(id))),
    latestProjects: collect(latestIds)
  };
}
