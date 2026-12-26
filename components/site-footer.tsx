import Image from 'next/image';
import Link from 'next/link';
import { FooterContact } from './footer-contact';
import { footerAbout, footerColumns } from '@/lib/site-content';

export function SiteFooter() {
  return (
    <footer className="mt-7 overflow-hidden rounded-[22px] border border-slate-200/80 bg-white text-slate-600 shadow-soft sm:mt-10 sm:rounded-[28px] lg:mt-12">
      <div className="grid gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_184px] lg:px-8 min-[1380px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_17rem]">
        <div>
          <div className="text-xl font-semibold tracking-tight text-brand sm:text-2xl">寻鹿 Seekoffer</div>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:leading-7">{footerAbout}</p>
          <div className="mt-3 text-xs leading-6 text-slate-600">
            <FooterContact />
            <p>数据删除 / 账号注销：可通过邮箱联系我们。</p>
            <p>通知与材料会持续整理，正式提交前请再次核对学校页面与报名系统。</p>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_1.2fr_1fr] gap-2 border-y border-slate-100 py-5 sm:gap-5 lg:border-0 lg:py-0">
          {footerColumns.map((column) => (
            <div key={column.title}>
              <div className="text-sm font-semibold text-ink">{column.title}</div>
              <div className="mt-2 grid gap-0.5 text-[13px] text-slate-600 sm:mt-3 sm:text-sm">
                {column.links.map((item) =>
                  'external' in item && item.external ? (
                    <a key={item.label} href={item.href} target="_blank" rel="noreferrer" className="flex min-h-9 items-center hover:text-brand hover:underline">
                      {item.label}
                    </a>
                  ) : (
                    <Link key={item.label} href={item.href} className="flex min-h-9 items-center hover:text-brand hover:underline">
                      {item.label}
                    </Link>
                  )
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 justify-items-center gap-2 sm:gap-4 lg:justify-self-end lg:gap-2 min-[1380px]:gap-4">
          <div className="w-fit">
            <div className="flex h-28 w-28 items-center sm:h-32 sm:w-32 justify-center rounded-2xl border border-slate-200 bg-white p-2 shadow-sm lg:h-[88px] lg:w-[88px] min-[1380px]:h-32 min-[1380px]:w-32">
              <Image
                src="/wechat-qr.jpg"
                alt="寻鹿 Seekoffer 公众号二维码"
                width={116}
                height={116}
                loading="eager"
                className="h-24 w-24 rounded-xl object-cover sm:h-28 sm:w-28 lg:h-[72px] lg:w-[72px] min-[1380px]:h-28 min-[1380px]:w-28"
              />
            </div>
            <div className="mt-3 text-center text-xs leading-5 text-slate-500">
              <span className="lg:hidden min-[1380px]:inline">关注寻鹿公众号</span>
              <span className="hidden lg:inline min-[1380px]:hidden">公众号</span>
              <br className="lg:hidden min-[1380px]:block" />
              <span className="lg:hidden min-[1380px]:inline">获取最新保研资讯</span>
            </div>
          </div>

          <div className="w-fit">
            <div className="flex h-28 w-28 items-center sm:h-32 sm:w-32 justify-center rounded-2xl border border-slate-200 bg-white p-2 shadow-sm lg:h-[88px] lg:w-[88px] min-[1380px]:h-32 min-[1380px]:w-32">
              <div className="relative h-24 w-24 overflow-hidden sm:h-28 sm:w-28 rounded-xl bg-white lg:h-[72px] lg:w-[72px] min-[1380px]:h-28 min-[1380px]:w-28">
                <Image
                  src="/qq-group-qr-source.png"
                  alt="寻鹿2026保研交流群二维码"
                  width={1284}
                  height={2283}
                  className="absolute max-w-none"
                  style={{ width: '139.3%', height: '248.2%', left: '-19.6%', top: '-74.1%' }}
                />
              </div>
            </div>
            <div className="mt-3 text-center text-xs leading-5 text-slate-500">
              <span className="lg:hidden min-[1380px]:inline">加入寻鹿保研交流群</span>
              <span className="hidden lg:inline min-[1380px]:hidden">QQ 交流群</span>
              <br className="lg:hidden min-[1380px]:block" />
              <span className="lg:hidden min-[1380px]:inline">QQ 群：1092490793</span>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-100 px-4 py-4 text-xs text-slate-600 sm:px-6 sm:text-sm lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>© 2026 寻鹿 Seekoffer. 保研通知、申请管理与资源整合平台。</div>
          <div className="flex flex-wrap gap-x-3 gap-y-2 sm:gap-x-4">
            <Link href="/terms" className="hover:text-brand">
              用户协议
            </Link>
            <Link href="/privacy" className="hover:text-brand">
              隐私政策
            </Link>
            <Link href="/disclaimer" className="hover:text-brand">
              免责声明
            </Link>
            <Link href="/about" className="hover:text-brand">
              关于我们
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
