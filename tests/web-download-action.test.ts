import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLISHED_DESKTOP_RELEASE } from '@/lib/desktop-public-release';
import { DOWNLOAD_ANALYTICS_TIMEOUT_MS, trackDesktopDownloadAttempt } from '@/lib/desktop-download-analytics';

type Node = { type: unknown; props: Record<string, unknown> };
type Slot = { value?: unknown; cleanup?: () => void; committed?: boolean };
const attemptId = '018f6b5c-d87a-7cc4-a8d1-7e617c7b16d2';
const source = fs.readFileSync(path.resolve('components/desktop-download-action.tsx'), 'utf8');
const code = ts.transpileModule(source, { fileName: 'desktop-download-action.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
}).outputText;

function makeComponent({ hydrate = true, cryptoAvailable = true } = {}) {
  let cursor = 0;
  let dirty = false;
  const slots: Slot[] = [];
  const effects: Array<() => void> = [];
  let tree: Node;
  const navigate = vi.fn();
  const node = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const slot = () => slots[cursor++] ||= {};
  const hooks = {
    useState(initial: unknown) {
      const current = slot();
      if (!Object.hasOwn(current, 'value')) current.value = initial;
      return [current.value, (value: unknown) => { current.value = value; dirty = true; }];
    },
    useRef(initial: unknown) { return slot().value ||= { current: initial }; },
    useEffect(callback: () => void | (() => void)) {
      const current = slot();
      if (!current.committed) effects.push(() => { current.committed = true; current.cleanup = callback() || undefined; });
    }
  };
  const exports: Record<string, () => Node> = {};
  vm.runInNewContext(code, {
    exports,
    window: { navigator: { userAgent: 'Windows 11' }, location: { assign: navigate }, crypto: cryptoAvailable ? { randomUUID: () => attemptId } : undefined },
    require(name: string) {
      if (name === 'react') return hooks;
      if (name === 'react/jsx-runtime') return { jsx: node, jsxs: node };
      if (name === 'next/link') return { __esModule: true, default: 'link' };
      if (name === 'lucide-react') return new Proxy({}, { get: (_target, key) => String(key) });
      if (name === '@/lib/desktop-public-release') return { PUBLISHED_DESKTOP_RELEASE };
      if (name === '@/lib/desktop-download-analytics') return { trackDesktopDownloadAttempt };
      throw Error('Unexpected dependency ' + name);
    }
  });
  function render() {
    do {
      cursor = 0; dirty = false;
      tree = exports.DesktopDownloadAction();
      if (hydrate) effects.splice(0).forEach((effect) => effect());
    } while (dirty);
  }
  const descendants = (value: unknown): Node[] => Array.isArray(value) ? value.flatMap(descendants)
    : value && typeof value === 'object' && 'props' in value ? [value as Node, ...descendants((value as Node).props.children)] : [];
  render();
  const anchor = descendants(tree!).find((item) => item.type === 'a');
  if (!anchor) throw Error('Static installer anchor is missing');
  return {
    anchor, navigate,
    click(overrides: Record<string, unknown> = {}) {
      const event = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault: vi.fn(), ...overrides };
      return { pending: (anchor.props.onClick as (event: unknown) => Promise<void>)(event), event };
    },
    unmount() { slots.forEach((item) => item.cleanup?.()); }
  };
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('static desktop download action', () => {
  it.each(['', 'not-a-uuid', '018f6b5c-d87a-7cc4-a8d1-7e617c7b16d2?url=evil', 'https://evil.test'])('does not send malformed attempt IDs (%s)', async (invalid) => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await trackDesktopDownloadAttempt(invalid);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not navigate after unmount while an attempt is pending', async () => {
    let resolve!: (value: Response) => void;
    const fetch = vi.fn().mockImplementation(() => new Promise<Response>((done) => { resolve = done; })); vi.stubGlobal('fetch', fetch);
    const h = makeComponent();
    const { pending } = h.click();
    h.unmount();
    resolve(new Response('{}'));
    await pending;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('has a fixed installer link before hydration, without making an analytics request', () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const h = makeComponent({ hydrate: false });
    expect(h.anchor.props.href).toBe(PUBLISHED_DESKTOP_RELEASE.installerUrl);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends only the attempt ID once and ignores any response-supplied destination', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ installerUrl: 'https://evil.test' })));
    vi.stubGlobal('fetch', fetch);
    const h = makeComponent();
    await h.click().pending;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://migration.seekoffer.com.cn/v1/desktop-download-attempt', expect.objectContaining({
      method: 'POST', credentials: 'omit', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      referrerPolicy: 'origin',
      body: JSON.stringify({ attemptId })
    }));
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(PUBLISHED_DESKTOP_RELEASE.installerUrl);
    h.unmount();
  });

  it.each(['offline', 'unavailable', 'no-crypto'])('downloads when statistics are %s', async (mode) => {
    const fetch = mode === 'offline' ? vi.fn().mockRejectedValue(new Error('offline'))
      : vi.fn().mockResolvedValue(new Response('{}', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const h = makeComponent({ cryptoAvailable: mode !== 'no-crypto' });
    await h.click().pending;
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(PUBLISHED_DESKTOP_RELEASE.installerUrl);
    expect(fetch).toHaveBeenCalledTimes(mode === 'no-crypto' ? 0 : 1);
    h.unmount();
  });

  it('releases the download within the timeout even when fetch ignores AbortSignal', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(() => new Promise(() => {})); vi.stubGlobal('fetch', fetch);
    const h = makeComponent();
    const { pending } = h.click();
    await vi.advanceTimersByTimeAsync(DOWNLOAD_ANALYTICS_TIMEOUT_MS - 1);
    expect(h.navigate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(PUBLISHED_DESKTOP_RELEASE.installerUrl);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    h.unmount();
  });

  it('two rapid clicks trigger only one authorization-free tracking request and one download', async () => {
    let resolve!: (value: Response) => void;
    const fetch = vi.fn().mockImplementation(() => new Promise<Response>((done) => { resolve = done; })); vi.stubGlobal('fetch', fetch);
    const h = makeComponent();
    const first = h.click(); const second = h.click();
    expect(fetch).toHaveBeenCalledTimes(1);
    resolve(new Response('{}'));
    await Promise.all([first.pending, second.pending]);
    expect(h.navigate).toHaveBeenCalledTimes(1);
    h.unmount();
  });

  it.each([{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }])('keeps native modified-click navigation (%j)', async (overrides) => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const h = makeComponent();
    const click = h.click(overrides); await click.pending;
    expect(click.event.preventDefault).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.anchor.props.href).toBe(PUBLISHED_DESKTOP_RELEASE.installerUrl);
    h.unmount();
  });
});
