import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStack } from './local-stack.mjs';

test('production Worker and local D1 serve the public catalog, honor CORS and keep live operations off', async () => {
  const { api, url, count } = await createLocalStack();
  try {
    const origin = 'http://127.0.0.1:3303';
    const request = (path) => fetch(new URL(path, url), { headers: { origin } });
    assert.equal(url.hostname, '127.0.0.1');
    const health = await (await request('/health')).json();
    assert.equal(health.mode, 'local');
    assert.equal(health.businessWritesEnabled, false);
    assert.equal(health.fillSessionWritesEnabled, false);
    for (const [suffix, status, reason] of [
      ['', 503, 'COMMERCE_MAINTENANCE'],
      ['/SO2026101012345678/payments', 503, 'NEW_PURCHASES_DISABLED'],
      ['/SO2026101012345678/reconcile', 503, 'PAYMENT_PROCESSING_DISABLED'],
      ['/SO2026101012345678/simulate-payment', 404, 'NOT_FOUND']
    ]) {
      const result = await fetch(new URL('/v1/resources/orders' + suffix, url), {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: '{}'
      });
      assert.equal(result.status, status, suffix);
      assert.equal((await result.json()).error, reason);
      assert.equal(result.headers.get('x-d1-rows-written'), '0');
    }
    const dev = await fetch(new URL('/health', url), { headers: { origin: 'http://127.0.0.1:3000' } });
    assert.equal(dev.headers.get('access-control-allow-origin'), 'http://127.0.0.1:3000');
    const feed = '/v1/notices?year=2026&pageSize=16&sort=publish';
    const response = await request(feed);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body).slice(0, 180));
    assert.equal(body.source, 'd1');
    assert.ok(count > 16);
    assert.equal(body.pagination.total, count);
    assert.equal(body.items.length, 16);
    assert.equal(body.sideData.latestProjects.length, 5);
    assert.deepEqual(
      body.sideData.latestProjects.map((item) => item.id),
      body.items.slice(0, 5).map((item) => item.id)
    );
    assert.ok(body.sideData.urgentProjects.every((item) => item.deadlineLevel !== 'expired'));
    const hit = await request(feed);
    assert.equal(hit.headers.get('x-edge-cache'), 'HIT');
    assert.equal(hit.headers.get('x-d1-rows-read'), '0');
    const warm = '/v1/billing/plans';
    assert.equal((await request(warm)).status, 200);
    for (const [path, headers] of [
      [feed, { authorization: 'Bearer local-test-only' }],
      [warm, { cookie: 'test=private' }],
      [warm, { 'x-resource-access-token': 'local-test-only' }],
      [warm + '?accessToken=test', {}]
    ]) {
      const result = await fetch(new URL(path, url), { headers: { origin, ...headers } });
      assert.equal(result.status, 200);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.equal(result.headers.get('x-edge-cache'), null);
    }
    assert.equal((await request(warm)).headers.get('x-edge-cache'), 'HIT');
    const details = await (await request('/v1/notices/' + body.items[0].id)).json();
    assert.equal(details.id, body.items[0].id);
    const plans = await (await request('/v1/billing/plans')).json();
    assert.equal(plans.plans.length, 3);
    assert.equal(plans.applicationsUnlimited, true);
    assert.equal(plans.purchasesAvailable, false);
    const kit = await (await request('/v1/resources/products/complete-application-kit')).json();
    assert.equal(kit.product.amountCents, 1590);
    assert.equal((await request('/v1/me/profile')).status, 401);
    assert.equal((await fetch(new URL('/v1/admin', url), { method: 'POST', headers: { origin } })).status, 401);
    assert.equal(
      (await fetch(new URL(feed, url), { headers: { origin: 'https://example.invalid' } })).status,
      403
    );
  } finally {
    await api.dispose();
  }
});
