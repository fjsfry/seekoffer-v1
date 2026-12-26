'use client';

import Link from 'next/link';
import { NoticeReturnLink } from '@/components/notice-return-link';
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileCheck2,
  FileText,
  History,
  MessageCircle,
  ShieldCheck
} from 'lucide-react';
import { ApplicationActionButton } from '@/components/application-action-button';
import { ExternalSiteMark } from '@/components/external-site-mark';
import styles from './notice-detail.module.css';
import { useNoticeTime } from '@/hooks/use-notice-time';
import { QQ_GROUP_NUMBER, QQ_GROUP_URL } from '@/lib/contact';
import { noticeTime, noticeTiming, noticeLabels } from '@/lib/notice-presentation';
import type { PublicNoticeProject } from '@/lib/application-model';
import {
  formatNoticeDateOnly,
  getDisplayDiscipline,
  getDisplayNoticeDepartment,
  getDisplayProjectType,
  getDisplaySchoolName,
  getDisplayTags,
  isWeakNoticeValue,
  normalizeNoticeTitle
} from '@/lib/notice-display';
import { getNoticeApplicationLink, getNoticeOriginalLink } from '@/lib/notice-links';
import { resolveNoticeLogoSource } from '@/lib/school-mark-source';

type NoticeDetailViewProps = {
  project: PublicNoticeProject;
};

const SOURCE_COPY_PATTERN = /(保研通知网|保研信息网|原文通知|原通知|官网原文|原文|来源说明|来源链接)/;
const WEAK_PLACEHOLDER_PATTERN = /^(以.*为准|见.*通知|待补充|暂无|无|未提及|待确认)$/;

function compactText(value: string | undefined | null) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function publicCopy(value: string | undefined | null) {
  return compactText(value)
    .replace(/保研通知网|保研信息网/g, '公开通知')
    .replace(/原文通知|原通知|官网原文|原文/g, '完整通知')
    .replace(/来源说明|来源链接/g, '整理说明');
}

function isWeakDetailText(value: string | undefined | null, project?: PublicNoticeProject) {
  const text = publicCopy(value);
  if (!text || isWeakNoticeValue(text) || WEAK_PLACEHOLDER_PATTERN.test(text) ||
    /^(?:[（(][一二三四五六七八九十\d]+[）)]\s*)?(?:基本条件|报名条件|申请条件|报名要求|申请要求)[:：]?$/.test(text)) {
    return true;
  }

  if (project) {
    const title = normalizeNoticeTitle(project.projectName, 120);
    const normalizedText = text.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    const normalizedTitle = title.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    if (normalizedText && normalizedTitle && normalizedText === normalizedTitle) {
      return true;
    }
  }

  return false;
}

function getDetailText(value: string | undefined | null, fallback: string, project?: PublicNoticeProject) {
  return isWeakDetailText(value, project) ? fallback : publicCopy(value);
}

function getMaterialItems(project: PublicNoticeProject) {
  const items = (project.materialsRequired || [])
    .map((item) => publicCopy(item))
    .filter((item) => item && !WEAK_PLACEHOLDER_PATTERN.test(item) && !SOURCE_COPY_PATTERN.test(item));

  return Array.from(new Set(items));
}

function formatEventRange(start: string, end: string) {
  const startText = noticeTime(start, '');
  const endText = noticeTime(end, '');

  if (startText && endText) {
    return `${startText} 至 ${endText}`;
  }

  return startText || endText || '待学院后续安排';
}

function cleanChangeText(value: string) {
  return publicCopy(value)
    .replace(/从公开通知录入基础项目字段。?/, '完成基础字段整理。')
    .replace(/录入基础项目字段。?/, '完成基础字段整理。');
}

export function NoticeDetailView({ project }: NoticeDetailViewProps) {
  const departmentName = getDisplayNoticeDepartment(project);
  const schoolName = getDisplaySchoolName(project.schoolName);
  const title = normalizeNoticeTitle(project.projectName, Number.MAX_SAFE_INTEGER);
  const now = useNoticeTime();
  const timing = noticeTiming(project, now);
  const stage = getDisplayProjectType(project.projectType);
  const discipline = getDisplayDiscipline(project.discipline);
  const originalLink = getNoticeOriginalLink(project);
  const applicationLink = getNoticeApplicationLink(project);
  const tags = noticeLabels(getDisplayTags(project.tags))
    .filter(tag => ![stage, discipline, project.status, timing.label, '待分类'].includes(tag))
    .slice(0, 4);
  const materialItems = getMaterialItems(project);
  const requirementText = getDetailText(
    project.requirements,
    '申请条件以院校发布的完整通知为准。',
    project
  );
  const examText = getDetailText(
    project.examInterviewInfo,
    '考核安排尚未整理，请留意学院通知和邮件。',
    project
  );
  const contactText = getDetailText(
    project.contactInfo,
    '请从学院官网或报名系统查询联系方式。',
    project
  );
  const remarksText = getDetailText(
    project.remarks,
    '暂无补充说明。',
    project
  );

  return (
    <div className={styles.page}>
      <NoticeReturnLink
        className={styles.back}
        homeLabel={<><ArrowLeft size={16} aria-hidden="true" />返回首页</>}
      >
        <ArrowLeft size={16} aria-hidden="true" />返回通知库
      </NoticeReturnLink>

      <article className={styles.lead}>
        <div className={styles.school}>
          <ExternalSiteMark source={resolveNoticeLogoSource(project)} label={schoolName} size="md" rounded="full" />
          <div>
            <strong>{schoolName}</strong>
            {departmentName !== schoolName && <span>{departmentName}</span>}
          </div>
          <span className={styles.stage}>{stage}</span>
        </div>
        <h1>{title}</h1>
        <div className={styles.line}>
          <div className={styles.due} data-tone={timing.tone}>
            <Clock3 size={19} aria-hidden="true" />
            {timing.date ? (
              <div>截止时间 <time dateTime={timing.date.replace(' ', 'T')}>{timing.date}</time></div>
            ) : <div>截止时间待核对</div>}
            {timing.label && timing.tone !== 'unknown' && <span>{timing.label}</span>}
          </div>
          <div className={styles.actions} data-closed={timing.closed}>
            {originalLink && (
              <a href={originalLink} target="_blank" rel="noreferrer" className={styles.original}>
                查看完整通知 <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            )}
            {applicationLink && (
              <a href={applicationLink} target="_blank" rel="noreferrer" className={styles.apply}>
                {timing.closed ? '原报名入口' : '打开报名入口'} <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            )}
            <ApplicationActionButton projectId={project.id} label={timing.closed ? '保存参考' : '加入申请清单'}
              contextTitle={title} addedLabel="已加入" />
          </div>
        </div>
        {!originalLink && <p className={styles.missing}>暂无独立原文链接，请到学院官网核对通知。</p>}
      </article>

      <div className={styles.layout}>
        <div className={styles.reading}>
          <ContentCard icon={CheckCircle2} title="申请条件">
            <p>{requirementText}</p>
          </ContentCard>

          <ContentCard icon={FileCheck2} title="材料与注意事项">
            {materialItems.length ? (
              <ul className={styles.materials}>
                {materialItems.map(item => <li key={item}>{item}</li>)}
              </ul>
            ) : <p>暂无明确的材料清单，请按学院通知准备。</p>}
          </ContentCard>

          <ContentCard icon={CalendarDays} title="笔试 / 面试说明">
            <p>{examText}</p>
          </ContentCard>

          <ContentCard icon={MessageCircle} title="联系方式与备注">
            <dl className={styles.contact}>
              <InfoItem label="联系方式" value={contactText} />
              <InfoItem label="备注" value={remarksText} />
            </dl>
          </ContentCard>

          <ContentCard icon={History} title="历史记录参考">
            <div className="grid gap-3">
              {project.historyRecords.length ? (
                project.historyRecords.map((item) => (
                  <div key={`${project.id}-${item.year}`} className="border-l-2 border-emerald-900/15 pl-4">
                    <div className="font-semibold text-ink">{item.year} 年</div>
                    <div className="mt-2">发布时间：{formatNoticeDateOnly(item.publishDate)}</div>
                    <div className="mt-1">截止时间：{noticeTime(item.deadlineDate)}</div>
                    <div className="mt-2 leading-7">{publicCopy(item.summary)}</div>
                  </div>
                ))
              ) : (
                <p>尚无往年记录。</p>
              )}
            </div>
          </ContentCard>
        </div>

        <aside className={styles.side}>
          <section>
            <h2><CalendarDays size={19} aria-hidden="true" />项目信息</h2>
            <dl>
              <InfoItem label="发布日期" value={formatNoticeDateOnly(project.publishDate)} />
              <InfoItem label="活动时间" value={formatEventRange(project.eventStartDate, project.eventEndDate)} />
              <InfoItem label="学科方向" value={discipline} />
            </dl>
            {!!tags.length && <div className={styles.tags}>{tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
            <Link href="/deadlines" className={styles.more}>查看截止提醒 <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </section>
          <section>
            <h2><ShieldCheck size={19} aria-hidden="true" />寻鹿整理说明</h2>
            <dl>
              <InfoItem label="整理状态" value={project.isVerified ? '关键字段已整理' : '持续补充中'} />
              <InfoItem label="收录时间" value={noticeTime(project.collectedAt)} />
              <InfoItem label="最近更新" value={noticeTime(project.updatedAt || project.lastCheckedAt)} />
            </dl>
            <p>申请要求和截止时间以院校原文及报名系统为准。</p>
            <a href={QQ_GROUP_URL} target="_blank" rel="noreferrer" className={styles.more}>
              反馈问题 · QQ 群 {QQ_GROUP_NUMBER} <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </section>
          <section>
            <h2><History size={19} aria-hidden="true" />更新记录</h2>
            {project.changeLog.length ? project.changeLog.slice(0, 4).map((item, i) => (
              <p key={`${item.date}-${i}`}>
                <strong>{noticeTime(item.date)} · {publicCopy(item.field)}</strong>
                <br />{cleanChangeText(item.change)}
              </p>
            )) : <p>暂无公开更新记录。</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value || '待补充'}</dd></div>;
}

function ContentCard({ icon: Icon, title, children }: {
  icon: typeof FileText;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2><Icon size={20} aria-hidden="true" />{title}</h2>
      {children}
    </section>
  );
}
