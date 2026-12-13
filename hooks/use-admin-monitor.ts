'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getAdminErrorMessage, invokeAdminApi } from '@/lib/admin-api';
import { isStatisticsFresh } from '@/lib/admin-statistics';

type MonitorQuery = {
  resource: 'payment_monitor' | 'download_monitor';
  page: number;
  pageSize: number;
  query: string;
  status?: string;
  windowDays: number;
};

export function useAdminMonitor<T extends { checkedAt: string }>({
  resource,
  page,
  pageSize,
  query,
  status,
  windowDays
}: MonitorQuery) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const result = await invokeAdminApi<T>(
        {
          resource,
          action: 'snapshot',
          page,
          pageSize,
          filters: { query, status, windowDays }
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setData(result);
      setMessage(isStatisticsFresh(result.checkedAt, 60) ? '' : '统计更新延迟，当前显示上次汇总。');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(getAdminErrorMessage(error, '暂时无法更新，请稍后重试。'));
    } finally {
      if (controller === pending.current) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, [resource, page, pageSize, query, status, windowDays]);

  useEffect(() => {
    // Never render the previous filter's rows under a new filter.
    setData(null);
    setMessage('');
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60_000);
    return () => {
      window.clearInterval(timer);
      pending.current?.abort();
      pending.current = null;
    };
  }, [load]);
  return { data, loading, message, load };
}
