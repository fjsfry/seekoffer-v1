import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ owner: vi.fn(), invoke: vi.fn(), login: vi.fn(), logout: vi.fn() }));
vi.mock('../lib/admin-api', () => ({ invokeAdminApi: mocks.invoke, isAdminApiConfigured: () => true }));
vi.mock('../lib/user-session', () => ({ getUserSession: mocks.owner, signInWithPasswordAccount: mocks.login, signOutUser: mocks.logout }));

let values: Map<string, string>;
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.owner.mockReturnValue({ userId: 'a', authProvider: 'password', authSessionId: 's', authSubject: 'subject' });
  values = new Map([['seekoffer-admin-session', JSON.stringify({ email: 'admin@example.test', name: 'Admin', role: 'super_admin', verifiedAt: 1 })]]);
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key) || null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  }, dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

it('preserves the session cache but blocks verification during a network failure', async () => {
  const { CloudflareApiError } = await import('../lib/cloudflare-api');
  const error = new CloudflareApiError(0, 'NETWORK_UNAVAILABLE');
  mocks.invoke.mockRejectedValueOnce(error);
  const { refreshAdminSession } = await import('../lib/admin-session');
  await expect(refreshAdminSession()).rejects.toBe(error);
  expect(values.has('seekoffer-admin-session')).toBe(true);
  expect(mocks.logout).not.toHaveBeenCalled();
});

it.each([401, 403])('clears cached access only when the server rejects it (%s)', async (status) => {
  const { CloudflareApiError } = await import('../lib/cloudflare-api');
  mocks.invoke.mockRejectedValueOnce(new CloudflareApiError(status, 'ADMIN_REQUIRED'));
  const { refreshAdminSession } = await import('../lib/admin-session');
  await expect(refreshAdminSession()).resolves.toBeNull();
  expect(values.has('seekoffer-admin-session')).toBe(false);
});

it('can retry after service recovery and shares concurrent verification requests', async () => {
  const { refreshAdminSession } = await import('../lib/admin-session');
  mocks.invoke.mockRejectedValueOnce(new Error('network'));
  await expect(refreshAdminSession()).rejects.toThrow('network');
  mocks.invoke.mockResolvedValue({ admin: { email: 'admin@example.test', name: 'Admin', role: 'super_admin' } });
  const results = await Promise.all([refreshAdminSession(), refreshAdminSession()]);
  expect(results[0]?.email).toBe('admin@example.test');
  expect(results[0]).toEqual(results[1]);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
});

it('does not sign out an authenticated user when the admin service is unavailable', async () => {
  const { CloudflareApiError } = await import('../lib/cloudflare-api');
  mocks.login.mockResolvedValue({});
  mocks.invoke.mockRejectedValue(new CloudflareApiError(503, 'AUTH_VERIFICATION_UNAVAILABLE'));
  const { signInAdmin } = await import('../lib/admin-session');
  await expect(signInAdmin('admin@example.test', 'synthetic')).rejects.toMatchObject({ status: 503 });
  expect(mocks.logout).not.toHaveBeenCalled();
});

it('rejects stale admin responses across a session switch and never reuses a fresh cache for another login', async () => {
  const { refreshAdminSession, getAdminSession } = await import('../lib/admin-session');
  const admin = { email: 'admin@example.test', name: 'Admin', role: 'super_admin' };
  mocks.invoke.mockResolvedValueOnce({ admin });
  await refreshAdminSession();
  expect(getAdminSession()?.email).toBe(admin.email);
  let finish!: (value: unknown) => void;
  mocks.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = refreshAdminSession({ force: true });
  mocks.owner.mockReturnValue({ userId: 'a', authProvider: 'otp', authSessionId: 'new', authSubject: 'subject' });
  expect(getAdminSession()).toBeNull();
  finish({ admin });
  await expect(pending).rejects.toMatchObject({ code: 'ACCOUNT_CONTEXT_CHANGED' });
  expect(getAdminSession()).toBeNull();
});

it('requires server verification even with a fresh, matching browser entry', async () => {
  values.set('seekoffer-admin-session', JSON.stringify({
    email: 'admin@example.test', role: 'super_admin', verifiedAt: Date.now(), ownerKey: JSON.stringify(['a','subject','s'])
  }));
  const { CloudflareApiError } = await import('../lib/cloudflare-api');
  const { getAdminSession, refreshAdminSession } = await import('../lib/admin-session');
  expect(getAdminSession()).toBeNull();
  mocks.invoke.mockRejectedValueOnce(new CloudflareApiError(403, 'ADMIN_REQUIRED'));
  await expect(refreshAdminSession()).resolves.toBeNull();
  expect(mocks.invoke).toHaveBeenCalledOnce();
});

it('only returns to known pages available to the verified role', async () => {
  const { adminReturnPath } = await import('../lib/admin-policy');
  expect(adminReturnPath('/admin/payments/', 'ops_manager')).toBe('/admin/payments');
  expect(adminReturnPath('/admin/payments', 'content_reviewer')).toBe('/admin/dashboard');
  expect(adminReturnPath('/admin/settings', 'readonly_admin')).toBe('/admin/dashboard');
  expect(adminReturnPath('/admin/../unrelated', 'super_admin')).toBe('/admin/dashboard');
});
