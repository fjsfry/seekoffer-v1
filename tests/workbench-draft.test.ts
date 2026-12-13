import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftOwner, readDraft, rebaseDraft, writeDraft } from '../lib/workbench-draft';
import { WORKBENCH_CONTACTS_KEY, WORKBENCH_CUSTOM_TODOS_KEY } from '../lib/workbench-local-storage';
import type { WorkbenchState } from '../lib/workbench-state';

const empty: WorkbenchState = { customTodos: [], contacts: [], completedTodoIds: [] };
const member = (userId: string) => draftOwner({ userId, loggedIn: true, authProvider: 'password' })!;
const guest = draftOwner({ userId: null, loggedIn: true, authProvider: 'anonymous' })!;
const local = new Map<string, string>();

beforeEach(() => {
  local.clear();
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value)
  } });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps unowned legacy records untouched and separates members from each other and guests', () => {
  const old = JSON.stringify([{ id: 'legacy', text: 'never reassign' }]);
  local.set(WORKBENCH_CUSTOM_TODOS_KEY, old);
  local.set(WORKBENCH_CONTACTS_KEY, old);
  expect(readDraft(member('a')).state).toEqual(empty);
  expect(writeDraft(member('a'), { ...empty, customTodos: [{ id: '1', text: 'A only' }] })).toBe(true);
  expect(readDraft(member('b')).state).toEqual(empty);
  expect(readDraft(guest).state).toEqual(empty);
  expect(readDraft(member('a')).state.customTodos[0].text).toBe('A only');
  expect(local.get(WORKBENCH_CUSTOM_TODOS_KEY)).toBe(old);
  expect(local.get(WORKBENCH_CONTACTS_KEY)).toBe(old);
  expect(draftOwner(null)).toBeNull();
  expect(draftOwner({ userId: null, loggedIn: true, authProvider: 'otp' })).toBeNull();
});

it('rejects malformed and wrong-owner drafts and reports storage denial', () => {
  writeDraft(member('a'), empty);
  const key = [...local.keys()][0];
  for (const data of ['{', JSON.stringify({ version: 1, owner: member('b'), ...empty })]) {
    local.set(key, data);
    expect(readDraft(member('a'))).toEqual({ state: empty, writable: false });
    expect(local.get(key)).toBe(data);
  }
  vi.stubGlobal('window', { get localStorage() { throw new Error('storage unavailable'); } });
  expect(readDraft(guest).writable).toBe(false);
  expect(writeDraft(guest, empty)).toBe(false);
});

it('does not erase unseen server entries or resurrect deleted tasks during hydration', () => {
  const before = { ...empty, completedTodoIds: ['builtin'], customTodos: [{ id: 'old', text: 'original' }] };
  const latest = { ...empty, completedTodoIds: ['added', 'old'],
    customTodos: [{ id: 'old', text: 'stale' }, { id: 'added', text: 'added while loading' }] };
  const saved = { ...empty, completedTodoIds: ['builtin', 'other-device'],
    customTodos: [{ id: 'old', text: 'original', deletedAt: '2026-11-01' }, { id: 'new', text: 'remote' }] };
  const merged = rebaseDraft(before, latest, saved);
  expect(merged.completedTodoIds).toEqual(['other-device', 'added']);
  expect(merged.customTodos.map(item => item.text)).toEqual(['original', 'remote', 'added while loading']);
  expect(merged.customTodos[0].deletedAt).toBeTruthy();
});
