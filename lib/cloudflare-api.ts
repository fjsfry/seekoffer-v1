'use client';

import { getClerk, getClerkToken } from './clerk-browser';

import { CloudflareApiError, siteRequest } from './site-http';
import { SITE_ROUTES } from './site-contract';
export { CloudflareApiError, cloudflareApiOrigin } from './site-http';

export function isCloudflareQuotaError(error: unknown): error is CloudflareApiError {
  return error instanceof CloudflareApiError && error.status === 402 && error.code === 'SERVICE_QUOTA_EXCEEDED';
}

export function cloudflareApiErrorMessage(error: unknown, fallback = '系统服务暂时不可用，请稍后重试。') {
  if (isCloudflareQuotaError(error)) {
    return '今日数据服务额度已用尽，资料已保留，服务会在额度恢复后自动继续。';
  }

  if (error instanceof CloudflareApiError && error.code === 'AUTH_REQUIRED') {
    return '登录状态已失效，请重新登录。';
  }

  if (error instanceof CloudflareApiError) {
    if (error.code === 'ACCOUNT_CONTEXT_CHANGED') return '登录账号已变化，请重新打开页面。';
    if (error.code === 'NOTICE_UNAVAILABLE') return '这条通知已下架或暂不可用。';
    if (error.code === 'REVISION_CONFLICT') return '记录已在其他设备修改，请重新同步后再编辑。';
    if (error.status === 429) return '操作过于频繁，请稍后再试。';
    if (error.status === 401) return '登录状态已失效，请重新登录。';
    if (error.status === 403)
      return error.code === 'ACCOUNT_BLOCKED'
        ? '当前账号暂时无法使用，请联系管理员。'
        : '当前账号没有执行此操作的权限。';
    if (error.code === 'NETWORK_UNAVAILABLE' || error.code === 'REQUEST_TIMEOUT') {
      return '连接暂时中断，请检查网络后重试。登录状态和已保存的数据不会因此清除。';
    }
    if (error.status >= 500) return '服务暂时繁忙，请稍后重试。';
  }

  return fallback;
}

export type SessionIdentity = { subject: string; sessionId: string };

function retryableRead(path: string, init: RequestInit) {
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'GET') return true;
  if (method !== 'POST' || typeof init.body !== 'string') return false;
  if (path !== SITE_ROUTES.admin && path !== SITE_ROUTES.membership) return false;
  try {
    const body = JSON.parse(init.body);
    return path === SITE_ROUTES.admin
      ? body.resource === 'me' && !body.action
      : ['get-entitlement', 'get-order', 'list-orders'].includes(body.action);
  } catch {
    return false;
  }
}

function backoff(signal?: AbortSignal | null) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, 400);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

export async function cloudflareRequest<T>(
  path: string,
  init: RequestInit = {},
  authenticated = false,
  options: { expectedAuth?: SessionIdentity } = {}
) {
  init.signal?.throwIfAborted();
  const headers = new Headers(init.headers);
  const clerk = authenticated ? await getClerk() : null;
  if (authenticated && (!clerk?.user || !clerk.session?.id)) throw new CloudflareApiError(401, 'AUTH_REQUIRED');
  const expected =
    options.expectedAuth ?? (clerk ? { subject: clerk.user!.id, sessionId: clerk.session!.id! } : null);
  const checkOwner = () => {
    init.signal?.throwIfAborted();
    if (
      expected &&
      (!expected.subject ||
        !expected.sessionId ||
        clerk?.user?.id !== expected.subject ||
        clerk.session?.id !== expected.sessionId)
    )
      throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
  };
  const canRetry = retryableRead(path, init);
  let refreshToken = false;
  for (let attempt = 0; ; attempt++) {
    checkOwner();
    if (expected && (attempt === 0 || refreshToken)) {
      const token = await getClerkToken({
        expectedSubject: expected.subject,
        expectedSessionId: expected.sessionId,
        skipCache: refreshToken
      }).catch((error) => {
        if (error instanceof Error && error.message === 'ACCOUNT_CONTEXT_CHANGED') {
          throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
        }
        throw error;
      });
      checkOwner();
      if (!token) throw new CloudflareApiError(401, 'AUTH_REQUIRED');
      headers.set('Authorization', 'Bearer ' + token);
    }
    try {
      const data = await siteRequest<T>(path, { ...init, headers }, (response) => response.json());
      checkOwner();
      return data;
    } catch (error) {
      checkOwner();
      if (
        !(error instanceof CloudflareApiError) ||
        !canRetry ||
        attempt ||
        error.retryAfter ||
        ['READ_BUDGET_EXHAUSTED', 'PUBLIC_REFRESH_IN_PROGRESS', 'API_ORIGIN_INVALID'].includes(error.code || '')
      )
        throw error;
      if (error.status === 401 && expected) refreshToken = true;
      else if ([0, 502, 503, 504].includes(error.status)) await backoff(init.signal);
      else throw error;
    }
  }
}

export async function bootstrapCloudflareIdentity() {
  return cloudflareRequest<{ ready: boolean }>('/v1/me/bootstrap', { method: 'POST', body: '{}' }, true);
}
