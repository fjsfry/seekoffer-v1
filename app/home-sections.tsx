import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight, BellRing, BookOpen, Building2, CalendarDays, CalendarCheck,
  ChevronRight, CircleAlert, ClipboardList, FolderOpen, LoaderCircle, MonitorDown, PanelsTopLeft, Target, Trophy, Users
} from 'lucide-react';
import { ExternalSiteMark } from '@/components/external-site-mark';
import { PUBLISHED_DESKTOP_RELEASE } from '@/lib/desktop-public-release';
import {
  formatNoticeDateOnly, getDisplayNoticeDepartment, getDisplayProjectType,
  getDisplaySchoolName, normalizeNoticeTitle
} from '@/lib/notice-display';
import { buildNoticeDetailHref, homeNoticeSections } from '@/lib/notice-links';
import { noticeTiming } from '@/lib/notice-presentation';
import type { NoticeListItem } from '@/lib/notice-record';
import { resolveNoticeLogoSource } from '@/lib/school-mark-source';
import shared from './home-preview.module.css';
import styles from './home-sections.module.css';

const features = [
  { title: '不错过通知', detail: '查找目标院校发布的招生通知', icon: BellRing, href: '/notices' },
  { title: '材料管理', detail: '逐项核对简历、成绩单和推荐信', icon: FolderOpen, href: '/knowledge#materials' },
  { title: '申请决策', detail: '按城市和院校层次筛选目标', icon: Target, href: '/colleges' },
  { title: '截止提醒', detail: '查看未来七天截止的项目', icon: CalendarDays, href: '/deadlines' },
  { title: '背景提升', detail: '查找适合自己专业的竞赛', icon: Trophy, href: '/competitions' },
  { title: '工作台跟进', detail: '管理申请进度、日程和导师联系', icon: PanelsTopLeft, href: '/me' }
];

const steps = [
  { title: '筛选通知', detail: '按院校、专业和申请阶段筛选，核对报名条件与截止时间。', href: '/notices' },
  { title: '加入申请清单', detail: '把目标项目加入工作台，也可以手动添加尚未收录的项目。', href: '/me?view=applications' },
  { title: '跟进材料和日程', detail: '勾选已准备的材料，安排面试时间，提交后更新申请状态。', href: '/me?view=schedule' }
];

const workspaceLinks = [
  { title: '申请清单', detail: '更新申请进度，检查待补材料', icon: ClipboardList, view: 'applications' },
  { title: '我的日程', detail: '记录报名、笔试和面试时间', icon: CalendarDays, view: 'schedule' },
  { title: '导师联系', detail: '整理导师信息与沟通记录', icon: Users, view: 'contacts' }
];

const libraries = [
  { title: '院校库', detail: '按城市、层次和标签对比院校，直达官网核对招生信息。', icon: Building2, href: '/colleges' },
  { title: '资源库', detail: '查找简历和个人陈述模板、面试题与保研申请资料包。', icon: BookOpen, href: '/resources' }
];

export function HomeFeatures() {
  return (
    <section className={styles.section} aria-labelledby="home-features">
      <h2 id="home-features"><Link href="/about" title="关于寻鹿">为什么选择寻鹿</Link></h2>
      <ul className={`${shared.panel} ${styles.features}`}>
        {features.map(({ title, detail, icon: Icon, href }) => (
          <li key={title}>
            <Link href={href}>
              <Icon size={25} strokeWidth={1.7} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{detail}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ApplicationGuide({ children }: { children: ReactNode }) {
  return (
    <section className={styles.section} aria-labelledby="home-guide">
      <h2 id="home-guide">三步开始，轻松管理保研申请</h2>
      <ol className={`${shared.panel} ${styles.steps}`}>
        {steps.map(({ title, detail, href }, index) => (
          <li key={title}>
            <Link href={href}>
              <span aria-hidden="true">{index + 1}</span>
              <div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </div>
              {index < steps.length - 1 && <ArrowRight size={18} aria-hidden="true" />}
            </Link>
          </li>
        ))}
      </ol>
      <div className={styles.guide}>
        <div className={`${shared.panel} ${styles.product}`}>
          <div className={styles.instructions}>
            <h3>把待办、材料和日程放在一起</h3>
            <p>切换目标院校，查看申请状态、待补材料和下一次面试时间。</p>
            <div className={styles.guideActions}>
              <Link href="/me">进入工作台 <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link href="/guide">使用指南 <ChevronRight size={16} aria-hidden="true" /></Link>
            </div>
          </div>
          <Link href="/download" className={styles.preview}>
            <Image src="/desktop/seekoffer-workbench-download.png" alt="寻鹿桌面端工作台示例，展示项目状态、截止时间和材料进度"
              width={1668} height={900} sizes="(min-width: 950px) 32vw, 90vw" />
            <span>
              <MonitorDown size={17} aria-hidden="true" /> Windows 桌面端 v{PUBLISHED_DESKTOP_RELEASE.version}
              <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>
        </div>
        {children}
      </div>
    </section>
  );
}

type NoticeSectionsProps = {
  latest: NoticeListItem[];
  upcoming: NoticeListItem[];
  now: number | null;
  loading: boolean;
  error: boolean;
  staleMessage: string;
  onRetry: () => void;
};

function NoticeDetails({ project, now, deadline = false }: {
  project: NoticeListItem;
  now: number | null;
  deadline?: boolean;
}) {
  const school = getDisplaySchoolName(project.schoolName);
  const department = getDisplayNoticeDepartment(project);
  const title = normalizeNoticeTitle(project.projectName, 160);
  const stage = getDisplayProjectType(project.projectType);
  const timing = noticeTiming(project, now);
  const date = formatNoticeDateOnly(project.publishDate, '');

  return (
    <li>
      <Link className={styles.notice} href={buildNoticeDetailHref(project.id, deadline ? homeNoticeSections.deadlines : homeNoticeSections.latest)} title={title}>
        <div className={shared.mark} aria-hidden="true">
          <ExternalSiteMark source={resolveNoticeLogoSource(project)} label={school} size="sm" rounded="full" />
        </div>
        <div className={styles.noticeCopy}>
          <div className={styles.noticeMeta}>
            <strong>{school}</strong>
            <span>{stage === '推免' ? '正式推免' : stage}</span>
          </div>
          <p>{deadline && department && department !== school && department !== '学院信息待补充' ? department : title}</p>
        </div>
        <div className={styles.timing}>
          <span data-tone={timing.tone}>{timing.label}</span>
          {deadline ? timing.date : date && <time dateTime={date}>{date} 发布</time>}
        </div>
      </Link>
    </li>
  );
}

export function NoticeSections({ latest, upcoming, now, loading, error, staleMessage, onRetry }: NoticeSectionsProps) {
  const message = loading ? '正在加载通知…' : error ? '通知暂时无法加载，请稍后重试' : '';
  const deadlineMessage = message || (now === null ? '正在核对截止时间…' : staleMessage ? '当前无法核对近期截止时间' : '近 7 天暂无项目截止');
  const Indicator = loading ? LoaderCircle : (error || staleMessage) ? CircleAlert : CalendarCheck;
  return (
    <div className={`${shared.directories} ${styles.notices}`}>
      <section className={shared.panel} aria-labelledby="home-latest">
        <div className={shared.panelHead}>
          <h2 id="home-latest">最新通知</h2>
          <Link href="/notices">查看通知库 <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        {staleMessage && (
          <div role="status" className={shared.stale}>
            {loading ? '正在更新通知…' : staleMessage}
            <button type="button" disabled={loading} onClick={onRetry}>重新加载</button>
          </div>
        )}
        {latest.length > 0 ? (
          <ul className={styles.latest}>
            {latest.map(project => <NoticeDetails key={project.id} project={project} now={now} />)}
          </ul>
        ) : <div className={shared.placeholder} role="status">
          {message || '暂无最新通知'}
          {error && !loading && !staleMessage && <button type="button" onClick={onRetry}>重新加载</button>}
        </div>}
      </section>
      <div className={styles.side}>
        <section className={shared.panel} aria-labelledby="home-deadlines">
          <div className={shared.panelHead}>
            <h2 id="home-deadlines">截止提醒<span>近 7 天</span></h2>
            <Link href="/deadlines">查看全部 <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          {upcoming.length > 0 ? (
            <ul className={styles.deadlines}>
              {upcoming.map(project => <NoticeDetails key={project.id} project={project} now={now} deadline />)}
            </ul>
          ) : (
            <div className={styles.empty} role="status">
              <Indicator size={25} strokeWidth={1.6} aria-hidden="true" className={loading ? 'animate-spin' : undefined} />
              <span>{deadlineMessage}</span>
              {(error || staleMessage) && !loading && <button type="button" onClick={onRetry}>重新加载</button>}
            </div>
          )}
        </section>
        <section className={shared.panel} aria-labelledby="home-workbench">
          <div className={shared.panelHead}>
            <h2 id="home-workbench">我的申请工作台</h2>
            <Link href="/me">打开工作台 <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          <ul className={shared.tools}>
            {workspaceLinks.map(({ title, detail, view, icon: Icon }) => (
              <li key={view}>
                <Link href={{ pathname: '/me', query: { view } }}>
                  <span className={shared.toolIcon}><Icon size={20} aria-hidden="true" /></span>
                  <span><strong>{title}</strong><small>{detail}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function HomeLibraries() {
  return (
    <section className={styles.libraries} aria-label="院校与资源">
      {libraries.map(({ title, detail, icon: Icon, href }) => (
        <Link key={href} className={`${shared.panel} ${styles.library}`} href={href}>
          <div>
            <h2>{title}</h2>
            <p>{detail}</p>
            <span>进入{title} <ArrowRight size={16} aria-hidden="true" /></span>
          </div>
          <Icon size={76} strokeWidth={1.35} aria-hidden="true" />
        </Link>
      ))}
    </section>
  );
}
