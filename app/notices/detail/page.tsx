'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { NoticeDetailPageContent } from '@/components/notice-detail-page';

function QueryDetail() {
  const search = useSearchParams();
  const back = search.get('returnTo') || '';
  const returnHref = /^\/notices\/?(?:\?[^\r\n]*)?$/.test(back) ? back : '/notices';
  const id = search.get('id') || '';
  return <NoticeDetailPageContent key={id} id={id} returnHref={returnHref} />;
}

export default function NoticeDetailQueryPage() {
  return <Suspense fallback={<p role="status">正在打开通知详情…</p>}><QueryDetail /></Suspense>;
}
