import { PRODUCTION_API_ORIGIN } from './site-contract';

export class CloudflareApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly requestId = '',
    readonly retryAfter: string | null = null
  ) {
    super(code || 'CLOUDFLARE_API_REQUEST_FAILED');
    this.name = 'CloudflareApiError';
  }
}

export async function readFillAvailability(signal: AbortSignal) {
  const response = await fetch(PRODUCTION_API_ORIGIN + '/health', {
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)])
  });
  const status = await response.json();
  if (!response.ok || status?.mode !== 'production' || typeof status.fillSessionWritesEnabled !== 'boolean') {
    throw new CloudflareApiError(502, 'INVALID_RESPONSE');
  }
  return status.fillSessionWritesEnabled && status.businessWritesEnabled === true;
}

function isLocal(hostname: string) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function cloudflareApiOrigin() {
  const configured = process.env.NEXT_PUBLIC_D1_API_URL?.trim();
  const local = typeof window !== 'undefined' && isLocal(window.location?.hostname);
  if (!configured) return local ? 'http://127.0.0.1:8787' : PRODUCTION_API_ORIGIN;

  let url: URL | undefined;
  try {
    url = new URL(configured);
  } catch {
    /* Reject malformed overrides below. */
  }
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.origin !== PRODUCTION_API_ORIGIN &&
      !(
        isLocal(url.hostname) &&
        (local || typeof window === 'undefined') &&
        ['https:', 'http:'].includes(url.protocol)
      ))
  ) {
    throw new CloudflareApiError(503, 'API_ORIGIN_INVALID');
  }
  // A production export opened on loopback must still target local data.
  return local && url.origin === PRODUCTION_API_ORIGIN ? 'http://127.0.0.1:8787' : url.origin;
}

// One attempt, including reading the body. Only the caller knows if replay is safe.
export async function siteRequest<T>(
  path: string,
  init: RequestInit,
  decode: (response: Response) => Promise<T>,
  timeoutMs = 15000
): Promise<T> {
  init.signal?.throwIfAborted();
  const origin = cloudflareApiOrigin();
  if (!path.startsWith('/v1/') || new URL(path, origin).origin !== origin) {
    throw new CloudflareApiError(400, 'API_PATH_INVALID');
  }
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const timer = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timer]) : timer;
  let requestId = '';
  try {
    const response = await fetch(origin + path, {
      ...init,
      headers,
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: headers.has('Authorization') || headers.has('X-Resource-Access-Token') ? 'no-store' : init.cache
    });
    requestId = response.headers.get('X-Request-ID') || '';
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      throw new CloudflareApiError(
        response.status,
        typeof body?.error === 'string' ? body.error : undefined,
        requestId,
        response.headers.get('Retry-After')
      );
    }
    const result = await decode(response);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    init.signal?.throwIfAborted();
    if (timer.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
      throw new CloudflareApiError(0, 'REQUEST_TIMEOUT', requestId);
    }
    if (error instanceof SyntaxError) throw new CloudflareApiError(502, 'INVALID_RESPONSE', requestId);
    if (error instanceof TypeError) throw new CloudflareApiError(0, 'NETWORK_UNAVAILABLE', requestId);
    throw error;
  }
}
