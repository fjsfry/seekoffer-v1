import { noticeSql } from './notice-sql.ts';

// The cache is opt-in for anonymous public GETs. A caller adding credentials
// later must not silently change the privacy of an existing cached route.
function isSharedRead(request: Request, url: URL) {
  return (
    request.method === 'GET' &&
    !['authorization', 'cookie', 'x-resource-access-token', 'x-preview-access', 'x-workspace-owner'].some((name) =>
      request.headers.has(name)
    ) &&
    ![...url.searchParams.keys()].some((name) => /^(?:access_?token|token|authorization)$/i.test(name))
  );
}

export function publicNoticeCacheKey(request: Request, origin: string | null) {
  const url = new URL(request.url);
  if (!isSharedRead(request, url)) return null;
  const query = noticeSql(url.searchParams);
  url.search = new URLSearchParams({ query: query.pageKey }).toString();
  // CORS is part of the cached response, so keep the small set of allowed
  // browser origins in separate edge-cache entries.
  url.searchParams.set('__edge_origin', origin || 'none');
  return new Request(url.toString(), { method: 'GET' });
}
type EdgeCache = Cache;
export function publicEdgeCache(request: Request, origin: string | null, scope: string) {
  const url = new URL(request.url);
  if (!isSharedRead(request, url)) return null;
  // Cache keys are private to a public route and origin. Never include an
  // Authorization-bearing request in this helper.
  url.searchParams.set('__edge_scope', scope);
  url.searchParams.set('__edge_origin', origin || 'none');
  return new Request(url.toString(), { method: 'GET' });
}
export function edgeCacheStore() {
  return typeof caches !== 'undefined' ? (caches as CacheStorage & { default: EdgeCache }).default : null;
}
export async function edgeCacheHit(cache: EdgeCache | null, key: Request | null, requestId: string) {
  if (!cache || !key) return null;
  try {
    const hit = await cache.match(key);
    if (!hit) return null;
    const headers = new Headers(hit.headers);
    headers.set('X-Edge-Cache', 'HIT');
    headers.set('X-Request-ID', requestId);
    headers.set('X-D1-Queries', '0');
    headers.set('X-D1-Rows-Read', '0');
    headers.set('X-D1-Rows-Written', '0');
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  } catch {
    return null;
  }
}
export async function edgeCachePut(
  cache: EdgeCache | null,
  key: Request | null,
  fresh: Response,
  browserSeconds: number,
  edgeSeconds: number
) {
  if (!cache || !key || fresh.headers.has('set-cookie') || ![200, 302].includes(fresh.status)) return fresh;
  const headers = new Headers(fresh.headers);
  headers.set(
    'Cache-Control',
    `public,max-age=${browserSeconds},s-maxage=${edgeSeconds},stale-while-revalidate=60`
  );
  headers.set('X-Edge-Cache', 'MISS');
  const cacheable = new Response(fresh.body, { status: fresh.status, statusText: fresh.statusText, headers });
  try {
    await cache.put(key, cacheable.clone());
  } catch {
    /* Cache is optional; do not fail a successful D1 response. */
  }
  return cacheable;
}
