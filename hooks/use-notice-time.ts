'use client';

import { useEffect, useState } from 'react';

// Run one clock per page. Refresh immediately when a background tab becomes visible.
export function useNoticeTime() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    function tick() {
      if (!document.hidden) setNow(Date.now());
    }
    tick();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}
