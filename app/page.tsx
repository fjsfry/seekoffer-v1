'use client';

import { useState } from 'react';
import { useHomeOverview } from '@/hooks/use-home-overview';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  Building2,
  ChartNoAxesColumn,
  LayoutGrid,
  Calculator,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  FilePenLine,
  FolderOpen,
  MessageSquareText
} from 'lucide-react';
import styles from './home-preview.module.css';
import { ApplicationGuide, HomeFeatures, HomeLibraries, NoticeSections } from './home-sections';
import { noticeTiming } from '@/lib/notice-presentation';
import { useNoticeTime } from '@/hooks/use-notice-time';
import { ExternalSiteMark } from '@/components/external-site-mark';
import { SiteShell } from '@/components/site-shell';
import { formatNoticeDateOnly } from '@/lib/notice-display';
import { collegeDirectory } from '@/lib/college-directory';
import { officialResourceSections } from '@/lib/portal-data';
import { resolveNoticeLogoSource } from '@/lib/school-mark-source';
import { noticeStageFilters, type CollegeNoticeStats } from '@/lib/notice-analytics';

const shortcuts = noticeStageFilters.filter(stage => stage !== '全部');

const resources = [
  { title: '保研时间线', detail: '各阶段的报名与准备时间', href: '/knowledge#timeline', icon: CalendarDays },
  { title: 'GPA 换算', detail: '按不同计分规则换算成绩', href: '/gpa', icon: Calculator },
  { title: '申请材料指南', detail: '简历、个人陈述与推荐信', href: '/knowledge#materials', icon: ClipboardList },
  { title: '寻鹿填表助手', detail: '填写院校网申表格', href: '/resources/xunlu-autofill', icon: FilePenLine },
  { title: '面试准备', detail: '常见问题与回答思路', href: '/knowledge#interview', icon: MessageSquareText }
];

export default function HomePage() {
  const {
    noticeOverview,
    noticesLoading,
    retryNotices,
    noticeLoadError,
    offersLoading,
    offerCount,
    latestProjects,
    deadlineProjects,
    hotCollegeStats
  } = useHomeOverview();
  const now = useNoticeTime();
  const dueSoon = deadlineProjects.filter(project => {
    const { tone } = noticeTiming(project, now);
    return tone === 'urgent' || tone === 'soon';
  });
  const staleMessage = noticeOverview?.source === 'bundled'
    ? '连接暂不可用，显示本地历史通知'
    : noticeOverview && (noticeLoadError || noticeOverview.stale || noticeOverview.metadataStale)
      ? '当前显示上次同步的通知'
      : '';
  const latestDate = formatNoticeDateOnly(noticeOverview?.sideData.latestPublishDate, '');
  const totalResourceLinks = officialResourceSections.flatMap((item) => item.links).length;

  const heroMetrics = [
    {
      label: '2026 通知',
      value: noticeOverview ? `${noticeOverview.stats.total2026}+` : noticesLoading ? '—' : '暂不可用',
      hint: noticesLoading && !noticeOverview
        ? '正在加载通知'
        : noticeLoadError
          ? '暂时无法读取'
          : noticeOverview?.source === 'bundled'
            ? '本地历史快照'
            : staleMessage
              ? '上次同步结果'
              : noticeOverview?.stats.todayUpdates
                ? `今日新增 ${noticeOverview.stats.todayUpdates} 条`
                : latestDate ? `最新发布 ${shortDate(latestDate)}` : '查看院校通知',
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
      hint: '材料、模板与指南',
      icon: FolderOpen,
      href: '/resources'
    },
    {
      label: 'Offer 动态',
      value: offersLoading ? '—' : offerCount === null ? '暂不可用' : offerCount ? `${offerCount}` : '开放中',
      hint: offersLoading ? '正在同步公开动态' : offerCount === null ? '暂时无法读取' : '查看公开分享',
      icon: CalendarDays,
      href: '/offers'
    }
  ];

  return (
    <SiteShell compact>
      <div className={styles.home}>
        <div className={styles.intro}>
          <section data-home-hero aria-labelledby="home-title" className={styles.hero}>
            <svg className={styles.flight} viewBox="0 0 420 126" fill="none" aria-hidden="true" focusable="false">
              <path d="M8 99C79 109 172 93 181 52C188 19 129 27 149 69C172 117 291 104 363 39"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="5 8" />
              <g stroke="#337970" strokeWidth="1.6" strokeLinejoin="round">
                <path d="M344 26L408 6L384 58L370 40L361 50L362 35Z" fill="#fff" />
                <path d="M362 35L408 6L370 40L361 50Z" fill="#83c6b4" />
                <path d="M370 40L408 6L384 58Z" fill="#c4e8dd" />
              </g>
            </svg>
            <div className={styles.copy}>
              <h1 id="home-title">保研申请，<span>每一步都<em>有数</em></span></h1>
              <div className={styles.actions}>
                <Link href="/notices">进入通知库 <ArrowRight size={18} aria-hidden="true" /></Link>
                <Link href="/me">申请工作台</Link>
              </div>
              <nav className={styles.shortcuts} aria-label="按申请阶段和截止时间查通知">
                {shortcuts.map(stage => (
                  <Link key={stage} href={{ pathname: '/notices', query: { type: stage } }}>
                    {stage === '推免' ? '正式推免' : stage}
                  </Link>
                ))}
                <Link href="/deadlines"><CalendarDays size={16} aria-hidden="true" />近 7 天截止</Link>
              </nav>
            </div>
          </section>

          <section aria-label="数据概览" className={`${styles.metrics} grid gap-5 sm:grid-cols-2 lg:grid-cols-4`}>
            {heroMetrics.map((item) => {
              const Icon = item.icon;

              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-label={`查看${item.label}，${item.value}，${item.hint}`}
                  className="product-card group rounded-[24px] bg-white/90 p-6 backdrop-blur transition hover:-translate-y-0.5 hover:shadow-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/15"
                >
                  <div className={styles.metricContent}>
                    <span className={`${styles.metricIcon} inline-flex items-center justify-center rounded-2xl bg-brand/8 text-brand shadow-[inset_0_0_0_1px_rgba(23,73,77,0.04)] transition group-hover:bg-brand group-hover:text-white`}>
                      <Icon className="h-7 w-7" />
                    </span>
                    <div className="min-w-0">
                      <div className={`${styles.metricLabel} font-semibold text-slate-600`}>{item.label}</div>
                      <div className={`${styles.metricValue} font-semibold tracking-tight text-brand`}>{item.value}</div>
                      <div className={`${styles.metricHint} text-slate-500`}>{item.hint}</div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </section>
        </div>

        <PopularColleges schools={hotCollegeStats} loading={noticesLoading} error={noticeLoadError} onRetry={retryNotices} />
        <HomeFeatures />
        <ApplicationGuide>
          <section className={`${styles.panel} ${styles.toolPanel}`}>
            <div className={styles.panelHead}>
              <h2>申请工具与指南</h2>
              <Link href="/resources">资源库 <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <ul className={styles.tools}>
              {resources.map(({ title, detail, href, icon: Icon }) => (
                <li key={href}>
                  <Link href={href}>
                    <span className={styles.toolIcon}><Icon size={20} aria-hidden="true" /></span>
                    <span><strong>{title}</strong><small>{detail}</small></span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </ApplicationGuide>

        <NoticeSections
          latest={latestProjects}
          upcoming={dueSoon}
          now={now}
          loading={noticesLoading}
          error={noticeLoadError}
          staleMessage={staleMessage}
          onRetry={retryNotices}
        />
        <HomeLibraries />
      </div>
    </SiteShell>
  );
}

function shortDate(value: string) {
  return value.replace(/^\d{4}-(\d{2})-(\d{2})/, '$1/$2').replace(/(\d{2}:\d{2}):\d{2}$/, '$1');
}

const stageColumns = [
  { key: 'summer', label: '夏令营' },
  { key: 'pre', label: '预推免' },
  { key: 'push', label: '正式推免' }
] as const;

function PopularColleges({ schools, loading, error, onRetry }: {
  schools: CollegeNoticeStats[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const [showStages, setShowStages] = useState(false);

  return (
    <section className={`${styles.panel} ${styles.colleges}`} aria-label="热门院校">
      <div className={styles.panelHead}>
        <h2>热门院校</h2>
        {schools.length > 0 && (
          <div role="group" aria-label="选择院校视图" className={styles.schoolToggle}>
            <button type="button" aria-pressed={!showStages} aria-controls="home-school-stats" onClick={() => setShowStages(false)}>
              <LayoutGrid size={15} aria-hidden="true" />院校概览
            </button>
            <button type="button" aria-pressed={showStages} aria-controls="home-school-stats" onClick={() => setShowStages(true)}>
              <ChartNoAxesColumn size={16} aria-hidden="true" />分阶段统计
            </button>
          </div>
        )}
        <Link href="/colleges">查看院校库 <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <div id="home-school-stats">
        {schools.length === 0 ? (
          <p role="status" className={styles.placeholder}>
            {loading ? '正在加载院校…' : error ? '暂时无法读取院校数据' : '暂无院校通知'}
            {error && !loading && <button type="button" onClick={onRetry}>重新加载</button>}
          </p>
        ) : showStages ? (
          <table className={styles.schools} aria-label="热门院校分阶段统计">
            <thead>
              <tr>
                <th scope="col">院校</th>
                <th scope="col">通知量</th>
                {stageColumns.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}
                <th scope="col">报名中</th>
              </tr>
            </thead>
            <tbody>
              {schools.map(item => (
                <tr key={item.schoolName}>
                  <th scope="row">
                    <Link href={collegeHref(item.schoolName)}><SchoolMark name={item.schoolName} />{item.schoolName}</Link>
                  </th>
                  <td><SchoolCount item={item} label="通知量" field="total" /></td>
                  {stageColumns.map(({ key, label }) => (
                    <td key={key}><SchoolCount item={item} label={label} field={key} /></td>
                  ))}
                  <td className={styles.active}><SchoolCount item={item} label="报名中" field="active" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className={styles.schoolGrid} aria-label="热门院校通知统计">
            {schools.map(item => {
              const date = formatNoticeDateOnly(item.latestPublishDate, '');
              return (
                <li key={item.schoolName}>
                  <Link href={collegeHref(item.schoolName)} className={styles.collegeName} aria-label={`查看${item.schoolName}全部通知`}>
                    <SchoolMark name={item.schoolName} />
                    <strong>{item.schoolName}</strong>
                    {date && <time dateTime={date}>{shortDate(date)} 发布</time>}
                    <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                  <div className={styles.collegeStats}>
                    <SchoolCount item={item} label="通知" field="total" />
                    <SchoolCount item={item} label="报名中" field="active" />
                    <SchoolCount item={item} label="夏令营" field="summer" />
                    <SchoolCount item={item} label="预推免" field="pre" />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

type CountField = 'total' | 'active' | (typeof stageColumns)[number]['key'];

function collegeHref(school: string, field: CountField = 'total') {
  const filters = {
    total: {}, active: { status: '报名中' }, summer: { type: '夏令营' },
    pre: { type: '预推免' }, push: { type: '推免' }
  };
  // The school's counts cover the whole public catalog, including earlier years.
  return { pathname: '/notices', query: { school, schoolMatch: 'exact', year: '全部', ...filters[field] } };
}

function SchoolCount({ item, field, label }: { item: CollegeNoticeStats; field: CountField; label: string }) {
  const value = item[field];
  const content = <><span className={styles.stageLabel}>{label}</span><b>{value}</b></>;
  return value > 0 ? (
    <Link
      href={collegeHref(item.schoolName, field)}
      className={styles.count}
      prefetch={false}
      aria-label={`${item.schoolName}，${label} ${value} 条`}
    >
      {content}
    </Link>
  ) : <span className={styles.count}>{content}</span>;
}

function SchoolMark({ name }: { name: string }) {
  return (
    <div className={styles.mark} aria-hidden="true">
      <ExternalSiteMark
        source={resolveNoticeLogoSource({ schoolName: name, sourceLink: '', applyLink: '' })}
        label={name}
        size="sm"
        rounded="full"
      />
    </div>
  );
}
