import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webImages = ['seekoffer-workbench-download.png', 'seekoffer-workbench-download-v0.2.22.png'];
const native = [
  'desktop-splash.html',
  'desktop/application-progress-illustration.png',
  'desktop/seekoffer-app-icon-v2.png',
  'desktop/seekoffer-login-background-v2.png',
  'desktop/seekoffer-login-background-v2.webp',
  'desktop/seekoffer-login-landscape-v1.png',
  'desktop/seekoffer-mark.png'
];

// Next's static export copies the entire public directory, including Tauri
// assets. Only remove known, byte-identical generated copies. New assets need
// an explicit surface decision instead of a recursive directory deletion.
export function prepareWebExport(root) {
  const base = realpathSync(root);
  const out = join(base, '.next-web');
  assert.equal(realpathSync(out), out, 'Unexpected web export path');
  assert.equal(realpathSync(join(out, 'desktop')), join(out, 'desktop'), 'Unexpected desktop asset path');
  const copies = [];
  for (const name of native) {
    const file = join(out, name);
    if (!existsSync(file)) continue;
    assert.ok(lstatSync(file).isFile() && realpathSync(file) === file, 'Unsafe export file: ' + name);
    const data = readFileSync(file);
    assert.ok(data.equals(readFileSync(join(base, 'public', name))), 'Modified export file: ' + name);
    copies.push({ file, bytes: data.length });
  }
  const keep = readdirSync(join(out, 'desktop')).filter((name) => !native.includes('desktop/' + name));
  assert.ok(
    keep.length > 0 && keep.every((name) => webImages.includes(name)),
    'Classify desktop assets before exporting the website'
  );
  assert.ok(
    keep.some((name) => lstatSync(join(out, 'desktop', name)).isFile()),
    'Missing download page screenshot'
  );
  for (const copy of copies) unlinkSync(copy.file);
  return { removed: copies.length, bytes: copies.reduce((sum, copy) => sum + copy.bytes, 0) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const summary = prepareWebExport(fileURLToPath(new URL('../', import.meta.url)));
  console.log('Web export: omitted', summary.removed, 'desktop-only files,', summary.bytes, 'bytes');
}
