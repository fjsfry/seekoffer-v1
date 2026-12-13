'use client';

const DEFAULT_CLERK_ISSUER = 'https://clerk.seekoffer.com.cn';
// Clerk publishable keys are designed to be present in browser code. Keeping a
// safe production fallback prevents a missing Worker var from breaking login.
const DEFAULT_CLERK_PUBLISHABLE_KEY = 'pk_live_Y2xlcmsuc2Vla29mZmVyLmNvbS5jbiQ';

export type ClerkUser = {
  id: string;
  primaryEmailAddressId?: string | null;
  emailAddresses?: Array<{ id: string; emailAddress?: string | null }>;
  phoneNumbers?: Array<{ phoneNumber?: string | null }>;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  publicMetadata?: Record<string, unknown>;
};

type ClerkVerification = {
  status?: string;
};

type ClerkSignIn = {
  status?: string;
  supportedFirstFactors?: Array<{ strategy: string; emailAddressId?: string }> | null;
  createdSessionId?: string | null;
  firstFactorVerification?: ClerkVerification;
  secondFactorVerification?: ClerkVerification;
  create(input: Record<string, unknown>): Promise<ClerkSignIn>;
  prepareFirstFactor(input: Record<string, unknown>): Promise<ClerkSignIn>;
  attemptFirstFactor(input: Record<string, unknown>): Promise<ClerkSignIn>;
  resetFactorVerification?(): Promise<ClerkSignIn>;
};

type ClerkSignUp = {
  status?: string;
  createdSessionId?: string | null;
  verifications?: { emailAddress?: ClerkVerification };
  create(input: Record<string, unknown>): Promise<ClerkSignUp>;
  prepareEmailAddressVerification(input: Record<string, unknown>): Promise<ClerkSignUp>;
  attemptEmailAddressVerification(input: Record<string, unknown>): Promise<ClerkSignUp>;
};

export type ClerkSession = {
  id?: string;
  user?: ClerkUser;
  getToken(options?: Record<string, unknown>): Promise<string | null>;
};

export type ClerkInstance = {
  user: ClerkUser | null;
  session: ClerkSession | null;
  client: { signIn: ClerkSignIn; signUp: ClerkSignUp };
  load(): Promise<void>;
  setActive(input: { session: string }): Promise<void>;
  signOut(): Promise<void>;
  addListener?(callback: (payload: { session: ClerkSession | null; user: ClerkUser | null }) => void): () => void;
};

declare global {
  interface Window {
    Clerk?: ClerkInstance;
  }
}

export function clerkIssuer() {
  return (process.env.NEXT_PUBLIC_CLERK_ISSUER || DEFAULT_CLERK_ISSUER).replace(/\/$/, '');
}

export function clerkPublishableKey() {
  return process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || DEFAULT_CLERK_PUBLISHABLE_KEY;
}

let clerkPromise: Promise<ClerkInstance> | null = null;

function authTimeout<T>(task: Promise<T>, milliseconds = 20000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('认证服务连接超时，请重试。')), milliseconds);
    task.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function loadClerkScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('认证服务只能在浏览器中初始化。'));
  }

  if (!window.Clerk && ['localhost', '127.0.0.1', '[::1]'].includes(window.location?.hostname) &&
      (!process.env.NEXT_PUBLIC_CLERK_ISSUER || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)) {
    return Promise.reject(new Error('本地预览未连接账号服务，请使用访客模式。'));
  }

  if (window.Clerk) {
    return Promise.resolve(window.Clerk);
  }

  return new Promise<ClerkInstance>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-seekoffer-clerk]');
    const script = existing || document.createElement('script');
    const cleanup = () => {
      clearTimeout(timer);
      script.removeEventListener('load', finish);
      script.removeEventListener('error', fail);
    };
    const fail = () => {
      cleanup();
      // A failed script never fires load again. Remove it so the next attempt
      // starts a real request instead of waiting forever on the old element.
      script.remove();
      reject(new Error('认证服务连接失败，请重试。'));
    };
    const finish = () => {
      if (!window.Clerk) return fail();
      cleanup();
      resolve(window.Clerk);
    };
    const timer = setTimeout(fail, 15000);

    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', fail, { once: true });
    if (!existing) {
      script.src = `${clerkIssuer()}/npm/@clerk/clerk-js@6.31.0/dist/clerk.browser.js`;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.dataset.seekofferClerk = 'true';
      script.setAttribute('data-clerk-publishable-key', clerkPublishableKey());
      document.head.appendChild(script);
    }
  });
}

export async function getClerk() {
  if (!clerkPromise) {
    clerkPromise = loadClerkScript()
      .then(async (clerk) => {
        await authTimeout(clerk.load());
        return clerk;
      })
      .catch((error) => {
        clerkPromise = null;
        throw error;
      });
  }

  return clerkPromise;
}

export async function getClerkToken(options?: { skipCache?: boolean; expectedSubject?: string; expectedSessionId?: string }) {
  const clerk = await getClerk();
  const session = clerk.session;
  const assertExpected = () => {
    if ((options?.expectedSubject !== undefined || options?.expectedSessionId !== undefined) &&
      (!session || clerk.session !== session || !options.expectedSubject || !options.expectedSessionId ||
        clerk.user?.id !== options.expectedSubject || session.id !== options.expectedSessionId)) {
      throw new Error('ACCOUNT_CONTEXT_CHANGED');
    }
  };
  assertExpected();
  const token = session ? await authTimeout(session.getToken(options?.skipCache ? { skipCache: true } : undefined)) : null;
  assertExpected();
  return token;
}

type ClerkFailure = { code?: string; message?: string; longMessage?: string; meta?: { lockout_expires_in_seconds?: number } };

export function clerkErrorMessage(error: unknown, fallback: string) {
  const failure = error as (ClerkFailure & { errors?: ClerkFailure[] }) | null;
  const detail = failure?.errors?.[0] ?? failure;
  const text = [detail?.code, detail?.longMessage, detail?.message, failure?.message,
    typeof error === 'string' ? error : ''].filter(Boolean).join(' ');
  if (/user_locked|account[_ ](?:is )?locked|too_many_failed_attempts/i.test(text)) {
    const seconds = Number(detail?.meta?.lockout_expires_in_seconds);
    const minutes = seconds > 0 ? Math.ceil(seconds / 60) : Number(text.match(/(\d+) minutes?\b/i)?.[1]);
    return minutes > 0 && Number.isSafeInteger(minutes)
      ? `账号已临时锁定，请约 ${minutes} 分钟后再试，或联系管理员。`
      : '账号已锁定，请查看邮箱中的通知或联系管理员。';
  }
  if (/rate.?limit|too[ _]many|too many requests/i.test(text)) return '操作太频繁了，请稍等一会儿再试。';
  if (/network|fetch|timeout|unavailable|service|连接超时|连接失败/i.test(text)) return '登录服务暂时不可用，请稍后再试。';
  if (/already.*(registered|exists)|taken/i.test(text)) return '该邮箱已经注册，请直接登录。';
  if (/invalid.*(credential|password)|password_incorrect|incorrect password|identifier/i.test(text)) return '邮箱或密码不正确，请检查后重试。';
  if (/verification|verify|code|token/i.test(text)) return '验证码无效或已过期，请重新发送。';
  if (/identifier|password|email|credential|account|sign.?in|sign.?up/i.test(text)) return '邮箱、密码或验证码不正确，请检查后重试。';
  // Provider errors can include identifiers and internal details. Only surface local copy.
  return error instanceof Error && !failure?.errors && /[\u3400-\u9fff]/.test(error.message) ? error.message : fallback;
}
