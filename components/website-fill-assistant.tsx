'use client';

import { academicSelection } from '@/lib/academic-selection';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, PlugZap, Send, ShieldCheck } from 'lucide-react';
import { useProEntitlement } from '@/hooks/use-pro-entitlement';
import { BillingApiError, billingOwnerKey, prepareBillingFillSession, type FillBridgeGrantV1 } from '@/lib/billing-api';
import { cloudflareHealth } from '@/lib/site-http';
import { getUserSession, type UserSession } from '@/lib/user-session';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const version = 3;
const protocol = 'seekoffer-fill/v1';
const website = 'seekoffer-web', extension = 'seekoffer-extension';
const PING = 'SEEK_OFFER_FILL_ASSISTANT_PING', READY = 'SEEK_OFFER_FILL_ASSISTANT_READY';
const TRANSFER = 'SEEK_OFFER_FILL_FIELDS', ACK = 'SEEK_OFFER_FILL_FIELDS_STORED';
export type FillProject = { id: string; owner: string; school: string; department: string; title: string };
type Field = { id: string; label: string; value: string; source: 'profile' | 'application' | 'manual' };
type Stage = 'editing'|'preparing'|'delivering'|'stored'|'uncertain';
type Access = 'checking'|'ready'|'maintenance'|'failed';
type Props = { session: UserSession; applications: FillProject[] };
const clean = (value?: string) => /待补充|未注明|暂无|未知|全部院系/.test(value || '') ? '' : (value || '').trim();
const allowedWebsite = () => window.top === window && ['https://www.seekoffer.com.cn','https://seekoffer.com.cn'].includes(window.location.origin);
const validActor = (session: UserSession) => session.loggedIn && session.authProvider !== 'anonymous'
  && !!session.authSessionId && !!session.authSubject && uuid.test(session.userId || '');
const initialFields = (s: UserSession, p: FillProject): Field[] => {
  const profile = s.profile;
  const own = (id: string, label: string, value?: string): Field => ({ id, label, value: value?.trim() || '', source: 'profile' });
  return [
    own('name','姓名',/同学|用户|访客|昵称|student|user/i.test(profile?.nickname || '') ? '' : profile?.nickname),
    own('email','联系邮箱',s.email), own('phone','手机号',s.phone),
    own('undergraduateSchool','本科院校',profile?.undergraduateSchool),
    own('major','本科专业',profile?.major),own('grade','年级',profile?.grade),
    own('targetMajor','申请专业',profile?.targetMajor), own('targetRegion','意向地区',profile?.targetRegion),
    {id:'targetSchool', label:'申请院校', source:'application',value:clean(p.school)},
    {id:'targetDepartment', label:'申请院系', source:'application',value:clean(p.department)}
  ];
};

function transferError(code?: string) {
  if (code === 'BRIDGE_USER_MISMATCH') return '插件账号和主站不一致或登录已过期。请核对两端账号后重试。';
  if (code === 'BRIDGE_HOST_PERMISSION_REQUIRED') return '请在插件的设置与安全页重新授权，核对两个寻鹿站点后再试。';
  if (code === 'FILL_AUTHORIZATION_MAINTENANCE') return '主站暂时停止授权，插件本地填报可继续使用。';
  if (['BRIDGE_EXPIRED','AUTHORIZATION_EXPIRED','FILL_SESSION_EXPIRED'].includes(code || '')) return '授权已过期。请重新选择需要发送的字段。';
  if (code === 'FILL_LIMIT_REACHED') return '本月免费传入次数已用完。仍可直接使用插件本地档案。';
  return '未取得有效的插件确认，请先检查侧栏和本月用量，避免重复计次。';
}

function Transfer({session,project,initial,owner}: {session:UserSession; project:FillProject; initial:Field[]; owner:string}) {
  const entitlement=useProEntitlement();
  const [fields,setFields]=useState(initial);
  const [checked,setChecked]=useState<string[]>([]);
  const [connected,setConnected]=useState(false);
  const [access,setAccess]=useState<Access>('checking');
  const [stage,setStage]=useState<Stage>('editing');
  const [info,setInfo]=useState('');
  const [expires,setExpires]=useState(0);
  const ping=useRef('');
  const current=useRef<{requestId:string;controller:AbortController;deadline:number;count:number;sent:boolean}|null>(null);
  const timeout=useRef<number|undefined>(undefined);
  const health=useRef<AbortController|null>(null);
  const refresh=useRef(entitlement.refresh);
  useEffect(()=>{refresh.current=entitlement.refresh},[entitlement.refresh]);
  const isMine=useCallback(()=>!!owner && billingOwnerKey()===owner && getUserSession()?.userId===session.userId && project.owner===session.userId,[owner,session.userId,project.owner]);
  const abort=useCallback(()=>{
    current.current?.controller.abort();
    current.current=null;
    window.clearTimeout(timeout.current);
  },[]);
  const probe=useCallback(()=>{
    if(!allowedWebsite()) return;
    ping.current=crypto.randomUUID();
    window.postMessage({source:website,type:PING,version,requestId:ping.current},location.origin);
  },[]);
  const check=useCallback(async()=>{
    health.current?.abort();
    const next=new AbortController();health.current=next;
    setAccess('checking');setConnected(false);
    if(!allowedWebsite() || !isMine()){setAccess('failed');return;}
    probe();
    try{
      const status = await cloudflareHealth<{
        mode?: string; fillSessionWritesEnabled?: boolean; businessWritesEnabled?: boolean
      }>(AbortSignal.any([next.signal, AbortSignal.timeout(8000)]));
      if(next.signal.aborted||!isMine())return;
      if(status?.mode!=='production'||typeof status.fillSessionWritesEnabled!=='boolean')throw Error();
      setAccess(status.fillSessionWritesEnabled && status.businessWritesEnabled===true?'ready':'maintenance');
    }catch{if(!next.signal.aborted)setAccess('failed')}
  },[isMine,probe]);

  useEffect(()=>{
    const onMessage=(event:MessageEvent)=>{
      if(event.origin!==location.origin||event.source!==window||!allowedWebsite())return;
      const data=event.data;
      if(data?.source!==extension||data.version!==version||!isMine())return;
      if(data.type===READY){
        // The first unsolicited ready event only starts a request-bound challenge.
        if(!data.requestId){probe();return;}
        if(data.requestId!==ping.current||!Array.isArray(data.capabilities))return;
        setConnected(data.capabilities.includes('account-bound-bridge-v1'));
        return;
      }
      const sent=current.current;
      if(data.type!==ACK||!sent?.sent||data.requestId!==sent.requestId)return;
      const valid=data.ok===true && data.fieldCount===sent.count && Date.parse(data.expiresAt)===sent.deadline && sent.deadline>Date.now();
      abort();
      if(valid){
        setStage('stored');setExpires(sent.deadline);setChecked([]);
        setInfo('插件已暂存 '+sent.count+' 项。前往报名页，点击插件图标，在侧栏逐项核对并填入。');
      }else{
        setStage('uncertain');setInfo(transferError(data.error));
      }
      void refresh.current();
    };
    window.addEventListener('message',onMessage);
    void check();
    return ()=>{window.removeEventListener('message',onMessage);health.current?.abort();abort();ping.current=''};
  },[abort,check,isMine,probe]);

  useEffect(()=>{
    if(stage!=='stored'||!expires)return;
    const timer=window.setTimeout(()=>{setStage('editing');setInfo('本次授权已过期，已清除原选择。')},Math.max(0,expires-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[stage,expires]);

  const usage=entitlement.data?.fillTransfers;
  const canUse=entitlement.ownerKey===owner && entitlement.state==='ready' && !!usage &&
    (entitlement.data?.isPro===true || typeof usage.remaining==='number' && usage.remaining>0);
  const selection=fields.filter(f=>checked.includes(f.id)&&!!f.value.trim());
  const busy=stage==='preparing'||stage==='delivering';
  const allowed=canUse&&access==='ready'&&connected&&stage==='editing'&&selection.length>0;
  async function send(){
    if(!allowed||current.current||!allowedWebsite()||!isMine())return;
    const requestId=crypto.randomUUID();
    const controller=new AbortController();
    const entry={requestId,controller,deadline:0,count:selection.length,sent:false};
    current.current=entry;
    const active=()=>current.current===entry&&!controller.signal.aborted&&isMine();
    setStage('preparing');setInfo('正在核验申请与授权…');
    try{
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(project.owner));
      if(!active())return;
      const now=Date.now();
      // Allow for clock skew without extending the five-minute server limit.
      entry.deadline=now+270000;
      const grant:FillBridgeGrantV1={protocol,grantId:crypto.randomUUID(),nonce:crypto.randomUUID(),
        userIdHash:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),
        applicationId:project.id,fieldIds:selection.map(f=>f.id),issuedAt:new Date(now).toISOString(),
        expiresAt:new Date(entry.deadline).toISOString()};
      const {authorization}=await prepareBillingFillSession(requestId,grant,{ownerKey:owner,signal:controller.signal});
      if(!active())return;
      if(entry.deadline<=Date.now())throw new Error('expired');
      const values=selection.map(f=>({id:f.id,fieldId:f.id,label:f.label,value:f.value.trim(),source:f.source,
        updatedAt:new Date().toISOString(),confidence:f.source==='manual'?'manual':'high',
        sensitiveLevel:['email','phone'].includes(f.id)?'sensitive':'normal',applicationScope:project.id,userConfirmed:true}));
      entry.sent=true;
      setStage('delivering');setInfo('正等待插件确认，请勿重复发送。');
      window.postMessage({source:website,type:TRANSFER,version,requestId,protocol,grant,authorization,fields:values,applicationId:project.id},location.origin);
      timeout.current=window.setTimeout(()=>{
        if(!active())return;
        abort();setStage('uncertain');setInfo(transferError());void refresh.current();
      },20000);
    }catch(error){
      if(current.current!==entry)return;
      abort();setStage('editing');
      setInfo(error instanceof BillingApiError?error.message:'授权未完成。请检查登录状态后重新核对。');
    }
  }
  const quota=entitlement.state!=='ready'||!usage?'权益待核验':entitlement.data?.isPro?'Pro 不限次':'本月剩余 '+(usage.remaining??0)+' 次';
  const {academic, allAcademic, toggle} = academicSelection(fields, checked);
  const disabled=stage!=='editing';
  return <div className="mt-4" data-fill-review="v1">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3">
      <div className="text-sm text-slate-700"><strong className="text-brand">{connected?'已连接插件':'请点击浏览器工具栏里的寻鹿闪填图标'}</strong>
        <span className="ml-3">{quota}</span>
        <p className="mt-1 text-xs text-slate-600">{access==='maintenance'?'主站授权维护中，插件本地建档与填写仍可使用。':access==='failed'?'暂时无法确认主站授权状态，未发送任何资料。':access==='checking'?'正在检查授权服务…':'每次成功传入计 1 次，插件最多暂存 5 分钟。'}</p>
      </div>
      <button type="button" disabled={busy} className="rounded-xl border border-brand/20 bg-white px-3 py-2 text-sm font-semibold text-brand" onClick={()=>{void check();void entitlement.refresh()}}>重新检测</button>
    </div>
    {academic.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
      <button type="button" data-select-academic disabled={disabled}
        className="rounded-xl border border-brand/30 px-3 py-2 font-semibold text-brand disabled:opacity-50"
        onClick={()=>{
          setChecked(toggle);
          setInfo('');
        }}>{allAcademic?'取消选择':'选择'}学籍资料（{academic.length} 项）</button>
      <span className="text-xs text-slate-600">{academic.map(f=>f.label).join('、')}。确认传给插件时才计次。</span>
    </div>}
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {fields.map(f=><div key={f.id} className="rounded-xl border border-slate-200 p-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input type="checkbox" data-confirm-fill={f.id} className="h-4 w-4 accent-emerald-700"
            disabled={disabled||!f.value.trim()} checked={checked.includes(f.id)}
            onChange={e=>{const on=e.currentTarget.checked;setChecked(list=>on?[...list.filter(k=>k!==f.id),f.id]:list.filter(k=>k!==f.id));setInfo('')}}/>
          {f.label}<span className="ml-auto text-xs font-normal text-slate-500">{f.source==='manual'?'本次输入':f.source==='application'?'申请项目':'个人资料'}</span>
        </label>
        <input aria-label={f.label+'内容'} data-fill-value={f.id} type="text" autoComplete="off" maxLength={160} value={f.value} disabled={disabled}
          className="mt-2 w-full rounded-lg bg-slate-50 px-3 py-2 text-sm text-ink" placeholder="可手动输入后勾选"
          onChange={e=>{const value=e.currentTarget.value;setChecked(list=>list.filter(k=>k!==f.id));setInfo('');
            setFields(list=>list.map(item=>item.id===f.id?{...item,value,source:'manual'}:item))}}/>
      </div>)}
    </div>
    <p className="mt-4 text-xs leading-5 text-slate-600">只发送勾选项。修改后请重新勾选。账号服务只核验账号、申请和字段范围，字段内容在当前页交给插件。不会向学校提交申请。</p>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      {stage==='stored'||stage==='uncertain'?<button type="button" className="rounded-xl border border-brand/30 px-4 py-2 text-sm text-brand"
        onClick={()=>{setChecked([]);setStage('editing');setInfo('请重新勾选。再次成功传入将重新计次。');void entitlement.refresh()}}>重新核对</button>:
        <button type="button" data-send-to-extension disabled={!allowed} onClick={()=>void send()}
          className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Send size={16}/>{busy?'正在传入…':'确认传给插件（'+selection.length+' 项）'}</button>}
      {stage==='stored'&&<span className="inline-flex items-center gap-1 text-sm text-brand"><CheckCircle2 size={16}/>已暂存，{new Date(expires).toLocaleTimeString('zh-CN',{hour12:false})} 到期</span>}
      <a className="text-sm font-semibold text-brand underline" href="/guide/fill-assistant/practice.html" target="_blank" rel="noopener noreferrer">打开练习表</a>
    </div>
    <p role="status" aria-live="polite" data-fill-state={stage} className="mt-2 text-sm text-slate-700">{info}</p>
  </div>
}

export default function WebsiteFillAssistant({session,applications}:Props){
  const [open,setOpen]=useState(false);
  const [chosen,setChosen]=useState('');
  const owner=validActor(session)?billingOwnerKey(session):null;
  const owned=applications.filter(a=>a.owner===session.userId&&uuid.test(a.id));
  const project=owned.find(p=>p.id===chosen);
  if(!owner)return null;
  const initial=project?initialFields(session,project):[];
  return <section data-seekoffer-fill className="mt-5 rounded-[24px] border border-brand/20 bg-white p-4 md:p-5" aria-label="寻鹿闪填">
    <button type="button" className="flex w-full items-center gap-3 text-left" onClick={()=>{setOpen(v=>!v);setChosen('')}} aria-expanded={open}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><PlugZap size={21}/></span>
      <span className="min-w-0 flex-1"><strong className="text-base text-ink">用寻鹿闪填准备报名</strong>
        <span className="mt-1 block text-sm text-slate-600">选择一项申请，核对后传给浏览器插件。</span></span>
      <ChevronDown size={21} className={open?'rotate-180 text-brand':'text-brand'}/>
    </button>
    {open&&<div className="mt-4 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <ShieldCheck size={16}/>请在插件和主站登录同一个寻鹿账号。
        <a href="/guide/fill-assistant/" target="_blank" rel="noopener noreferrer" className="text-brand underline">安装与使用说明</a>
      </div>
      {owned.length?<label className="mt-3 block text-sm font-semibold text-ink">要填报的申请
        <select data-fill-project className="mt-2 block w-full rounded-xl border border-slate-200 bg-white p-3 text-sm" value={project?.id||''} onChange={e=>setChosen(e.currentTarget.value)}>
          <option value="">选择已同步的申请项目</option>
          {owned.map(p=><option key={p.id} value={p.id}>{[p.school,p.department,p.title].filter(Boolean).join(' · ')}</option>)}
        </select></label>:<p className="mt-3 text-sm text-slate-600">当前筛选下没有已同步的申请。先从通知库添加项目，或手动录入后等待同步。</p>}
      {project&&<Transfer key={JSON.stringify([owner,project.id,initial])} owner={owner} project={project} session={session} initial={initial}/>}
    </div>}
  </section>
}
