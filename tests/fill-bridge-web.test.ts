import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { CloudflareApiError, cloudflareRequest } from '../lib/cloudflare-api';
import { billingOwnerKey, createBillingOrder, prepareBillingFillSession, type FillBridgeGrantV1 } from '../lib/billing-api';

const fixture = vi.hoisted(() => {
  const session = { id: 'session-fixture', getToken: vi.fn(async () => 'synthetic-token') };
  return { clerk: { user: { id: 'clerk-fixture' }, session }, owner: { loggedIn: true, authProvider: 'password',
    userId: '11111111-1111-4111-8111-111111111111', authSubject: 'clerk-fixture', authSessionId: 'session-fixture' } };
});
vi.mock('../lib/clerk-browser', () => ({ clerkIssuer: () => 'https://clerk.seekoffer.com.cn', getClerk: async () => fixture.clerk }));
vi.mock('../lib/user-session', () => ({ getUserSession: () => fixture.owner, watchUserSession: () => () => {} }));
vi.mock('../lib/cloudflare-api', () => ({ cloudflareRequest: vi.fn(), CloudflareApiError: class extends Error {
  constructor(public status: number, public code: string) { super(code); }
} }));
const endpoint = 'https://migration.seekoffer.com.cn/v1/me/billing';
const grant = (): FillBridgeGrantV1 => ({ protocol: 'seekoffer-fill/v1', grantId: 'grant-fixture-123456', userIdHash: 'a'.repeat(64),
  applicationId: '22222222-2222-4222-8222-222222222222', fieldIds: ['name'], issuedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 240000).toISOString(), nonce: 'nonce-fixture-123456' });
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('window', { Clerk: fixture.clerk }); });
afterEach(() => vi.unstubAllGlobals());

it('uses the production account-owned transport while sending only bound grant metadata', async () => {
  const g = grant();
  const response = { authorization: { token: 'x'.repeat(43), verificationUrl: endpoint, expiresAt: g.expiresAt }, fillUsage: {} };
  vi.mocked(cloudflareRequest).mockResolvedValue(response);
  expect(await prepareBillingFillSession('request-fixture-123456', { ...g, values: ['must-stay-local'] } as FillBridgeGrantV1)).toEqual(response);
  const [url, init] = vi.mocked(cloudflareRequest).mock.calls[0];
  expect(url).toBe('/v1/me/billing');
  expect(JSON.parse(String(init?.body))).toEqual({ action: 'prepare-fill-session', requestId: 'request-fixture-123456', grant: g });
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  expect(vi.mocked(cloudflareRequest).mock.calls[0][3]).toMatchObject({expectedAuth:{subject:fixture.owner.authSubject,sessionId:fixture.owner.authSessionId}});
});

it.each([
  ['FILL_AUTHORIZATION_MAINTENANCE', '插件本地建档与填写仍可使用'],
  ['FILL_SESSION_ACCOUNT_MISMATCH', '主站与插件登录账号不一致'],
  ['FILL_SESSION_EXPIRED', '本次安全授权已过期'],
  ['INVALID_FILL_SESSION', '重新确认申请与字段'],
  ['FILL_LIMIT_REACHED', '本月资料传入次数已用完'],
])('keeps production error codes and safely explains %s', async (code, message) => {
  vi.mocked(cloudflareRequest).mockRejectedValue(new CloudflareApiError(503, code));
  await expect(prepareBillingFillSession('request-fixture-123456', grant())).rejects.toMatchObject({ code, message: expect.stringContaining(message) });
  expect(cloudflareRequest).toHaveBeenCalledTimes(1);
});

it('rejects a legacy or altered authorization receipt', async () => {
  const g = grant();
  vi.mocked(cloudflareRequest).mockResolvedValue({ authorization: { token: 'x'.repeat(43), verificationUrl: 'https://other.example.test', expiresAt: g.expiresAt } });
  await expect(prepareBillingFillSession('request-fixture-123456', g)).rejects.toMatchObject({ code: 'fill_session_bound_grant_required' });
});

it('preserves the current production order contract and normalized result', async () => {
  const ownerKey = billingOwnerKey()!;
  vi.mocked(cloudflareRequest).mockResolvedValue({ order: { id: 'order_fixture', plan_id: 'pro_monthly', status: 'pending',
    amount_cents: 990, currency: 'CNY', expires_at: new Date(Date.now() + 60000).toISOString() } });
  const result = await createBillingOrder('pro_monthly', 'wechat', { ownerKey, requestId: 'order-fixture', catalogVersion: 'catalog-fixture', termsVersion: 'terms-fixture' });
  expect(JSON.parse(String(vi.mocked(cloudflareRequest).mock.calls[0][1]?.body))).toEqual({ action: 'create-order', planId: 'pro_monthly',
    provider: 'wechat', requestId: 'order-fixture', catalogVersion: 'catalog-fixture', termsVersion: 'terms-fixture' });
  expect(result.amountCents).toBe(990);
  expect(result.canPay).toBe(false);
});

it('does not send a request for a stale session key', async () => {
  await expect(prepareBillingFillSession('request-fixture-123456', grant(), {ownerKey:'obsolete'})).rejects.toMatchObject({code:'AUTH_REQUIRED'});
  expect(cloudflareRequest).not.toHaveBeenCalled();
});

it('rejects a changed expiry even for the pinned billing URL',async()=>{
  const g=grant();
  vi.mocked(cloudflareRequest).mockResolvedValue({authorization:{token:'y'.repeat(43), verificationUrl:endpoint,expiresAt:new Date(Date.now()+30000).toISOString()}});
  await expect(prepareBillingFillSession('request-fixture-123456',g)).rejects.toMatchObject({code:'fill_session_bound_grant_required'});
});
