'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import { NoticeDetailView } from '@/components/notice-detail-view';
import { PageSectionTitle } from '@/components/page-section-title';
import { SiteShell } from '@/components/site-shell';
import { fetchPublicNoticeById } from '@/lib/public-notice-api';
import { sanitizeNoticeForPublicView } from '@/lib/notice-public-copy';
import type { PublicNoticeProject } from '@/lib/application-model';

export function NoticeDetailPageContent({
  id,
  returnHref = '/notices',
  initialProject = null
}: {
  id: string;
  returnHref?: string;
  initialProject?: PublicNoticeProject | null;
}) {
  const [remoteState, setRemoteState] = useState<{
    id: string;
    project: PublicNoticeProject | null;
    message: string;
    state: 'empty' | 'error';
  }>({
    id: '',
    project: null,
    message: '',
    state: 'empty'
  });

  const remoteReady = remoteState.id === id;
  const project = remoteReady ? remoteState.project : initialProject;
  const loading = Boolean(id && !initialProject && !remoteReady);
  const message = remoteReady ? remoteState.message : '';

  useEffect(() => {
    if (!id) {
      return;
    }

    const controller = new AbortController();

    fetchPublicNoticeById(id, controller.signal)
      .then((matchedProject) => {
        if (controller.signal.aborted) {
          return;
        }

        setRemoteState({
          id,
          project: matchedProject ? sanitizeNoticeForPublicView(matchedProject) : null,
          message: matchedProject ? '' : '当前通知库没有找到这条记录，可能已合并、更新或下线。',
          state: 'empty'
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRemoteState({
            id,
            project: null,
            message: '通知详情加载失败，请返回通知库重新打开，或加入 QQ 群反馈。',
            state: 'error'
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [id]);

  if (!id) {
    return (
      <DetailShell title="没有找到通知编号" subtitle="当前链接缺少通知编号，请返回通知库重新选择一条通知。">
        <EmptyDetailState href={returnHref} label="返回通知库" />
      </DetailShell>
    );
  }

  if (loading) {
    return (
      <DetailShell title="正在加载通知详情" subtitle="正在读取最新整理结果，请稍等。">
        <section className="desktop-notice-detail-state desktop-notice-detail-state--loading surface-card rounded-[34px] p-8">
          <div className="desktop-notice-detail-state-content flex flex-col items-center justify-center gap-5 text-center">
            <LoaderCircle className="desktop-notice-detail-state-icon h-8 w-8 animate-spin text-brand" />
            <p className="max-w-xl text-sm leading-7 text-slate-600">
              如果这条通知刚刚更新，详情页可能需要几秒钟同步。
            </p>
          </div>
        </section>
      </DetailShell>
    );
  }

  if (!project) {
    return (
      <DetailShell title="通知详情暂不可用" subtitle={message || '这条通知暂时无法打开。'}>
        <EmptyDetailState href={returnHref} label="返回通知库" state={remoteState.state} />
      </DetailShell>
    );
  }

  return (
    <SiteShell>
      <NoticeDetailView project={project} returnHref={returnHref} />
    </SiteShell>
  );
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

function EmptyDetailState({
  href,
  label,
  state = 'empty'
}: {
  href: string;
  label: string;
  state?: 'empty' | 'error';
}) {
  const stateClassName =
    state === 'error' ? 'desktop-notice-detail-state--error' : 'desktop-notice-detail-state--empty';

  return (
    <section className={`desktop-notice-detail-state ${stateClassName} surface-card rounded-[34px] p-8`}>
      <div className="desktop-notice-detail-state-content flex flex-col items-center justify-center gap-5 text-center">
        <p className="max-w-xl text-sm leading-7 text-slate-600">你可以返回通知库查看其他项目。</p>
        <Link
          href={href}
          className="desktop-notice-detail-state-action inline-flex items-center gap-2 rounded-2xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-float transition hover:-translate-y-0.5 hover:bg-brand-deep"
        >
          {label}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
