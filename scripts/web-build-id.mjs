import assert from 'node:assert/strict';
import nextEnv from '@next/env';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const inputs = [
  'app',
  'components',
  'data',
  'hooks',
  'lib',
  'public',
  'types',
  'package.json',
  'package-lock.json',
  'postcss.config.mjs',
  'tailwind.config.ts',
  'tsconfig.json',
  'next.config.mjs',
  'vercel.json',
  'scripts/prepare-web-export.mjs',
  'scripts/verify-web-release.mjs',
  'scripts/verify-build-target-isolation.mjs',
  'scripts/package-fill-assistant-extension.mjs',
  'scripts/web-build-id.mjs'
];
const evidence = join(root, 'artifacts/web-build');
const sourceFile = join(evidence, 'before.json');
const receipt = join(evidence, 'verified.json');

// Hash length-delimited paths and raw contents, not timestamps or absolute
// machine paths. The receipt is private to this checkout, never a public file.
export function digestTree(base, paths) {
  const hash = createHash('sha256');
  const files = paths
    .flatMap((name) => {
      const path = join(base, name);
      if (statSync(path).isFile()) return [name];
      return readdirSync(path, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(base, join(entry.parentPath, entry.name)).split(sep).join('/'));
    })
    .sort();
  for (const path of files) {
    const data = readFileSync(join(base, path));
    hash.update(JSON.stringify([path, data.byteLength])).update(data);
  }
  return hash.digest('hex');
}

// Resolve .env files the same way as a Next production build. Hash only
// public inputs; no session or deployment secret belongs in a receipt.
export function publicEnvironmentDigest(environment) {
  const values = Object.keys(environment)
    .filter((key) => key.startsWith('NEXT_PUBLIC_'))
    .sort()
    .map((key) => [key, environment[key]]);
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

function readEnvironment() {
  const { combinedEnv } = nextEnv.loadEnvConfig(root, false);
  return publicEnvironmentDigest(combinedEnv);
}

export function beginBuild() {
  mkdirSync(evidence, { recursive: true });
  writeFileSync(sourceFile, JSON.stringify({ source: digestTree(root, inputs), config: readEnvironment() }));
}

export function finishBuild() {
  const { source, config } = JSON.parse(readFileSync(sourceFile, 'utf8'));
  assert.equal(
    readEnvironment(),
    config,
    'Public configuration changed during the build. Run npm run build again.'
  );
  assert.equal(digestTree(root, inputs), source, 'Web source changed during the build. Run npm run build again.');
  const verified = { source, config, output: digestTree(root, ['.next-web']) };
  writeFileSync(receipt, JSON.stringify(verified, null, 2) + '\n');
  return verified;
}

export function verifyBuild() {
  const verified = JSON.parse(readFileSync(receipt, 'utf8'));
  assert.equal(
    readEnvironment(),
    verified.config,
    'Public configuration changed. Run npm run build before previewing.'
  );
  assert.equal(
    digestTree(root, inputs),
    verified.source,
    'Web source changed. Run npm run build before previewing.'
  );
  assert.equal(
    digestTree(root, ['.next-web']),
    verified.output,
    'Web export changed. Run npm run build before previewing.'
  );
  return verified;
}
