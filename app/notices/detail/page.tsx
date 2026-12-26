'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { NoticeDetailPageContent } from '@/components/notice-detail-page';

function QueryDetail() {
  const search = useSearchParams();
  const id = search.get('id') || '';
  return <NoticeDetailPageContent key={id} id={id} />;
}

export default function NoticeDetailQueryPage() {
  return <Suspense fallback={<p role="status">正在打开通知详情…</p>}><QueryDetail /></Suspense>;
}
