'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronRight, ClipboardList, RotateCcw, Users } from 'lucide-react';
import { useUserSessionState } from '@/hooks/use-user-session';
import {
  getWorkspaceStorageOwner,
  readLocalApplicationSummary,
  watchApplicationTable,
  type WorkspaceStorageOwner
} from '@/lib/workspace-storage';
import styles from './home-preview.module.css';

const demoTasks = ['核对夏令营报名条件', '补充个人陈述', '确认面试时间'];
const initialTasks = demoTasks.map((_, index) => index === 0);
const workspaceEntries = [
  { title: '申请清单', href: '/me?view=applications', icon: ClipboardList },
  { title: '我的日程', href: '/me?view=schedule', icon: CalendarDays },
  { title: '导师联系', href: '/me?view=contacts', icon: Users }
];

function WorkbenchTitle({ demo = false }: { demo?: boolean }) {
  return (
    <div className={styles.workbenchTitle}>
      <Image src="/logo.png" width={34} height={34} alt="" />
      <strong>我的申请工作台</strong>
      {demo && <span>操作示例</span>}
    </div>
  );
}

function Progress({ value, total, caption }: { value: number; total: number; caption: string }) {
  const percent = total ? Math.round(value / total * 100) : 0;
  return (
    <div className={styles.progress} role="status" aria-atomic="true">
      <div className={styles.ring} style={{ background: `conic-gradient(#17635c ${percent}%, #dceae6 0)` }}>
        <div>
          <strong data-many={total >= 100}>{value} <span>/ {total}</span></strong>
          <small>{caption}</small>
        </div>
      </div>
    </div>
  );
}

function WorkbenchDemo() {
  const [completed, setCompleted] = useState(initialTasks);
  const [expanded, setExpanded] = useState(false);
  const done = completed.filter(Boolean).length;
  const changed = completed.some((checked, i) => checked !== initialTasks[i]);

  return (
    <div className={styles.sample} role="group" aria-label="工作台操作示例" data-expanded={expanded}>
      <div className={styles.sampleHead}>
        <WorkbenchTitle demo />
        <button type="button" className={styles.reset} onClick={() => setCompleted(initialTasks)} aria-label="重置示例" disabled={!changed}>
          <RotateCcw size={14} aria-hidden="true" />重置
        </button>
        <button
          type="button"
          className={styles.expandDemo}
          aria-expanded={expanded}
          aria-controls="home-demo-tasks"
          onClick={() => setExpanded(open => !open)}
        >
          {expanded ? '收起' : '试一试'}<ChevronDown size={15} aria-hidden="true" />
        </button>
      </div>
      <div id="home-demo-tasks" className={styles.sampleBody}>
        <div className={styles.tasks}>
          {demoTasks.map((task, index) => (
            <label key={task}>
              <input
                type="checkbox"
                checked={completed[index]}
                onChange={() => setCompleted(previous => previous.map((checked, i) => i === index ? !checked : checked))}
              />
              <span aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
              <span>{task}</span>
            </label>
          ))}
        </div>
        <Progress value={done} total={demoTasks.length} caption={done === demoTasks.length ? '全部完成' : '已完成'} />
      </div>
    </div>
  );
}

function PersonalWorkbench({ owner }: { owner: WorkspaceStorageOwner }) {
  const [summary, setSummary] = useState(() => readLocalApplicationSummary(owner));
  useEffect(() => watchApplicationTable(() => setSummary(readLocalApplicationSummary(owner))), [owner]);

  return (
    <div className={styles.sample} role="group" aria-label="我的工作台快捷入口">
      <div className={styles.sampleHead}>
        <WorkbenchTitle />
        <Link href="/me">打开 <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </div>
      <div className={styles.sampleBody}>
        <nav className={styles.personal} aria-label="工作台快捷入口">
          {workspaceEntries.map(({ title, href, icon: Icon }) => (
            <Link key={href} href={href}>
              <Icon size={17} aria-hidden="true" />{title}
              <ChevronRight size={15} aria-hidden="true" />
            </Link>
          ))}
        </nav>
        {summary && (
          <div className={styles.device}>
            <Progress value={summary.ready} total={summary.total} caption="材料齐备" />
            <small>本机记录</small>
          </div>
        )}
      </div>
    </div>
  );
}

export function HomeWorkbench() {
  const { ready, session } = useUserSessionState();
  const owner = useMemo(() => getWorkspaceStorageOwner(session), [session]);
  if (!ready || owner.kind === 'local') return <WorkbenchDemo />;
  return <PersonalWorkbench key={JSON.stringify([owner, session?.authSessionId])} owner={owner} />;
}
