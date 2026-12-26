'use client';
import { CloudflareApiError, cloudflareRequest } from './cloudflare-api';
import { SITE_ROUTES } from './site-contract';
import { clerkIssuer } from './clerk-browser';
import { getUserSession, watchUserSession, type UserSession } from './user-session';
import { OwnedRequestCache } from './owned-request-cache';
import { getMembershipSnapshot, publishMembership, emptyMembershipSnapshot } from './pro-membership-state';
import { normalizeBillingCatalog, normalizeMembership, normalizeBillingOrder, normalizeOrdersPage,
  type BillingEntitlementResponse, type BillingProvider, type BillingOrder, type BillingFillUsage } from './pro-contract';
export * from './pro-contract';
export const FREE_FILL_SESSION_LIMIT = 3;
export type FillSessionAuthorizationResponse = { authorization: { token: string; verificationUrl: string; expiresAt: string }; fillUsage: BillingFillUsage };
export type FillBridgeGrantV1 = {
  protocol: 'seekoffer-fill/v1';
  grantId: string;
  userIdHash: string;
  applicationId: string;
  schoolId?: string;
  departmentId?: string;
  fieldIds: string[];
  issuedAt: string;
  expiresAt: string;
  nonce: string;
};
const boundFillErrorMessages: Record<string, string> = {
  account_context_changed: '登录账号已变化，请重新核对申请与字段后再发送。',
  fill_authorization_maintenance: '主站字段发送服务正在更新，请稍后重试。插件本地建档与填写仍可使用。',
  migration_read_only: '主站正在维护，请稍后重新发送。插件本地建档与填写仍可使用。',
  fill_request_conflict: '本次授权已创建，请重新确认后发起新授权。',
  invalid_fill_session: '本次安全授权无效，请重新确认申请与字段后再发送。',
  fill_session_grant_mismatch: '本次授权与确认内容不一致，请重新确认申请与字段后再发送。',
  fill_session_rate_or_conflict: '请求过于频繁或当前状态已变化，请稍等一分钟，再重新核对并发送。',
  fill_limit_reached: '本月资料传入次数已用完。',
  fill_session_rate_limited: '操作太频繁，请稍等一分钟再试。',
  fill_session_expired: '本次安全授权已过期，请回到寻鹿重新发送字段。',
  fill_session_invalid_token: '本次安全授权无效，请回到寻鹿重新发送字段。',
  fill_session_already_consumed: '本次字段已发送，请直接打开插件使用。',
  fill_session_account_mismatch: '主站与插件登录账号不一致，请切换为同一账号后重试。',
  fill_session_invalid_grant: '本次申请授权无效，请重新确认申请与字段后再发送。',
  fill_session_bound_grant_required: '本次授权缺少账号绑定，请更新插件并重新发送字段。',
  fill_session_application_not_found: '当前申请已失效或不属于此账号，请重新选择申请。',
  fill_session_duplicate_request: '本次授权已创建，请重新确认后发起新授权。',
};
export class BillingApiError extends Error {
  constructor(public code: string, public status: number, public traceId = '') {
    super((Object.hasOwn(boundFillErrorMessages, code.toLowerCase()) ? boundFillErrorMessages[code.toLowerCase()] : undefined) || (code === 'AUTH_REQUIRED' || status === 401 ? '登录状态已失效，请重新登录。'
      : code === 'PAYMENT_CONFIGURATION_PENDING' || code === 'PURCHASES_PAUSED' ? '暂时无法购买 Pro，你仍可使用现有功能。'
      : code === 'CATALOG_CHANGED' ? '方案信息已更新，请重新核对。'
      : code === 'ORDER_OUTCOME_UNKNOWN' ? '订单结果正在确认，请勿重复付款。请查看已有订单或联系客服。'
      : code === 'FILL_LIMIT_REACHED' ? '本月资料传入次数已用完。'
      : status === 404 ? '未找到这笔订单，请确认当前登录账号。'
      : '暂时无法读取信息，请重试。'));
    this.name = 'BillingApiError';
  }
}
export function billingOwnerKey(session: UserSession | null = getUserSession()): string | null {
  if (!session?.loggedIn || session.authProvider === 'anonymous' || !session.userId || !session.authSubject || !session.authSessionId) return null;
  const clerk = typeof window !== 'undefined' ? window.Clerk : null;
  if (!clerk?.session || clerk.session.id !== session.authSessionId || clerk.user?.id !== session.authSubject) return null;
  return JSON.stringify([clerkIssuer(), session.authSubject, session.authSessionId, session.userId]);
}
const membershipCache = new OwnedRequestCache<BillingEntitlementResponse>();
const privateRequests = new Set<AbortController>();
let observedOwner: string | null = null;
let watching = false;
function observeOwner() {
  const key = billingOwnerKey();
  if (key !== observedOwner) {
    observedOwner = key; membershipCache.select(key);
    publishMembership({ ...emptyMembershipSnapshot, ownerKey: key });
    privateRequests.forEach(controller => controller.abort()); privateRequests.clear();
  }
  return key;
}
function ensureWatcher() {
  if (!watching && typeof window !== 'undefined') { watching = true; watchUserSession(observeOwner); }
  return observeOwner();
}
async function invokeBillingApi(payload: Record<string, unknown>, options: { ownerKey?: string; signal?: AbortSignal } = {}): Promise<unknown> {
  const owner = ensureWatcher();
  if (!owner || options.ownerKey && options.ownerKey !== owner) throw new BillingApiError('AUTH_REQUIRED', 401);
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal, AbortSignal.timeout(15000)]) : AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
  privateRequests.add(controller);
  try {
    const current = getUserSession();
    if (!current?.authSubject || !current.authSessionId || billingOwnerKey(current) !== owner) {
      throw new BillingApiError('AUTH_REQUIRED', 401);
    }
    const result = await cloudflareRequest<unknown>(SITE_ROUTES.membership, {
      method: 'POST', body: JSON.stringify(payload), signal
    }, true, { expectedAuth: { subject: current.authSubject, sessionId: current.authSessionId } });
    if (owner !== observeOwner() || signal.aborted) throw new DOMException('Account changed', 'AbortError');
    return result;
  } catch (error) {
    if (error instanceof BillingApiError || error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new BillingApiError(error instanceof CloudflareApiError ? error.code || 'BILLING_UNAVAILABLE' : 'BILLING_UNAVAILABLE', error instanceof CloudflareApiError ? error.status : 503, error instanceof CloudflareApiError ? error.requestId : '');
  } finally { privateRequests.delete(controller); }
}
export async function fetchBillingPlans(signal?: AbortSignal) {
  try { return normalizeBillingCatalog(await cloudflareRequest<unknown>(SITE_ROUTES.plans, { signal, cache: 'no-cache' })); }
  catch { throw new BillingApiError('CATALOG_UNAVAILABLE', 503); }
}
export async function fetchBillingEntitlement(options: { force?: boolean; ownerKey?: string; signal?: AbortSignal } = {}) {
  const owner = ensureWatcher();
  if (!owner || options.ownerKey && options.ownerKey !== owner) throw new BillingApiError('AUTH_REQUIRED', 401);
  const current = getMembershipSnapshot();
  if (current.ownerKey !== owner || current.state !== 'ready' || options.force) publishMembership({ ownerKey: owner, state: 'loading', data: null, error: '' });
  try {
    const data = await membershipCache.read(owner, async signal => normalizeMembership(await invokeBillingApi({ action: 'get-entitlement' }, { ownerKey: owner, signal })), options.force);
    if (billingOwnerKey() === owner) publishMembership({ ownerKey: owner, state: 'ready', data, error: '' });
    return data;
  } catch (error) {
    if (billingOwnerKey() === owner) publishMembership({ ownerKey: owner, state: 'error', data: null, error: '暂时无法确认会员信息，请重试。' });
    throw error;
  }
}
export async function fetchBillingOrder(orderId: string, options: { ownerKey?: string; signal?: AbortSignal } = {}) {
  const result = await invokeBillingApi({ action: 'get-order', orderId }, options) as { order?: unknown };
  if (!result.order) throw new BillingApiError('ORDER_NOT_FOUND', 404);
  return normalizeBillingOrder(result.order);
}
export async function fetchBillingOrders(options: { ownerKey?: string; signal?: AbortSignal; cursor?: string | null } = {}) {
  return normalizeOrdersPage(await invokeBillingApi({ action: 'list-orders', ...(options.cursor ? { cursor: options.cursor } : {}) }, options));
}
export async function createBillingOrder(planId: string, provider: BillingProvider, options: {
  ownerKey: string; requestId: string; catalogVersion: string; termsVersion: string;
}): Promise<BillingOrder> {
  const response = await invokeBillingApi({ action: 'create-order', planId, provider, requestId: options.requestId,
    catalogVersion: options.catalogVersion, termsVersion: options.termsVersion }, { ownerKey: options.ownerKey }) as { order: unknown };
  return normalizeBillingOrder(response.order);
}
export async function prepareBillingFillSession(requestId: string, grant: FillBridgeGrantV1, options: { ownerKey?: string; signal?: AbortSignal } = {}) {
  // Deliberately copy only capability metadata. Form values and extra caller
  // properties must never cross the billing boundary.
  const response = await invokeBillingApi({
    action: 'prepare-fill-session',
    requestId,
    grant: {
      protocol: grant.protocol,
      grantId: grant.grantId,
      userIdHash: grant.userIdHash,
      applicationId: grant.applicationId,
      ...(grant.schoolId === undefined ? {} : { schoolId: grant.schoolId }),
      ...(grant.departmentId === undefined ? {} : { departmentId: grant.departmentId }),
      fieldIds: [...grant.fieldIds],
      issuedAt: grant.issuedAt,
      expiresAt: grant.expiresAt,
      nonce: grant.nonce
    }
  }, options) as FillSessionAuthorizationResponse;
  const authorization = response?.authorization;
  if (!authorization || typeof authorization !== 'object'
    || typeof authorization.token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(authorization.token)
    || authorization.verificationUrl !== 'https://migration.seekoffer.com.cn/v1/me/billing'
    || authorization.expiresAt !== grant.expiresAt
    || !Number.isFinite(Date.parse(authorization.expiresAt)) || Date.parse(authorization.expiresAt) <= Date.now()) {
    throw new BillingApiError('fill_session_bound_grant_required', 503);
  }
  return {
    authorization: {
      token: authorization.token,
      verificationUrl: authorization.verificationUrl,
      expiresAt: authorization.expiresAt
    },
    fillUsage: response.fillUsage
  };
}
export function clearBillingEntitlementCache() { membershipCache.clear(); publishMembership(emptyMembershipSnapshot); }
