import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { prepareWebExport } from '../scripts/prepare-web-export.mjs';
import { digestTree, publicEnvironmentDigest } from '../scripts/web-build-id.mjs';

it('binds an export to public settings only, independently of enumeration order', () => {
  const input = { NEXT_PUBLIC_D1_API_URL: 'https://example.invalid', NEXT_PUBLIC_AUTH_ENABLE_GUEST: 'true' };
  const digest = publicEnvironmentDigest({ ...input, PRIVATE_KEY: 'not-an-input' });
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  expect(publicEnvironmentDigest(Object.fromEntries(Object.entries(input).reverse()))).toBe(digest);
  expect(publicEnvironmentDigest({ ...input, NEXT_PUBLIC_AUTH_ENABLE_GUEST: 'false' })).not.toBe(digest);
  expect(publicEnvironmentDigest({ ...input, NEXT_PUBLIC_D1_API_URL: '' })).not.toBe(digest);
});

it('rejects changed bytes or paths, while ignoring unrelated files outside of build inputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'seekoffer-web-digest-'));
  try {
    const file = join(root, 'page.js');
    writeFileSync(file, 'first');
    const hash = digestTree(root, ['page.js']);
    writeFileSync(join(root, 'unrelated.txt'), 'ignore');
    expect(digestTree(root, ['page.js'])).toBe(hash);
    writeFileSync(file, 'other');
    expect(digestTree(root, ['page.js'])).not.toBe(hash);
    writeFileSync(file, 'first');
    renameSync(file, join(root, 'renamed.js'));
    expect(digestTree(root, ['renamed.js'])).not.toBe(hash);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('only removes identical native copies and preserves the website screenshot and public sources', () => {
  const root = mkdtempSync(join(tmpdir(), 'seekoffer-export-'));
  try {
    const native = join(root, 'public', 'desktop-splash.html');
    const exported = join(root, '.next-web');
    const splash = join(exported, 'desktop-splash.html');
    const screenshot = join(exported, 'desktop', 'seekoffer-workbench-download.png');
    mkdirSync(join(root, 'public'));
    mkdirSync(join(exported, 'desktop'), { recursive: true });
    writeFileSync(native, 'original');
    writeFileSync(splash, 'modified');
    writeFileSync(screenshot, 'web image');
    expect(() => prepareWebExport(root)).toThrow('Modified export file');
    expect(readFileSync(splash, 'utf8')).toBe('modified');
    writeFileSync(splash, 'original');
    expect(prepareWebExport(root)).toEqual({ removed: 1, bytes: 8 });
    expect(existsSync(splash)).toBe(false);
    expect(readFileSync(native, 'utf8')).toBe('original');
    expect(readFileSync(screenshot, 'utf8')).toBe('web image');
    const unknown = join(exported, 'desktop', 'unclassified.png');
    writeFileSync(unknown, 'retained');
    expect(() => prepareWebExport(root)).toThrow('Classify desktop assets');
    expect(readFileSync(unknown, 'utf8')).toBe('retained');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
