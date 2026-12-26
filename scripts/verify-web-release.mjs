import assert from 'node:assert/strict';
import { beginBuild, finishBuild } from './web-build-id.mjs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const text = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(text(path));
const built = process.argv.includes('--built');
if (!built) beginBuild();
const pages = json('lib/site-pages.json');
const indexed = [...pages.navigation.map((entry) => entry.href), ...pages.public];
const privatePages = [...pages.workspace, ...pages.transaction, ...pages.admin];
const routes = [...indexed, ...privatePages, ...pages.query, ...pages.localOnly];
const release = json('vercel.json');
const snapshot = json('data/baoyantongzhi-notices-2026.json');
const staticIds = json('data/static-notice-ids.json');
assert.deepEqual(
  snapshot.map((row) => row.id),
  staticIds,
  'Route index and snapshot disagree; run npm run sync:notices'
);
const extension = json('lib/fill-assistant-candidate.json');

assert.equal(release.outputDirectory, '.next-web');
assert.equal(release.buildCommand, 'npm run build');
assert.equal(routes.length, new Set(routes).size, 'Repeated/conflicting route classification');
assert.ok(
  snapshot.length &&
    snapshot.every(
      (row) =>
        row.id &&
        row.schoolName &&
        row.projectName &&
        !row.is_private &&
        !row.admin_deleted_at &&
        (!row.admin_status || row.admin_status === 'published')
    ),
  'Missing or invalid public notice snapshot'
);
assert.equal(new Set(snapshot.map((item) => item.id)).size, snapshot.length, 'Duplicate snapshot IDs');
const issuer = process.env.NEXT_PUBLIC_CLERK_ISSUER?.trim().replace(/\/$/, '');
const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
assert.equal(
  Boolean(issuer),
  Boolean(publishableKey),
  'Configure both public identity settings or use the site defaults'
);
if (issuer) {
  assert.equal(issuer, 'https://clerk.seekoffer.com.cn', 'Unexpected authentication origin');
  assert.ok(
    /^pk_live_[\w-]+$/.test(publishableKey) &&
      Buffer.from(publishableKey.slice(8), 'base64url').toString() === new URL(issuer).hostname + '$',
    'Identity configuration does not match its public origin'
  );
}
const origin = process.env.NEXT_PUBLIC_D1_API_URL?.trim().replace(/\/$/, '');
assert.ok(
  !origin ||
    origin === 'https://migration.seekoffer.com.cn' ||
    (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) && process.env.VERCEL !== '1'),
  'Invalid web API origin'
);
for (const required of [
  '/notices',
  '/me',
  '/admin/downloads',
  '/admin/payments',
  '/pro',
  '/resources/complete-application-kit'
]) {
  assert.ok(routes.includes(required), 'Missing core surface ' + required);
}
const app = join(root, 'app');
for (const entry of readdirSync(app, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || entry.name !== 'page.tsx') continue;
  const route = '/' + relative(app, entry.parentPath).split(sep).join('/');
  if (!route.includes('[')) assert.ok(routes.includes(route), 'Classify page in lib/site-pages.json: ' + route);
}
const out = release.outputDirectory;
if (built) {
  // Count all initial script tags (including the compatibility polyfill), not
  // just Next's "First Load JS". A bundled copy of the catalog breaks this cap.
  const gzipBytes = {};
  for (const route of ['/', '/notices', '/me', '/pro', '/admin/login']) {
    const html = readFileSync(join(root, out, route, 'index.html'), 'utf8');
    const scripts = new Set(
      Array.from(html.matchAll(/<script\b[^>]*\bsrc="(\/_next\/[^"]+\.js)"/g), (match) => match[1])
    );
    assert.ok(scripts.size > 0, 'No JavaScript in ' + route);
    const size = [...scripts].reduce((sum, src) => sum + gzipSync(readFileSync(join(root, out, src))).length, 0);
    gzipBytes[route] = size;
    assert.ok(size <= 280 * 1024, 'Initial scripts exceed 280 KiB gzip: ' + route);
  }
  console.log(JSON.stringify({ gzipBytes }));
  for (const id of staticIds) {
    assert.match(id, /^[a-z0-9_-]+$/i);
    assert.ok(existsSync(join(root, out, 'notices', id, 'index.html')), 'Missing static notice: ' + id);
  }
  const sitemap = text(out + '/sitemap.xml');
  for (const route of routes) {
    assert.ok(existsSync(join(root, out, route, 'index.html')), 'Missing exported page: ' + route);
    const listed = sitemap.includes('<loc>https://www.seekoffer.com.cn' + route + '</loc>');
    assert.equal(listed, indexed.includes(route), 'Sitemap visibility mismatch: ' + route);
  }
  const buildId = extension.sha256.slice(0, 12).toLowerCase();
  const zip = ['downloads', buildId, extension.filename].join('/');
  const digest = createHash('sha256')
    .update(readFileSync(join(root, out, zip)))
    .digest('hex');
  assert.equal(digest, extension.sha256.toLowerCase(), 'Exported download differs from pinned ZIP');
  const guide = text(out + '/guide/fill-assistant/index.html');
  assert.ok(guide.includes('href="/' + zip + '"') && guide.includes(extension.sha256), 'Mismatched native download or checksum');
  const resource = text(out + '/resources/xunlu-autofill/index.html');
  assert.ok(resource.includes('"softwareVersion":"' + extension.version + '"'), 'Structured extension version differs from ZIP');
  assert.ok(resource.replace(/<!--.*?-->/g, '').includes('v' + extension.version), 'Visible extension version differs from ZIP');
  assert.ok(resource.includes('登录后可免费加密备份当前一份档案'), 'Missing single-profile entitlement');
  for (const prefix of ['/downloads/', '/downloads/:build/']) {
    const rule = release.headers.find(x => x.source === prefix + extension.filename);
    assert.ok(rule?.headers.some(h => h.key === 'Content-Disposition' && h.value === 'attachment; filename="' + extension.filename + '"'), 'Missing native download header');
    assert.ok(rule.headers.some(h => h.key === 'X-Content-Type-Options' && h.value === 'nosniff'));
  }
  for (const file of ['auth/extension-callback/index.html', 'guide/fill-assistant/practice.html']) {
    const page = readFileSync(join(root, out, file));
    assert.ok(page.equals(readFileSync(join(root, 'public', file))), 'Static extension page differs from source: ' + file);
  }
  const callback = text(out + '/auth/extension-callback/index.html');
  assert.ok(callback.includes('history.replaceState') && callback.includes('takeSeekofferCallback'), 'Missing isolated extension callback');
  assert.ok(guide.includes('href="/guide/fill-assistant/practice.html"'), 'Missing practice URL');
  for (const route of routes) {
    const html = readFileSync(join(root, out, route, 'index.html'), 'utf8');
    if (privatePages.includes(route) || pages.query.includes(route) || pages.localOnly.includes(route)) {
      assert.match(html, /<meta name="robots" content="[^"]*noindex/, 'Private route must be noindex: ' + route);
    }
    assert.doesNotMatch(html, /href="\/pro\/?(?:[?#]|")/, 'Hidden Pro link on ' + route);
    for (const match of html.matchAll(/<img\b[^>]*?\bsrc="(\/[^/"?#][^"?#]*)/g)) {
      assert.ok(existsSync(join(root, out, decodeURIComponent(match[1]))), route + ' missing image ' + match[1]);
    }
  }
  for (const path of ['.env', '.env.local', 'workers', 'migrations', 'node_modules', 'supabase']) {
    assert.ok(!existsSync(join(root, out, path)), 'Unexpected server content in web export: ' + path);
  }
}
if (built) console.log(JSON.stringify(finishBuild()));
console.log(
  JSON.stringify({
    phase: built ? 'export' : 'source',
    routes: routes.length,
    indexed: indexed.length,
    notices: snapshot.length,
    extension: extension.version
  })
);
