import { cloudflareApiOrigin } from './site-http';
import { SITE_ROUTES } from './site-contract';

export const DOWNLOAD_ANALYTICS_TIMEOUT_MS = 1_350;
const attemptIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function trackDesktopDownloadAttempt(attemptId: string) {
  if (!attemptIdPattern.test(attemptId)) return;
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    // A race bounds navigation even if an unusual fetch implementation ignores
    // AbortSignal. Neither analytics response bodies nor redirects choose the URL.
    await Promise.race([
      fetch(cloudflareApiOrigin() + SITE_ROUTES.downloadAttempt, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'origin',
        body: JSON.stringify({ attemptId }),
        signal: controller.signal
      }),
      new Promise<void>((resolve) => {
        timeout = setTimeout(() => { controller.abort(); resolve(); }, DOWNLOAD_ANALYTICS_TIMEOUT_MS);
      })
    ]);
  } catch {
    // Download remains available when statistics are unavailable or blocked.
  } finally {
    clearTimeout(timeout);
  }
}
