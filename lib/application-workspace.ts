'use client';

import { cloudflareRequest, cloudflareApiErrorMessage, CloudflareApiError } from './cloudflare-api';
import { SITE_ROUTES } from './site-contract';
import {
  applicationDelta,
  applicationPatch,
  readApplicationPages,
  readNoticeBatches,
  writeApplication
} from './workspace-api';
import { getUserSession, type UserProfile, type UserSession, updateUserProfile } from './user-session';
import { NOTICE_TARGET_YEAR, mapNoticeRowToProject as mapD1NoticeRowToProject } from './notice-record';
import type { ProjectType, PublicNoticeProject, UserProjectRecord, UserProjectStatus } from './application-model';
import { createKeyedSyncRetryCoordinator } from './keyed-sync-retry';
import {
  type WorkspaceStorageOwner,
  calculateMaterialsProgress,
  nowIsoText,
  nowText,
  emitApplicationUpdate,
  getRecordUserIdForOwner,
  getCurrentWorkspaceStorageContext,
  hasMaterialChecklistPatch,
  normalizeManualProject,
  buildDefaultRecord,
  normalizeRecord,
  readStoredManualProjects,
  readStoredRecords,
  persistStoredManualProjects,
  persistStoredRecords,
  persistManualApplicationWorkspaceAtomically
} from './workspace-storage';
export { watchApplicationTable } from './workspace-storage';

type RemoteProfile = UserProfile & { id: string; sync_revision: number };

export type ApplicationRow = {
  item: UserProjectRecord;
  project: PublicNoticeProject;
  noticeAvailable: boolean;
  noticeAvailability: 'available' | 'missing' | 'lookup-failed';
};

export type ManualProjectInput = {
  schoolName: string;
  departmentName: string;
  projectName: string;
  projectType: ProjectType;
  discipline: string;
  deadlineDate: string;
  eventStartDate?: string;
  eventEndDate?: string;
  applyLink?: string;
};

export const WORKSPACE_SYNC_NOTICE =
  '当前试用数据只保存在本机浏览器；登录后，申请表、个人资料和手动录入项目会同步到你的个人工作区。';

let hydrateWorkspacePromise: Promise<void> | null = null;
let hydratedOwner = '';
let freshUntil = 0;
let hydrationIssue = '';
const mutations = new Map<string, Promise<unknown>>();

function workspaceIdentity() {
  const session = getUserSession();
  return JSON.stringify([
    session?.userId,
    session?.authSubject,
    session?.authSessionId,
    session?.authProvider === 'anonymous'
  ]);
}

function assertIdentity(expected: string) {
  if (workspaceIdentity() !== expected) throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
}

// Queue only mutations, not D1 reads. A delayed edit cannot be replayed into
// another account or a replacement session, even for the same business ID.
async function serialize<T>(identity: string, work: () => Promise<T>) {
  const task = (mutations.get(identity) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      assertIdentity(identity);
      const value = await work();
      assertIdentity(identity);
      return value;
    });
  mutations.set(identity, task);
  try {
    return await task;
  } finally {
    if (mutations.get(identity) === task) mutations.delete(identity);
  }
}

function mergeByKey<T>(remoteItems: T[], localItems: T[], getKey: (item: T) => string) {
  const merged = new Map<string, T>();

  const getUpdatedTimestamp = (item: T) => {
    if (!item || typeof item !== 'object') {
      return 0;
    }

    const record = item as Record<string, unknown>;
    const value =
      record.updatedAt || record.updated_at_ts || record.updated_at || record.createdAt || record.created_at;
    const timestamp = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    return Number.isFinite(timestamp) ? timestamp : 0;
  };

  for (const item of remoteItems) {
    const key = getKey(item);
    if (key) {
      merged.set(key, item);
    }
  }

  // Prefer the newest version. If both versions do not carry a timestamp,
  // the cloud record remains canonical for a signed-in workspace.
  for (const item of localItems) {
    const key = getKey(item);
    const remote = key ? merged.get(key) : undefined;
    if (key && (!remote || getUpdatedTimestamp(item) > getUpdatedTimestamp(remote))) {
      merged.set(key, item);
    }
  }

  return Array.from(merged.values());
}

function logWorkspaceSyncWarning(action: string, error: unknown) {
  const reason = error instanceof CloudflareApiError ? error.status : 'unavailable';
  console.warn(`[Seekoffer][workspace] ${action} failed`, reason);
}

function getCloudflareMemberContext() {
  const session = getUserSession();
  if (!session || session.authProvider === 'anonymous' || !session.userId) {
    return null;
  }

  return {
    userId: session.userId,
    session
  };
}

function isActiveWorkspaceMember(userId: string) {
  return getCloudflareMemberContext()?.userId === userId;
}

function workspaceRequestOptions(session: UserSession) {
  return { expectedAuth: { subject: session.authSubject || '', sessionId: session.authSessionId || '' } };
}

function mapApplicationRowToRecord(row: Record<string, unknown>) {
  return normalizeRecord({
    userProjectId: String(row.id || `user-${row.project_id || row.projectId}`),
    userId: String(row.user_id || row.userId || ''),
    projectId: String(row.project_id || row.projectId || ''),
    isFavorited: Boolean(row.is_favorited ?? row.isFavorited ?? true),
    myStatus: String(row.my_status || row.myStatus || '已收藏') as UserProjectStatus,
    priorityLevel: String(row.priority_level || row.priorityLevel || '中') as UserProjectRecord['priorityLevel'],
    materialsProgress: Number(row.materials_progress ?? row.materialsProgress ?? 0),
    cvReady: Boolean(row.cv_ready ?? row.cvReady),
    transcriptReady: Boolean(row.transcript_ready ?? row.transcriptReady),
    rankingProofReady: Boolean(row.ranking_proof_ready ?? row.rankingProofReady),
    recommendationReady: Boolean(row.recommendation_ready ?? row.recommendationReady),
    personalStatementReady: Boolean(row.personal_statement_ready ?? row.personalStatementReady),
    contactSupervisorDone: Boolean(row.contact_supervisor_done ?? row.contactSupervisorDone),
    submittedAt: String(row.submitted_at || row.submittedAt || ''),
    interviewTime: String(row.interview_time || row.interviewTime || ''),
    resultStatus: String(row.result_status || row.resultStatus || '未出结果') as UserProjectRecord['resultStatus'],
    myNotes: String(row.my_notes || row.myNotes || ''),
    customReminderEnabled: Boolean(row.custom_reminder_enabled ?? row.customReminderEnabled ?? true)
  });
}

function profileHasMeaningfulContent(profile: UserProfile | null | undefined) {
  if (!profile) {
    return false;
  }

  return Object.values(profile).some((value) => String(value || '').trim());
}

async function upsertRemoteManualProjects(projects: PublicNoticeProject[], sourceOwner: WorkspaceStorageOwner) {
  const mappedIds = new Map<string, string>();
  if (sourceOwner.kind !== 'member') return mappedIds;
  const userId = sourceOwner.userId;
  const context = getCloudflareMemberContext();
  if (!context || context.userId !== userId) throw new Error('申请同步期间账号已变化，请重试。');
  for (const project of projects) {
    // Server IDs are already durable. A stable request ID makes retries of
    // older local-only entries safe after a lost response or browser restart.
    if (/^custom-[a-f0-9]{64}$/.test(project.id)) continue;
    if (!isActiveWorkspaceMember(userId)) throw new Error('申请同步期间账号已变化，请重试。');
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`seekoffer-manual-v1\n${userId}\n${project.id}`)
      )
    );
    const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const requestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    if (!isActiveWorkspaceMember(userId)) throw new Error('申请同步期间账号已变化，请重试。');
    const result = await cloudflareRequest<{
      projectId: string;
      application: { id: string; sync_revision: number };
    }>(
      SITE_ROUTES.manualProjects,
      {
        method: 'POST',
        body: JSON.stringify({
          requestId,
          project: {
            schoolName: project.schoolName,
            departmentName: project.departmentName,
            projectName: project.projectName,
            projectType: project.projectType,
            discipline: project.discipline,
            deadlineDate: project.deadlineDate,
            eventStartDate: project.eventStartDate,
            eventEndDate: project.eventEndDate,
            applyLink: project.applyLink
          }
        })
      },
      true,
      workspaceRequestOptions(context.session)
    );
    if (!isActiveWorkspaceMember(userId)) throw new Error('申请同步期间账号已变化，请重试。');
    if (
      !/^custom-[a-f0-9]{64}$/.test(result?.projectId) ||
      !result.application?.id ||
      !Number.isSafeInteger(result.application.sync_revision)
    ) {
      throw new Error('云端未确认手动项目，已保留本地记录。');
    }
    mappedIds.set(project.id, result.projectId);
    // Read again after the request so concurrent local edits are preserved.
    const latestProjects = readStoredManualProjects(sourceOwner);
    const latestRecords = readStoredRecords(sourceOwner);
    if (
      latestProjects.some((item) => item.id === result.projectId) &&
      latestRecords.some((item) => item.projectId === result.projectId)
    )
      continue;
    if (
      !latestProjects.some((item) => item.id === project.id) ||
      !latestRecords.some((item) => item.projectId === project.id)
    ) {
      // A local delete during the create request must not resurrect the entry
      // when the server receipt arrives. Remove only this acknowledged row.
      await cloudflareRequest(
        `/v1/me/applications/${encodeURIComponent(result.application.id)}`,
        { method: 'DELETE', body: JSON.stringify({ expectedRevision: result.application.sync_revision }) },
        true,
        workspaceRequestOptions(context.session)
      );
      continue;
    }
    persistManualApplicationWorkspaceAtomically(
      sourceOwner,
      latestProjects.map((item) => (item.id === project.id ? { ...item, id: result.projectId } : item)),
      latestRecords.map((item) =>
        item.projectId === project.id
          ? { ...item, projectId: result.projectId, userProjectId: result.application.id }
          : item
      )
    );
  }
  return mappedIds;
}

async function upsertRemoteApplications(
  records: UserProjectRecord[],
  sourceOwner: WorkspaceStorageOwner,
  editedId?: string,
  original?: UserProjectRecord
) {
  const context = getCloudflareMemberContext();
  if (sourceOwner.kind !== 'member') return;
  if (!context || sourceOwner.userId !== context.userId) throw new Error('申请同步期间账号已变化，请重试。');
  const { expectedAuth } = workspaceRequestOptions(context.session);
  const identity = workspaceIdentity();
  const localIds = new Set(editedId ? [editedId] : records.map((record) => record.projectId));
  const manual = readStoredManualProjects(sourceOwner).filter((project) => localIds.has(project.id));
  const mapped = await upsertRemoteManualProjects(manual, sourceOwner);
  assertIdentity(identity);
  const target = editedId && (mapped.get(editedId) || editedId);
  const owned: UserProjectRecord[] = readStoredRecords(sourceOwner);
  // A regular edit already knows its row revision. Hydration and recovery compare
  // with the server first; never replay the whole local snapshot over new edits.
  const remote = target ? [] : await fetchRemoteApplications(context.userId);
  assertIdentity(identity);
  const byProject = new Map(remote.map((item) => [item.projectId, item]));
  const local = new Map(owned.map((item) => [item.projectId, item]));
  const changed = '同步期间申请已变更，新修改已保留，请再次同步。';
  for (const record of owned) {
    if (target && record.projectId !== target) continue;
    if (!isActiveWorkspaceMember(context.userId)) throw new Error('申请同步期间账号已变化，请重试。');
    let row = byProject.get(record.projectId);
    if (!row && target && original?.syncRevision) {
      row = original;
    } else if (!row) {
      // A previously acknowledged record can have been removed on a second device.
      if (record.syncRevision && !target) {
        local.delete(record.projectId);
        continue;
      }
      const created = await cloudflareRequest<{ id: string; sync_revision: number }>(
        SITE_ROUTES.applications,
        { method: 'POST', body: JSON.stringify({ projectId: record.projectId }) },
        true,
        { expectedAuth }
      );
      if (!created?.id || !Number.isSafeInteger(created.sync_revision) || created.sync_revision < 1) {
        throw new Error('未能确认新增申请，请重新同步。');
      }
      if (created.sync_revision > 1) {
        // An idempotent create may return a row edited on another device.
        const existing = await cloudflareRequest<Record<string, unknown>>(
          SITE_ROUTES.applications + '/' + encodeURIComponent(created.id),
          {},
          true,
          { expectedAuth }
        );
        if (
          existing?.id !== created.id ||
          existing.project_id !== record.projectId ||
          !Number.isSafeInteger(existing.sync_revision)
        )
          throw new Error('云端申请记录不完整，请重试。');
        row = {
          ...mapApplicationRowToRecord({ ...existing, user_id: context.userId }),
          syncRevision: Number(existing.sync_revision)
        };
        local.set(record.projectId, row);
        continue;
      }
      row = {
        ...buildDefaultRecord(record.projectId, context.userId),
        userProjectId: created.id,
        syncRevision: 1
      };
    }
    if (
      !target &&
      ((record.syncRevision && row.userProjectId !== record.userProjectId) ||
        (row.syncRevision !== record.syncRevision && (record.syncRevision || row.syncRevision! > 1)))
    ) {
      local.set(record.projectId, row);
      continue;
    }
    const patch = applicationDelta(record, row);
    let revision = row.syncRevision!;
    if (Object.keys(patch).length) {
      revision = await writeApplication(expectedAuth, row.userProjectId, revision, patch);
    }
    local.set(record.projectId, { ...record, userProjectId: row.userProjectId, syncRevision: revision });
  }

  assertIdentity(identity);
  for (const [id, record] of byProject) if (!local.has(id)) local.set(id, record);
  const current = readStoredRecords(sourceOwner);
  if (JSON.stringify(current) !== JSON.stringify(owned)) {
    // Retain newer local edits but advance the revision of the exact writes
    // acknowledged in the meantime. Never insert a deleted row here.
    const originals = new Map(owned.map((item) => [item.projectId, item]));
    const updated = current.map((item: UserProjectRecord) => {
      const before = originals.get(item.projectId),
        receipt = local.get(item.projectId);
      if (
        !before ||
        !receipt ||
        before.syncRevision !== item.syncRevision ||
        before.userProjectId !== item.userProjectId ||
        !receipt.syncRevision ||
        JSON.stringify(applicationPatch(receipt)) !== JSON.stringify(applicationPatch(before))
      )
        return item;
      return { ...item, userProjectId: receipt.userProjectId, syncRevision: receipt.syncRevision };
    });
    persistStoredRecords(updated, nowIsoText(), false, sourceOwner);
    throw new Error(changed);
  }
  const reconciled = [...local.values()];
  if (JSON.stringify(reconciled) !== JSON.stringify(owned))
    persistStoredRecords(reconciled, nowIsoText(), false, sourceOwner);
  return JSON.stringify(readStoredRecords(sourceOwner));
}

const manualApplicationSyncCoordinator = createKeyedSyncRetryCoordinator({
  execute: async (userId) => {
    if (!isActiveWorkspaceMember(userId)) {
      return;
    }

    const storageOwner: WorkspaceStorageOwner = { kind: 'member', userId };

    // Always read the latest durable snapshots at attempt time. This covers a
    // second local write that lands while the previous request is in flight and
    // also makes retry safe after transient network or RLS failures.
    const records = readStoredRecords(storageOwner).filter((record) => record.userId === userId);

    if (!isActiveWorkspaceMember(userId)) {
      return;
    }

    await serialize(workspaceIdentity(), async () => {
      if (!manualApplicationSyncCoordinator.getState(userId)) return;
      await upsertRemoteApplications(records, storageOwner);
    });
  },
  isEligible: (userId) => isActiveWorkspaceMember(userId),
  retryDelaysMs: [2_000, 10_000, 30_000, 120_000],
  // A prolonged service incident must not strand a locally durable change.
  // After the responsive retry window, keep one low-frequency wake-up per
  // account; an `online` event still retries immediately.
  exhaustedRetryDelayMs: 10 * 60_000,
  onError: (_userId, error) => {
    // Local storage remains authoritative for the pending mutation. The
    // coordinator retries from those snapshots instead of retaining stale
    // in-memory request payloads.
    logWorkspaceSyncWarning('manual-application-add-sync', error);
  },
  onSuccess: () => {
    if (hydratedOwner === workspaceIdentity()) {
      hydrationIssue = '';
      freshUntil = Date.now() + 60_000;
    }
    emitApplicationUpdate();
  }
});

let manualApplicationOnlineListenerAttached = false;

function scheduleManualApplicationWorkspaceSync(owner: WorkspaceStorageOwner) {
  if (owner.kind !== 'member' || !isActiveWorkspaceMember(owner.userId)) {
    return;
  }

  if (typeof window !== 'undefined' && !manualApplicationOnlineListenerAttached) {
    window.addEventListener('online', () => {
      manualApplicationSyncCoordinator.notifyOnline();
    });
    manualApplicationOnlineListenerAttached = true;
  }

  manualApplicationSyncCoordinator.request(owner.userId);
}

async function deleteRemoteApplication(target: UserProjectRecord, owner: WorkspaceStorageOwner) {
  if (owner.kind !== 'member') return;
  const context = getCloudflareMemberContext();
  if (!context || context.userId !== owner.userId) throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
  const remote = target.syncRevision
    ? target
    : (await fetchRemoteApplications(context.userId)).find((record) => record.projectId === target.projectId);
  if (!remote) return;
  await cloudflareRequest(
    SITE_ROUTES.applications + '/' + encodeURIComponent(remote.userProjectId),
    { method: 'DELETE', body: JSON.stringify({ expectedRevision: remote.syncRevision }) },
    true,
    workspaceRequestOptions(context.session)
  );
}

async function upsertRemoteProfile(profile: UserProfile | null | undefined) {
  const context = getCloudflareMemberContext();
  if (!context || !profileHasMeaningfulContent(profile)) {
    return;
  }
  const remote = await fetchRemoteProfile(context.userId);
  const expectedRevision = Number(remote?.sync_revision || 1);
  await cloudflareRequest(
    SITE_ROUTES.profile,
    {
      method: 'PUT',
      body: JSON.stringify({
        expectedRevision,
        patch: {
          nickname: profile?.nickname || '',
          age: profile?.age || '',
          undergraduate_school: profile?.undergraduateSchool || '',
          major: profile?.major || '',
          grade: profile?.grade || '大四',
          target_major: profile?.targetMajor || '',
          target_region: profile?.targetRegion || ''
        }
      })
    },
    true,
    workspaceRequestOptions(context.session)
  );
}

async function fetchRemoteManualProjects(expectedUserId: string, records: UserProjectRecord[]) {
  const context = getCloudflareMemberContext();
  if (!context || context.userId !== expectedUserId) throw new Error('申请同步期间账号已变化，请重试。');
  const ids = records.map((record) => record.projectId).filter((id) => /^custom-[a-f0-9]{64}$/.test(id));
  const projects: PublicNoticeProject[] = [];
  for await (const batch of readNoticeBatches(ids, workspaceRequestOptions(context.session).expectedAuth)) {
    for (const row of batch.items) {
      const project = mapD1NoticeRowToProject(row);
      if (project) projects.push(project);
    }
  }
  return projects;
}

async function fetchRemoteApplications(expectedUserId: string): Promise<UserProjectRecord[]> {
  const context = getCloudflareMemberContext();
  if (!context || context.userId !== expectedUserId) throw new Error('申请同步期间账号已变化，请重试。');
  const rows = await readApplicationPages(workspaceRequestOptions(context.session).expectedAuth);
  return rows.map((row) => ({
    ...mapApplicationRowToRecord({ ...row, user_id: expectedUserId }),
    syncRevision: Number(row.sync_revision)
  }));
}

async function fetchRemoteProfile(expectedUserId?: string) {
  const context = getCloudflareMemberContext();
  if (!context || (expectedUserId && context.userId !== expectedUserId)) {
    return null;
  }

  const row = await cloudflareRequest<{
    id?: string;
    nickname?: string;
    age?: string | number;
    undergraduate_school?: string;
    major?: string;
    grade?: string;
    target_major?: string;
    target_region?: string;
    sync_revision?: number;
  } | null>(SITE_ROUTES.profile, {}, true, workspaceRequestOptions(context.session));
  if (!row?.id) return null;
  return {
    id: row.id,
    nickname: String(row.nickname || ''),
    age: String(row.age || ''),
    undergraduateSchool: String(row.undergraduate_school || ''),
    major: String(row.major || ''),
    grade: String(row.grade || '大四'),
    targetMajor: String(row.target_major || ''),
    targetRegion: String(row.target_region || ''),
    sync_revision: Number(row.sync_revision || 1)
  } satisfies RemoteProfile;
}

async function reconcileWorkspace(identity: string, userId: string, includeProfile: boolean) {
  const owner = { kind: 'member', userId } as const;
  const profile = getUserSession()?.profile;
  const pushed = await upsertRemoteApplications(readStoredRecords(owner), owner);
  assertIdentity(identity);
  const records = readStoredRecords(owner);
  const [manual, remoteProfile] = await Promise.all([
    fetchRemoteManualProjects(userId, records),
    includeProfile ? fetchRemoteProfile(userId) : null
  ]);
  assertIdentity(identity);
  if (pushed !== JSON.stringify(readStoredRecords(owner))) {
    throw new Error('同步期间申请已变更，新修改已保留，请再次同步。');
  }
  const ids = new Set(records.map((record) => record.projectId));
  const existing = readStoredManualProjects(owner);
  const next = mergeByKey(
    manual,
    existing.filter((item) => ids.has(item.id)),
    (item) => item.id
  );
  if (JSON.stringify(existing) !== JSON.stringify(next))
    persistStoredManualProjects(next, nowIsoText(), false, owner);
  if (remoteProfile && JSON.stringify(profile) === JSON.stringify(getUserSession()?.profile))
    updateUserProfile(remoteProfile);
  if (hydratedOwner === identity) {
    hydrationIssue = '';
    freshUntil = Date.now() + 60_000;
  }
}

// All cards share a short hydration window. Failed reads keep local data but
// never extend a successful window or trigger one query per mounted card.
async function hydrateWorkspaceFromCloudflare(force = false) {
  const identity = workspaceIdentity();
  const context = getCloudflareMemberContext();
  if (hydratedOwner !== identity) {
    hydratedOwner = identity;
    hydrateWorkspacePromise = null;
    freshUntil = 0;
    hydrationIssue = '';
  }
  if (!context || (!force && Date.now() < freshUntil && !hydrateWorkspacePromise)) return;
  if (!hydrateWorkspacePromise) {
    const task = serialize(identity, () => reconcileWorkspace(identity, context.userId, false))
      .catch((error) => {
        if (hydratedOwner === identity) {
          freshUntil = Date.now() + 15_000;
          hydrationIssue = cloudflareApiErrorMessage(error, '无法确认最新的申请记录。');
        }
        logWorkspaceSyncWarning('hydrate', error);
      })
      .finally(() => {
        if (hydrateWorkspacePromise === task) hydrateWorkspacePromise = null;
      });
    hydrateWorkspacePromise = task;
  }
  await hydrateWorkspacePromise;
  assertIdentity(identity);
}

export async function synchronizeApplicationWorkspace(expectedUserId: string) {
  const userId = expectedUserId.trim();
  if (!userId || !isActiveWorkspaceMember(userId)) throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
  const identity = workspaceIdentity();
  // An explicit sync owns any already-scheduled retry. Do not let that old job
  // run again against the next edit, or drop the retry if this attempt fails.
  const pending = manualApplicationSyncCoordinator.getState(userId);
  if (pending) manualApplicationSyncCoordinator.cancel(userId);
  try {
    await serialize(identity, () => reconcileWorkspace(identity, userId, true));
    emitApplicationUpdate();
  } catch (error) {
    if (pending && identity === workspaceIdentity()) manualApplicationSyncCoordinator.request(userId);
    throw error;
  }
}

export function buildUnavailableNoticeProject(projectId: string): PublicNoticeProject {
  return {
    id: projectId,
    schoolName: '原通知暂不可用',
    departmentName: '你的申请记录仍已保留',
    projectName: '这条通知可能已下架、删除或暂时无法访问',
    projectType: '正式推免',
    discipline: '原通知信息暂不可用',
    publishDate: '',
    deadlineDate: '',
    eventStartDate: '',
    eventEndDate: '',
    applyLink: '',
    sourceLink: '',
    requirements: '',
    materialsRequired: [],
    examInterviewInfo: '',
    contactInfo: '',
    remarks: '',
    tags: ['申请记录已保留'],
    status: '报名中',
    year: NOTICE_TARGET_YEAR,
    deadlineLevel: 'future',
    sourceSite: '通知暂不可用',
    collectedAt: '',
    updatedAt: '',
    lastCheckedAt: '',
    isVerified: false,
    changeLog: [],
    historyRecords: []
  };
}

export async function fetchUserProjects() {
  await hydrateWorkspaceFromCloudflare();
  return readStoredRecords();
}

export async function fetchApplicationRows(expectedUserId?: string) {
  return (await fetchApplicationSnapshot(expectedUserId)).rows;
}

// Network failures must not turn a durable device snapshot into an empty
// workbench. This path deliberately performs no remote reads and is only used
// after the account context has already been verified by the caller.
export async function readLocalApplicationRows(expectedUserId?: string): Promise<ApplicationRow[]> {
  const owner: WorkspaceStorageOwner = expectedUserId
    ? { kind: 'member', userId: expectedUserId }
    : getCurrentWorkspaceStorageContext().owner;
  if (owner.kind === 'member' && !isActiveWorkspaceMember(owner.userId)) {
    throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
  }
  const records = readStoredRecords(owner);
  const manualProjects = readStoredManualProjects(owner);
  const { baseNoticeProjects } = await import('./notice-source');
  const projects = new Map<string, PublicNoticeProject>(
    [...baseNoticeProjects, ...manualProjects].map((project) => [project.id, project])
  );
  return records
    .map((item) => {
      const project = projects.get(item.projectId) || buildUnavailableNoticeProject(item.projectId);
      return {
        item,
        project,
        noticeAvailable: project.schoolName !== '原通知暂不可用',
        noticeAvailability: project.schoolName !== '原通知暂不可用' ? ('available' as const) : ('lookup-failed' as const)
      };
    })
    .sort((left, right) => left.project.deadlineDate.localeCompare(right.project.deadlineDate));
}

// Distinguish an authoritative empty list from a device without a cached copy.
export async function fetchApplicationSnapshot(expectedUserId?: string, refresh = false) {
  const identity = workspaceIdentity();
  const owner: WorkspaceStorageOwner = expectedUserId
    ? { kind: 'member', userId: expectedUserId }
    : getCurrentWorkspaceStorageContext().owner;
  if (owner.kind === 'member' && !isActiveWorkspaceMember(owner.userId)) {
    throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
  }
  await hydrateWorkspaceFromCloudflare(refresh);
  assertIdentity(identity);
  const issue = hydrationIssue;
  let noticesStale = false;
  const records = readStoredRecords(owner);
  const manualProjects = readStoredManualProjects(owner);
  const projectMap = new Map<string, PublicNoticeProject>(manualProjects.map((project) => [project.id, project]));

  const projectIds = records.map((record) => record.projectId);
  const unavailable = new Set<string>();
  const context = getCloudflareMemberContext();
  const checkAccount = () => {
    if (
      owner.kind === 'member' &&
      (!context || context.userId !== owner.userId || !isActiveWorkspaceMember(owner.userId))
    ) {
      throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
    }
  };
  checkAccount();
  try {
    for await (const batch of readNoticeBatches(
      projectIds,
      owner.kind === 'member' && context ? workspaceRequestOptions(context.session).expectedAuth : undefined
    )) {
      checkAccount();
      for (const row of batch.items) {
        const project = mapD1NoticeRowToProject(row);
        if (project) projectMap.set(project.id, project);
      }
      for (const id of batch.unavailableIds) {
        if (!id.startsWith('custom-')) {
          unavailable.add(id);
          projectMap.delete(id);
        }
      }
    }
  } catch (error) {
    if (error instanceof CloudflareApiError && [401, 403, 409].includes(error.status)) throw error;
    noticesStale = true;
    // Load the seed only on an outage. An authoritative omission/denial in an
    // earlier batch must never be resurrected by a subsequent failed batch.
    const { baseNoticeProjects } = await import('./notice-source');
    for (const project of baseNoticeProjects) {
      if (!unavailable.has(project.id) && !projectMap.has(project.id)) projectMap.set(project.id, project);
    }
  }
  checkAccount();

  const rows = records.reduce<ApplicationRow[]>((list, item) => {
    const project = projectMap.get(item.projectId);
    list.push({
      item,
      project: project || buildUnavailableNoticeProject(item.projectId),
      noticeAvailable: Boolean(project),
      noticeAvailability: project ? 'available' : unavailable.has(item.projectId) ? 'missing' : 'lookup-failed'
    });
    return list;
  }, []);

  assertIdentity(identity);
  rows.sort((left, right) => {
    if (left.noticeAvailable !== right.noticeAvailable) return left.noticeAvailable ? -1 : 1;
    return left.project.deadlineDate.localeCompare(right.project.deadlineDate);
  });
  const pending = owner.kind === 'member' ? records.filter((record) => !record.syncRevision).length : 0;
  return { rows, issue, pending, noticesStale };
}

export async function addProjectToApplicationTable(projectId: string) {
  const identity = workspaceIdentity();
  await hydrateWorkspaceFromCloudflare();
  return serialize(identity, () => addProject(projectId));
}

async function addProject(projectId: string) {
  const storageOwner = getCurrentWorkspaceStorageContext().owner;
  const current = readStoredRecords(storageOwner);
  const existing = current.find((item) => item.projectId === projectId);

  if (existing) {
    return existing;
  }

  const created = buildDefaultRecord(projectId, getRecordUserIdForOwner(storageOwner));
  const nextRecords = [...current, created];
  persistStoredRecords(nextRecords, nowIsoText(), false, storageOwner);

  try {
    await upsertRemoteApplications(nextRecords, storageOwner, projectId);
  } catch (error) {
    if (
      error instanceof CloudflareApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      ![402, 408, 429].includes(error.status)
    ) {
      const latest = readStoredRecords(storageOwner);
      persistStoredRecords(
        latest.filter((item) => item.userProjectId !== created.userProjectId),
        nowIsoText(),
        true,
        storageOwner
      );
      throw error;
    }
    // Only transport failures keep a pending join. Never retry explicit denials.
    logWorkspaceSyncWarning('application-add-sync', error);
    scheduleManualApplicationWorkspaceSync(storageOwner);
  }

  emitApplicationUpdate();
  return readStoredRecords(storageOwner).find((item) => item.projectId === projectId) ?? created;
}

function assertManualApplicationMemberOwner(
  owner: WorkspaceStorageOwner,
  expectedUserId?: string
): asserts owner is Extract<WorkspaceStorageOwner, { kind: 'member' }> {
  const normalizedExpectedUserId = expectedUserId?.trim() || '';
  const ownerMatchesExpected =
    !normalizedExpectedUserId || (owner.kind === 'member' && owner.userId === normalizedExpectedUserId);

  if (owner.kind !== 'member' || !ownerMatchesExpected || !isActiveWorkspaceMember(owner.userId)) {
    throw new Error('登录账号已发生变化，请重新打开添加窗口后再试。');
  }
}

export async function createManualApplicationEntry(input: ManualProjectInput, expectedUserId?: string) {
  // Validate the form's owner immediately before the synchronous local transaction.
  const storageOwner = getCurrentWorkspaceStorageContext().owner;
  assertManualApplicationMemberOwner(storageOwner, expectedUserId);
  const manualProjects = readStoredManualProjects(storageOwner);
  const existingRecords = readStoredRecords(storageOwner);

  const projectId = `custom-${crypto.randomUUID()}`;
  const timestamp = nowText();
  const project = normalizeManualProject({
    id: projectId,
    schoolName: input.schoolName.trim(),
    departmentName: input.departmentName.trim() || '待补充',
    projectName: input.projectName.trim(),
    projectType: input.projectType,
    discipline: input.discipline.trim() || '待补充',
    publishDate: timestamp.slice(0, 10),
    deadlineDate: input.deadlineDate.trim(),
    eventStartDate: input.eventStartDate?.trim() || '',
    eventEndDate: input.eventEndDate?.trim() || '',
    applyLink: input.applyLink?.trim() || '',
    sourceLink: input.applyLink?.trim() || '',
    remarks: '用户手动录入项目',
    sourceSite: '用户手动录入',
    collectedAt: timestamp,
    updatedAt: timestamp,
    lastCheckedAt: timestamp,
    tags: ['手动录入']
  });

  const recordUserId = getRecordUserIdForOwner(storageOwner);
  const record = normalizeRecord(
    {
      ...buildDefaultRecord(project.id, recordUserId),
      projectId: project.id
    },
    recordUserId
  );

  const nextManualProjects = [...manualProjects, project];
  const nextRecords = [...existingRecords, record];
  persistManualApplicationWorkspaceAtomically(storageOwner, nextManualProjects, nextRecords);

  // Return as soon as the account-scoped local transaction is durable. Remote
  // synchronization is deliberately detached from the user's submit latency.
  scheduleManualApplicationWorkspaceSync(storageOwner);

  return {
    item: record,
    project,
    ownerUserId: storageOwner.userId,
    synced: false,
    syncPending: true
  };
}

export async function saveUserProfileToWorkspace(profile: UserProfile) {
  const context = getCloudflareMemberContext();
  if (!context) {
    return false;
  }

  await upsertRemoteProfile(profile);
  return true;
}

export async function updateUserProject(userProjectId: string, patch: Partial<UserProjectRecord>) {
  const identity = workspaceIdentity();
  await hydrateWorkspaceFromCloudflare();
  return serialize(identity, () => editProject(userProjectId, patch));
}

async function editProject(userProjectId: string, patch: Partial<UserProjectRecord>) {
  const storageOwner = getCurrentWorkspaceStorageContext().owner;
  const recordUserId = getRecordUserIdForOwner(storageOwner);
  const current = readStoredRecords(storageOwner);
  const original = current.find((item) => item.userProjectId === userProjectId);
  if (!original) throw new CloudflareApiError(409, 'REVISION_CONFLICT');
  const next = current.map((item) => {
    if (item.userProjectId !== userProjectId) {
      return item;
    }

    let merged = normalizeRecord(
      {
        ...item,
        ...patch,
        syncRevision: item.syncRevision,
        userId: recordUserId,
        userProjectId: item.userProjectId,
        projectId: item.projectId
      },
      recordUserId
    );

    if (hasMaterialChecklistPatch(patch)) {
      merged = {
        ...merged,
        materialsProgress: calculateMaterialsProgress(merged)
      };
    }

    if (patch.myStatus === '已提交' && !merged.submittedAt) {
      return {
        ...merged,
        submittedAt: nowText()
      };
    }

    return merged;
  });

  const edited = next.find((item) => item.userProjectId === userProjectId)!;
  if (!Object.keys(applicationDelta(edited, original)).length) return original;
  persistStoredRecords(next, nowIsoText(), false, storageOwner);
  try {
    await upsertRemoteApplications(next, storageOwner, edited.projectId, original);
  } catch (error) {
    // An edit is an explicit user action. If the authoritative account write
    // fails, restore the exact previous local snapshot as well so the UI,
    // cache, and next launch cannot falsely claim that the edit was saved.
    if (JSON.stringify(readStoredRecords(storageOwner)) === JSON.stringify(next)) {
      persistStoredRecords(current, nowIsoText(), true, storageOwner);
    }
    throw error;
  }
  emitApplicationUpdate();
  return readStoredRecords(storageOwner).find((item) => item.userProjectId === userProjectId) ?? edited;
}

export async function deleteUserProject(userProjectId: string) {
  const identity = workspaceIdentity();
  await hydrateWorkspaceFromCloudflare();
  return serialize(identity, () => removeProject(userProjectId));
}

async function removeProject(userProjectId: string) {
  const storageOwner = getCurrentWorkspaceStorageContext().owner;
  const currentRecords = readStoredRecords(storageOwner);
  const target = currentRecords.find((item) => item.userProjectId === userProjectId);
  if (!target) {
    return false;
  }

  await deleteRemoteApplication(target, storageOwner);
  // The delete may fail with a revision conflict. Leave local rows untouched until acknowledged.
  const nextRecords = readStoredRecords(storageOwner).filter((item) => item.userProjectId !== userProjectId);
  const manualProjects = readStoredManualProjects(storageOwner);
  const isManualProject = manualProjects.some((project) => project.id === target.projectId);
  const nextManualProjects = isManualProject
    ? manualProjects.filter((project) => project.id !== target.projectId)
    : manualProjects;

  persistStoredRecords(nextRecords, nowIsoText(), true, storageOwner);
  if (isManualProject) {
    persistStoredManualProjects(nextManualProjects, nowIsoText(), true, storageOwner);
  }

  return true;
}

export async function updateUserProjectStatus(userProjectId: string, myStatus: UserProjectStatus) {
  return updateUserProject(userProjectId, { myStatus });
}
