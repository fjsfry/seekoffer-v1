'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchApplicationSnapshot,
  readLocalApplicationRows,
  watchApplicationTable
} from '@/lib/application-workspace';
import { CloudflareApiError, cloudflareApiErrorMessage } from '@/lib/cloudflare-api';

type Snapshot = Awaited<ReturnType<typeof fetchApplicationSnapshot>>;

// Mounted inside the account-keyed workspace. A stale lookup must not replace
// a subsequent edit, a newer refresh, or a different account's list.
export function useApplicationList(userId: string | null) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ rows: [], pending: 0, issue: '', noticesStale: false });
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  const refresh = useCallback(
    async (force = false) => {
      const request = ++sequence.current;
      setLoading(true);
      try {
        const result = await fetchApplicationSnapshot(userId || undefined, force);
        if (request === sequence.current) setSnapshot(result);
      } catch (error) {
        const issue = cloudflareApiErrorMessage(error, '申请记录暂时无法加载。');
        if (request === sequence.current) {
          const canUseLocalFallback =
            !(error instanceof CloudflareApiError) ||
            ![401, 403, 409].includes(error.status);
          if (canUseLocalFallback) {
            const rows = await readLocalApplicationRows().catch(() => []);
            setSnapshot({
              rows,
              pending: rows.filter((row) => !row.item.syncRevision).length,
              issue,
              noticesStale: true
            });
          } else {
            setSnapshot((previous) => ({ ...previous, issue }));
          }
        }
      } finally {
        if (request === sequence.current) setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    void refresh();
    const unsubscribe = watchApplicationTable(() => void refresh());
    return () => {
      invalidate();
      unsubscribe();
    };
  }, [refresh, invalidate]);

  const { rows, issue, pending, noticesStale } = snapshot;
  const unavailable = !rows.length && Boolean(issue);
  const status = [
    issue && (unavailable ? '申请清单暂时无法读取。' : '申请清单暂未更新，当前显示本机记录。') + issue,
    pending > 0 && `${pending} 个项目已保存在本机，等待同步。`,
    noticesStale && '部分通知未能更新，截止时间请以院校公告为准。'
  ]
    .filter(Boolean)
    .join(' ');
  useEffect(() => {
    // Pending writes already have an account-scoped online listener.
    if (!issue || pending || loading) return;
    const retry = () => void refresh(true);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [issue, pending, loading, refresh]);

  return { rows, status, loading, unavailable, retry: () => refresh(true) };
}
