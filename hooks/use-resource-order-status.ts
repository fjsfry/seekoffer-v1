'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readResourceOrder, ResourceCommerceError, type ResourceOrder } from '@/lib/resource-commerce-client';

type OrderStatusOptions = {
  orderNo?: string;
  accessToken?: string;
  active: boolean;
  status?: string;
  onRead: (order: ResourceOrder) => void;
  onError: (reason: unknown) => void;
  onSettled?: () => void;
};

// Only the status GET is eligible for background refresh. A manual refresh
// shares the same in-flight guard and never initiates a payment or reconciliation.
export function useResourceOrderStatus(options: OrderStatusOptions) {
  const { orderNo, accessToken, active, status } = options;
  const callbacks = useRef(options);
  useEffect(() => {
    callbacks.current = options;
  }, [options]);
  const request = useRef<AbortController | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [paused, setPaused] = useState(false);
  const refresh = useCallback(async () => {
    if (!active || !orderNo || !accessToken || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(true);
    try {
      const result = await readResourceOrder(orderNo, accessToken, controller.signal);
      if (controller.signal.aborted) return;
      if (result?.orderNo !== orderNo) throw new ResourceCommerceError(502, 'INVALID_ORDER_RECEIPT');
      setPaused(false);
      callbacks.current.onRead(result);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof ResourceCommerceError && reason.status >= 400 && reason.status < 500) setPaused(true);
      callbacks.current.onError(reason);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRefreshing(false);
        callbacks.current.onSettled?.();
      }
    }
  }, [active, orderNo, accessToken]);

  useEffect(() => {
    setRefreshing(false);
    setPaused(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [active, orderNo, accessToken]);

  const pending = status === 'pending' || status === 'paid';
  useEffect(() => {
    if (!active || !orderNo || !accessToken || !pending || paused) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false,
      remaining = 12;
    function schedule() {
      clearTimeout(timer);
      if (stopped || document.hidden || !remaining) return;
      timer = setTimeout(
        async () => {
          if (stopped || document.hidden) return;
          remaining--;
          await refresh();
          schedule();
        },
        Math.min(30_000, (13 - remaining) * 5000)
      );
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [active, pending, paused, refresh, orderNo, accessToken]);
  return { refresh, refreshing };
}
