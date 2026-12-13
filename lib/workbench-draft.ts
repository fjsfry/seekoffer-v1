import type { UserSession } from './user-session';
import { getAccountScopedWorkbenchKey } from './workbench-local-storage';
import { mergeWorkbenchState, type WorkbenchState } from './workbench-state';

type Identity = Pick<UserSession, 'userId' | 'authProvider' | 'loggedIn'>;

export function draftOwner(user: Identity | null) {
  if (!user?.loggedIn) return null;
  if (user.authProvider === 'anonymous') return 'guest';
  return user.userId?.trim() ? 'member:' + user.userId.trim() : null;
}

function draftKey(owner: string) {
  return getAccountScopedWorkbenchKey('seekoffer-web-workbench-v1', owner);
}

const empty = (): WorkbenchState => ({ completedTodoIds: [], customTodos: [], contacts: [] });

export function readDraft(owner: string) {
  // The three old device-wide keys do not record an owner. They must not be
  // silently copied into the next signed-in account or sent to the API.
  try {
    const raw = window.localStorage.getItem(draftKey(owner));
    if (raw === null) return { state: empty(), writable: true };
    const data = JSON.parse(raw);
    if (
      data?.owner === owner &&
      data.version === 1 &&
      Array.isArray(data.customTodos) &&
      Array.isArray(data.contacts) &&
      Array.isArray(data.completedTodoIds)
    ) {
      return { state: mergeWorkbenchState(data, {}), writable: true };
    }
  } catch {
    /* Preserve an unreadable draft instead of replacing it with empty arrays. */
  }
  return { state: empty(), writable: false };
}

export function writeDraft(owner: string, state: WorkbenchState) {
  try {
    const serialized = JSON.stringify({ ...state, version: 1, owner });
    const key = draftKey(owner);
    if (window.localStorage.getItem(key) !== serialized) window.localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

// Merge only edits made while this particular request was in flight. Treating
// the stale view as a full replacement would delete items it has never seen.
export function rebaseDraft(
  before: WorkbenchState,
  current: WorkbenchState,
  saved: WorkbenchState
): WorkbenchState {
  function changed<T extends { id: string; deletedAt?: string }>(base: T[], latest: T[], remote: T[]) {
    const known = new Map(base.map((item) => [item.id, item]));
    const result = new Map(remote.map((item) => [item.id, item]));
    for (const item of latest) {
      if (!result.get(item.id)?.deletedAt && JSON.stringify(known.get(item.id)) !== JSON.stringify(item)) {
        result.set(item.id, item);
      }
    }
    return [...result.values()];
  }
  const customTodos = changed(before.customTodos, current.customTodos, saved.customTodos);
  const completed = new Set(saved.completedTodoIds);
  const previous = new Set(before.completedTodoIds);
  const latest = new Set(current.completedTodoIds);
  for (const id of previous) if (!latest.has(id)) completed.delete(id);
  for (const id of latest) if (!previous.has(id)) completed.add(id);
  for (const item of customTodos) if (item.deletedAt) completed.delete(item.id);
  return {
    contacts: changed(before.contacts, current.contacts, saved.contacts),
    customTodos,
    completedTodoIds: [...completed]
  };
}
