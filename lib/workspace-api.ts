import { cloudflareRequest, type SessionIdentity } from './cloudflare-api';
import { APPLICATION_PAGE_SIZE, NOTICE_BATCH, SITE_ROUTES } from './site-contract';
import type { UserProjectRecord } from './application-model';

export async function readApplicationPages(auth: SessionIdentity) {
  const rows: Record<string, unknown>[] = [];
  let cursor = '';
  do {
    const suffix = cursor ? '?after=' + encodeURIComponent(cursor) : '';
    const page = await cloudflareRequest<{
      items: Record<string, unknown>[];
      nextCursor: string | null;
    }>(SITE_ROUTES.applications + suffix, {}, true, { expectedAuth: auth });
    if (
      !Array.isArray(page?.items) ||
      page.items.length > APPLICATION_PAGE_SIZE ||
      page.items.some(
        (item) =>
          !item?.id ||
          !item.project_id ||
          !Number.isSafeInteger(item.sync_revision) ||
          Number(item.sync_revision) < 1
      )
    )
      throw new Error('申请数据不完整，请重新同步。');
    const next = page.nextCursor;
    if (next != null && (typeof next !== 'string' || next <= cursor || next !== page.items.at(-1)?.id)) {
      throw new Error('申请列表分页异常，请重新同步。');
    }
    rows.push(...page.items);
    cursor = next || '';
  } while (cursor);
  return rows;
}

export async function* readNoticeBatches(ids: string[], auth?: SessionIdentity, signal?: AbortSignal) {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const size = auth ? NOTICE_BATCH.member : NOTICE_BATCH.public;
  for (let start = 0; start < unique.length; start += size) {
    const batch = unique.slice(start, start + size);
    const result = await cloudflareRequest<{ items: Record<string, unknown>[] }>(
      auth ? SITE_ROUTES.memberNoticesById : SITE_ROUTES.publicNoticesById,
      { method: 'POST', body: JSON.stringify({ ids: batch }), signal },
      Boolean(auth),
      { expectedAuth: auth }
    );
    if (!Array.isArray(result?.items)) throw new Error('通知列表暂时无法读取。');
    const returned = new Set(result.items.map((item) => item?.id));
    yield {
      requestedIds: batch,
      items: result.items.filter((item) => batch.includes(String(item?.id))),
      unavailableIds: batch.filter((id) => !returned.has(id))
    };
  }
}

export function applicationPatch(record: UserProjectRecord) {
  return {
    is_favorited: record.isFavorited,
    my_status: record.myStatus,
    priority_level: record.priorityLevel,
    materials_progress: record.materialsProgress,
    cv_ready: record.cvReady,
    transcript_ready: record.transcriptReady,
    ranking_proof_ready: record.rankingProofReady,
    recommendation_ready: record.recommendationReady,
    personal_statement_ready: record.personalStatementReady,
    contact_supervisor_done: record.contactSupervisorDone,
    submitted_at: record.submittedAt,
    interview_time: record.interviewTime,
    result_status: record.resultStatus,
    my_notes: record.myNotes,
    custom_reminder_enabled: record.customReminderEnabled
  };
}

export function applicationDelta(record: UserProjectRecord, remote: UserProjectRecord) {
  const previous = applicationPatch(remote);
  const desired = applicationPatch(record);
  const keys = Object.keys(desired) as Array<keyof typeof desired>;
  return Object.fromEntries(
    keys.filter((key) => desired[key] !== previous[key]).map((key) => [key, desired[key]])
  );
}

export async function writeApplication(
  auth: SessionIdentity,
  id: string,
  revision: number,
  patch: ReturnType<typeof applicationDelta>
) {
  const saved = await cloudflareRequest<{ id: string; sync_revision: number }>(
    SITE_ROUTES.applications + '/' + encodeURIComponent(id),
    { method: 'PUT', body: JSON.stringify({ expectedRevision: revision, patch }) },
    true,
    { expectedAuth: auth }
  );
  if (saved?.id !== id || saved.sync_revision !== revision + 1) throw new Error('未能确认申请修改，请重新同步。');
  return saved.sync_revision;
}
