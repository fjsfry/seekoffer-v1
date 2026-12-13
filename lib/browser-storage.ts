// Accessing the Storage property itself can throw in a private or embedded
// browser, before getItem/setItem have a chance to run.
export function browserStorage(kind: 'localStorage' | 'sessionStorage' = 'localStorage'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window[kind] ?? null;
  } catch {
    return null;
  }
}
