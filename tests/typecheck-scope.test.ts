import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = path.resolve(tmpdir());
const fixturePrefix = 'seekoffer-typecheck-scope-';
const historicalBuildDirectories = ['.next', '.next-web-dev', '.next-desktop', '.next-desktop-dev'];
const activeFiles = [
  'app/example/page.tsx',
  'components/example.tsx',
  'hooks/use-example.ts',
  'lib/example.ts',
  'data/example.ts',
  'types/example.d.ts',
  'tests/example.test.ts',
  'tailwind.config.ts',
  'vitest.config.ts',
  'next-env.d.ts',
  '.next-web/types/app/example/page.ts',
  '.next-web/types/validator.ts',
];
const historicalFiles = [
  'workers/seekoffer-api/src/example.ts',
  'artifacts/old-release/app/example/page.tsx',
  'artifacts/old-release/components/example.tsx',
  'artifacts/old-release/tests/example.test.ts',
  'artifacts/old-release/next-env.d.ts',
  'artifacts/nested/workspace/.next/types/app/example/page.ts',
  'backups/old-release/app/example/page.tsx',
  'releases/old-release/components/example.tsx',
  'outputs/old-release/tests/example.test.ts',
  'tmp/old-release/lib/example.ts',
  'hosting-dist/old-release/app/example/page.tsx',
  '.local-backups/old-release/hooks/example.ts',
  'undefined/old-release/types/example.d.ts',
  ...historicalBuildDirectories.flatMap((directory) => [
    `${directory}/types/app/example/page.ts`,
    `${directory}/types/validator.ts`,
    `${directory}/types/routes.d.ts`,
  ]),
];
let fixtureRoot: string;
let discoveredFiles: string[];
let parsedFixture: ts.ParsedCommandLine;

const relativeFile = (root: string, filename: string) => path.relative(root, path.resolve(root, filename)).replaceAll('\\', '/');
const isHistoricalBuildFile = (filename: string) => historicalBuildDirectories.some((directory) => filename.startsWith(`${directory}/`));

beforeAll(() => {
  fixtureRoot = fs.mkdtempSync(path.join(tempRoot, fixturePrefix));
  for (const filename of [...activeFiles, ...historicalFiles]) {
    const absolute = path.join(fixtureRoot, filename);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    const source = historicalFiles.includes(filename)
      ? "import './deleted-old-route';\nexport const staleValue: string = 1;\n"
      : filename === 'lib/example.ts'
        ? 'export const currentValue: string = 1;\n'
        : 'export {};\n';
    fs.writeFileSync(absolute, source);
  }

  const base = ts.readConfigFile(path.join(repoRoot, 'tsconfig.json'), ts.sys.readFile);
  expect(base.error).toBeUndefined();
  // Simulate Next adding generated paths back to the build configuration.
  base.config.include = [...(base.config.include || []), ...historicalBuildDirectories.map((directory) => `${directory}/types/**/*.ts`)];
  base.config.exclude = ['node_modules', 'supabase'];
  fs.writeFileSync(path.join(fixtureRoot, 'tsconfig.json'), JSON.stringify(base.config));
  const config = ts.readConfigFile(path.join(repoRoot, 'tsconfig.typecheck.json'), ts.sys.readFile);
  expect(config.error).toBeUndefined();
  fs.writeFileSync(path.join(fixtureRoot, 'tsconfig.typecheck.json'), JSON.stringify(config.config));
  parsedFixture = ts.parseJsonConfigFileContent(config.config, ts.sys, fixtureRoot, undefined, path.join(fixtureRoot, 'tsconfig.typecheck.json'));
  expect(parsedFixture.errors).toEqual([]);
  discoveredFiles = parsedFixture.fileNames.map((filename) => relativeFile(fixtureRoot, filename));
});

afterAll(() => {
  if (!fixtureRoot) return;
  const resolved = path.resolve(fixtureRoot);
  if (path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith(fixturePrefix)) {
    throw new Error('Refusing to remove a path outside the typecheck fixture directory.');
  }
  fs.rmSync(resolved, { recursive: true, force: true });
});

describe('TypeScript compilation scope', () => {
  it('runs standard typecheck with the dedicated config that Next does not rewrite', () => {
    const metadata = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(metadata.scripts.typecheck).toBe('tsc --noEmit --incremental false -p tsconfig.typecheck.json');
  });

  it('does not discover archived sources or stale generated validators', () => {
    for (const filename of historicalFiles) expect(discoveredFiles).not.toContain(filename);
    expect(discoveredFiles.filter(isHistoricalBuildFile)).toEqual([]);
  });

  it('continues to check active application, test, config and current web route types', () => {
    for (const filename of activeFiles) expect(discoveredFiles).toContain(filename);
  });

  it('selects generated types only from the actual Next.js web distDir', () => {
    const configUrl = pathToFileURL(path.join(repoRoot, 'next.config.mjs')).href;
    const webDistDirectory = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      `import config from ${JSON.stringify(configUrl)}; process.stdout.write(config.distDir);`,
    ], {
      cwd: repoRoot,
      env: { ...process.env, SEEKOFFER_BUILD_TARGET: 'web', NEXT_PUBLIC_SEEKOFFER_SURFACE: 'web' },
      encoding: 'utf8',
    }).trim();
    const config = ts.readConfigFile(path.join(repoRoot, 'tsconfig.typecheck.json'), ts.sys.readFile);
    const generatedIncludes = (config.config.include as string[]).filter((entry) => entry.includes('/types/'));
    expect(generatedIncludes).toEqual([`${webDistDirectory}/types/**/*.ts`]);
    expect(config.config.exclude).toEqual(expect.arrayContaining(historicalBuildDirectories));
  });

  it('keeps the real tsc --showConfig file list free of historical build roots', () => {
    const result = execFileSync(process.execPath, [
      path.join(repoRoot, 'node_modules/typescript/bin/tsc'),
      '--showConfig', '--project', path.join(repoRoot, 'tsconfig.typecheck.json'),
    ], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const config = JSON.parse(result) as { files: string[] };
    const files = config.files.map((filename) => relativeFile(repoRoot, filename));
    expect(files.filter(isHistoricalBuildFile)).toEqual([]);
    for (const filename of ['app/page.tsx', 'components/notice-detail-page.tsx', 'lib/billing-api.ts', 'tests/typecheck-scope.test.ts']) {
      expect(files).toContain(filename);
    }
    const validator = '.next-web/types/validator.ts';
    if (fs.existsSync(path.join(repoRoot, validator))) expect(files).toContain(validator);
  });

  it('still reports an active source type error while ignoring stale fixture errors', () => {
    const program = ts.createProgram({
      rootNames: parsedFixture.fileNames,
      options: { ...parsedFixture.options, incremental: false, types: [] },
    });
    const diagnostics = ts.getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.file && [...activeFiles, ...historicalFiles].includes(relativeFile(fixtureRoot, diagnostic.file.fileName)))
      .map((diagnostic) => ({ file: relativeFile(fixtureRoot, diagnostic.file!.fileName), code: diagnostic.code }));
    expect(diagnostics).toEqual([{ file: 'lib/example.ts', code: 2322 }]);
  });
});
