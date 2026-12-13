import {adminRoute} from './admin-routes.ts';
import {resourceRoute} from './resource-routes.ts';
import {MAIN,resolveSnapshotOwner} from './snapshot-owner.ts';
import type {SnapshotEnv,VerifiedIdentity} from './runtime.ts';
export {resolveSnapshotOwner} from './snapshot-owner.ts';
export type {SnapshotEnv} from './runtime.ts';
import {ApiError,verifyIdentity,verifyNativeOAuth,type AuthConfig} from './auth.ts';
import {boundedBody,only,parseRow,profileFields} from './request-contract.ts';
import {meterDatabase} from './metered-d1.ts';
import {edgeCacheStore,edgeCacheHit,edgeCachePut,publicEdgeCache,publicNoticeCacheKey} from './edge-cache.ts';
import {workspaceRoute} from './workspace-routes.ts';
import {noticeRoute} from './notice-routes.ts';
import {SITE_ROUTES} from '../../../lib/site-contract';
import {applyJianPayNotification} from './payments/payment-state.ts';
import {bootstrapIdentity} from './identity-bootstrap.ts';
import {readCommunity,communityOwnerAction,submitCommunityReport} from './community.ts';
import {readNoticeOverrides,readOverrideDetail} from './notice-overrides.ts';
import {recoverLegacyApplications} from './legacy-recovery.ts';
import {ingestNotices,requireIngestSecret} from './ingest-notices.ts';
import {billingAction,billingPlans} from './billing.ts';
import {licenseAction} from './license.ts';
import {accountEntitlementAction} from './account-entitlement.ts';
import {commercialAction,type CommercialOwner} from './payments/commercial-api.ts';
import {readClerkUser} from './identity-bootstrap.ts';
import {recordPageview} from './analytics.ts';
import {productLink} from './product-links.ts';
import {recordDownload} from './download-analytics.ts';
import {publicationAction,requireWechatLedger} from './wechat-publications.ts';
import {accountDeletionAction} from './account-deletion.ts';
import {applyResourceJianPayNotification,readOwnedResources} from './resource-commerce.ts';
import {readBudgetReset,readScanBudget,scanBudgetLimit,quotaPauseUntil,READINESS_SQL} from './d1-read-budget.ts';
function fillSessionWritesEnabled(env:SnapshotEnv){return env.MODE==='local'?env.FILL_SESSION_WRITES_ENABLED!=='false':env.FILL_SESSION_WRITES_ENABLED==='true';}
let publicD1QuotaBackoffUntil=0;
function isPublicD1Read(path:string,method:string){
  if(!['GET','HEAD','POST'].includes(method))return false;
  return path==='/v1/notices'||path.startsWith('/v1/notices/')||path==='/v1/product-link'||path==='/v1/resources/products'||path.startsWith('/v1/resources/products/')||path===SITE_ROUTES.plans||path==='/v1/community/posts'||path==='/v1/community/comments'||path==='/v1/notices/by-ids'||path==='/v1/public/notice-overrides'||path==='/v1/public/notice-detail';
}
function markPublicD1QuotaBackoff(){publicD1QuotaBackoffUntil=Math.max(publicD1QuotaBackoffUntil,Date.now()+60000);}
async function privateProfileCacheKey(identity:{issuer:string;subject:string}){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity.issuer+'|'+identity.subject));
 const key=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
 return new Request('https://profile-cache.seekoffer.invalid/'+key,{method:'GET'});
}
type IdentityVerifier=(token:string,env:AuthConfig)=>Promise<VerifiedIdentity>;
export function createSnapshotWorker(verifier:IdentityVerifier=verifyIdentity,clerkFetch:typeof fetch=fetch){
 return {async fetch(request:Request,env:SnapshotEnv):Promise<Response>{
  const usage={queries:0,rowsRead:0,rowsWritten:0};env={...env,CORE:meterDatabase(env.CORE,usage,env)};
  let previewIdentity:{issuer:string;subject:string}|null=null;
  const requestId=crypto.randomUUID(),url=new URL(request.url),origin=request.headers.get('origin');
  const clientKind=request.headers.get('x-seekoffer-client');
  const identify=(token:string)=>clientKind==='desktop-pkce'||clientKind==='extension-pkce'?verifyNativeOAuth(token,env,clerkFetch,clientKind==='extension-pkce'?'extension':'desktop'):verifier(token,env);
  const licenseOrigin=url.pathname.replace(/\/$/,'')==='/v1/license-entitlement'&&Boolean(origin&&/^chrome-extension:\/\/[a-p]{32}$/.test(origin));
  const extensionOrigin=Boolean(origin&&/^chrome-extension:\/\/[a-p]{32}$/.test(origin)&&(clientKind==='extension-pkce'||request.method==='OPTIONS'&&request.headers.get('access-control-request-headers')?.toLowerCase().includes('x-seekoffer-client')));
   const allowed=env.ALLOWED_ORIGINS.split(',').map(s=>s.trim()).filter(Boolean);const cors:Record<string,string>=origin&&(allowed.includes(origin)||licenseOrigin||extensionOrigin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Expose-Headers':'X-Request-ID,X-D1-Queries,X-D1-Rows-Read,X-D1-Rows-Written,X-Edge-Cache,Retry-After',Vary:'Origin'}:{};
  const response=(body:unknown,status=200,extra:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Request-ID':requestId,'X-D1-Queries':String(usage.queries),'X-D1-Rows-Read':String(usage.rowsRead),'X-D1-Rows-Written':String(usage.rowsWritten),...cors,...extra}});
  try{
   if(!['local','preview','production'].includes(env.MODE))throw new ApiError(503,'MODE_NOT_CONFIGURED');
   if(env.MODE==='local'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new ApiError(503,'LOCAL_ONLY');
   if(origin&&!allowed.includes(origin)&&!licenseOrigin&&!extensionOrigin)throw new ApiError(403,'ORIGIN_NOT_ALLOWED');
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Cache-Control':'no-store','Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type,X-Preview-Access,X-Seekoffer-Client,X-Resource-Access-Token,X-Workspace-Owner'}});
   if(env.MODE==='preview'){
    if(!env.PREVIEW_ACCESS_TOKEN||env.PREVIEW_ACCESS_TOKEN.length<32)throw new ApiError(503,'PREVIEW_AUTH_NOT_CONFIGURED');
    const hash=(s:string)=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));const [a,b]=await Promise.all([hash(request.headers.get('x-preview-access')||''),hash(env.PREVIEW_ACCESS_TOKEN)]);let difference=0;new Uint8Array(a).forEach((n,i)=>difference|=n^new Uint8Array(b)[i]);
    if(difference){
     const bearer=request.headers.get('authorization')||'';
     if(url.origin!=='https://migration.seekoffer.com.cn'||!url.pathname.startsWith('/v1/me/')||!bearer.startsWith('Bearer '))throw new ApiError(401,'PREVIEW_ACCESS_REQUIRED');
     previewIdentity=await identify(bearer.slice(7));
    }
    }
   const path=url.pathname.replace(/\/$/,'').replace(/^\/api\/public\/notices/,'/v1/notices');
   if(path==='/v1/internal/d1-status'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(origin||env.MODE==='preview'||env.INGEST_ENABLED!=='true')throw new ApiError(403,'SERVER_JOB_ONLY');
    await requireIngestSecret(request,env.SEEKOFFER_INGEST_SECRET);
    if(quotaPauseUntil(env))throw new ApiError(402,'SERVICE_QUOTA_EXCEEDED');
    const probe=await env.CORE.prepare(READINESS_SQL).all();
    if(!probe.results.length||!(probe.meta.rows_read>0))throw new ApiError(503,'D1_READINESS_NOT_PROVEN');
    const writeProbe=await env.CORE.prepare("INSERT INTO _runtime_state(key,value) VALUES('d1_readiness_probe',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(new Date().toISOString()).run();
    if(!(writeProbe.meta.rows_written>0))throw new ApiError(503,'D1_WRITE_READINESS_NOT_PROVEN');
    const budget=await readScanBudget(env.CORE,env);
    return response({available:true,probeRowsRead:probe.meta.rows_read,probeRowsWritten:writeProbe.meta.rows_written,budget,checkedAt:new Date().toISOString()});
   }
   if(isPublicD1Read(path,request.method)&&(publicD1QuotaBackoffUntil>Date.now()||quotaPauseUntil(env))){
    // A D1 outage must not block an existing edge entry or extend itself on
    // every rejected request. Only a real database quota error starts a lease.
    if(request.method==='GET'){
     const scope=path==='/v1/product-link'?'product-link':path==='/v1/resources/products'?'resource-products':path.startsWith('/v1/resources/products/')?'resource-product':path===SITE_ROUTES.plans?'billing-plans':path.startsWith('/v1/community/')?'community':path.startsWith('/v1/notices/')?'notice-detail':null;
     const key=path==='/v1/notices'?publicNoticeCacheKey(request,origin):scope?publicEdgeCache(request,origin,scope):null;
     if(key){const hit=await edgeCacheHit(edgeCacheStore(),key,requestId);if(hit)return hit;}
    }
    return response({error:'SERVICE_QUOTA_EXCEEDED',requestId},402,{'Retry-After':String(Math.max(1,Math.ceil((publicD1QuotaBackoffUntil-Date.now())/1000)))});
   }
   if(path==='/v1/internal/wechat-publications'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(origin||env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(403,'SERVER_JOB_ONLY');
    await requireWechatLedger(request,env);
    return response(await publicationAction(env.CORE,await boundedBody(request,524288)));
   }
   if(path===SITE_ROUTES.downloadAttempt){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(!origin||!allowed.includes(origin))throw new ApiError(403,'ORIGIN_NOT_ALLOWED');
    if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'DOWNLOAD_ANALYTICS_MAINTENANCE');
    return response(await recordDownload(env.CORE,await boundedBody(request,1024),env));
   }
   if(path==='/v1/analytics'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(!origin||!allowed.includes(origin))throw new ApiError(403,'ORIGIN_NOT_ALLOWED');
    if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'ANALYTICS_MAINTENANCE');
    return response(await recordPageview(env.CORE,await boundedBody(request,8192),env));
   }
   if(path==='/v1/product-link'){
    if(!['GET','HEAD'].includes(request.method))throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const cacheable=request.method==='GET',edgeCache=cacheable?edgeCacheStore():null,cacheKey=cacheable?publicEdgeCache(request,origin,'product-link'):null;
    if(cacheKey){const hit=await edgeCacheHit(edgeCache,cacheKey,requestId);if(hit)return hit;}
    const link=await productLink(env.CORE,request,env.PAYMENT_PROCESSING_ENABLED==='true'&&env.PAYMENT_CHECKOUT_ENABLED==='true');
    if(url.searchParams.get('format')!=='json'&&link.enabled&&link.destinationUrl){
     const redirected=new Response(null,{status:302,headers:Object.fromEntries([...response(null).headers,['Location',link.destinationUrl],['Referrer-Policy','no-referrer']])});
     return cacheKey?edgeCachePut(edgeCache,cacheKey,redirected,60,600):redirected;
    }
    const result=response(link);if(cacheKey)return edgeCachePut(edgeCache,cacheKey,result,60,600);return request.method==='HEAD'?new Response(null,{status:result.status,headers:result.headers}):result;
   }
   if(path==='/v1/internal/ingest-notices'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true'||env.INGEST_ENABLED!=='true')throw new ApiError(503,'INGEST_MAINTENANCE');
    await requireIngestSecret(request,env.SEEKOFFER_INGEST_SECRET);
    if(quotaPauseUntil(env))throw new ApiError(402,'SERVICE_QUOTA_EXCEEDED');
    return response(await ingestNotices(env.CORE,await boundedBody(request,524288)));
   }
   if(env.PUBLIC_READ_ENABLED==='false'&&path.startsWith('/v1/notices'))throw new ApiError(503,'PUBLIC_DATA_SERVED_BY_WEBSITE');
   if(path==='/v1/payments/jianpay/notify'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.MODE==='preview'||env.PAYMENT_PROCESSING_ENABLED!=='true'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'PAYMENT_PROCESSING_DISABLED');
    if(!env.JIANPAY_CLIENT_NO||!env.JIANPAY_MERCHANT_KEY)throw new ApiError(503,'PAYMENT_CONFIGURATION_PENDING');
    const payload=await boundedBody(request,16384);
    if(typeof payload.merchantOrderNo==='string'&&payload.merchantOrderNo.startsWith('RCP'))await applyResourceJianPayNotification(env.CORE,payload,{clientNo:env.JIANPAY_CLIENT_NO,merchantKey:env.JIANPAY_MERCHANT_KEY});
    else await applyJianPayNotification(env.CORE,payload,{clientNo:env.JIANPAY_CLIENT_NO,merchantKey:env.JIANPAY_MERCHANT_KEY});
    const headers=new Headers(response(null).headers);headers.set('Content-Type','text/plain; charset=utf-8');return new Response('success',{status:200,headers});
   }
   if(path.startsWith('/v1/resources/')){
     return await resourceRoute({env,request,path,response,identify},requestId);
   }
   if(path==='/v1/commercial-order'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const body=await boundedBody(request,4096);
    if(body.action!=='status'&&(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true'||env.PAYMENT_PROCESSING_ENABLED!=='true'||env.PAYMENT_CHECKOUT_ENABLED!=='true'))throw new ApiError(503,'NEW_PURCHASES_DISABLED');
    if(body.action!=='status'&&(!origin||!allowed.includes(origin)))throw new ApiError(403,'ORIGIN_NOT_ALLOWED');
    const bearer=request.headers.get('authorization');let owner:CommercialOwner|null=null;
    if(bearer){if(!bearer.startsWith('Bearer '))throw new ApiError(401,'AUTH_REQUIRED');const identity=await identify(bearer.slice(7));const userId=await resolveSnapshotOwner(env.CORE,identity);let email='';
     if(body.action==='create_account'){const user=await readClerkUser(identity,env,clerkFetch);email=user.email_addresses.find(e=>e.id===user.primary_email_address_id)?.email_address||'';}
     owner={userId,verifiedEmail:email,sourceRef:MAIN};
    }
    return response(await commercialAction(env.CORE,body,owner,env,origin||'',clerkFetch));
   }
   if(path==='/v1/license-entitlement'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true'||env.LICENSE_ENABLED!=='true')throw new ApiError(503,'LICENSE_MAINTENANCE');
    const body=await boundedBody(request,4096),ip=env.MODE==='local'?'synthetic-local':request.headers.get('cf-connecting-ip');if(!ip)throw new ApiError(503,'LICENSE_GUARD_UNAVAILABLE');
    const result=await licenseAction(env.CORE,body,env.PREVIEW_ACCESS_TOKEN,ip,Number(env.LICENSE_ATTEMPTS_PER_DAY||100));return response(result,['activate','renew'].includes(String(body.action))&&!result.active?400:200);
   }
   if(path==='/health')return response({status:'ok',backend:'d1',mode:env.MODE,migrationComplete:true,businessWritesEnabled:env.BUSINESS_WRITES_ENABLED==='true',fillSessionWritesEnabled:fillSessionWritesEnabled(env),scanBudgetEnabled:env.D1_READ_BUDGET_ENABLED==='true',scanRowsPerDay:env.D1_READ_BUDGET_ENABLED==='true'?scanBudgetLimit(env):null});
   if(path===SITE_ROUTES.plans){
    if(request.method!=='GET')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const edgeCache=edgeCacheStore(),cacheKey=publicEdgeCache(request,origin,'billing-plans'),hit=await edgeCacheHit(edgeCache,cacheKey,requestId);if(hit)return hit;
    return edgeCachePut(edgeCache,cacheKey,response(await billingPlans(env.CORE)),300,600);
   }
   if(path==='/v1/billing/consume'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'MIGRATION_READ_ONLY');
    // Legacy capability-only consumption is retired. Use authenticated /v1/me/billing.
    throw new ApiError(401,'AUTHENTICATED_BOUND_FILL_REQUIRED');
   }
   if(path==='/v1/public/notice-overrides'&&request.method==='GET')return response(await readNoticeOverrides(env.CORE,url.searchParams));
   if(path==='/v1/public/notice-detail'&&request.method==='GET')return response(await readOverrideDetail(env.CORE,url.searchParams.get('id')||''));
   if(path==='/v1/community/posts'||path==='/v1/community/comments'){
    if(request.method!=='GET')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const edgeCache=edgeCacheStore(),cacheKey=publicEdgeCache(request,origin,'community'),hit=await edgeCacheHit(edgeCache,cacheKey,requestId);if(hit)return hit;
    return edgeCachePut(edgeCache,cacheKey,response(await readCommunity(env.CORE,path,url.searchParams)),30,60);
   }
   if(path==='/v1/community/report'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.BUSINESS_WRITES_ENABLED!=='true'||env.MODE==='preview'||(env.MODE!=='local'&&env.OPERATIONS_WRITES_ENABLED!=='true'))throw new ApiError(503,'OPERATIONS_MAINTENANCE');
    const bearer=request.headers.get('authorization');let owner:string|null=null,anonymousKey:string|undefined;
    if(bearer){if(!bearer.startsWith('Bearer '))throw new ApiError(401,'AUTH_REQUIRED');owner=await resolveSnapshotOwner(env.CORE,await identify(bearer.slice(7)));}
    else{
     const ip=env.MODE==='local'?'synthetic-local-ip':request.headers.get('cf-connecting-ip');if(!ip||!env.PREVIEW_ACCESS_TOKEN)throw new ApiError(503,'REPORT_GUARD_UNAVAILABLE');
     const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.PREVIEW_ACCESS_TOKEN),{name:'HMAC',hash:'SHA-256'},false,['sign']);const hash=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('community-report:'+ip+':'+new Date().toISOString().slice(0,13))));anonymousKey='report-'+[...hash].map(b=>b.toString(16).padStart(2,'0')).join('');
    }
    return response(await submitCommunityReport(env.CORE,await boundedBody(request,4096),owner,anonymousKey));
   }
   if(path===SITE_ROUTES.admin||path.startsWith(SITE_ROUTES.admin+'/')){
     return await adminRoute({env,request,path,response,identify},clerkFetch);
   }
   if(path===SITE_ROUTES.notices||path.startsWith(SITE_ROUTES.notices+'/')){
    return await noticeRoute(request,env.CORE,path,origin,requestId,response);
   }
   if(!path.startsWith('/v1/me/'))throw new ApiError(501,'ROUTE_NOT_YET_MIGRATED');
   const bearer=request.headers.get('authorization')||'';if(!bearer.startsWith('Bearer '))throw new ApiError(401,'AUTH_REQUIRED');
   const identity=previewIdentity||await identify(bearer.slice(7));
   if(path==='/v1/me/bootstrap'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'MIGRATION_READ_ONLY');
    only(await boundedBody(request,128),[]);
    const result=await bootstrapIdentity(env.CORE,identity,env,clerkFetch);
    const owner=await resolveSnapshotOwner(env.CORE,identity);
    if(owner!==result.userId)throw new ApiError(409,'IDENTITY_MAPPING_INCOMPLETE');
    return response({ready:true},200);
   }
   if(path===SITE_ROUTES.profile&&request.method==='GET'){
    // Profile reads are needed during every session hydration. Keep the last
    // verified profile at the edge so a D1 daily-limit incident does not turn
    // an otherwise valid Clerk session into a login failure. The cache key is
    // derived from the verified Clerk identity and never contains profile data.
    const profileCache=typeof caches!=='undefined'?(caches as CacheStorage & {default:Cache}).default:null;
    const profileKey=await privateProfileCacheKey(identity);
    let cached:Response|undefined;
    try{cached=await profileCache?.match(profileKey);}catch{/* Cache is optional. */}
    try{
     const owner=await resolveSnapshotOwner(env.CORE,identity);
     const row=await env.CORE.prepare('SELECT id,'+profileFields.join(',')+',sync_revision FROM main__profiles WHERE id=?').bind(owner).first();
     const fresh=response(row,200,{'X-Profile-Cache':'MISS'});
     if(profileCache&&row){
      const headers=new Headers({'Cache-Control':'private,max-age=300','Content-Type':'application/json;charset=utf-8'});
      try{await profileCache.put(profileKey,new Response(JSON.stringify(row),{status:200,headers}));}catch{/* Cache is optional. */}
    }
     return fresh;
    }catch(error){
     if(cached&&(!(error instanceof ApiError)||error.status>=500||error.message==='SERVICE_QUOTA_EXCEEDED')){
      const body=await cached.json().catch(()=>null);
      if(body&&typeof body==='object')return response(body,200,{'X-Profile-Cache':'STALE'});
     }
     throw error;
    }
   }
   const owner=await resolveSnapshotOwner(env.CORE,identity);
   if(path==='/v1/me/resources'&&request.method==='GET')return response(await readOwnedResources(env.CORE,owner));
   if(path==='/v1/me/account-deletion'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const body=await boundedBody(request,1024);
    if(body.action==='request'&&(env.MODE==='preview'||env.BUSINESS_WRITES_ENABLED!=='true'))throw new ApiError(503,'MIGRATION_READ_ONLY');
    return response(await accountDeletionAction(env.CORE,owner,identity,body,env,clerkFetch));
   }
   if(path==='/v1/me/autofill-entitlement'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    // Code-based licenses and account grants have separate production cutover flags.
    return response(await accountEntitlementAction(env.CORE,owner,await boundedBody(request,2048),env.MODE!=='preview'&&env.BUSINESS_WRITES_ENABLED==='true'&&env.ACCOUNT_ENTITLEMENT_ENABLED==='true'));
   }
   if(path===SITE_ROUTES.membership){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const body=await boundedBody(request,4096);
    // Deploy the account-bound protocol with this narrow maintenance gate closed
    // before applying 0016. Billing reads and other business writes stay available;
    // production cannot accidentally open filling when this setting is absent.
    if((body.action==='prepare-fill-session'||body.action==='consume-fill-session')&&!fillSessionWritesEnabled(env))throw new ApiError(503,'FILL_AUTHORIZATION_MAINTENANCE');
    return response(await billingAction(env.CORE,owner,body,env.MODE!=='preview'&&env.BUSINESS_WRITES_ENABLED==='true'));
   }
   const workspace=await workspaceRoute(request,env.CORE,owner,path,env.BUSINESS_WRITES_ENABLED==='true'&&env.MODE!=='preview',response);
   if(workspace)return workspace;
   if(request.method!=='GET'&&env.BUSINESS_WRITES_ENABLED!=='true')throw new ApiError(503,'MIGRATION_READ_ONLY');
   if(path==='/v1/me/legacy-applications'){
    if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
    if(env.MODE==='preview')throw new ApiError(503,'MIGRATION_READ_ONLY');
    return response(await recoverLegacyApplications(env.CORE,owner,await boundedBody(request,262144)));
   }
   if(path.startsWith('/v1/me/community/')){if(request.method!=='GET'&&env.MODE!=='local'&&env.OPERATIONS_WRITES_ENABLED!=='true')throw new ApiError(503,'OPERATIONS_MAINTENANCE');return response(await communityOwnerAction(env.CORE,owner,path,request));}
   if(path==='/v1/me/vault'){
    if(request.method==='DELETE'){
     const body=await boundedBody(request,256);only(body,['expectedRevision']);if(typeof body.expectedRevision!=='string'||!/^[0-9a-f-]{36}$/i.test(body.expectedRevision))throw new ApiError(400,'INVALID_VAULT_REVISION');
     const removed=await env.CORE.prepare('DELETE FROM main__user_vaults WHERE user_id=? AND revision=? RETURNING revision').bind(owner,body.expectedRevision).first();if(!removed)throw new ApiError(409,'VAULT_REVISION_CONFLICT');return response({deleted:true});
    }
    if(request.method==='GET'){const row=await env.CORE.prepare('SELECT encrypted_payload,revision,schema_version,updated_at FROM main__user_vaults WHERE user_id=?').bind(owner).first<Record<string,unknown>>();return response(row?parseRow(row):null);}
    if(request.method==='PUT'){
     const body=await boundedBody(request,2050000);only(body,['expectedRevision','revision','encryptedPayload','schemaVersion']);
     const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
     if(!uuid(body.revision)||(body.expectedRevision!==null&&!uuid(body.expectedRevision))||body.revision===body.expectedRevision)throw new ApiError(400,'INVALID_VAULT_REVISION');
     if(!Number.isInteger(body.schemaVersion)||Number(body.schemaVersion)<1||Number(body.schemaVersion)>32767)throw new ApiError(400,'INVALID_SCHEMA_VERSION');
     const payload=body.encryptedPayload;if(!payload||Array.isArray(payload)||typeof payload!=='object'||(payload as Record<string,unknown>).algorithm!=='AES-GCM-256')throw new ApiError(400,'INVALID_ENCRYPTED_PAYLOAD');
     const json=JSON.stringify(payload);if(new TextEncoder().encode(json).byteLength>2040000)throw new ApiError(413,'VAULT_TOO_LARGE');
     const now=new Date().toISOString();
     const row=body.expectedRevision===null?
      await env.CORE.prepare('INSERT INTO main__user_vaults(user_id,encrypted_payload,revision,schema_version,updated_at) VALUES(?,?,?,?,?) RETURNING revision').bind(owner,json,body.revision,body.schemaVersion,now).first():
      await env.CORE.prepare('UPDATE main__user_vaults SET encrypted_payload=?,revision=?,schema_version=?,updated_at=? WHERE user_id=? AND revision=? RETURNING revision').bind(json,body.revision,body.schemaVersion,now,owner,body.expectedRevision).first();
     if(!row)throw new ApiError(409,'VAULT_REVISION_CONFLICT');return response(row,body.expectedRevision===null?201:200);
    }
   }
   throw new ApiError(501,'ROUTE_NOT_YET_MIGRATED');
   }catch(error){
    if(error instanceof ApiError){if(error.message==='SERVICE_QUOTA_EXCEEDED')markPublicD1QuotaBackoff();return response({error:error.message,requestId},error.status,error.message==='READ_BUDGET_EXHAUSTED'?{'Retry-After':String(Math.max(1,Math.ceil((readBudgetReset()-Date.now())/1000)))}:error.status===503?{'Retry-After':'15'}:error.message==='SERVICE_QUOTA_EXCEEDED'?{'Retry-After':'60'}:{});}
    const message=error instanceof Error?error.message:'';
    if(message.includes('ACCOUNT_CLOSED'))return response({error:'ACCOUNT_BLOCKED',requestId},403);
    if(/UNIQUE constraint failed: main__(user_vaults|workbench_states)\./.test(message))return response({error:'REVISION_CONFLICT',requestId},409);
    if(/daily.*limit|quota.*exceed|exceed.*quota|D1.*limit/i.test(message)){markPublicD1QuotaBackoff();return response({error:'SERVICE_QUOTA_EXCEEDED',requestId},402,{'Retry-After':'60'});}
    return response({error:'SERVICE_UNAVAILABLE',requestId},503,{'Retry-After':'15'});
   }
 }};
}
export default createSnapshotWorker();
