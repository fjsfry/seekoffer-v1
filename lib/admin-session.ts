'use client';

import { browserStorage } from './browser-storage';
import { isAdminRole, type AdminRole } from './admin-policy';
import { invokeAdminApi, isAdminApiConfigured } from './admin-api';
import { getUserSession, signInWithPasswordAccount, signOutUser } from './user-session';
import { CloudflareApiError } from './cloudflare-api';

export type AdminSession = {
  email: string;
  name: string;
  role: AdminRole;
  verifiedAt?: number;
  ownerKey?: string;
};

const ADMIN_SESSION_KEY = 'seekoffer-admin-session';
const ADMIN_EVENT_NAME = 'seekoffer-admin-session-updated';
const ADMIN_SESSION_TTL_MS = 5 * 60 * 1000;
let refreshInFlight: { owner: string; task: Promise<AdminSession | null> } | null = null;
let generation = 0;
// Storage is a display hint only. A new document must verify its own session.
let verified: AdminSession | null = null;

function currentOwner() {
  const user = getUserSession();
  return user?.userId && user.authSubject && user.authSessionId && user.authProvider !== 'anonymous'
    ? JSON.stringify([user.userId, user.authSubject, user.authSessionId]) : '';
}

function canUseStorage() {
  return browserStorage() !== null;
}

function emitAdminSessionUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ADMIN_EVENT_NAME));
  }
}

export function getAdminSession(): AdminSession | null {
  return getFreshAdminSession();
}

function readAdminSessionFromStorage(): AdminSession | null {
  if (!canUseStorage()) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed?.email || !parsed?.role) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function getFreshAdminSession() {
  const session = verified;
  if (!session?.verifiedAt || !session.ownerKey || session.ownerKey !== currentOwner()) {
    return null;
  }

  if (!Number.isFinite(session.verifiedAt) || Date.now() < session.verifiedAt ||
      Date.now() - session.verifiedAt > ADMIN_SESSION_TTL_MS) {
    return null;
  }

  return session;
}

function isSameAdminSession(left: AdminSession | null, right: AdminSession | null) {
  if (!left && !right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return left.ownerKey === right.ownerKey && left.email === right.email && left.name === right.name && left.role === right.role;
}

function writeAdminSession(session: AdminSession | null) {
  verified = session;
  if (!canUseStorage()) {
    return;
  }

  const previous = readAdminSessionFromStorage();
  try {
    if (session) window.localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch { /* Storage denial cannot turn an authorized server result into a logout. */ }

  if (!isSameAdminSession(previous, session)) {
    emitAdminSessionUpdate();
  }
}

export async function signInAdmin(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();

  if (!isAdminApiConfigured()) {
    throw new Error('当前无法完成登录，请稍后再试或联系管理员。');
  }

  generation++;
  refreshInFlight = null;
  writeAdminSession(null);
  await signInWithPasswordAccount({ identifier: normalizedEmail, password });

  const session = await refreshAdminSession({ force: true });
  if (!session) {
    throw new Error('当前账号没有后台访问权限。');
  }

  return session;
}

export async function refreshAdminSession(options: { force?: boolean } = {}) {
  if (!isAdminApiConfigured()) {
    writeAdminSession(null);
    return null;
  }

  if (!options.force) {
    const cachedSession = getFreshAdminSession();
    if (cachedSession) {
      return cachedSession;
    }
  }

  const owner = currentOwner();
  if (!owner) {
    if (verified) writeAdminSession(null);
    return null;
  }
  if (!options.force && refreshInFlight?.owner === owner) return refreshInFlight.task;
  const id = ++generation;
  const isCurrent = () => id === generation && owner === currentOwner();
  const task = (async () => {
    try {
      const { admin } = await invokeAdminApi<{
        admin: {
          email: string;
          name: string;
          role: AdminRole;
        };
      }>({ resource: 'me' });

      if (!isCurrent()) throw new CloudflareApiError(409, 'ACCOUNT_CONTEXT_CHANGED');
      if (!isAdminRole(admin?.role) || !admin.email) throw new CloudflareApiError(403, 'ADMIN_REQUIRED');
      const session: AdminSession = {
        ownerKey: owner,
        email: admin.email,
        name: admin.name || admin.email,
        role: admin.role,
        verifiedAt: Date.now()
      };

      writeAdminSession(session);
      return session;
    } catch (error) {
      if (isCurrent() && error instanceof CloudflareApiError && [401, 403].includes(error.status)) {
        writeAdminSession(null);
        return null;
      }
      // A transport failure is not evidence that the account lost access.
      // Keep the cache, but let the caller block the page until revalidation.
      throw error;
    }
  })();
  refreshInFlight = { owner, task };
  try { return await task; }
  finally { if (refreshInFlight?.task === task) refreshInFlight = null; }
}

export function signOutAdmin() {
  generation++;
  refreshInFlight = null;
  void signOutUser().catch(() => undefined);

  writeAdminSession(null);
}

export function watchAdminSession(callback: () => void) {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const handler = () => callback();
  const onStorage = (event: StorageEvent) => {
    if (!event.key || (event.key === ADMIN_SESSION_KEY && !event.newValue)) {
      verified = null;
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(ADMIN_EVENT_NAME, handler);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(ADMIN_EVENT_NAME, handler);
  };
}
