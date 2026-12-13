import { describe, expect, it } from 'vitest';
import { formatPlanPrice, normalizeBillingCatalog, normalizeBillingOrder, normalizeMembership, normalizeOrdersPage, safePaymentLink } from '../lib/pro-contract';
import { OwnedRequestCache } from '../lib/owned-request-cache';
import { readCheckoutOperation, saveCheckoutOperation } from '../lib/pro-checkout-intent';
const legacyCatalog = {
  plans: [{ id: 'pro_monthly', name: 'unsafe name', description: 'D1 internal detail', price_cents: 1900, currency: 'CNY', duration_days: 31, benefits: ['UNVERIFIED'], is_recommended: true }],
  providers: { wechat: false, alipay: false }, freeLimit: 5, freeFillLimit: 3, purchasesAvailable: false
};
const oldMember = {
  entitlement: { user_id: 'private-user', status: 'free', expires_at: null, metadata: { secret: 'PRIVATE_METADATA' }, source_order_id: 'PRIVATE_SOURCE' },
  isPro: false, applicationCount: 6, freeLimit: 5,
  fillUsage: { used: 2, limit: 3, remaining: 1, periodEnd: '2026-11-01T00:00:00+08:00' }
};
const oldOrder = { id: '00000000-0000-4000-8000-000000000001', plan_id: 'pro_monthly', out_trade_no: 'SO2026043000000001', amount_cents: 1900, currency: 'CNY', status: 'pending', expires_at: '2026-04-30T01:00:00Z', code_url: 'PRIVATE_OLD_QR', raw_response: { merchant: 'PRIVATE_MERCHANT' }, metadata: 'PRIVATE_METADATA' };
describe('public DTO normalization', () => {
  it('retains approved decimal prices and durations from the versioned catalog', () => {
    const result = normalizeBillingCatalog({
      productCode: 'seekoffer_pro', catalogVersion: 'website-pro-20261008-v2', termsVersion: 'website-pro-review-20261007',
      serverTime: '2026-10-08T00:00:00Z', validUntil: '2026-10-08T00:15:00Z', saleState: 'paused',
      freeLimit: 5, freeFillLimit: 3, paymentMethods: [{ id: 'wechat', available: false }, { id: 'alipay', available: false }],
      plans: [
        { id: 'pro_monthly', priceCents: 990, durationDays: 31, currency: 'CNY' },
        { id: 'pro_quarter', priceCents: 1990, durationDays: 93, currency: 'CNY' },
        { id: 'pro_yearly', priceCents: 4990, durationDays: 366, currency: 'CNY' }
      ]
    }, Date.parse('2026-10-08T00:01:00Z'));
    expect(result.plans.map(plan => [formatPlanPrice(plan.price_cents), plan.duration_days])).toEqual([['¥9.9', 31], ['¥19.9', 93], ['¥49.9', 366]]);
    expect(result.catalogVersion).toBe('website-pro-20261008-v2');
    expect(normalizeBillingOrder(oldOrder).amountCents).toBe(1900);
  });
  it.each([[1900, '¥19'], [990, '¥9.9'], [999, '¥9.99'], [1, '¥0.01']])('formats %i cents without rounding away paid cents', (cents, display) => {
    expect(formatPlanPrice(cents)).toBe(display);
  });
  it('adapts boolean providers without losing names and excludes unverified benefits', () => {
    const result = normalizeBillingCatalog(legacyCatalog);
    expect(result.providers.wechat).toEqual({ available: false, label: '微信支付' });
    expect(result.providers.alipay.label).toBe('支付宝');
    expect(result.saleState).toBe('paused');
    expect(JSON.stringify(result)).not.toMatch(/UNVERIFIED|D1|unsafe/);
  });
  it('adapts legacy provider objects and keeps legacy purchases closed', () => {
    expect(normalizeBillingCatalog({ ...legacyCatalog, providers: { wechat: { available: true, label: '' }, alipay: { available: false } }, purchasesAvailable: true }).purchasesAvailable).toBe(false);
  });
  it('rejects unknown providers, malformed amounts and partial catalogs instead of inventing a price', () => {
    expect(() => normalizeBillingCatalog({ ...legacyCatalog, providers: { wechat: 'true', alipay: false } })).toThrow();
    expect(() => normalizeBillingCatalog({ ...legacyCatalog, providers: { ...legacyCatalog.providers, unknown: true } })).toThrow();
    expect(() => normalizeBillingCatalog({ ...legacyCatalog, plans: [{ ...legacyCatalog.plans[0], price_cents: null }] })).toThrow();
    expect(normalizeBillingCatalog({ ...legacyCatalog, plans: [] }).purchasesAvailable).toBe(false);
  });
  it('closes expired catalogs even if a channel reports available', () => {
    const result = normalizeBillingCatalog({ ...legacyCatalog, productCode: 'seekoffer_pro', catalogVersion: 'v1', termsVersion: 'v1', serverTime: '2026-01-01', validUntil: '2026-01-02', saleState: 'available', paymentMethods: [{ id: 'wechat', available: true }] });
    expect(result.purchasesAvailable).toBe(false);
  });
  it('keeps historical projects and treats notification joining as unlimited', () => {
    const member = normalizeMembership(oldMember);
    expect(member.applications).toEqual({ used: 6, limit: null, canCreate: true, overLimitRetained: false });
    expect(member.freeLimit).toBeNull();
    const relaxed = normalizeMembership({ ...oldMember, temporaryUnlimitedApplications: true });
    expect(relaxed.applications.limit).toBeNull(); expect(relaxed.applications.canCreate).toBe(true);
    expect(JSON.stringify(relaxed)).not.toMatch(/PRIVATE|temporaryUnlimitedApplications|metadata|source_order/);
  });
  it('keeps active Pro unlimited when a migrated usage payload still reports the free cap', () => {
    const member = normalizeMembership({
      state: 'active', expiresAt: '2026-12-01T00:00:00Z', revision: 'r1',
      capabilities: { unlimitedApplications: false, unlimitedFillTransfers: false },
      applications: { used: 8, limit: 5, canCreate: false, overLimitRetained: true },
      fillTransfers: { used: 0, limit: 3, remaining: 3, resetsAt: '2026-11-01T00:00:00Z' }
    });
    expect(member.isPro).toBe(true);
    expect(member.applications).toEqual({ used: 8, limit: null, canCreate: true, overLimitRetained: false });
  });
  it('never substitutes failed or missing membership information with Free or zero', () => {
    for (const broken of [null, {}, { ...oldMember, applicationCount: undefined }, { ...oldMember, fillUsage: null }]) expect(() => normalizeMembership(broken)).toThrow();
  });
  it('expires old unpaid orders and never returns their payment code', () => {
    const order = normalizeBillingOrder(oldOrder);
    expect(order.status).toBe('expired'); expect(order.canPay).toBe(false); expect(order.qrCode).toBeNull();
    expect(JSON.stringify(order)).not.toMatch(/PRIVATE|metadata|raw_response/);
    expect(normalizeOrdersPage({ orders: [oldOrder] }).nextCursor).toBeNull();
  });
  it('paid legacy orders remain opening rather than falsely fulfilled', () => {
    const order = normalizeBillingOrder({ ...oldOrder, status: 'paid' });
    expect(order.status).toBe('paid'); expect(order.fulfillmentStatus).toBe('pending');
  });
  it('unknown payment is retained even after expiry and fulfillment needs a revision', () => {
    const order = normalizeBillingOrder({ ...oldOrder, productCode: 'seekoffer_pro', planId: 'pro_monthly', amountCents: 1900, durationDays: 31, paymentStatus: 'unknown', fulfillmentStatus: 'pending', canPay: true });
    expect(order.status).toBe('confirming'); expect(order.canPay).toBe(false);
    expect(normalizeBillingOrder({ ...order, status: 'fulfilled', paymentStatus: 'succeeded' }).status).toBe('paid');
  });
  it('accepts only vetted payment origins, never script or arbitrary redirect URLs', () => {
    for (const bad of ['javascript:alert(1)', 'https://evil.example/pay', 'https://qr.alipay.com@evil.example/pay', 'http://qr.alipay.com/pay']) expect(safePaymentLink(bad)).toBeNull();
    expect(safePaymentLink('https://qr.alipay.com/test')).toBeTruthy();
    expect(safePaymentLink('weixin://wxpay/bizpayurl?pr=test', true)).toBeTruthy();
  });
});
describe('owner and operation isolation', () => {
  it('rejects account A late response after account B has loaded, including A→B→A', async () => {
    const cache = new OwnedRequestCache<string>(); let finish!: (v: string) => void;
    const old = cache.read('issuer:A:session1', () => new Promise(resolve => { finish = resolve; }));
    const assertion = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    expect(await cache.read('issuer:B:session2', async () => 'B-only')).toBe('B-only');
    cache.select('issuer:A:session1'); finish('A-old'); await assertion;
    expect(await cache.read('issuer:A:session1', async () => 'A-fresh')).toBe('A-fresh');
  });
  it('aborts in-flight work on sign-out and does not reuse the prior session cache', async () => {
    const cache = new OwnedRequestCache<string>(); let signal!: AbortSignal;
    const pending = cache.read('owner:session1', async s => { signal = s; return 'private'; });
    cache.clear(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(signal.aborted).toBe(true);
    expect(await cache.read('owner:session2', async () => 'new')).toBe('new');
  });
  it('deduplicates concurrent same-owner reads', async () => {
    const cache = new OwnedRequestCache<string>(); let calls = 0;
    const fetcher = async () => { calls++; return 'same'; };
    expect(await Promise.all([cache.read('A', fetcher), cache.read('A', fetcher)])).toEqual(['same','same']); expect(calls).toBe(1);
  });
  it('retains a stable operation across refresh, isolates accounts and never stores prices', () => {
    const data = new Map<string,string>(), storage = { getItem: (key:string) => data.get(key) ?? null, setItem: (key:string,value:string) => { data.set(key,value); } };
    const op = { requestId: 'operation-0123456789', planId: 'pro_quarter', provider: 'wechat' as const, catalogVersion: 'v1', termsVersion: 't1', outcome: 'unknown' as const };
    saveCheckoutOperation(storage, 'A', op);
    expect(readCheckoutOperation(storage, 'A')).toEqual(op); expect(readCheckoutOperation(storage, 'B')).toBeNull();
    expect([...data.values()].join('')).not.toMatch(/price|amount|userId/);
  });
});
