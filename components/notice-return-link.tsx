'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { homeNoticeReturnHref, noticeListReturnHref } from '@/lib/notice-links';

type LinkProps = { children: ReactNode; className: string; homeLabel?: ReactNode };

function ContextLink({ homeLabel, children, className }: LinkProps) {
  const from = useSearchParams().get('returnTo');
  const home = homeNoticeReturnHref(from);
  return (
    <Link className={className} href={home || noticeListReturnHref(from)}>
      {home ? homeLabel ?? '返回首页' : children}
    </Link>
  );
}

// Only the backlink depends on the URL. Keep the article in the static export.
export function NoticeReturnLink(props: LinkProps) {
  return (
    <Suspense fallback={<Link className={props.className} href="/notices">{props.children}</Link>}>
      <ContextLink {...props} />
    </Suspense>
  );
}
