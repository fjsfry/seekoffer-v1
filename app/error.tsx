'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { RefreshCw } from 'lucide-react';

const DesktopRouteError = process.env.NEXT_PUBLIC_SEEKOFFER_SURFACE === 'desktop'
  ? dynamic(() => import('@/components/desktop-route-error')) : null;

export default function AppError({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  if (DesktopRouteError) return <DesktopRouteError error={error} reset={reset} />;
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 px-6 text-ink">
      <h1 className="text-2xl font-semibold">页面暂时无法打开</h1>
      <p role="alert" className="text-sm leading-6 text-slate-600">
        请重试，或返回首页后重新打开。若刚完成付款，请先查看购买记录，避免重复支付。
      </p>
      <div className="flex flex-wrap items-center gap-5 text-sm font-semibold">
        <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-3 text-white" onClick={reset}>
          <RefreshCw aria-hidden="true" className="h-4 w-4" />重试
        </button>
        <Link className="text-brand" href="/">返回首页</Link>
        <Link className="text-brand" href="/resources/purchases/">购买记录</Link>
      </div>
    </main>
  );
}
