'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { clearAuthIntent, readAuthIntent } from '@/lib/auth-intent';
import { useUserSessionState } from '@/hooks/use-user-session';
import { getUserSession, satisfiesAuthRequirement } from '@/lib/user-session';

export function AuthActionBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const { ready, session } = useUserSessionState();
  const runningRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ready || !session || runningRef.current) {
      return;
    }

    const intent = readAuthIntent();
    if (!intent) {
      return;
    }

    if (!satisfiesAuthRequirement(session, intent.requiredAuth)) {
      return;
    }

    runningRef.current = true;

    const run = async () => {
      try {
        if (intent.type === 'add-project') {
          const { addProjectToApplicationTable } = await import('@/lib/application-workspace');
          const active = getUserSession();
          if (!active || active.userId !== session.userId || active.authSessionId !== session.authSessionId) return;
          await addProjectToApplicationTable(intent.projectId);
          if (intent.returnTo && intent.returnTo !== pathname) {
            router.push(intent.returnTo);
          }
          return;
        }

        if (intent.type === 'open-workspace') {
          if (intent.returnTo && intent.returnTo !== pathname) {
            router.push(intent.returnTo);
            return;
          }

          if (!intent.returnTo && pathname !== '/') {
            router.push('/');
          }

          return;
        }

        if (intent.type === 'publish-offer') {
          router.push(intent.returnTo || '/publish');
        }
      } catch {
        setFailed(true);
      } finally {
        clearAuthIntent();
        runningRef.current = false;
      }
    };

    void run();
  }, [pathname, ready, router, session]);

  return failed ? (
    <div className="fixed inset-x-4 top-20 z-50 mx-auto max-w-lg rounded-lg bg-white p-4 text-sm text-rose-800 shadow-lg" role="alert">
      登录后的操作未完成，请回到原页面重试。
      <button type="button" className="ml-4 font-semibold" onClick={() => setFailed(false)}>关闭</button>
    </div>
  ) : null;
}
