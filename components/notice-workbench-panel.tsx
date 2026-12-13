'use client';

import { cloudflareApiErrorMessage } from '@/lib/cloudflare-api';
import { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bell, LoaderCircle, Plus, Save } from 'lucide-react';
import {
  addProjectToApplicationTable,
  fetchApplicationRows,
  updateUserProject,
  watchApplicationTable,
  type ApplicationRow
} from '@/lib/application-workspace';
import { openAuthModal, writeAuthIntent } from '@/lib/auth-intent';
import { useUserSessionState } from '@/hooks/use-user-session';
import {
  materialChecklistDefinitions,
  priorityOptions,
  userStatusOptions,
  type MaterialChecklistKey,
  type PriorityLevel,
  type UserProjectRecord
} from '@/lib/application-model';

export function NoticeWorkbenchPanel({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const { loggedIn, ready: sessionReady, session } = useUserSessionState();
  const [row, setRow] = useState<ApplicationRow | null>(null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    setReady(false);
    setNote('');
    setError('');
    setRow(null);
    const load = async () => {
      if (!sessionReady) {
        return;
      }

      if (!loggedIn) {
        if (active) {
          setRow(null);
          setReady(true);
        }
        return;
      }

      const rows = await fetchApplicationRows();
      if (active) {
        const current = rows.find((item) => item.project.id === projectId) || null;
        setRow(current);
        setNote(current?.item.myNotes || '');
        setReady(true);
      }
    };

    const reload = () => void load().catch(reason => {
      if (active) {
        setError(cloudflareApiErrorMessage(reason, '申请状态暂不可用。'));
        setReady(true);
      }
    });
    reload();
    const disposeApplications = watchApplicationTable(reload);

    return () => {
      active = false;
      disposeApplications();
    };
  }, [loggedIn, projectId, sessionReady, session?.authSessionId, session?.userId]);

  const progress = useMemo(() => row?.item.materialsProgress || 0, [row]);

  async function handleJoin() {
    setError('');
    setSaving(true);

    try {
      if (!loggedIn) {
        const intent = {
          type: 'add-project' as const,
          projectId,
          returnTo: pathname + window.location.search,
          reason: 'notice-workbench',
          requiredAuth: 'session' as const
        };
        writeAuthIntent(intent);
        openAuthModal(intent);
        return;
      }

      await addProjectToApplicationTable(projectId);
      const rows = await fetchApplicationRows();
      const current = rows.find((item) => item.project.id === projectId) || null;
      setRow(current);
      setNote(current?.item.myNotes || '');
    } catch (reason) {
      setError(cloudflareApiErrorMessage(reason, '申请记录暂时无法更新。'));
    } finally {
      setSaving(false);
    }
  }

  async function handlePatch(patch: Partial<UserProjectRecord>) {
    if (!row) {
      return;
    }

    setError('');
    setSaving(true);
    try {
      const next = await updateUserProject(row.item.userProjectId, patch);
      if (next) {
        const rows = await fetchApplicationRows();
        const current = rows.find((item) => item.project.id === projectId) || null;
        setRow(current);
      }
    } catch (reason) {
      setError(cloudflareApiErrorMessage(reason, '申请记录暂时无法更新。'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleChecklist(key: MaterialChecklistKey, current: boolean) {
    await handlePatch({ [key]: !current });
  }

  async function saveNote() {
    await handlePatch({ myNotes: note });
  }

  if (!ready) {
    return (
      <section className="surface-card rounded-[32px] p-6 text-sm text-slate-500">
        正在检查你的工作台状态...
      </section>
    );
  }

  if (!loggedIn) {
    return (
      <section className="surface-card rounded-[32px] p-6">
        <div className="text-lg font-semibold text-ink">加入我的工作台</div>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          登录后可把这条通知直接接入申请管理流程，并继续记录状态、备注和提醒。
        </p>
        <button
          onClick={handleJoin}
          disabled={saving}
          className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-brand px-4 py-3 text-sm font-semibold text-white"
        >
          {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          登录并加入
        </button>
      </section>
    );
  }

  if (error && !row) return <p role="alert" className="p-4 text-sm text-rose-700">{error}</p>;

  if (!row) {
    return (
      <section className="surface-card rounded-[32px] p-6">
        <div className="text-lg font-semibold text-ink">加入我的工作台</div>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          一旦加入，这条通知会立刻接到你的申请表、待办和提醒逻辑里，后续就不需要重复整理。
        </p>
        <div className="mt-5 grid gap-3 rounded-[24px] bg-slate-50 p-4 text-sm text-slate-600">
          <div>默认状态：已收藏</div>
          <div>默认提醒：开启 7 天 / 3 天 / 当天提醒</div>
          <div>默认动作：后续可在工作台里继续补充材料和备注</div>
        </div>
        <button
          onClick={handleJoin}
          disabled={saving}
          className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-brand px-4 py-3 text-sm font-semibold text-white"
        >
          {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          加入我的工作台
        </button>
      </section>
    );
  }

  return (
    <section className="surface-card rounded-[32px] p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="text-lg font-semibold text-ink">我的工作台</div>
        <span className="rounded-full bg-brand-cream px-3 py-1 text-xs font-semibold text-brand">
          材料完成度 {progress}%
        </span>
      </div>

      {session?.userId && !row.item.syncRevision && (
        <p role="status" className="mt-3 text-sm text-amber-800">已保存在本机，等待同步到申请清单。</p>
      )}
      <div className="mt-5 grid gap-4">
        <label className="block">
          <div className="mb-2 text-sm font-semibold text-ink">当前状态</div>
          <select
            value={row.item.myStatus}
            onChange={(event) => void handlePatch({ myStatus: event.target.value as UserProjectRecord['myStatus'] })}
            className="w-full rounded-2xl border border-black/5 bg-slate-50 px-4 py-3 text-sm outline-none"
          >
            {userStatusOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <div className="mb-2 text-sm font-semibold text-ink">优先级</div>
          <select
            value={row.item.priorityLevel}
            onChange={(event) => void handlePatch({ priorityLevel: event.target.value as PriorityLevel })}
            className="w-full rounded-2xl border border-black/5 bg-slate-50 px-4 py-3 text-sm outline-none"
          >
            {priorityOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <button
          onClick={() => void handlePatch({ customReminderEnabled: !row.item.customReminderEnabled })}
          className={`inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold ${
            row.item.customReminderEnabled ? 'bg-brand text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Bell className="h-4 w-4" />
          {row.item.customReminderEnabled ? '已开启截止提醒' : '开启截止提醒'}
        </button>

        <div className="rounded-[24px] bg-slate-50 p-4">
          <div className="text-sm font-semibold text-ink">材料进度</div>
          <div className="mt-3 grid gap-2">
            {materialChecklistDefinitions.map((field) => (
              <button
                key={field.key}
                onClick={() => void toggleChecklist(field.key, row.item[field.key])}
                className={`rounded-2xl px-4 py-3 text-left text-sm font-semibold transition ${
                  row.item[field.key] ? 'bg-emerald-50 text-emerald-700' : 'bg-white text-slate-600 shadow-sm'
                }`}
              >
                {row.item[field.key] ? '已完成' : '待完成'} · {field.label}
              </button>
            ))}
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <label className="block">
          <div className="mb-2 text-sm font-semibold text-ink">我的备注</div>
          <textarea
            rows={4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="例如：导师已回信、材料待老师签字、周五前完成提交。"
            className="w-full rounded-2xl border border-black/5 bg-slate-50 px-4 py-3 text-sm outline-none"
          />
        </label>

        <button
          onClick={saveNote}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white"
        >
          {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          保存到工作台
        </button>
      </div>
    </section>
  );
}
