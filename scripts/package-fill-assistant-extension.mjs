import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readCandidateMetadata(repoRoot = defaultRoot) {
  const metadata = JSON.parse(fs.readFileSync(path.join(repoRoot, 'lib', 'fill-assistant-candidate.json'), 'utf8'));
  if (metadata.candidate !== true || !/^\d+\.\d+\.\d+$/.test(metadata.version)
    || metadata.filename !== `baoyan-autofill-v${metadata.version}.zip`
    || !/^[A-F0-9]{64}$/.test(metadata.sha256)
    || !Number.isSafeInteger(metadata.bytes) || metadata.bytes <= 0
    || !Number.isSafeInteger(metadata.files) || metadata.files < 1) {
    throw new Error('Invalid canonical candidate metadata.');
  }
  return metadata;
}

export function verifyCandidateArchive(archivePath, metadata) {
  const archive = fs.readFileSync(archivePath);
  const digest = createHash('sha256').update(archive).digest('hex').toUpperCase();
  if (archive.length !== metadata.bytes || digest !== metadata.sha256) {
    throw new Error('Candidate size or SHA-256 mismatch; no download was replaced.');
  }
  let end = archive.length - 22;
  const lowerBound = Math.max(0, archive.length - 65557);
  while (end >= lowerBound && archive.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < lowerBound || archive.readUInt16LE(end + 4) !== 0 || archive.readUInt16LE(end + 6) !== 0
    || end + 22 + archive.readUInt16LE(end + 20) !== archive.length) throw new Error('Unsupported candidate ZIP.');
  const entryCount = archive.readUInt16LE(end + 10);
  const centralSize = archive.readUInt32LE(end + 12);
  let offset = archive.readUInt32LE(end + 16);
  if (offset + centralSize !== end || entryCount !== metadata.files) throw new Error('Candidate file count or ZIP directory mismatch.');
  const entries = new Map();
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > end || archive.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid candidate ZIP entry.');
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const name = archive.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || entries.has(name)) throw new Error('Unsafe candidate ZIP path.');
    entries.set(name, { method: archive.readUInt16LE(offset + 10), compressedBytes: archive.readUInt32LE(offset + 20), localOffset: archive.readUInt32LE(offset + 42) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (offset !== end) throw new Error('Invalid candidate ZIP directory length.');
  for (const name of ['manifest.json', 'src/background.js', 'src/bridge-protocol.js', 'src/seekoffer-bridge.js', 'src/sidepanel.html']) {
    if (!entries.has(name)) throw new Error(`Canonical extension is missing ${name}.`);
  }
  const entry = entries.get('manifest.json');
  const start = entry.localOffset;
  if (archive.readUInt32LE(start) !== 0x04034b50) throw new Error('Invalid candidate manifest entry.');
  const dataOffset = start + 30 + archive.readUInt16LE(start + 26) + archive.readUInt16LE(start + 28);
  const bytes = archive.subarray(dataOffset, dataOffset + entry.compressedBytes);
  const manifestBytes = entry.method === 0 ? bytes : entry.method === 8 ? inflateRawSync(bytes, { maxOutputLength: 65536 }) : null;
  if (!manifestBytes) throw new Error('Unsupported manifest compression.');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (manifest.version !== metadata.version || manifest.manifest_version !== 3 || manifest.background?.service_worker !== 'src/background.js') {
    throw new Error('Canonical candidate manifest mismatch.');
  }
  return { archive, metadata, entries: [...entries.keys()] };
}

export function prepareCandidateDownload({ repoRoot = defaultRoot, candidatePath } = {}) {
  const metadata = readCandidateMetadata(repoRoot);
  const build = metadata.sha256.slice(0, 12).toLowerCase();
  const destination = path.join(repoRoot, 'public', 'downloads', build, metadata.filename);
  const verified = verifyCandidateArchive(candidatePath || destination, metadata);
  // Never package this repository's retired 16-file extension. Only import the
  // exact reviewed canonical candidate; running without --candidate is read-only.
  if (candidatePath && path.resolve(candidatePath) !== path.resolve(destination)) {
    if (fs.existsSync(destination)) {
      verifyCandidateArchive(destination, metadata);
      return { destination, ...metadata };
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, verified.archive, { flag: 'wx' });
    verifyCandidateArchive(destination, metadata);
  }
  return { destination, ...metadata };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  try {
    if (args.length && (args.length !== 2 || args[0] !== '--candidate' || !args[1])) {
      throw new Error('Usage: node scripts/package-fill-assistant-extension.mjs [--candidate PATH_TO_VERIFIED_ZIP]');
    }
    const result = prepareCandidateDownload({ candidatePath: args[1] });
    console.log(`Local canonical candidate verified: ${result.filename}; ${result.files} files; ${result.bytes} bytes; SHA-256 ${result.sha256}. No deployment performed.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
