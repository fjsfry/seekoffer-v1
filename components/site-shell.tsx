import { FeedbackEntry } from './feedback-entry';
import { SiteAnnouncement } from './site-announcement';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import { CampusBackground } from './campus-background';

export function SiteShell({ children, footer, compact = false }: {
  children: React.ReactNode;
  footer?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="relative isolate min-h-screen overflow-x-clip">
      <CampusBackground />
      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[100] -translate-y-20 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-lg transition focus:translate-y-0"
      >
        跳到主要内容
      </a>
      <div className="site-shell mx-auto flex min-h-screen w-full max-w-[1500px] flex-col px-4 pb-5 sm:px-6 lg:px-10">
        <SiteHeader />
        <SiteAnnouncement />
        <main id="main-content" tabIndex={-1} className={compact ? "min-w-0 flex-1 pt-4 outline-none lg:pt-6" : "flex-1 space-y-8 pt-5 outline-none lg:space-y-10 lg:pt-10"}>{children}</main>
        <FeedbackEntry />
        {footer ?? <SiteFooter />}
      </div>
    </div>
  );
}
