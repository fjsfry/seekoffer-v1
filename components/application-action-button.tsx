'use client';

import { cloudflareApiErrorMessage } from '@/lib/cloudflare-api';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Check, LoaderCircle, Plus } from 'lucide-react';
import {
  addProjectToApplicationTable,
  fetchUserProjects,
  watchApplicationTable
} from '@/lib/application-workspace';
import { openAuthModal, writeAuthIntent } from '@/lib/auth-intent';
import { useUserSessionState } from '@/hooks/use-user-session';

export function ApplicationActionButton({
  projectId,
  variant = 'primary',
  label = '加入工作台',
  addedLabel,
  contextTitle
}: {
  projectId: string;
  variant?: 'primary' | 'secondary';
  label?: string;
  addedLabel?: string;
  contextTitle?: string;
}) {
  const pathname = usePathname();
  const { loggedIn, isMember, ready, session } = useUserSessionState();
  const [added, setAdded] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      if (!ready || !loggedIn) {
        if (active) {
          setAdded(false);
        }
        return;
      }

      try {
        const rows = await fetchUserProjects();
        if (active) {
          const existing = rows.find((item) => item.projectId === projectId);
          setAdded(Boolean(existing));
          setLocalOnly(isMember && Boolean(existing && !existing.syncRevision));
        }
      } catch {
        if (active) setMessage('申请状态暂时无法读取。');
      }
    }

    setAdded(false);
    setLocalOnly(false);
    setMessage('');
    void load();
    const disposeApplications = watchApplicationTable(load);

    return () => {
      active = false;
      disposeApplications();
    };
  }, [ready, loggedIn, isMember, projectId, session?.authSessionId, session?.userId]);

  async function handleAdd() {
    if (pending || added) {
      return;
    }

    setPending(true);
    setMessage('');

    try {
      if (!loggedIn) {
        const intent = {
          type: 'add-project' as const,
          projectId,
          returnTo: pathname + window.location.search,
          reason: 'application-action',
          requiredAuth: 'session' as const
        };
        writeAuthIntent(intent);
        openAuthModal({ ...intent, contextTitle });
        return;
      }

      const created = await addProjectToApplicationTable(projectId);
      setLocalOnly(isMember && !created.syncRevision);
      setAdded(true);
    } catch (error) {
      setMessage(cloudflareApiErrorMessage(error, '加入工作台失败，请重试。'));
    } finally {
      setPending(false);
    }
  }

  const className =
    variant === 'secondary'
      ? 'w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-deep disabled:opacity-70'
      : 'rounded-2xl bg-brand px-4 py-3 text-sm font-semibold text-white';

  return (
    <div className="space-y-2">
      <button type="button" data-application-saved={added || undefined} aria-busy={pending} onClick={handleAdd} className={className} disabled={!ready || pending || added}>
        <span className="inline-flex items-center gap-2">
          {pending ? (
            <LoaderCircle className="h-4 w-4 animate-spin" />
          ) : added ? (
            <Check className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {localOnly
            ? '已保存，待同步'
            : added
              ? addedLabel || (variant === 'secondary' ? '已加入' : '已加入工作台')
              : pending
                ? '加入中...'
                : label}
        </span>
      </button>
      {message ? <div role="alert" className="text-xs leading-5 text-rose-600">{message}</div> : null}
    </div>
  );
}
