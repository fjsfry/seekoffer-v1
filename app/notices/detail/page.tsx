'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { LoaderCircle } from 'lucide-react';
import { NoticeDetailPageContent } from '@/components/notice-detail-page';
import { PageSectionTitle } from '@/components/page-section-title';
import { SiteShell } from '@/components/site-shell';

function NoticeDetailContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';
  const back = searchParams.get('returnTo') || '';
  const returnHref = /^\/notices\/?(?:\?[^\r\n]*)?$/.test(back) ? back : '/notices';
  return <NoticeDetailPageContent key={id} id={id} returnHref={returnHref} />;
}

function DetailShell({
  title,
  subtitle,
  children
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <SiteShell>
      <div className="desktop-notice-detail-state-page">
        <PageSectionTitle eyebrow="通知详情" title={title} subtitle={subtitle} level="h1" />
        {children}
      </div>
    </SiteShell>
  );
}

export default function NoticeDetailQueryPage() {
  return (
    <Suspense
      fallback={
        <DetailShell title="正在打开通知详情" subtitle="正在准备详情页，请稍等。">
          <section className="desktop-notice-detail-state desktop-notice-detail-state--loading hidden surface-card rounded-[34px] p-8">
            <div className="desktop-notice-detail-state-content flex flex-col items-center justify-center gap-5 text-center">
              <LoaderCircle className="desktop-notice-detail-state-icon h-8 w-8 animate-spin text-brand" />
            </div>
          </section>
        </DetailShell>
      }
    >
      <NoticeDetailContent />
    </Suspense>
  );
}
