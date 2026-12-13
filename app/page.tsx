'use client';

import { useHomeOverview } from '@/hooks/use-home-overview';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Building2,
  CalendarDays,
  ClipboardList,
  FolderOpen,
  LayoutGrid,
  Users
} from 'lucide-react';
import styles from './home-hero.module.css';
import { DeadlineBadge } from '@/components/status-badge';
import { ExternalSiteMark } from '@/components/external-site-mark';
import { SiteShell } from '@/components/site-shell';
import { getDeadlineDistanceLabel, getDeadlineLevelFromDate } from '@/lib/deadline-display';
import {
  formatNoticeDateOnly,
  getDisplayNoticeDepartment,
  getDisplayProjectType,
  getDisplaySchoolName,
  normalizeNoticeTitle
} from '@/lib/notice-display';
import { buildNoticeDetailHref } from '@/lib/notice-links';
import { collegeDirectory } from '@/lib/college-directory';
import type { NoticeListItem } from '@/lib/notice-record';
import { officialResourceSections } from '@/lib/portal-data';
import { resolveNoticeLogoSource } from '@/lib/school-mark-source';

export default function HomePage() {
  const {
    noticeOverview,
    noticesLoading,
    noticeLoadError,
    offersLoading,
    offerCount,
    latestProjects,
    deadlineProjects,
    hotCollegeStats
  } = useHomeOverview();
  const totalResourceLinks = officialResourceSections.flatMap((section) => section.links).length;
  const heroMetrics = [
    {
      label: '2026 通知',
      value: noticesLoading ? '—' : noticeOverview ? `${noticeOverview.stats.total2026}+` : '暂不可用',
      hint: noticesLoading
        ? '正在加载最新通知'
        : noticeLoadError
          ? '暂时无法读取'
          : noticeOverview?.source === 'bundled'
            ? '本地历史快照'
            : noticeOverview?.stale || noticeOverview?.metadataStale
              ? '上次同步结果'
              : '持续更新中',
      icon: BellRing,
      href: '/notices'
    },
    {
      label: '院校入口',
      value: `${collegeDirectory.length}`,
      hint: '覆盖高校院所',
      icon: Building2,
      href: '/colleges'
    },
    {
      label: '资源工具',
      value: `${totalResourceLinks}`,
      hint: '高效助力申请',
      icon: FolderOpen,
      href: '/resources'
    },
    {
      label: 'Offer 动态',
      value: offersLoading ? '—' : (offerCount?.toString() ?? '暂不可用'),
      hint: offersLoading ? '正在同步公开动态' : offerCount === null ? '暂时无法读取' : '已公开动态',
      icon: CalendarDays,
      href: '/offers'
    }
  ];

  return (
    <SiteShell>
      <section data-home-hero className={styles.hero} aria-labelledby="home-title">
        <Image
          src="/illustrations/campus-lake.webp"
          width={2172}
          height={724}
          priority
          alt=""
          className={styles.landscape}
        />
        <h1 id="home-title">
          <span>把保研信息</span>
          <span>整理成清晰路径</span>
        </h1>
        <div className={styles.actions}>
          <Link href="/notices">
            进入通知库 <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/me">
            <LayoutGrid size={17} aria-hidden="true" /> 打开申请工作台
          </Link>
        </div>
      </section>

      <section aria-label="平台概览" className={styles.metrics}>
        {heroMetrics.map((item) => {
          const Icon = item.icon;

          return (
            <Link
              key={item.label}
              href={item.href}
              aria-label={`查看${item.label}`}
              className="product-card group min-w-0 rounded-lg bg-white/90 p-4 md:p-6 backdrop-blur transition hover:-translate-y-0.5 hover:shadow-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/15"
            >
              <div className={styles.metricContent}>
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-brand/8 text-brand shadow-[inset_0_0_0_1px_rgba(23,73,77,0.04)] transition group-hover:bg-brand group-hover:text-white">
                  <Icon className="h-7 w-7" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-600">{item.label}</div>
                  <div className={styles.metricValue}>{item.value}</div>
                  <div className="mt-1 text-sm leading-6 text-slate-500">{item.hint}</div>
                </div>
              </div>
            </Link>
          );
        })}
      </section>

      <div className={styles.updates}>
        <LatestNoticeList projects={latestProjects} loading={noticesLoading} error={noticeLoadError} />
        <DeadlineReminderList projects={deadlineProjects} loading={noticesLoading} error={noticeLoadError} />
      </div>

      <section className="product-card rounded-lg p-5 md:p-7">
        <div className={styles.heading}>
          <h2>热门院校</h2>
          <Link href="/colleges">
            查看院校库 <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className={styles.schools}>
          {hotCollegeStats.map((item) => {
            const school = collegeDirectory.find((college) => college.name === item.schoolName);
            const status = item.active ? '&status=报名中' : '';
            return (
              <Link key={item.schoolName} href={`/notices?school=${encodeURIComponent(item.schoolName)}${status}`}>
                <ExternalSiteMark
                  source={school?.website || item.schoolName}
                  label={item.schoolName}
                  rounded="full"
                />
                <div className="min-w-0">
                  <h3>{item.schoolName}</h3>
                  <div className={styles.schoolInfo}>
                    <span>{item.total} 条通知</span>
                    <span>{item.active} 项报名中</span>
                  </div>
                </div>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            );
          })}
        </div>
        {!hotCollegeStats.length && (
          <NoticeStatus loading={noticesLoading} error={noticeLoadError} empty="暂无院校统计" />
        )}
      </section>

      <section className="product-card rounded-lg p-5 md:p-7">
        <div className={styles.heading}>
          <h2>我的申请工作台</h2>
          <Link href="/guide">
            使用指南 <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className={styles.workspace}>
          {[
            { title: '申请清单', detail: '整理材料，更新申请进度', icon: ClipboardList, view: 'applications' },
            { title: '我的日程', detail: '安排面试，查看截止提醒', icon: CalendarDays, view: 'schedule' },
            { title: '导师联系', detail: '保存联系方式和沟通记录', icon: Users, view: 'contacts' }
          ].map(({ title, detail, icon: Icon, view }) => (
            <Link key={view} href={`/me?view=${view}`}>
              <Icon size={24} aria-hidden="true" />
              <div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </div>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}

type NoticePanelProps = { projects: NoticeListItem[]; loading: boolean; error: boolean };

function NoticeStatus({ loading, error, empty }: { loading: boolean; error: boolean; empty: string }) {
  return (
    <div className={styles.empty} role="status">
      {loading ? '正在加载…' : error ? '暂时无法获取数据，请稍后刷新。' : empty}
    </div>
  );
}

function LatestNoticeList({ projects, loading, error }: NoticePanelProps) {
  return (
    <section className="product-card min-w-0 rounded-lg p-5 md:p-7">
      <div className={styles.heading}>
        <h2>最新通知</h2>
        <Link href="/notices?sort=publish">
          全部通知 <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {!projects.length && <NoticeStatus loading={loading} error={error} empty="暂无最新通知" />}
      <div className={styles.list}>
        {projects.map((project) => (
          <Link key={project.id} href={buildNoticeDetailHref(project.id)}>
            <ExternalSiteMark
              source={resolveNoticeLogoSource(project)}
              label={getDisplaySchoolName(project.schoolName)}
              size="sm"
              rounded="full"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3>{getDisplaySchoolName(project.schoolName)}</h3>
                <span className={styles.kind}>{getDisplayProjectType(project.projectType)}</span>
              </div>
              <p title={project.projectName}>{normalizeNoticeTitle(project.projectName, 86)}</p>
            </div>
            <div className={styles.date}>
              <DeadlineBadge level={getDeadlineLevelFromDate(project.deadlineDate)} />
              <span>{formatNoticeDateOnly(project.publishDate)} 发布</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function DeadlineReminderList({ projects, loading, error }: NoticePanelProps) {
  return (
    <section className="product-card min-w-0 rounded-lg p-5 md:p-7">
      <div className={styles.heading}>
        <h2>近期截止</h2>
        <Link href="/deadlines">
          全部提醒 <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {!projects.length && <NoticeStatus loading={loading} error={error} empty="近 7 天暂无截止项目" />}
      <div className={styles.list}>
        {projects.map((project) => (
          <Link key={project.id} href={buildNoticeDetailHref(project.id)}>
            <ExternalSiteMark
              source={resolveNoticeLogoSource(project)}
              label={getDisplaySchoolName(project.schoolName)}
              size="sm"
              rounded="full"
            />
            <div className="min-w-0">
              <h3>{getDisplaySchoolName(project.schoolName)}</h3>
              <p>{getDisplayNoticeDepartment(project)}</p>
            </div>
            <div className={styles.date}>
              <strong>{getDeadlineDistanceLabel(project.deadlineDate)}</strong>
              <span>{formatNoticeDateOnly(project.deadlineDate)}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
