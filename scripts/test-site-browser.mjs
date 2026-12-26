import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startPreview } from './preview-site.mjs';

const assets = 'artifacts/site-browser';
const pages = JSON.parse(readFileSync('lib/site-pages.json', 'utf8'));
const executablePath = [
  process.env.CHROME_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find((path) => path && existsSync(path));
assert.ok(executablePath, 'Install Chromium or set CHROME_BIN to the browser executable');
mkdirSync(assets, { recursive: true });
rmSync(join(assets, 'failure.png'), { force: true });

const preview = await startPreview(0, true);
let browser;
const errors = [];
async function visit(page, path) {
  const result = await page.goto(preview.url + path, { waitUntil: 'domcontentloaded' });
  assert.equal(result?.status(), 200, path);
  await page.locator('body').waitFor();
}
async function checkPage(page, name) {
  const stats = await page.evaluate(() => ({
    text: document.body.innerText.length,
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    error: /Application error|Internal Server Error|页面出现异常/.test(document.body.innerText)
  }));
  if (name.endsWith('-admin-login')) {
    for (const selector of ['input[type="email"]', 'input[type="password"]', 'button[type="submit"]']) {
      const visible = await page.locator(selector).evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight && box.width > 0 && box.height > 0;
      });
      assert.ok(visible, name + ': inaccessible form control ' + selector);
    }
  } else assert.ok(stats.text > 40, name + ': missing page content');
  await page.waitForFunction(
    () =>
      [...document.images].every((image) => {
        const rect = image.getBoundingClientRect();
        if (
          !rect.width ||
          !rect.height ||
          rect.top >= innerHeight ||
          rect.bottom <= 0 ||
          rect.right <= 0 ||
          rect.left >= innerWidth ||
          !image.src.startsWith(location.origin)
        )
          return true;
        // Carousel slides can be clipped by their parent even inside the viewport.
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return hit !== image || (image.complete && image.naturalWidth > 0);
      }),
    undefined,
    { timeout: 5000 }
  );
  assert.ok(!stats.error && stats.width <= stats.viewport + 1, name + ': ' + JSON.stringify(stats));
  await page.screenshot({ animations: 'disabled', path: join(assets, name + '.png') });
}
async function localPage(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === preview.url || url.origin === preview.apiUrl) return route.continue();
    if (!['image', 'font'].includes(route.request().resourceType()))
      errors.push('Unexpected external request: ' + url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(page.url() + ': ' + error.message.slice(0, 200)));
  page.on('response', (response) => {
    if (response.url().startsWith(preview.url + '/') && response.status() >= 400) {
      errors.push(response.status() + ' ' + response.url());
    }
  });
  return page;
}

try {
  browser = await chromium.launch({ executablePath, headless: true });
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [390, 844]
  ]) {
    const page = await localPage(width, height);
    const adminReads = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/v1/admin' && request.method() === 'POST')
        adminReads.push(request.postDataJSON().resource);
    });
    const label = (suffix) => width + '-' + suffix;
    await visit(page, '/');
    await page
      .getByText(preview.count + '+', { exact: true })
      .first()
      .waitFor();
    const hero = page.locator('[data-home-hero]');
    const title = hero.getByRole('heading', { level: 1, name: /保研申请/ });
    await title.waitFor();
    const workspace = hero.getByRole('link', { name: '申请工作台', exact: true });
    await workspace.waitFor();
    assert.match(await workspace.getAttribute('href'), /^\/me\/?$/);
    const shortcuts = hero.getByRole('navigation', { name: '按申请阶段和截止时间查通知' });
    for (const [name, type] of [['夏令营', '夏令营'], ['预推免', '预推免'], ['正式推免', '推免']]) {
      const link = shortcuts.getByRole('link', { name, exact: true });
      await link.waitFor();
      const target = new URL(await link.getAttribute('href'), preview.url);
      assert.match(target.pathname, /^\/notices\/?$/);
      assert.equal(target.searchParams.get('type'), type);
    }
    assert.match(await shortcuts.getByRole('link', { name: '近 7 天截止' }).getAttribute('href'), /^\/deadlines\/?$/);
    const header = page.getByRole('banner');
    if (width < 1024) await header.getByRole('button', { name: '打开导航菜单' }).click();
    const download = header.locator('a[href^="/download"]:visible');
    await download.waitFor();
    assert.match(await download.getAttribute('href'), /^\/download\/?$/);
    if (width < 1024) await page.keyboard.press('Escape');
    assert.equal(await hero.locator('button, input, li').count(), 0, 'No secondary panel in the hero');
    const heading = await title.boundingBox();
    const action = await workspace.boundingBox();
    assert.ok(heading.y + heading.height <= action.y && action.y + action.height <= height);
    const noticeLink = hero.getByRole('link', { name: '进入通知库', exact: true });
    assert.match(await noticeLink.getAttribute('href'), /^\/notices\/?$/);
    const primary = await noticeLink.boundingBox();
    assert.ok(Math.abs((primary.x + action.x + action.width) / 2 - width / 2) < 2, 'Actions centered');
    assert.equal(await page.getByRole('region', { name: '数据概览' }).getByRole('link').count(), 4);
    const home = page.getByRole('main');
    await home.getByRole('button', { name: '分阶段统计' }).click();
    const byStage = home.getByRole('table', { name: '热门院校分阶段统计' });
    assert.equal(await byStage.locator('tbody tr').first().locator('td').count(), 5);
    await home.getByRole('button', { name: '院校概览' }).click();
    const schoolCards = home.getByRole('list', { name: '热门院校通知统计' });
    await schoolCards.waitFor();
    const cards = schoolCards.getByRole('listitem');
    assert.equal(await cards.count(), 6);
    assert.equal(await schoolCards.getByRole('link', { name: /查看.+全部通知/ }).count(), 6);
    const card = cards.first();
    const schoolTarget = new URL(await card.getByRole('link', { name: /查看.+全部通知/ }).getAttribute('href'), preview.url);
    assert.ok(schoolTarget.searchParams.get('school'));
    assert.equal(schoolTarget.searchParams.get('schoolMatch'), 'exact');
    assert.equal(schoolTarget.searchParams.has('status'), false);
    const summer = new URL(await card.getByRole('link', { name: /夏令营 .+ 条/ }).getAttribute('href'), preview.url);
    assert.equal(summer.searchParams.get('school'), schoolTarget.searchParams.get('school'));
    assert.equal(summer.searchParams.get('type'), '夏令营');
    assert.equal(summer.searchParams.get('schoolMatch'), 'exact');
    await page.evaluate(() => window.scrollTo(0, 0));
    const activity = home.getByRole('region', { name: '最新通知', exact: true });
    const detail = activity.getByRole('listitem').first().getByRole('link');
    await detail.waitFor();
    const fromList = new URL(await detail.getAttribute('href'), preview.url);
    assert.equal(fromList.searchParams.get('returnTo'), '/#home-latest');
    assert.ok((await detail.locator('p').innerText()).length > 0, 'Homepage shows full notice titles');
    await home.getByRole('heading', { name: /截止提醒.*近 7 天/ }).waitFor();
    const features = home.getByRole('region', { name: '为什么选择寻鹿' });
    assert.equal(await features.getByRole('listitem').count(), 6);
    const steps = home.getByRole('region', { name: /三步开始/ });
    assert.equal(await steps.locator('ol').getByRole('listitem').count(), 3);
    assert.equal(await steps.locator('ul').getByRole('listitem').count(), 5);
    assert.match(await steps.getByRole('link', { name: /Windows 桌面端/ }).getAttribute('href'), /^\/download\/?$/);
    const shortcutsPanel = home.getByRole('region', { name: '我的申请工作台' });
    for (const view of ['applications', 'schedule', 'contacts']) {
      await shortcutsPanel.locator('a[href*="view=' + view + '"]').waitFor();
    }
    const libraries = home.getByRole('region', { name: '院校与资源' });
    for (const route of ['colleges', 'resources']) {
      await libraries.locator('a[href^="/' + route + '"]').waitFor();
    }
    await checkPage(page, label('home'));
    await detail.click();
    await page.getByRole('link', { name: '返回首页', exact: true }).click();
    await detail.waitFor();
    assert.equal(new URL(page.url()).hash, '#home-latest');
    await hero.getByRole('link', { name: '进入通知库', exact: true }).click();
    await page
      .getByText(/共 [\d,]+ 条结果/)
      .first()
      .waitFor();
    assert.equal(await page.getByText(/本地历史资料|通知加载失败/).count(), 0);
    await checkPage(page, label('notices'));
    await page.getByRole('heading', { name: '通知库', exact: true }).waitFor();
    await page.getByText('快捷筛选', { exact: true }).waitFor();
    await page.getByText('截止提醒', { exact: true }).first().waitFor();
    await page.locator('main article').first().waitFor();
    assert.equal(await page.getByText('急', { exact: true }).count(), 0);
    const search = page.getByPlaceholder('搜索学校 / 学院 / 专业关键词');
    const lookup = page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('q') === '温州医科大学' && response.request().method() === 'GET'
    );
    await search.fill('温州医科大学');
    assert.equal((await lookup).status(), 200);
    const notice = page.locator('a[href*="/notices/baoyantongzhi-"]').first();
    await notice.waitFor();
    const href = await notice.getAttribute('href');
    await notice.click();
    await page.waitForURL((url) => url.pathname.includes('baoyantongzhi-'));
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await checkPage(page, label('notice-detail'));
    const source = page.getByRole('link', { name: '查看完整通知', exact: true });
    await source.waitFor();
    assert.ok(await source.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    const save = page.getByRole('button', { name: /^(保存参考|加入申请清单)$/ });
    await save.click();
    const saveDialog = page.getByRole('dialog');
    await saveDialog.getByText(/温州医科大学/).waitFor();
    const submit = saveDialog.getByRole('button', { name: '登录并保存' });
    assert.ok(await submit.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await page.keyboard.press('Escape');
    await saveDialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.matches('main button'));
    await save.evaluate(el => {
      if (el !== document.activeElement) throw Error('Dismissed login must return focus to save');
    });
    assert.ok(href?.startsWith('/notices/'));
    await page.getByRole('link', { name: '返回通知库', exact: true }).click();
    await page.getByText(/共 [\d,]+ 条结果/).first().waitFor();
    assert.equal(await search.inputValue(), '温州医科大学');
    assert.equal(new URL(page.url()).searchParams.get('q'), '温州医科大学');
    if (width === 1280) {
      await page.getByRole('button', { name: '重置筛选' }).click();
      await page.getByRole('button', { name: '高级筛选' }).click();
      await page.getByRole('combobox', { name: '学校', exact: true }).selectOption({label: '北京大学'});
      await page.getByRole('button', { name: '收起筛选' }).click();
      await page.getByRole('button', { name: '清除北京大学' }).waitFor();
      await page.getByRole('button', { name: '下一页' }).click();
      await page.waitForURL(url => url.searchParams.get('page') === '2');
      const target = page.locator('main article').nth(4);
      await target.scrollIntoViewIfNeeded();
      const openDetail = target.getByRole('link', { name: '查看详情' });
      // Record the viewport at the click, after any automatic scrolling by the browser.
      const position = { id: await target.getAttribute('id'), y: -1 };
      await page.exposeFunction('recordNoticePosition', y => { position.y = y; });
      await openDetail.evaluate(el => el.addEventListener('click', () => window.recordNoticePosition(window.scrollY),
        { capture: true, once: true }));
      await openDetail.click();
      assert.ok(position.y > 0);
      await page.getByRole('link', { name: '返回通知库' }).click();
      await page.waitForFunction(({id,y}) => document.getElementById(id) && Math.abs(scrollY - y) < 3, position);
      assert.equal(new URL(page.url()).searchParams.get('page'), '2');
      assert.equal(new URL(page.url()).searchParams.get('school'), '北京大学');
      await page.getByRole('button', { name: '清除北京大学' }).click();
      await page.waitForURL(url => !url.searchParams.has('school') && !url.searchParams.has('page'));
    }
    await visit(page, '/download/');
    await page.locator('img[src*="seekoffer-workbench-download"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () => document.querySelector('img[src*="seekoffer-workbench-download"]')?.naturalWidth > 0
    );
    await checkPage(page, label('download'));
    await visit(page, '/pro/');
    await page.getByRole('radio', { name: /Pro 月度/ }).waitFor({ state: 'attached' });
    await page.getByText('查看免费版与 Pro 的区别').click();
    const row = page.getByRole('row', { name: /加入通知/ });
    assert.equal(await row.getByText('不限数量').count(), 2);
    await checkPage(page, label('pro'));
    await visit(page, '/resources/complete-application-kit/');
    await page.getByText(/15\.9/).first().waitFor();
    await checkPage(page, label('resource'));
    await visit(page, '/me/');
    await page.getByText(/别再用 Excel/).waitFor();
    await checkPage(page, label('workspace'));
    await visit(page, '/admin/payments/');
    await page.waitForURL((url) => url.pathname === '/admin/login/');
    await page.getByText('管理员邮箱').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('next')?.replace(/\/$/, ''), '/admin/payments');
    assert.deepEqual(adminReads, [], 'signed-out admin routes must not start private reads');
    await checkPage(page, label('admin-login'));
    console.log(
      'Verified ' +
        width +
        'px: public navigation, D1 search, detail, download, plans, resource, workspace, admin redirect'
    );
    await page.context().close();
  }

  const page = await localPage(1280, 820);
  const staticId = JSON.parse(readFileSync('data/static-notice-ids.json', 'utf8'))[0];
  await page.route(preview.apiUrl + '/v1/notices/' + staticId, (route) =>
    route.fulfill({
      status: 404,
      headers: { 'Access-Control-Allow-Origin': preview.url },
      json: { error: 'NOTICE_UNAVAILABLE' }
    })
  );
  await visit(page, '/notices/' + staticId + '/');
  await page.getByText('通知详情暂不可用').waitFor();
  assert.equal(await page.getByRole('button', { name: /^(加入工作台|加入申请清单|保存参考)$/ }).count(), 0);
  await page.route(preview.apiUrl + '/v1/notices?*', (route) => route.abort());
  await visit(page, '/notices/');
  await page.getByText(/本地历史资料/).waitFor();
  await page.getByText(/共 [\d,]+ 条结果/).waitFor();
  await page.unroute(preview.apiUrl + '/v1/notices?*');
  await page.getByRole('button', { name: /刷新/ }).first().click();
  await page.getByText(/本地历史资料/).waitFor({ state: 'hidden' });
  await page.getByText(/共 [\d,]+ 条结果/).waitFor();
  assert.equal(await page.getByText(/通知加载失败/).count(), 0);
  console.log('Verified unavailable static detail, disconnected fallback and refreshed data');
  for (const path of [...pages.navigation.map((item) => item.href), ...pages.public]) {
    await visit(page, path === '/' ? path : path + '/');
    await page.locator('main').waitFor();
    const text = await page.locator('main').innerText();
    assert.ok(text.length > 15 && !/Application error|Internal Server Error/.test(text), path);
  }
  await page.context().close();
  await checkMemberFlows();
  await checkAdminFlows();
  await checkLocalCheckout();
  assert.deepEqual(errors, []);
  console.log('Verified all ' + (pages.navigation.length + pages.public.length) + ' public surfaces');
} catch (error) {
  const page = browser?.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(assets, 'failure.png') }).catch(() => {});
    console.error('Failed route', page.url(), errors.slice(0, 6));
  }
  throw error;
} finally {
  await browser?.close();
  await preview.close();
}

async function accountPage(name, width = 1366) {
  const page = await localPage(width, 900);
  await page.addInitScript(
    ({ name, local }) => {
      if (location.origin !== local) return;
      const account = sessionStorage.getItem('fixture-name') || name;
      const user = {
        id: 'user_' + account,
        primaryEmailAddressId: 'fixture',
        emailAddresses: [{ id: 'fixture', emailAddress: account + '@example.invalid' }]
      };
      window.Clerk = {
        user: account ? user : null,
        session: account
          ? { id: 'session_' + account, user, getToken: async () => 'local-only-' + user.id }
          : null,
        load: async () => {},
        signOut: async () => {
          window.Clerk.user = null;
          window.Clerk.session = null;
        },
        client: {
          signIn: {
            create: async () => {
              throw new Error('Your account is locked. You will be able to try again in 38 minutes.');
            }
          }
        }
      };
    },
    { name, local: preview.url }
  );
  return page;
}

async function checkMemberFlows() {
  const locked = await accountPage('');
  await visit(locked, '/');
  const login = locked.getByRole('button', { name: '登录 / 注册' });
  await login.click();
  const dialog = locked.getByRole('dialog');
  await dialog.getByPlaceholder('请输入邮箱地址').fill('local@example.invalid');
  await dialog.getByRole('button', { name: /忘记密码/ }).click();
  await dialog
    .getByRole('alert')
    .filter({ hasText: /锁定.*38 分钟/ })
    .waitFor();
  await locked.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await locked.evaluate(() => sessionStorage.getItem('seekoffer-auth-intent')), null);
  await locked.context().close();

  const page = await accountPage('alpha');
  const requests = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === preview.apiUrl && response.request().method() !== 'OPTIONS') {
      requests.push([url.pathname, response.request().method(), response.status()]);
    }
  });
  await visit(page, '/notices/');
  await page.getByText(/共 [\d,]+ 条结果/).waitFor();
  const join = page.getByRole('button', { name: '加入申请表', exact: true });
  await join.first().waitFor();
  for (let i = 0; i < 6; i++) {
    const receipt = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/v1/me/applications' && r.request().method() === 'POST'
    );
    await join.first().click();
    assert.equal((await receipt).status(), 201);
    await page.getByRole('button', { name: '已加入', exact: true }).nth(i).waitFor();
  }
  assert.equal(requests.filter(([path, method]) => path === '/v1/me/applications' && method === 'GET').length, 1);
  assert.equal(requests.filter(([path]) => path === '/v1/me/billing').length, 0);
  const applications = preview.apiUrl + '/v1/me/applications';
  const loseRead = (route) => (route.request().method() === 'GET' ? route.abort() : route.continue());
  const retry = page.getByRole('button', { name: '重新同步申请清单' });
  await page.route(applications, loseRead);
  await visit(page, '/me/');
  await page.getByText(/申请清单暂未更新，当前显示本机记录/).waitFor();
  await page.getByRole('tab', { name: /申请清单.*6 个项目/ }).waitFor();
  await checkPage(page, 'member-offline');
  await page.unroute(applications, loseRead);
  await retry.click();
  await retry.waitFor({ state: 'hidden' });
  assert.equal(requests.filter(([path, method]) => path === '/v1/me/applications' && method === 'POST').length, 6);
  await page.getByRole('tab', { name: /我的日程/ }).click();
  const title = '隔离验收日程 A';
  await page.getByPlaceholder(/输入日程/).fill(title);
  const saved = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/v1/me/workbench' && r.request().method() === 'PUT'
  );
  await page.getByRole('button', { name: '新增日程', exact: true }).click();
  assert.equal((await saved).status(), 201);
  await page.getByText('日程和联系人已同步').waitFor();
  await checkPage(page, 'member-schedule');
  await page.evaluate(() => sessionStorage.setItem('fixture-name', 'beta'));
  await page.route(applications, loseRead);
  await visit(page, '/me/');
  await page.getByText('日程和联系人已同步').waitFor();
  await page.getByText(/尚未取得云端清单/).waitFor();
  assert.equal(await page.getByText('你的申请表还是空的').count(), 0);
  await page.unroute(applications, loseRead);
  await retry.click();
  await retry.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: /我的日程/ }).click();
  assert.equal(await page.getByText(title).count(), 0);
  await page.getByRole('tab', { name: /申请清单.*0 个项目/ }).waitFor();
  await page.evaluate(() => sessionStorage.setItem('fixture-name', 'alpha'));
  await visit(page, '/me/?view=schedule');
  await page.getByText('日程和联系人已同步').waitFor();
  await page.getByText(title, { exact: true }).first().waitFor();
  await page.getByRole('tab', { name: /申请清单.*6 个项目/ }).waitFor();
  assert.equal(requests.filter(([path, method]) => path === '/v1/me/workbench' && method === 'PUT').length, 1);
  // A committed join with a lost reply must reconcile by reading the receipt.
  await visit(page, '/notices/');
  await page.getByRole('button', { name: '已加入', exact: true }).nth(5).waitFor();
  let writes = 0;
  const resumeRead = Promise.withResolvers();
  await page.route(applications, async (route) => {
    if (route.request().method() === 'GET' && writes) await resumeRead.promise;
    if (route.request().method() !== 'POST') return route.continue();
    writes++;
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    await route.abort();
  });
  await join.first().click();
  try {
    await page.getByRole('button', { name: '已保存，待同步' }).waitFor();
  } finally {
    resumeRead.resolve();
  }
  await page.getByRole('button', { name: '已加入', exact: true }).nth(6).waitFor();
  assert.equal(writes, 1);
  await page.unroute(applications);
  await visit(page, '/me/');
  await page.getByRole('tab', { name: /申请清单.*7 个项目/ }).waitFor();
  const requestCount = requests.filter(([path]) => path === '/v1/me/applications').length;
  await visit(page, '/');
  const memberHero = page.locator('[data-home-hero]');
  await memberHero.getByRole('link', { name: '申请工作台' }).waitFor();
  assert.equal(await memberHero.locator('button, input, li').count(), 0);
  await checkPage(page, 'member-home');
  await page.evaluate(() => sessionStorage.setItem('fixture-name', 'beta'));
  await visit(page, '/');
  await memberHero.getByRole('link', { name: '申请工作台' }).waitFor();
  assert.equal(await memberHero.getByText('本机记录').count(), 0);
  assert.equal(requests.filter(([path]) => path === '/v1/me/applications').length, requestCount);
  assert.deepEqual(
    requests.filter(([, , status]) => status >= 400),
    []
  );
  await page.context().close();
  console.log(
    'Verified local lockout, offline and lost receipt recovery, seven joins, schedule persistence and account switch A → B → A'
  );
}

async function checkLocalCheckout() {
  assert.equal(new URL(preview.apiUrl).hostname, '127.0.0.1');
  const page = await localPage(1366, 900);
  const product = '/resources/complete-application-kit/';
  const openOrder = async () => {
    await visit(page, product);
    await page
      .getByRole('region', { name: /电子资料/ })
      .getByRole('button', { name: '立即购买', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: '确认购买' });
    await dialog.getByRole('textbox').fill('local-order@example.invalid');
    await dialog.getByRole('checkbox').check();
    return dialog;
  };
  const ids = [];
  let paymentCount = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/payments')) paymentCount++;
  });
  await page.route(preview.apiUrl + '/v1/resources/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    ids.push(route.request().postDataJSON().requestId);
    if (ids.length > 1) return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    await route.abort();
  });
  let dialog = await openOrder();
  await dialog.getByRole('button', { name: /购买并继续/ }).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(paymentCount, 0);
  dialog = await openOrder();
  await dialog.getByRole('button', { name: /购买并继续/ }).click();
  await dialog.getByRole('button', { name: '确认支付', exact: true }).waitFor();
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.equal(paymentCount, 1);
  await dialog.getByRole('button', { name: '确认支付', exact: true }).click();
  await page.getByRole('heading', { name: '资源已解锁' }).waitFor();
  await page.getByRole('button', { name: '刷新订单状态' }).click();
  await page.getByRole('button', { name: '刷新订单状态' }).waitFor();
  assert.equal(paymentCount, 1);
  await checkPage(page, 'local-order');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: /下载文件/ }).click();
  const file = await downloaded;
  assert.equal(file.suggestedFilename(), '使用说明.txt');
  assert.equal(await file.failure(), null);
  assert.match(readFileSync(await file.path(), 'utf8'), /本地演示资源/);
  const number = new URL(page.url()).searchParams.get('order');
  assert.match(number, /^SO[0-9]{8}[A-Z0-9]{8}$/);
  await page.getByRole('link', { name: '查看购买记录' }).click();
  await page.getByText(number, { exact: true }).waitFor();
  await page.getByRole('link', { name: '打开订单' }).click();
  await page.getByRole('heading', { name: '资源已解锁' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('order'), number);
  assert.equal(paymentCount, 1);
  await page.context().close();

  const restricted = await localPage(390, 844);
  await restricted.addInitScript(() => {
    for (const key of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, key, {
        get() {
          throw new DOMException('Unavailable', 'SecurityError');
        }
      });
    }
  });
  await visit(restricted, '/notices/');
  await restricted.getByText(/共 [\d,]+ 条结果/).waitFor();
  await checkPage(restricted, 'storage-disabled');
  await restricted.context().close();
  console.log(
    'Verified simulated order recovery after lost receipt, single payment, delivery, and denied storage'
  );
}

async function checkAdminFlows() {
  const attemptId = crypto.randomUUID();
  for (const [path, event] of [
    ['/v1/desktop-download-attempt', { attemptId }],
    [
      '/v1/analytics',
      {
        requestId: crypto.randomUUID(),
        visitorId: 'v_' + crypto.randomUUID(),
        sessionId: 's_' + crypto.randomUUID(),
        eventType: 'pageview',
        path: '/notices',
        title: '本机访问验收'
      }
    ]
  ]) {
    for (const recorded of [true, false]) {
      const response = await fetch(preview.apiUrl + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: preview.url },
        body: JSON.stringify(event)
      });
      assert.equal(response.status, 200, path);
      assert.deepEqual(await response.json(), { recorded, deduplicated: !recorded });
    }
  }
  const page = await accountPage('operator');
  const resources = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/v1/admin' && request.method() === 'POST')
      resources.push(request.postDataJSON().resource);
  });
  const dashboard = page.waitForResponse((response) => {
    const request = response.request();
    return (
      new URL(response.url()).pathname === '/v1/admin' &&
      request.method() === 'POST' &&
      request.postDataJSON().resource === 'dashboard'
    );
  });
  await visit(page, '/admin/dashboard/');
  await page.getByText('暂无积压', { exact: true }).first().waitFor();
  assert.deepEqual(resources, ['me', 'dashboard']);
  const summary = await (await dashboard).json();
  assert.deepEqual(summary.unavailable, []);
  assert.equal(summary.analytics.metrics.totalVisitors, 1);
  assert.equal(summary.analytics.metrics.todayPageViews, 1);
  await page.getByText('已采集数据', { exact: true }).waitFor();
  await checkPage(page, 'admin-dashboard');
  resources.length = 0;
  await page.getByRole('link', { name: '用户管理', exact: true }).first().click();
  await page.getByRole('heading', { name: '用户管理', exact: true }).first().waitFor();
  await page.getByText('alpha@example.invalid', { exact: false }).first().waitFor();
  assert.equal(resources.filter((name) => name === 'users').length, 1);
  assert.ok(!resources.includes('feedback') && !resources.includes('logs'));
  await checkPage(page, 'admin-users');
  let interrupted = false;
  await page.route(preview.apiUrl + '/v1/admin', (route) => {
    if (
      !interrupted &&
      route.request().method() === 'POST' &&
      route.request().postDataJSON().resource === 'payment_monitor'
    ) {
      interrupted = true;
      return route.fulfill({
        status: 503,
        headers: { 'Access-Control-Allow-Origin': preview.url },
        json: { error: 'SERVICE_UNAVAILABLE' }
      });
    }
    return route.continue();
  });
  await page.getByRole('link', { name: '支付监控', exact: true }).first().click();
  await page.getByText(/支付状态暂不可用/).waitFor();
  assert.equal(await page.getByText(/运行正常/).count(), 0);
  await page.getByRole('button', { name: '重试' }).click();
  await page.getByText('SO2026101012345678', { exact: true }).first().waitFor();
  assert.equal(await page.getByText('buyer@example.invalid', { exact: true }).count(), 0);
  const search = page.getByPlaceholder('订单号、商品、支付单号');
  await search.fill('SO2026101099999999');
  await search.press('Enter');
  await page.getByText('暂无订单记录', { exact: true }).waitFor();
  assert.equal(await page.getByText('SO2026101012345678', { exact: true }).count(), 0);
  await search.fill('SO2026101012345678');
  await search.press('Enter');
  await page.getByText('SO2026101012345678', { exact: true }).waitFor();
  await checkPage(page, 'admin-payments');
  await page.getByRole('button', { name: '详情', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: '订单详情' });
  const timeline = dialog.getByRole('region', { name: '支付事件时间线' });
  await timeline.getByText('支付成功', { exact: true }).waitFor();
  await timeline.getByText(/渠道通知/).waitFor();
  await dialog.getByText('¥15.90', { exact: true }).waitFor();
  assert.equal(await dialog.getByText('支付成功', { exact: true }).count(), 2);
  assert.equal(await dialog.getByText(/buyer@example/).count(), 0);
  await checkPage(page, 'admin-order-detail');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: '桌面下载', exact: true }).first().click();
  await page.getByText('v0.2.26', { exact: true }).first().waitFor();
  await page.getByText(attemptId, { exact: true }).waitFor();
  assert.equal(await page.getByRole('table').locator('tbody tr').count(), 1);
  await checkPage(page, 'admin-downloads');
  await page.evaluate(() => sessionStorage.setItem('fixture-name', 'reviewer'));
  resources.length = 0;
  await visit(page, '/admin/payments/');
  await page.getByRole('alert').filter({ hasText: '无权访问' }).waitFor();
  assert.equal(await page.getByRole('link', { name: '支付监控' }).count(), 0);
  assert.ok(!resources.includes('payment_monitor'));
  await page.context().close();
  console.log(
    'Verified single-request dashboard, user table, payment retry and timeline, download, and role-based denial'
  );
}
