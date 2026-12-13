'use client';

import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { cloudflareApiErrorMessage, cloudflareRequest } from '@/lib/cloudflare-api';
import { readDraft, writeDraft, rebaseDraft } from '@/lib/workbench-draft';
import {
  createWorkbenchSyncClient,
  type WorkbenchMentorContact,
  type WorkbenchState
} from '@/lib/workbench-state';
import type { UserSession } from '@/lib/user-session';

type SyncState = 'local' | 'syncing' | 'synced' | 'error';

export function useWorkbenchDraft<Contact extends WorkbenchMentorContact>(
  owner: string,
  session: UserSession,
  normalizeContact: (value: WorkbenchMentorContact) => Contact
) {
  const userId = session.authProvider === 'anonymous' ? '' : session.userId;
  const { authSubject, authSessionId } = session;
  const client = useMemo(
    () =>
      createWorkbenchSyncClient((path, init, authenticated) =>
        cloudflareRequest(path, init, authenticated, {
          expectedAuth: { subject: authSubject || '', sessionId: authSessionId || '' }
        })
      ),
    [authSubject, authSessionId]
  );

  const [initial] = useState(() => readDraft(owner));
  const [draft, setDraft] = useState(initial.state);
  const [storageError, setStorageError] = useState(!initial.writable);
  const [sync, setSync] = useState<SyncState>(userId ? 'syncing' : 'local');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const attempts = useRef(0);
  const current = useRef(initial.state);
  const acknowledged = useRef<WorkbenchState | null>(null);
  const [hydrated, setHydrated] = useState(false);

  function edit<Key extends keyof WorkbenchState>(key: Key, update: SetStateAction<WorkbenchState[Key]>) {
    const value = typeof update === 'function' ? update(current.current[key]) : update;
    const next = { ...current.current, [key]: value };
    current.current = next;
    setDraft(next);
    if (userId && hydrated) setSync('syncing');
  }

  useEffect(() => {
    if (!initial.writable) return;
    setStorageError(!writeDraft(owner, draft));
  }, [draft, initial.writable, owner]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const starting = current.current;
    setHydrated(false);
    setSync('syncing');
    void client
      .hydrate(userId, starting)
      .then((saved) => {
        if (!active) return;
        const next = current.current === starting ? saved : rebaseDraft(starting, current.current, saved);
        acknowledged.current = saved;
        current.current = next;
        setDraft(next);
        setHydrated(true);
        setSync(next === saved ? 'synced' : 'syncing');
      })
      .catch((reason) => {
        if (!active) return;
        setError(cloudflareApiErrorMessage(reason, '暂时无法同步日程和联系人。'));
        setSync('error');
      });
    return () => {
      active = false;
    };
  }, [client, userId, retry]);

  useEffect(() => {
    if (!userId || !hydrated || acknowledged.current === draft) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void client
        .save(userId, draft)
        .then((saved) => {
          // A later local edit already scheduled the next save.
          if (!active || current.current !== draft) return;
          acknowledged.current = current.current = saved;
          setDraft(saved);
          setSync('synced');
        })
        .catch((reason) => {
          if (!active) return;
          setError(cloudflareApiErrorMessage(reason, '暂时无法同步日程和联系人。'));
          setHydrated(false);
          setSync('error');
        });
    }, 600);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, userId, hydrated, draft]);

  useEffect(() => {
    if (sync === 'synced') attempts.current = 0;
    if (sync !== 'error' || !userId) return;
    const resume = () => setRetry((count) => count + 1);
    window.addEventListener('online', resume);
    const timer =
      navigator.onLine && attempts.current < 3
        ? window.setTimeout(resume, 30000 * 2 ** attempts.current++)
        : undefined;
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', resume);
    };
  }, [sync, userId]);

  const contacts = useMemo(() => draft.contacts.map(normalizeContact), [draft.contacts, normalizeContact]);
  return {
    contacts,
    setContacts: (update: SetStateAction<Contact[]>) =>
      edit('contacts', (items) => (typeof update === 'function' ? update(items.map(normalizeContact)) : update)),
    completedTodoIds: draft.completedTodoIds,
    setCompletedTodoIds: (update: SetStateAction<string[]>) => edit('completedTodoIds', update),
    customTodos: draft.customTodos,
    setCustomTodos: (update: SetStateAction<WorkbenchState['customTodos']>) => edit('customTodos', update),
    workbenchSyncStatus: sync,
    workbenchSyncError: error,
    storageError,
    retrySync: () => {
      attempts.current = 0;
      setRetry((count) => count + 1);
    }
  };
}
