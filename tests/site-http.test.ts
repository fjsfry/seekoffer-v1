import { afterEach, expect, it, vi } from 'vitest';
import { cloudflareApiOrigin, siteRequest } from '../lib/site-http';
import { cloudflareRequest } from '../lib/cloudflare-api';
import { createResourcePayment, readResourceOrder, downloadResourceFile } from '../lib/resource-commerce-client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('uses a single origin and does not publish private requests to shared caches', async () => {
  vi.stubEnv('NEXT_PUBLIC_D1_API_URL', '');
  const send = vi.fn().mockResolvedValue(Response.json({ status: 'paid' }));
  vi.stubGlobal('fetch', send);
  await readResourceOrder('order', 'synthetic');
  expect(send).toHaveBeenCalledWith(
    cloudflareApiOrigin() + '/v1/resources/orders/order',
    expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  );
  vi.stubGlobal('window', { location: { hostname: 'localhost' } });
  expect(cloudflareApiOrigin()).toBe('http://127.0.0.1:8787');
  vi.stubEnv('NEXT_PUBLIC_D1_API_URL', 'https://migration.seekoffer.com.cn');
  expect(cloudflareApiOrigin()).toBe('http://127.0.0.1:8787');
});

it.each([
  'https://wrong.test',
  'http://migration.seekoffer.com.cn',
  'https://migration.seekoffer.com.cn/not-an-origin',
  'http://localhost:8787'
])('rejects an invalid deployed API override: %s', async (url) => {
  vi.stubGlobal('window', { location: { hostname: 'www.seekoffer.com.cn' } });
  vi.stubEnv('NEXT_PUBLIC_D1_API_URL', url);
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  await expect(readResourceOrder('order', 'synthetic')).rejects.toMatchObject({ code: 'API_ORIGIN_INVALID' });
  expect(send).not.toHaveBeenCalled();
});

it('never replays a payment and propagates the server diagnostic id', async () => {
  const send = vi
    .fn()
    .mockResolvedValue(
      Response.json({ error: 'UPSTREAM_UNAVAILABLE' }, { status: 503, headers: { 'X-Request-ID': 'trace' } })
    );
  vi.stubGlobal('fetch', send);
  await expect(createResourcePayment('order', 'synthetic', 'wx')).rejects.toMatchObject({
    status: 503,
    requestId: 'trace'
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not retry a busy notice endpoint with a server backoff', async () => {
  const send = vi
    .fn()
    .mockResolvedValue(
      Response.json({ error: 'READ_BUDGET_EXHAUSTED' }, { status: 503, headers: { 'Retry-After': '120' } })
    );
  vi.stubGlobal('fetch', send);
  await expect(cloudflareRequest('/v1/notices')).rejects.toMatchObject({ retryAfter: '120' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps the transport timeout even with an external cancellation signal', async () => {
  const c = new AbortController();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, { signal }) => {
      expect(signal).not.toBe(c.signal);
      return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    })
  );
  const keepAlive = setTimeout(() => c.abort(), 1000);
  try {
    await expect(siteRequest('/v1/notices', { signal: c.signal }, (r) => r.json(), 10)).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT'
    });
    expect(c.signal.aborted).toBe(false);
  } finally {
    clearTimeout(keepAlive);
  }
});

it('never saves a proxy HTML page as a paid file', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('<html>', { headers: { 'content-type': 'text/html' } }))
  );
  await expect(downloadResourceFile('id', 'synthetic')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});
