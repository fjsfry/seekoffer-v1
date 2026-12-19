import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILL_ASSISTANT_DOWNLOAD_HREF } from '../lib/fill-assistant-download';
import { describe, expect, it } from 'vitest';
import { prepareCandidateDownload, readCandidateMetadata, verifyCandidateArchive } from '../scripts/package-fill-assistant-extension.mjs';

const root = process.cwd();
const candidate = readCandidateMetadata(root);
const folder = candidate.sha256.slice(0, 12).toLowerCase();
const expectedHref = `/downloads/${folder}/${candidate.filename}`;
const zipPath = path.join(root, 'public', 'downloads', folder, candidate.filename);

describe('canonical local extension download', () => {
  it('serves the exact candidate version, checksum, file count and bridge assets', () => {
    const verified = verifyCandidateArchive(zipPath, candidate);
    expect(candidate.candidate).toBe(true);
    expect(candidate.sha256).toMatch(/^[A-F0-9]{64}$/);
    expect(verified.entries).toEqual(expect.arrayContaining(['src/sidepanel.html', 'src/bridge-protocol.js', 'src/seekoffer-bridge.js']));
    expect(verified.entries).toHaveLength(candidate.files);
    expect(FILL_ASSISTANT_DOWNLOAD_HREF).toBe(expectedHref);
  });

  it('routes the installation guide to the pinned download, not a re-packaged extension', () => {
    const guide = fs.readFileSync(path.join(root, 'app/guide/fill-assistant/page.tsx'), 'utf8');
    expect(guide).toContain('href={FILL_ASSISTANT_DOWNLOAD_HREF} download={candidate.filename}');
    const url = new URL(FILL_ASSISTANT_DOWNLOAD_HREF, 'https://local.test');
    expect(fs.existsSync(path.join(root, 'public', url.pathname))).toBe(true);
    expect(url.search).toBe('');
    expect(url.pathname).toBe(expectedHref);
  });

  it('keeps the published package and earlier URL identities available', () => {
    const entries = [
      ['', 'ea38779f2526cafd3e7d7afa8e8216169c684245e8f0783887378e765ee674a1'],
      ['16f32bd53ab6', '16f32bd53ab6d3734050aa1bf07228b76be79011c5fbae5d650a318cbd602d72'],
      ['e0dae07656b6', 'e0dae07656b65f335bc416d8a25c7185e47b8ec9bfea9ca776f2f1ac5beb85ec'],
      ['c5be544dc382', 'c5be544dc3820d93c2b47d263dc681f827fd1d03e9472a36267773fc8de7ec0b'],
      ['855704c6b912', '855704c6b912add28e90e5c14ddba3870a4a6510744ea5aca45ceabd69711419'],
      ['9405fd0ddd19', '9405fd0ddd19338b7b3021b65a04fd7e86d800fa87ed4c500f003f2c26eff0d0'],
      ['58fb9520d174', '58fb9520d1748745e77cce2f02e116c730ce7491f3dc9b7be80f8cda9f832976'],
      ['0c0129d236d4', '0c0129d236d435b212235c633a744e27f631e8e7d822761ee367f45122987739'],
      [candidate.sha256.slice(0, 12).toLowerCase(), candidate.sha256.toLowerCase()]
    ];
    for (const [build, digest] of entries) {
      const archive = path.join(root, 'public/downloads', build, 'baoyan-autofill-v1.16.0.zip');
      expect(createHash('sha256').update(fs.readFileSync(archive)).digest('hex')).toBe(digest);
    }
    expect(candidate.sha256.toLowerCase()).toBe(entries.find(([build]) => build === candidate.sha256.slice(0, 12).toLowerCase())[1]);
  });

  it('preserves the static authorization callback and prevents caching or embedding', () => {
    const callback = fs.readFileSync(path.join(root, 'public/auth/extension-callback/index.html'));
    expect(createHash('sha256').update(callback).digest('hex')).toBe('e1a35150d3441c78aedfdcaf3e6a8132f8d9fbba7c610f3b4b2733b7ed0b08c9');
    const rules = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers;
    for (const pattern of ['/auth/extension-callback/', '/auth/extension-callback/:rest*']) {
      const res = rules.find(r => r.source === pattern);
      const hdr = Object.fromEntries(res.headers.map(h => [h.key.toLowerCase(),h.value]));
      expect(hdr['cache-control']).toContain('no-store');
      expect(hdr['referrer-policy']).toBe('no-referrer');
      expect(hdr['x-frame-options']).toBe('DENY');
      expect(hdr['content-security-policy']).toContain("frame-ancestors 'none'");
    }
  });

  it('keeps the practice form, free backup scope and account check on all entry points', () => {
    const read = n => fs.readFileSync(path.join(root, n), 'utf8');
    const guide = read('app/guide/fill-assistant/page.tsx');
    expect(guide).toContain('/guide/fill-assistant/practice.html');
    expect(guide).toContain('重新授权并刷新');
    expect(read('public/guide/fill-assistant/practice.html')).not.toMatch(/<(form|iframe|script)\b/i);
    const resource = read('app/resources/xunlu-autofill/page.tsx');
    expect(resource).toContain('登录后可免费加密备份当前一份档案');
    expect(resource).toContain('softwareVersion: FILL_ASSISTANT_CANDIDATE.version');
    expect(resource).not.toContain('主动使用 Pro 云保险箱');
    expect(read('app/privacy/page.tsx')).toContain('申请清单不随档案上传');
    const member = read('app/me/membership/page.tsx');
    expect(member).toContain('账号核对码');
    expect(member).toContain('seekoffer-account-display-v1:');
    expect(member).toContain('reference?.owner === accountId');
  });

  it('default packaging only verifies the pinned candidate without touching the ZIP', () => {
    const before = fs.statSync(zipPath).mtimeMs;
    expect(prepareCandidateDownload({ repoRoot: root }).sha256).toBe(candidate.sha256);
    expect(fs.statSync(zipPath).mtimeMs).toBe(before);
  });

  it('the CLI runs through a workspace junction and fails on an invalid candidate path', () => {
    const script = path.join(root, 'scripts/package-fill-assistant-extension.mjs');
    const success = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
    expect(success.status).toBe(0);
    expect(success.stdout).toContain(candidate.sha256);
    const rejected = spawnSync(process.execPath, [script, '--candidate', path.join(root, 'nonexistent-candidate.zip')], { cwd: root, encoding: 'utf8' });
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('ENOENT');
  });

  it('rejects tampered or legacy archives before replacing an existing download', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-candidate-'));
    try {
      fs.mkdirSync(path.join(tempRoot, 'lib'));
      fs.mkdirSync(path.join(tempRoot, 'public/downloads', folder), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, 'lib/fill-assistant-candidate.json'), JSON.stringify(candidate));
      const destination = path.join(tempRoot, 'public/downloads', folder, candidate.filename);
      fs.copyFileSync(zipPath, destination);
      const bad = path.join(tempRoot, 'legacy.zip');
      const changed = Buffer.from(fs.readFileSync(zipPath)); changed[100] ^= 1;
      fs.writeFileSync(bad, changed);
      expect(() => prepareCandidateDownload({ repoRoot: tempRoot, candidatePath: bad })).toThrow('SHA-256 mismatch');
      expect(createHash('sha256').update(fs.readFileSync(destination)).digest('hex').toUpperCase()).toBe(candidate.sha256);
      fs.writeFileSync(destination, changed);
      expect(() => prepareCandidateDownload({ repoRoot: tempRoot, candidatePath: zipPath })).toThrow('SHA-256 mismatch');
      expect(fs.readFileSync(destination)).toEqual(changed);
      expect(() => verifyCandidateArchive(zipPath, { ...candidate, files: 16 })).toThrow('file count');
    } finally {
      if (!path.resolve(tempRoot).startsWith(path.resolve(os.tmpdir()) + path.sep)) throw Error('Temporary test path escaped its parent.');
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

it('keeps a checked local inference component and a guarded transfer entry on the web workbench',()=>{
 const root=process.cwd();
 const read=n=>fs.readFileSync(path.join(root,n),'utf8');
 const m=JSON.parse(read('lib/fill-assistant-local-ai.json'));
 const blob=fs.readFileSync(path.join(root,'public/downloads',m.sha256.slice(0,12).toLowerCase(),m.filename));
 expect(blob.length).toBe(m.bytes);
 expect(createHash('sha256').update(blob).digest('hex').toUpperCase()).toBe(m.sha256);
 expect(read('app/guide/fill-assistant/page.tsx')).toContain('npm.cmd run ai:local:setup');
 expect(read('app/me/page.tsx')).toContain('WebsiteFillAssistant');
 expect(read('app/privacy/page.tsx')).toContain('不接收此次字段内容');
});
