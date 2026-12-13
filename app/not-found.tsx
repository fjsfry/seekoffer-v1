import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SiteShell } from '@/components/site-shell';

export default function NotFound() {
  return <SiteShell>
    <section className="mx-auto max-w-xl py-20 text-center text-ink">
      <h1 className="text-2xl font-semibold">没有找到这个页面</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">链接可能已失效，或内容已经下架。</p>
      <div className="mt-7 flex justify-center gap-5 text-sm font-semibold text-brand">
        <Link className="inline-flex items-center gap-2" href="/"><ArrowLeft aria-hidden="true" size={16} />返回首页</Link>
        <Link href="/notices/">查看通知库</Link>
      </div>
    </section>
  </SiteShell>;
}
