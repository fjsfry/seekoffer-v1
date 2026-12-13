import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { adminRoutes } from '../lib/admin-policy';
import { SITE_ROUTES, PRODUCTION_API_ORIGIN } from '../lib/site-contract';
import pages from '../lib/site-pages.json';
import { footerColumns } from '../lib/site-content';
import { PUBLISHED_DESKTOP_RELEASE } from '../lib/desktop-public-release';

function sources(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile() && /\.tsx?$/.test(item.name))
    .map((item) => join(item.parentPath, item.name).replaceAll('\\', '/'));
}

function violations(path: string) {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const worker = path.startsWith('workers/');
  const problems: string[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
    ) {
      const specifier = ts.isCallExpression(node) ? node.arguments[0] : node.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) {
        const target = specifier.text;
        if (
          /(^|\/)(tests|fixtures|artifacts|backups|supabase)(\/|$)/.test(target) ||
          target.startsWith('@supabase/')
        ) {
          problems.push(path + ': retired or test import ' + target);
        }
        if (worker && (/^(?:react|next|@tauri-apps)\b/.test(target) || /\/(components|app|hooks)\//.test(target)))
          problems.push(path + ': browser dependency ' + target);
        if (
          !worker &&
          (/\/(workers|cloudbase-data|mock-data)(\/|$)/.test(target) || target.includes('/desktop-app-shell'))
        )
          problems.push(path + ': web dependency ' + target);
      }
    }
    if (
      !worker &&
      ts.isCallExpression(node) &&
      node.expression.getText(source) === 'fetch' &&
      !['lib/site-http.ts', 'lib/desktop-download-analytics.ts'].includes(path)
    ) {
      problems.push(path + ': transport bypass');
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return problems;
}

it('keeps HTTP adapters, website, tests, native shell, and Worker imports separated', () => {
  const files = ['app', 'components', 'hooks', 'lib', 'workers/seekoffer-api/src']
    .flatMap(sources)
    .filter(
      (path) =>
        !/(^|\/)desktop-(?!download-analytics|download-action)|build-surface\.desktop|lib\/cloudbase-data\.ts/.test(
          path
        )
    );
  expect(files.length).toBeGreaterThan(150);
  expect(files.flatMap(violations)).toEqual([]);
});

it('keeps deployment settings and route ownership consistent with the current API', () => {
  const production = JSON.parse(readFileSync('workers/seekoffer-api/wrangler.production.jsonc', 'utf8'));
  expect(production.main).toBe('src/snapshot-worker.ts');
  expect(
    production.routes.some((route: { pattern: string }) => route.pattern === new URL(PRODUCTION_API_ORIGIN).host)
  ).toBe(true);
  expect(production.d1_databases).toContainEqual(
    expect.objectContaining({ binding: 'CORE', database_name: 'seekoffer-core' })
  );
  expect(production.vars.DESKTOP_PUBLIC_RELEASE_VERSION).toBe(PUBLISHED_DESKTOP_RELEASE.version);
  expect(production.vars.D1_READ_BUDGET_ENABLED).toBe('true');
  expect(production.vars.FILL_SESSION_WRITES_ENABLED).toBe('false');
  expect(new Set(Object.values(SITE_ROUTES)).size).toBe(Object.keys(SITE_ROUTES).length);
  expect(pages.admin.sort()).toEqual(
    ['/admin', '/admin/login', '/admin/crawlers', ...Object.keys(adminRoutes)].sort()
  );
  const links = new Set([...pages.public, ...pages.navigation.map((item) => item.href), ...pages.workspace]);
  for (const column of footerColumns) {
    for (const link of column.links) expect(links.has(link.href), link.href).toBe(true);
  }
});
