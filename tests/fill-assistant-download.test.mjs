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
const expectedHref = `/downloads/${candidate.filename}?sha256=${candidate.sha256}`;
const zipPath = path.join(root, 'public', 'downloads', candidate.filename);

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
    expect(url.searchParams.get('sha256')).toBe(candidate.sha256);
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
      fs.mkdirSync(path.join(tempRoot, 'public/downloads'), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, 'lib/fill-assistant-candidate.json'), JSON.stringify(candidate));
      const destination = path.join(tempRoot, 'public/downloads', candidate.filename);
      fs.copyFileSync(zipPath, destination);
      const bad = path.join(tempRoot, 'legacy.zip');
      const changed = Buffer.from(fs.readFileSync(zipPath)); changed[100] ^= 1;
      fs.writeFileSync(bad, changed);
      expect(() => prepareCandidateDownload({ repoRoot: tempRoot, candidatePath: bad })).toThrow('SHA-256 mismatch');
      expect(createHash('sha256').update(fs.readFileSync(destination)).digest('hex').toUpperCase()).toBe(candidate.sha256);
      expect(() => verifyCandidateArchive(zipPath, { ...candidate, files: 16 })).toThrow('file count');
    } finally {
      if (!path.resolve(tempRoot).startsWith(path.resolve(os.tmpdir()) + path.sep)) throw Error('Temporary test path escaped its parent.');
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
