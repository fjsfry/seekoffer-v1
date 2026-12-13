import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../../', import.meta.url);
const file = (name) => fileURLToPath(new URL(name, root));
const source = (name) => readFileSync(file(name), 'utf8');

async function bundle(name, platform, folder = 'src') {
  const result = await build({
    entryPoints: [file('workers/seekoffer-api/' + folder + '/' + name + '.ts')],
    tsconfig: file('tsconfig.json'),
    format: 'esm',
    platform,
    bundle: true,
    write: false,
    external: ['node:*']
  });
  return result.outputFiles[0].text;
}

async function seed(db) {
  const directory = 'migrations/d1/snapshot/';
  for (const name of readdirSync(file(directory)).sort()) {
    if (!/^\d+.*\.sql$/.test(name) || name.includes('_optional_')) continue;
    const sql = splitSqlQuery(source(directory + name));
    await db.batch(sql.map((statement) => db.prepare(statement)));
  }
  const compiled = await bundle('notice-projection', 'node');
  const { createNoticeProjection } = await import(
    'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64')
  );
  const notices = JSON.parse(source('data/baoyantongzhi-notices-2026.json'));
  const columns = [
    'id',
    'schoolName',
    'departmentName',
    'projectName',
    'projectType',
    'discipline',
    'publishDate',
    'deadlineDate',
    'eventStartDate',
    'eventEndDate',
    'applyLink',
    'sourceLink',
    'requirements',
    'materialsRequired',
    'examInterviewInfo',
    'contactInfo',
    'remarks',
    'tags',
    'status',
    'year',
    'sourceSite',
    'collectedAt',
    'updatedAt',
    'lastCheckedAt'
  ];
  const names = columns.map((key) => key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()));
  const insert = db.prepare(
    'INSERT INTO main__notices (' +
      names.join(',') +
      ',catalog_projection) VALUES (' +
      [...names, 'catalog_projection'].map(() => '?').join(',') +
      ')'
  );
  const schools = new Map();
  const statements = [];
  for (const [rank, item] of notices.entries()) {
    if (!schools.has(item.schoolName)) schools.set(item.schoolName, schools.size);
    const projection = createNoticeProjection(item, rank, schools.get(item.schoolName));
    if (!projection) continue;
    const fields = columns.map((key) =>
      ['tags', 'materialsRequired'].includes(key) ? JSON.stringify(item[key] ?? []) : (item[key] ?? '')
    );
    statements.push(insert.bind(...fields, JSON.stringify(projection)));
  }
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40));
  const plans = [
    ['pro_monthly', 990, 31],
    ['pro_quarter', 1990, 93],
    ['pro_yearly', 4990, 366]
  ];
  await db.batch([
    db.prepare("INSERT INTO _runtime_state(key, value) VALUES ('notice_version','local-snapshot')"),
    ...plans.map(([name, cents, days], i) =>
      db
        .prepare(
          'INSERT INTO main__billing_plans(id,name,price_cents,duration_days,sort_order,is_recommended) VALUES (?,?,?,?,?,?)'
        )
        .bind(name, name, cents, days, i, Number(i === 1))
    )
  ]);
  return statements.length;
}

async function seedAccounts(db) {
  const now = new Date().toISOString();
  const productId = 'resource_complete_application_kit_v1';
  await db.batch([
    db
      .prepare(
        `INSERT INTO commerce__orders(id,order_no,request_id_hash,access_token_hash,product_id,
      product_version,title_snapshot,amount_cents,currency,contact_type,contact_value,status,payment_provider,
      consent_at,expires_at,paid_at,fulfilled_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        'order-qa',
        'SO2026101012345678',
        'a'.repeat(64),
        'b'.repeat(64),
        productId,
        3,
        '本地测试资料包',
        1590,
        'CNY',
        'email',
        'buyer@example.invalid',
        'fulfilled',
        'jianpay',
        now,
        now,
        now,
        now,
        now,
        now
      ),
    db
      .prepare(
        `INSERT INTO commerce__payments(id,order_id,provider,merchant_order_no,provider_order_id,
      pay_method,amount_cents,currency,status,provider_status,request_hash,payload_hash,expires_at,paid_at,
      created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        'payment-qa',
        'order-qa',
        'jianpay',
        'RCP20261010123456789012',
        'TEST-001',
        'wx',
        1590,
        'CNY',
        'succeeded',
        2,
        'c'.repeat(64),
        'd'.repeat(64),
        now,
        now,
        now,
        now
      ),
    db
      .prepare(
        `INSERT INTO commerce__payment_events(id,payment_id,order_id,source,event_type,
      provider_status,payload_hash,event_data,created_at) VALUES(?,?,?,?,?,?,?,?,?)`
      )
      .bind('event-qa', 'payment-qa', 'order-qa', 'callback', 'payment_succeeded', 2, 'e'.repeat(64), '{}', now)
  ]);
  for (const [index, name] of ['alpha', 'beta', 'reviewer', 'operator'].entries()) {
    const id = '00000000-0000-4000-8000-00000000000' + (index + 1);
    await db.batch([
      db
        .prepare('INSERT INTO main__auth_subjects(id,email_confirmed_at) VALUES(?,?)')
        .bind(id, new Date().toISOString()),
      db.prepare('INSERT INTO main__profiles(id,nickname) VALUES(?,?)').bind(id, name),
      db
        .prepare('INSERT INTO _identity_links VALUES(?,?,?,?)')
        .bind('https://clerk.seekoffer.com.cn', 'user_' + name, 'mnotoltpythkayguhnrk', id)
    ]);
    if (name === 'reviewer' || name === 'operator') {
      await db
        .prepare('INSERT INTO main__admin_users(email,user_id,role,name) VALUES(?,?,?,?)')
        .bind(name + '@example.invalid', id, name === 'reviewer' ? 'content_reviewer' : 'super_admin', name)
        .run();
    }
  }
}

// Use the production entry point and real D1 bindings, never live data, real
// identities, credentials, payment providers or a persistent Wrangler database.
export async function createLocalStack({ port = 0, webPort = 3303, testAccounts = false } = {}) {
  const api = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port,
      modules: true,
      script: testAccounts
        ? await bundle('browser-fixture-worker', 'browser', 'tests')
        : await bundle('snapshot-worker', 'browser'),
      compatibilityDate: '2026-09-08',
      compatibilityFlags: ['nodejs_compat'],
      d1Databases: { CORE: 'seekoffer-disposable-local' },
      d1Persist: false,
      bindings: {
        MODE: 'local',
        PUBLIC_READ_ENABLED: 'true',
        BUSINESS_WRITES_ENABLED: 'false',
        PAYMENT_PROCESSING_ENABLED: 'false',
        PAYMENT_CHECKOUT_ENABLED: 'false',
        FILL_SESSION_WRITES_ENABLED: 'false',
        D1_READ_BUDGET_ENABLED: 'true',
        D1_SCAN_ROWS_PER_DAY: '1500000',
        ...(testAccounts
          ? {
              BUSINESS_WRITES_ENABLED: 'true',
              CLERK_ISSUER: 'https://clerk.seekoffer.com.cn',
              CLERK_BACKEND_SECRET: 'sk_live_synthetic',
              OPERATIONS_WRITES_ENABLED: 'false',
              COMMERCE_LOCAL_PAYMENT_ENABLED: 'true',
              ANALYTICS_ENABLED: 'true',
              ANALYTICS_EVENTS_PER_DAY: '300',
              DESKTOP_DOWNLOAD_TRACKING_ENABLED: 'true',
              DESKTOP_PUBLIC_RELEASE_VERSION: '0.2.26'
            }
          : {}),
        ALLOWED_ORIGINS: [webPort, ...(testAccounts ? [] : [3000])]
          .flatMap((value) => ['http://127.0.0.1:' + value, 'http://localhost:' + value])
          .join(',')
      },
      outboundService: () => new Response(null, { status: 503 })
    })
  );
  try {
    const url = await api.ready;
    const db = await api.getD1Database('CORE');
    const count = await seed(db);
    if (testAccounts) await seedAccounts(db);
    return { api, url, count };
  } catch (error) {
    await api.dispose();
    throw error;
  }
}
