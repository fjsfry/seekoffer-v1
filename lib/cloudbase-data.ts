'use client';

// Native compatibility only. The website imports application-workspace and
// workspace-storage directly so a page never pulls in the entire seed catalog.
import { cloudflareRequest } from './cloudflare-api';
import { type PublicNoticeProject } from './application-model';
import { getDeadlineLevelFromDate } from './deadline-display';
import { NOTICE_TARGET_YEAR, mapNoticeRowToProject as mapD1NoticeRowToProject } from './notice-record';
import { filterMainNoticeProjects } from './notice-quality';
import { baseNoticeProjects } from './notice-source';
import { fetchPublicNoticeById } from './public-notice-api';
import { type WorkspaceStorageOwner, readStoredRecords, readStoredManualProjects } from './workspace-storage';
import { type ApplicationRow, buildUnavailableNoticeProject } from './application-workspace';
export * from './application-workspace';
export { calculateMaterialsProgress, getWorkspaceStorageOwner, getWorkspaceStorageKeys, workspaceStorageOwnersMatch,
  canMigrateLegacyApplicationItems, canMigrateLegacyManualProjectItems, type WorkspaceStorageOwner } from './workspace-storage';

const PUBLIC_NOTICE_COMPACT_PAGE_SIZE = 32;
let publicNoticeCachePromise: Promise<PublicNoticeProject[]> | null = null;

function getProjectFreshness(project: Pick<PublicNoticeProject, 'updatedAt' | 'lastCheckedAt' | 'publishDate'>) {
  return project.updatedAt || project.lastCheckedAt || project.publishDate || '';
}

function sortProjectsByFreshness(projects: PublicNoticeProject[]) {
  return [...projects].sort((left, right) => getProjectFreshness(right).localeCompare(getProjectFreshness(left)));
}


async function readRemotePublicNotices() {
  const [latest, deadlines] = await Promise.all([
    cloudflareRequest<{ items?: Record<string, unknown>[] }>(
      `/v1/notices?page=1&pageSize=${PUBLIC_NOTICE_COMPACT_PAGE_SIZE}&year=${NOTICE_TARGET_YEAR}&sort=publish`
    ),
    cloudflareRequest<{ items?: Record<string, unknown>[] }>(
      `/v1/notices?page=1&pageSize=${PUBLIC_NOTICE_COMPACT_PAGE_SIZE}&year=${NOTICE_TARGET_YEAR}&status=报名中&deadline=within7days&sort=deadline`
    )
  ]);
  const byId = new Map<string, Record<string, unknown>>();
  [...(latest.items || []), ...(deadlines.items || [])].forEach((row) => {
    const id = String(row.id || '').trim();
    if (id) byId.set(id, row);
  });

  return [...byId.values()]
    .map((row) => mapD1NoticeRowToProject(row))
    .filter(Boolean) as PublicNoticeProject[];
}


export async function fetchPublicNotices(options: { refresh?: boolean } = {}) {
  if (options.refresh) {
    publicNoticeCachePromise = null;
  }

  if (!publicNoticeCachePromise) {
    publicNoticeCachePromise = (async () => {
      try {
        const remoteProjects = await readRemotePublicNotices();

        // Once Cloudflare D1 has data, it becomes the moderation source of truth.
        // Local JSON is only a disaster-recovery fallback; otherwise admin hide/delete
        // actions would be reintroduced by the bundled static seed data.
        return sortProjectsByFreshness(filterMainNoticeProjects(remoteProjects));
      } catch {
        return filterMainNoticeProjects(baseNoticeProjects);
      }
    })();
  }

  return publicNoticeCachePromise;
}


export async function fetchNoticeById(id: string) {
  return readStoredManualProjects().find(item => item.id === id) || fetchPublicNoticeById(id);
}

export async function fetchDeadlineNotices() {
  const projects = await fetchPublicNotices();
  return projects.filter((item) => getDeadlineLevelFromDate(item.deadlineDate) !== 'future');
}


/**
 * Reads the account-scoped workspace without waiting for the network hydration
 * pass. The desktop shell uses this as its cold-start snapshot, then performs a
 * bounded background revalidation through `fetchApplicationRows`.
 */
export function readLocalApplicationRows(expectedUserId: string) {
  const normalizedUserId = expectedUserId.trim();
  if (!normalizedUserId) return [];

  const owner: WorkspaceStorageOwner = { kind: 'member', userId: normalizedUserId };
  const records = readStoredRecords(owner);
  const projectMap = new Map<string, PublicNoticeProject>();

  [...baseNoticeProjects, ...readStoredManualProjects(owner)].forEach((project) => {
    projectMap.set(project.id, project);
  });

  return records
    .reduce<ApplicationRow[]>((rows, item) => {
      const project = projectMap.get(item.projectId);
      rows.push({
        item,
        project: project || buildUnavailableNoticeProject(item.projectId),
        noticeAvailable: Boolean(project),
        noticeAvailability: project ? 'available' : 'lookup-failed'
      });
      return rows;
    }, [])
    .sort((left, right) => {
      if (left.noticeAvailable !== right.noticeAvailable) return left.noticeAvailable ? -1 : 1;
      return left.project.deadlineDate.localeCompare(right.project.deadlineDate);
    });
}


export function getApplicationProject(projectId: string): PublicNoticeProject | null {
  const manualProject = readStoredManualProjects().find((item) => item.id === projectId);
  if (manualProject) {
    return manualProject;
  }

  return baseNoticeProjects.find((item) => item.id === projectId) || null;
}
