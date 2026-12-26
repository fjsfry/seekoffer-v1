'use client';

import { browserStorage } from './browser-storage';
import { getUserSession, type UserSession } from './user-session';
import { getDeadlineLevelFromDate, getPublicStatusForDeadlineLevel } from './deadline-display';
import { NOTICE_TARGET_YEAR } from './notice-record';
import {
  materialChecklistDefinitions,
  type DeadlineLevel,
  type MaterialChecklistKey,
  type ProjectType,
  type PublicNoticeProject,
  type UserProjectRecord,
  type UserProjectStatus
} from './application-model';

const APPLICATION_STORAGE_KEY = 'seekoffer-my-application-table';
const MANUAL_PROJECT_STORAGE_KEY = 'seekoffer-manual-projects';
const APPLICATION_EVENT_NAME = 'seekoffer-applications-updated';
const WORKSPACE_STORAGE_VERSION = 2;

export type WorkspaceStorageOwner =
  | {
      kind: 'member';
      userId: string;
    }
  | {
      kind: 'anonymous';
    }
  | {
      kind: 'local';
    };

type StoredPayload<T> = {
  version: typeof WORKSPACE_STORAGE_VERSION;
  owner: WorkspaceStorageOwner;
  updatedAt: string;
  items: T[];
};

type ParsedStoredPayload<T> = {
  version: number | null;
  owner: WorkspaceStorageOwner | null;
  updatedAt: string;
  items: T[];
};

type WorkspaceSessionIdentity = Pick<UserSession, 'loggedIn' | 'authProvider' | 'userId'>;

function canUseBrowserStorage() {
  return browserStorage() !== null;
}

export function nowIsoText() {
  return new Date().toISOString();
}

export function nowText() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

export function emitApplicationUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APPLICATION_EVENT_NAME));
  }
}

function normalizeStringArray(input: unknown) {
  return Array.isArray(input) ? input.map((item) => String(item || '').trim()).filter(Boolean) : [];
}

function normalizeWorkspaceStorageOwner(value: unknown): WorkspaceStorageOwner | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (record.kind === 'member') {
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    return userId ? { kind: 'member', userId } : null;
  }

  if (record.kind === 'anonymous') {
    return { kind: 'anonymous' };
  }

  if (record.kind === 'local') {
    return { kind: 'local' };
  }

  return null;
}

export function getWorkspaceStorageOwner(
  session: WorkspaceSessionIdentity | null | undefined
): WorkspaceStorageOwner {
  if (session?.loggedIn && session.authProvider === 'anonymous') {
    return { kind: 'anonymous' };
  }

  const userId = typeof session?.userId === 'string' ? session.userId.trim() : '';
  if (session?.loggedIn && session.authProvider !== 'anonymous' && userId) {
    return {
      kind: 'member',
      userId
    };
  }

  return { kind: 'local' };
}

function getWorkspaceStorageSuffix(owner: WorkspaceStorageOwner) {
  return owner.kind === 'member' ? owner.userId : owner.kind;
}

function getWorkspaceStorageKeysForOwner(owner: WorkspaceStorageOwner) {
  const suffix = getWorkspaceStorageSuffix(owner);

  return {
    owner,
    applications: `${APPLICATION_STORAGE_KEY}:${suffix}`,
    manualProjects: `${MANUAL_PROJECT_STORAGE_KEY}:${suffix}`
  };
}

export function getWorkspaceStorageKeys(session: WorkspaceSessionIdentity | null | undefined) {
  return getWorkspaceStorageKeysForOwner(getWorkspaceStorageOwner(session));
}

export function workspaceStorageOwnersMatch(left: WorkspaceStorageOwner | null, right: WorkspaceStorageOwner) {
  if (!left || left.kind !== right.kind) {
    return false;
  }

  return left.kind !== 'member' || (right.kind === 'member' && left.userId === right.userId);
}

export function getRecordUserIdForOwner(owner: WorkspaceStorageOwner) {
  if (owner.kind === 'member') {
    return owner.userId;
  }

  return owner.kind === 'anonymous' ? 'anonymous-user' : 'local-user';
}

export function getCurrentWorkspaceStorageContext() {
  return getWorkspaceStorageKeys(getUserSession());
}

function readStoragePayload<T>(storageKey: string): ParsedStoredPayload<T> | null {
  if (!canUseBrowserStorage()) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return {
        version: null,
        owner: null,
        updatedAt: '',
        items: parsed as T[]
      };
    }

    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      if (!Array.isArray(record.items)) {
        return null;
      }

      return {
        version: typeof record.version === 'number' ? record.version : null,
        owner: normalizeWorkspaceStorageOwner(record.owner),
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
        items: record.items as T[]
      };
    }
  } catch {
    return null;
  }

  return null;
}

function persistStoragePayload<T>(
  storageKey: string,
  owner: WorkspaceStorageOwner,
  items: T[],
  updatedAt: string
) {
  if (!canUseBrowserStorage()) {
    throw new Error('当前设备无法保存申请记录，请检查浏览器的存储设置。');
  }

  window.localStorage.setItem(
    storageKey,
    JSON.stringify({
      version: WORKSPACE_STORAGE_VERSION,
      owner,
      updatedAt,
      items
    } satisfies StoredPayload<T>)
  );
}

export function canMigrateLegacyApplicationItems(items: unknown[], userId: string) {
  const expectedUserId = userId.trim();
  if (!expectedUserId || items.length === 0) {
    return false;
  }

  return items.every((item) => {
    if (!item || typeof item !== 'object') {
      return false;
    }

    const itemUserId = (item as Record<string, unknown>).userId;
    return typeof itemUserId === 'string' && itemUserId.trim() === expectedUserId;
  });
}

export function canMigrateLegacyManualProjectItems(
  manualItems: unknown[],
  applicationItems: unknown[],
  userId: string
) {
  if (manualItems.length === 0 || !canMigrateLegacyApplicationItems(applicationItems, userId)) {
    return false;
  }

  return manualProjectItemsAreReferenced(manualItems, applicationItems);
}

function manualProjectItemsAreReferenced(manualItems: unknown[], applicationItems: unknown[]) {
  const applicationProjectIds = new Set(
    applicationItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => (typeof item.projectId === 'string' ? item.projectId.trim() : ''))
      .filter(Boolean)
  );

  return manualItems.every((item) => {
    if (!item || typeof item !== 'object') {
      return false;
    }

    const projectId = (item as Record<string, unknown>).id;
    return (
      typeof projectId === 'string' && Boolean(projectId.trim()) && applicationProjectIds.has(projectId.trim())
    );
  });
}

function normalizeProjectStatus(
  status: PublicNoticeProject['status'] | undefined,
  deadlineLevel: DeadlineLevel
): PublicNoticeProject['status'] {
  if (
    deadlineLevel === 'expired' ||
    deadlineLevel === 'today' ||
    deadlineLevel === 'within3days' ||
    deadlineLevel === 'within7days'
  ) {
    return getPublicStatusForDeadlineLevel(deadlineLevel);
  }

  return status || getPublicStatusForDeadlineLevel(deadlineLevel);
}

export function calculateMaterialsProgress(record: Pick<UserProjectRecord, MaterialChecklistKey>) {
  const total = materialChecklistDefinitions.length;
  const completed = materialChecklistDefinitions.filter(({ key }) => record[key]).length;
  return Math.round((completed / total) * 100);
}

export function hasMaterialChecklistPatch(patch: Partial<UserProjectRecord>) {
  return materialChecklistDefinitions.some(({ key }) => Object.prototype.hasOwnProperty.call(patch, key));
}

export function normalizeManualProject(project: Partial<PublicNoticeProject>) {
  const deadlineDate = String(project.deadlineDate || '').trim();
  const deadlineLevel = getDeadlineLevelFromDate(deadlineDate);
  const publishDate = String(project.publishDate || '').trim() || nowText().slice(0, 10);

  return {
    id: String(project.id || '').trim(),
    schoolName: String(project.schoolName || '').trim(),
    departmentName: String(project.departmentName || '').trim() || '待补充',
    projectName: String(project.projectName || '').trim(),
    projectType: (project.projectType || '夏令营') as ProjectType,
    discipline: String(project.discipline || '').trim() || '待补充',
    publishDate,
    deadlineDate,
    eventStartDate: String(project.eventStartDate || '').trim(),
    eventEndDate: String(project.eventEndDate || '').trim(),
    applyLink: String(project.applyLink || '').trim(),
    sourceLink: String(project.sourceLink || '').trim(),
    requirements: String(project.requirements || '').trim() || '以学校页面和报名系统要求为准',
    materialsRequired: normalizeStringArray(project.materialsRequired),
    examInterviewInfo: String(project.examInterviewInfo || '').trim(),
    contactInfo: String(project.contactInfo || '').trim(),
    remarks: String(project.remarks || '').trim(),
    tags: normalizeStringArray(project.tags),
    status: normalizeProjectStatus(project.status as PublicNoticeProject['status'] | undefined, deadlineLevel),
    year: Number(project.year || NOTICE_TARGET_YEAR),
    deadlineLevel,
    sourceSite: String(project.sourceSite || '').trim() || '寻鹿整理',
    collectedAt: String(project.collectedAt || '').trim() || nowText(),
    updatedAt: String(project.updatedAt || '').trim() || nowText(),
    lastCheckedAt: String(project.lastCheckedAt || '').trim() || nowText(),
    isVerified: Boolean(project.isVerified),
    changeLog: Array.isArray(project.changeLog) ? project.changeLog : [],
    historyRecords: Array.isArray(project.historyRecords) ? project.historyRecords : []
  } satisfies PublicNoticeProject;
}

export function buildDefaultRecord(
  projectId: string,
  userId = getRecordUserIdForOwner(getCurrentWorkspaceStorageContext().owner)
) {
  const base: UserProjectRecord = {
    userProjectId: `user-${projectId}`,
    userId,
    projectId,
    isFavorited: true,
    myStatus: '已收藏',
    priorityLevel: '中',
    materialsProgress: 0,
    cvReady: false,
    transcriptReady: false,
    rankingProofReady: false,
    recommendationReady: false,
    personalStatementReady: false,
    contactSupervisorDone: false,
    submittedAt: '',
    interviewTime: '',
    resultStatus: '未出结果',
    myNotes: '',
    customReminderEnabled: true
  };

  return {
    ...base,
    materialsProgress: calculateMaterialsProgress(base)
  };
}

export function normalizeRecord(
  record: Partial<UserProjectRecord>,
  fallbackUserId = getRecordUserIdForOwner(getCurrentWorkspaceStorageContext().owner)
) {
  const base = {
    ...buildDefaultRecord(String(record.projectId || ''), fallbackUserId),
    ...record
  } as UserProjectRecord;

  const normalized: UserProjectRecord = {
    ...base,
    syncRevision:
      Number.isSafeInteger(base.syncRevision) && Number(base.syncRevision) > 0 ? base.syncRevision : undefined,
    userProjectId: String(base.userProjectId || `user-${base.projectId}`),
    userId: String(base.userId || fallbackUserId),
    projectId: String(base.projectId || ''),
    isFavorited: Boolean(base.isFavorited),
    myStatus: (base.myStatus || '已收藏') as UserProjectStatus,
    priorityLevel: (base.priorityLevel || '中') as UserProjectRecord['priorityLevel'],
    cvReady: Boolean(base.cvReady),
    transcriptReady: Boolean(base.transcriptReady),
    rankingProofReady: Boolean(base.rankingProofReady),
    recommendationReady: Boolean(base.recommendationReady),
    personalStatementReady: Boolean(base.personalStatementReady),
    contactSupervisorDone: Boolean(base.contactSupervisorDone),
    submittedAt: String(base.submittedAt || ''),
    interviewTime: String(base.interviewTime || ''),
    resultStatus: (base.resultStatus || '未出结果') as UserProjectRecord['resultStatus'],
    myNotes: String(base.myNotes || ''),
    customReminderEnabled: Boolean(base.customReminderEnabled)
  };

  normalized.materialsProgress =
    Number.isFinite(Number(base.materialsProgress)) && Number(base.materialsProgress) > 0
      ? Number(base.materialsProgress)
      : calculateMaterialsProgress(normalized);

  return normalized;
}

function createEmptyWorkspacePayload<T>(owner: WorkspaceStorageOwner): StoredPayload<T> {
  return {
    version: WORKSPACE_STORAGE_VERSION,
    owner,
    updatedAt: '',
    items: []
  };
}

function canMigrateLegacyApplicationPayload(
  payload: ParsedStoredPayload<Partial<UserProjectRecord>>,
  owner: WorkspaceStorageOwner
) {
  if (payload.owner) {
    if (!workspaceStorageOwnersMatch(payload.owner, owner)) {
      return false;
    }

    return (
      owner.kind !== 'member' ||
      payload.items.every((item) => {
        if (!item || typeof item !== 'object') {
          return false;
        }

        const itemUserId = (item as Record<string, unknown>).userId;
        return typeof itemUserId !== 'string' || !itemUserId.trim() || itemUserId.trim() === owner.userId;
      })
    );
  }

  return owner.kind === 'member' && canMigrateLegacyApplicationItems(payload.items, owner.userId);
}

function canMigrateLegacyManualProjectPayload(
  payload: ParsedStoredPayload<Partial<PublicNoticeProject>>,
  owner: WorkspaceStorageOwner
) {
  if (payload.owner && !workspaceStorageOwnersMatch(payload.owner, owner)) {
    return false;
  }

  if (owner.kind !== 'member') {
    return Boolean(payload.owner);
  }

  const applicationPayload = readStoragePayload<Partial<UserProjectRecord>>(APPLICATION_STORAGE_KEY);
  if (!applicationPayload) {
    return false;
  }

  const applicationOwnerMatches =
    (!applicationPayload.owner || workspaceStorageOwnersMatch(applicationPayload.owner, owner)) &&
    canMigrateLegacyApplicationItems(applicationPayload.items, owner.userId);

  return applicationOwnerMatches && manualProjectItemsAreReferenced(payload.items, applicationPayload.items);
}

export function readStoredManualProjectsPayload(owner = getCurrentWorkspaceStorageContext().owner) {
  const context = getWorkspaceStorageKeysForOwner(owner);
  const scopedPayload = readStoragePayload<Partial<PublicNoticeProject>>(context.manualProjects);
  let payload = scopedPayload;

  if (scopedPayload && !workspaceStorageOwnersMatch(scopedPayload.owner, context.owner)) {
    return createEmptyWorkspacePayload<PublicNoticeProject>(context.owner);
  }

  if (!payload) {
    const legacyPayload = readStoragePayload<Partial<PublicNoticeProject>>(MANUAL_PROJECT_STORAGE_KEY);
    if (legacyPayload && canMigrateLegacyManualProjectPayload(legacyPayload, context.owner)) {
      payload = legacyPayload;
    }
  }

  if (!payload) {
    return createEmptyWorkspacePayload<PublicNoticeProject>(context.owner);
  }

  const normalizedItems = payload.items
    .filter((item): item is Partial<PublicNoticeProject> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeManualProject(item));

  if (!scopedPayload) {
    persistStoragePayload(
      context.manualProjects,
      context.owner,
      normalizedItems,
      payload.updatedAt || nowIsoText()
    );
  }

  return {
    version: WORKSPACE_STORAGE_VERSION,
    owner: context.owner,
    updatedAt: payload.updatedAt,
    items: normalizedItems
  };
}

export function persistStoredManualProjects(
  projects: PublicNoticeProject[],
  updatedAt = nowIsoText(),
  emit = true,
  owner = getCurrentWorkspaceStorageContext().owner
) {
  const context = getWorkspaceStorageKeysForOwner(owner);
  persistStoragePayload(context.manualProjects, context.owner, projects, updatedAt);

  if (emit) {
    emitApplicationUpdate();
  }
}

export function readStoredManualProjects(owner = getCurrentWorkspaceStorageContext().owner) {
  return readStoredManualProjectsPayload(owner).items;
}

// The public homepage only needs counts. Skip legacy migration, writes and remote sync here.
export function readLocalApplicationSummary(owner: WorkspaceStorageOwner) {
  if (owner.kind === 'local') return null;
  const key = getWorkspaceStorageKeysForOwner(owner).applications;
  const payload = readStoragePayload<Partial<UserProjectRecord>>(key);
  if (!payload || !workspaceStorageOwnersMatch(payload.owner, owner)) return null;

  const userId = getRecordUserIdForOwner(owner);
  let total = 0;
  let ready = 0;
  for (const record of payload.items) {
    if (!record?.projectId || record.userId !== userId) continue;
    total++;
    if (normalizeRecord(record, userId).materialsProgress >= 100) ready++;
  }
  return total ? { total, ready } : null;
}

export function readStoredRecordsPayload(owner = getCurrentWorkspaceStorageContext().owner) {
  const context = getWorkspaceStorageKeysForOwner(owner);
  const scopedPayload = readStoragePayload<Partial<UserProjectRecord>>(context.applications);
  let payload = scopedPayload;

  if (scopedPayload && !workspaceStorageOwnersMatch(scopedPayload.owner, context.owner)) {
    return createEmptyWorkspacePayload<UserProjectRecord>(context.owner);
  }

  if (!payload) {
    const legacyPayload = readStoragePayload<Partial<UserProjectRecord>>(APPLICATION_STORAGE_KEY);
    if (legacyPayload && canMigrateLegacyApplicationPayload(legacyPayload, context.owner)) {
      payload = legacyPayload;
    }
  }

  if (!payload) {
    return createEmptyWorkspacePayload<UserProjectRecord>(context.owner);
  }

  const expectedUserId = getRecordUserIdForOwner(context.owner);
  const normalizedItems = payload.items
    .filter((item): item is Partial<UserProjectRecord> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeRecord(item, expectedUserId))
    .filter((item) => item.userId === expectedUserId);

  if (!scopedPayload) {
    persistStoragePayload(context.applications, context.owner, normalizedItems, payload.updatedAt || nowIsoText());
  }

  return {
    version: WORKSPACE_STORAGE_VERSION,
    owner: context.owner,
    updatedAt: payload.updatedAt,
    items: normalizedItems
  };
}

export function persistStoredRecords(
  records: UserProjectRecord[],
  updatedAt = nowIsoText(),
  emit = true,
  owner = getCurrentWorkspaceStorageContext().owner
) {
  const context = getWorkspaceStorageKeysForOwner(owner);
  const expectedUserId = getRecordUserIdForOwner(context.owner);
  const ownedRecords = records
    .map((record) => normalizeRecord(record, expectedUserId))
    .filter((record) => record.userId === expectedUserId);
  persistStoragePayload(context.applications, context.owner, ownedRecords, updatedAt);

  if (emit) {
    emitApplicationUpdate();
  }
}

export function readStoredRecords(owner = getCurrentWorkspaceStorageContext().owner) {
  return readStoredRecordsPayload(owner).items;
}

export function persistManualApplicationWorkspaceAtomically(
  owner: Extract<WorkspaceStorageOwner, { kind: 'member' }>,
  manualProjects: PublicNoticeProject[],
  records: UserProjectRecord[]
) {
  if (!canUseBrowserStorage()) {
    throw new Error('当前设备无法使用本地存储，请检查系统权限后再试。');
  }

  const storageKeys = getWorkspaceStorageKeysForOwner(owner);
  const snapshots = [storageKeys.manualProjects, storageKeys.applications].map((key) => ({
    key,
    value: window.localStorage.getItem(key)
  }));
  const updatedAt = nowIsoText();

  try {
    persistStoredManualProjects(manualProjects, updatedAt, false, owner);
    persistStoredRecords(records, updatedAt, false, owner);
  } catch (error) {
    // localStorage has no multi-key transaction. Restore the exact serialized
    // payloads (including owner/version/timestamps) so observers can never see
    // a half-created manual application.
    for (const snapshot of snapshots) {
      try {
        if (snapshot.value === null) {
          window.localStorage.removeItem(snapshot.key);
        } else {
          window.localStorage.setItem(snapshot.key, snapshot.value);
        }
      } catch (rollbackError) {
        console.warn('[Seekoffer][workspace] Local rollback failed', rollbackError);
      }
    }

    throw error;
  }

  emitApplicationUpdate();
}

export function watchApplicationTable(callback: () => void) {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const handler = () => callback();
  const changed = (event: StorageEvent) => {
    const keys = getCurrentWorkspaceStorageContext();
    if (!event.key || event.key === keys.applications || event.key === keys.manualProjects) callback();
  };
  window.addEventListener(APPLICATION_EVENT_NAME, handler);
  window.addEventListener('storage', changed);

  return () => {
    window.removeEventListener(APPLICATION_EVENT_NAME, handler);
    window.removeEventListener('storage', changed);
  };
}
