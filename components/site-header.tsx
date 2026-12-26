'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Building2, Heart, House, Menu, MonitorDown, Newspaper, Trophy, X } from 'lucide-react';
import { SeekofferLogo } from './seekoffer-logo';
import { UserSessionEntry } from './user-session-entry';

import pages from '@/lib/site-pages.json';
import styles from './site-navigation.module.css';

const icons: Record<string, typeof House> = {
  '/': House, '/notices': Newspaper, '/competitions': Trophy, '/colleges': Building2,
  '/resources': BookOpen, '/offers': Heart
};
const navItems = pages.navigation.map(item => ({ ...item, icon: icons[item.href] ?? BookOpen }));

export function SiteHeader() {
  const pathname = usePathname().replace(/\/$/, '') || '/';
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const header = headerRef.current;
    const shell = header?.parentElement;
    if (!header || !shell) return;

    const syncHeaderHeight = () => {
      shell.style.setProperty('--site-header-height', `${header.getBoundingClientRect().height}px`);
    };

    syncHeaderHeight();
    const observer = new ResizeObserver(syncHeaderHeight);
    observer.observe(header);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--site-header-height');
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      menuButtonRef.current?.focus();
    }

    function closeOutside(event: PointerEvent | FocusEvent) {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setMobileOpen(false);
    }
    const desktop = window.matchMedia('(min-width: 1024px)');
    function onResize() {
      if (desktop.matches) setMobileOpen(false);
    }
    document.addEventListener('keydown', handleEscape);
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    desktop.addEventListener('change', onResize);
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      desktop.removeEventListener('change', onResize);
    };
  }, [mobileOpen]);

  return (
    <header ref={headerRef} data-site-header className={styles.header}>
      <div className="mx-auto max-w-[1500px]">
        <div className={styles.row}>
          <SeekofferLogo />
          <nav aria-label="主导航" className={styles.navigation}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === '/'
                  ? pathname === '/'
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={styles.link}
                >
                  <Icon size={17} aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className={styles.account}>
            <Link
              href="/download"
              aria-label="下载寻鹿桌面端"
              aria-current={pathname === '/download' ? 'page' : undefined}
              className={styles.download}
            >
              <MonitorDown size={18} aria-hidden="true" />
              <span>下载桌面端</span>
            </Link>
            <UserSessionEntry />
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMobileOpen((current) => !current)}
            className={styles.toggle}
            aria-label={mobileOpen ? '关闭导航菜单' : '打开导航菜单'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-site-navigation"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen ? (
          <div id="mobile-site-navigation" className={styles.mobile}>
            <nav className="grid grid-cols-2 gap-2" aria-label="移动端主导航">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-11 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ${active ? 'bg-brand/10 text-brand' : 'bg-slate-50 text-slate-600'}`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <Link
              href="/download"
              onClick={() => setMobileOpen(false)}
              aria-current={pathname === '/download' ? 'page' : undefined}
              className={`mt-3 flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2.5 ${
                pathname === '/download'
                  ? 'border-brand/20 bg-brand/10 text-brand'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand/[0.08] text-brand">
                <MonitorDown className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">下载寻鹿桌面端</span>
                <span className="mt-0.5 block text-xs text-slate-500">Windows 10 / 11 · 64 位</span>
              </span>
            </Link>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <UserSessionEntry />
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
}
