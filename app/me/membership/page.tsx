'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useUserSessionState } from '@/hooks/use-user-session';
import { Crown } from 'lucide-react';
import { SiteShell } from '@/components/site-shell';
import { useProEntitlement } from '@/hooks/use-pro-entitlement';
import { formatBillingDate } from '@/lib/billing-api';
import { AccountNav, ResourceState, PageHead, membershipLabel, membershipDescription, SupportNote } from '@/components/pro/billing-ui';
import s from '@/components/pro/pro.module.css';

export default function MembershipPage() {
  const resource = useProEntitlement(), data = resource.data;
  const { session, ready } = useUserSessionState();
  const accountId = ready && resource.ownerKey && session?.loggedIn ? session.userId : null;
  const [reference, setReference] = useState<{ owner: string; label: string } | null>(null);
  useEffect(() => {
    let disposed = false;
    if (accountId && globalThis.crypto?.subtle) {
      const input = new TextEncoder().encode('seekoffer-account-display-v1:' + accountId.toLowerCase());
      void crypto.subtle.digest('SHA-256', input).then(bytes => {
        if (disposed) return;
        const label = Array.from(new Uint8Array(bytes).slice(0, 6), n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
        setReference({ owner: accountId, label });
      }).catch(() => {});
    }
    return () => { disposed = true; };
  }, [accountId]);
  return <SiteShell><div className={s.page}>
    <PageHead title="我的会员" subtitle="查看当前方案、有效期与使用额度。"
      action={resource.state === 'ready' ? <button className={s.secondary} onClick={() => void resource.refresh()}>刷新</button> : undefined} />
    <AccountNav current="membership" />
    <ResourceState resource={resource} noun="会员信息" returnTo="/me/membership/">
      {data ? <>
        <section className={s.settingsSection}>
          <div className={s.sectionTitle}><h2>当前方案</h2></div>
          <div className={`${s.membershipSummary} ${s.membershipPanel}`}>
            <div><div className={s.membershipName}><strong>{data.state === 'free' ? '免费版' : '寻鹿 Pro'}</strong>
              {data.state !== 'free' ? <span className={s.badge}>{membershipLabel(data)}</span> : null}</div>
              <p>{membershipDescription(data)}</p>
              {accountId && reference?.owner === accountId ? <p className={s.small}>账号核对码 {reference.label} · 可与寻鹿闪填的“会员与权益”对照</p> : null}</div>
            <div className={s.actions}><Crown className={s.memberCrown} size={42} strokeWidth={1} aria-hidden="true" /></div>
          </div>
        </section>
        <section className={s.settingsSection}>
          <div className={s.sectionTitle}><h2>使用额度</h2></div>
          <div className={s.usageRow}>
            <div><h3>申请项目</h3><p className={s.small}>免费版与 Pro 均可不限量加入通知。</p></div>
            <div className={s.usageValue}>{data.applications.used}<small> 个</small></div>
            <Link className={s.quiet} href="/me/">管理项目 <span aria-hidden="true">↗</span></Link>
          </div>
          <details className={s.disclosure}><summary>查看资料传入记录</summary>
            <p>本月已传入 {data.fillTransfers.used} 次，{data.fillTransfers.limit === null ? '当前额度不限' : '额度 ' + data.fillTransfers.limit + ' 次'}。{formatBillingDate(data.fillTransfers.resetsAt)} 更新（北京时间）。</p>
            <p>网站与助手的连接尚未开放，此处仅供查询已有记录。<Link href="/guide/fill-assistant/">查看助手指南</Link></p>
          </details>
        </section>
        <section className={s.settingsSection}><div className={s.membershipSummary}>
          <div><h2>订单与售后</h2><p>查询付款记录、开通进度或退款状态。</p></div>
          <Link className={s.quiet} href="/me/orders/">查看订单记录 <span aria-hidden="true">→</span></Link>
        </div></section>
      </> : null}
    </ResourceState>
    <footer className={s.supportFooter}><SupportNote /><Link className={s.quiet} href="/pro/service/">服务说明</Link></footer>
  </div></SiteShell>;
}
