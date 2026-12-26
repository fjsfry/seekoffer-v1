'use client';

import type { AuthRequirement } from './user-session';

export type AuthIntent =
  | {
      type: 'open-workspace';
      returnTo?: string;
      reason?: string;
      requiredAuth?: AuthRequirement;
    }
  | {
      type: 'add-project';
      projectId: string;
      contextTitle?: string;
      returnTo?: string;
      reason?: string;
      requiredAuth?: AuthRequirement;
    }
  | {
      type: 'publish-offer';
      returnTo?: string;
      reason?: string;
      requiredAuth?: 'member';
    };

const AUTH_INTENT_EVENT = 'seekoffer-open-auth-modal';
const AUTH_INTENT_STORAGE_KEY = 'seekoffer-auth-intent';

const INTENT_TTL = 15 * 60_000;
let volatileIntent: string | null = null;

function localReturn(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('/') || /^\/[/\\]/.test(value) || /[\r\n\t]/.test(value)) return '';
  try {
    const url = new URL(value, 'https://seekoffer.invalid');
    if (url.origin !== 'https://seekoffer.invalid' || url.pathname.startsWith('/admin')) return '';
    return url.pathname + url.search + url.hash;
  } catch { return ''; }
}

function normalizeRequiredAuth(requiredAuth?: unknown): AuthRequirement {
  return requiredAuth === 'member' ? 'member' : 'session';
}

export function openAuthModal(intent?: AuthIntent | null) {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(AUTH_INTENT_EVENT, {
      detail: intent ?? null
    })
  );
}

export function watchAuthModal(callback: (intent: AuthIntent | null) => void) {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<AuthIntent | null>;
    callback(customEvent.detail ?? null);
  };

  window.addEventListener(AUTH_INTENT_EVENT, handler as EventListener);
  return () => {
    window.removeEventListener(AUTH_INTENT_EVENT, handler as EventListener);
  };
}

export function writeAuthIntent(intent: AuthIntent | null) {
  if (typeof window === 'undefined') return;
  const payload = intent ? JSON.stringify({ ...intent, expiresAt: Date.now() + INTENT_TTL }) : null;
  volatileIntent = payload;
  try {
    if (payload) window.sessionStorage.setItem(AUTH_INTENT_STORAGE_KEY, payload);
    else window.sessionStorage.removeItem(AUTH_INTENT_STORAGE_KEY);
    volatileIntent = null;
  } catch { /* The current tab can still finish an in-memory login. */ }
}

export function readAuthIntent() {
  if (typeof window === 'undefined') return null;
  let raw = volatileIntent;
  try { raw ??= window.sessionStorage.getItem(AUTH_INTENT_STORAGE_KEY); } catch { /* No persistent tab state. */ }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthIntent> & { expiresAt?: number };
    if (!parsed || !parsed.expiresAt || !Number.isFinite(parsed.expiresAt) || parsed.expiresAt <= Date.now()) {
      clearAuthIntent();
      return null;
    }
    if (parsed.type === 'add-project' && typeof parsed.projectId === 'string') {
      return {
        type: 'add-project',
        projectId: parsed.projectId,
        returnTo: localReturn(parsed.returnTo),
        reason: typeof parsed.reason === 'string' ? parsed.reason : '',
        requiredAuth: normalizeRequiredAuth(parsed.requiredAuth)
      } satisfies AuthIntent;
    }

    if (parsed.type === 'open-workspace') {
      return {
        type: 'open-workspace',
        returnTo: localReturn(parsed.returnTo),
        reason: typeof parsed.reason === 'string' ? parsed.reason : '',
        requiredAuth: normalizeRequiredAuth(parsed.requiredAuth)
      } satisfies AuthIntent;
    }

    if (parsed.type === 'publish-offer') {
      return {
        type: 'publish-offer',
        returnTo: localReturn(parsed.returnTo),
        reason: typeof parsed.reason === 'string' ? parsed.reason : '',
        requiredAuth: 'member'
      } satisfies AuthIntent;
    }
  } catch {
    return null;
  }

  return null;
}

export function clearAuthIntent() {
  writeAuthIntent(null);
}
