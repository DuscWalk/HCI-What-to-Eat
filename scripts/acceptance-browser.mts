// No browser-automation dependency: use the installed Chrome/Chromium/Edge and native CDP.
// Requires Node.js with global WebSocket (Node 22+). Override discovery with BROWSER_BIN.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from '../frontend/node_modules/vite/dist/node/index.js';
import { buildApp } from '../backend/src/app.js';
import { createTestDatabase } from '../backend/src/testing/database.js';
import { seedDemo } from '../backend/src/demo/seed.js';

if (typeof WebSocket === 'undefined') throw new Error('Browser acceptance requires Node.js 22+ with native WebSocket.');
const root = fileURLToPath(new URL('../', import.meta.url));
const candidates = [process.env.BROWSER_BIN,
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap(dir => [join(dir!, 'Google/Chrome/Application/chrome.exe'), join(dir!, 'Microsoft/Edge/Application/msedge.exe')]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...(process.env.PATH ?? '').split(delimiter).flatMap(dir => ['google-chrome', 'chromium', 'chromium-browser'].map(name => join(dir, name))),
];
const browser = candidates.find(path => path && existsSync(path));
if (!browser) throw new Error('Chrome/Chromium/Edge not found. Set BROWSER_BIN to its executable.');
const output = join(root, '.local/acceptance-browser');
const appOrigin = `http://localhost:${process.env.WTE_ACCEPTANCE_PORT ?? '5173'}`;
const apiPort = Number(process.env.WTE_ACCEPTANCE_API_PORT ?? 3000);
await mkdir(output, { recursive: true });
const database = await createTestDatabase(join(root, 'backend/prisma/schema.prisma'));
const profile = await mkdtemp(join(tmpdir(), 'wte-browser-acceptance-'));
const db = database.prisma;
const app = buildApp({ prisma: db, allowedOrigins: [appOrigin] });
const vite = await createServer({ root: join(root, 'frontend'), configFile: join(root, 'frontend/vite.config.ts'), server: {
  port: Number(new URL(appOrigin).port), proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
} });
let chrome: ReturnType<typeof spawn> | undefined;
let ws: WebSocket | undefined;
const results: { name: string; passed: boolean; error?: string }[] = [];
let current = '初始化';
function passed(name: string) { results.push({ name, passed: true }); console.log(`PASS ${name}`); }

try {
  await seedDemo(db);
  await app.listen({ port: apiPort, host: '127.0.0.1' });
  await vite.listen();
  chrome = spawn(browser!, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const debugUrl = await new Promise<string>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Browser startup timed out.')), 20_000);
    chrome!.stderr!.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    chrome!.on('error', error => { clearTimeout(timer); reject(error); });
  });
  const target = await (await fetch(`http://127.0.0.1:${new URL(debugUrl).port}/json/new?about:blank`, { method: 'PUT' })).json() as { webSocketDebuggerUrl: string };
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await once(ws, 'open');
  let nextId = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (reason: unknown) => void; timer: ReturnType<typeof setTimeout> }>();
  ws.addEventListener('message', event => {
    const message = JSON.parse(String(event.data));
    if (!message.id) return;
    const call = pending.get(message.id); pending.delete(message.id);
    if (!call) return;
    clearTimeout(call.timer);
    if (message.error) call.reject(message.error); else call.resolve(message.result);
  });
  function cdp(method: string, params: object = {}) {
    return new Promise<any>((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15_000);
      pending.set(id, { resolve, reject, timer });
      ws!.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression: string) {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function waitFor(expression: string) {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out: ${expression}\n${await evaluate('document.body.innerText')}`);
  }
  async function click(expression: string) {
    // Real pointer events; check visibility, disabled state and overlay interception first.
    await waitFor(`(() => { const el = ${expression}; if (!el || el.disabled) return false; el.scrollIntoView({block:'center', behavior:'instant'}); const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)); })()`);
    const { x, y } = await evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return { x:r.x+r.width/2, y:r.y+r.height/2 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  const nav = (label: string) => click(`Array.from(document.querySelectorAll('nav[aria-label="主导航"] button')).find(b => b.textContent.trim() === ${JSON.stringify(label)})`);
  async function reloadOnTab(label: string) {
    const previous = await evaluate('performance.timeOrigin');
    await cdp('Page.reload');
    await waitFor(`performance.timeOrigin !== ${previous} && document.querySelector('nav [aria-current="page"]') !== null`);
    assert.equal(await evaluate(`document.querySelector('nav [aria-current="page"]').textContent.trim()`), label);
  }
  const button = (scope: string, label: string) => `Array.from(document.querySelectorAll(${JSON.stringify(scope + ' button')})).find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
  const screenshot = async (name: string) => writeFile(join(output, name), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64'));
  async function submitAccount(action: '登录' | '注册', username: string) {
    await waitFor(`document.querySelector('.account-page h1')?.textContent === ${JSON.stringify(action)}`);
    await evaluate(`(() => {
      document.querySelector('input[name=username]').value = ${JSON.stringify(username)};
      document.querySelector('input[name=password]').value = 'demo-pass-123';
      const confirmation = document.querySelector('input[name=passwordConfirmation]');
      if (confirmation) confirmation.value = 'demo-pass-123';
    })()`);
    await click(button('.account-page form', action));
    await waitFor("!document.querySelector('.account-page')");
  }
  const accountData = (path: string) => evaluate(`fetch('/api/v1' + ${JSON.stringify(path)}).then(async res => (await res.json()).data)`);
  const homeRanking = async () => (await accountData('/discovery?sort=QUALITY&pageSize=100')).items.map((item: { shop: { id: string } }) => item.shop.id);
  const offline = (value: boolean) => cdp('Network.emulateNetworkConditions', { offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const inputReason = (text: string) => evaluate(`(() => { const t = document.querySelector('dialog textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)}); t.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  const contrast = (foreground: string, background: string) => {
    const luminance = (hex: string) => hex.replace('#', '').match(/../g)!.map(part => parseInt(part, 16) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index]!, 0);
    const [a, b] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (a! + .05) / (b! + .05);
  };

  await cdp('Page.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `${appOrigin}/preview` });
  await waitFor("document.querySelectorAll('.merchant-card').length > 0");
  current = 'B01 游客浏览、移动端注册与空记录';
  assert.equal(await db.user.count(), 0);
  await click("document.querySelector('.merchant-card .qty-button--plus')");
  await waitFor("document.querySelector('.account-page h1')?.textContent === '登录'");
  await click(button('.account-page', '返回'));
  await nav('记录');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.querySelector('.account-prompt-card h1')?.textContent === '我的记录' && !!document.querySelector('.account-prompt-card p')?.textContent"), true);
  await screenshot('unified-mobile-account-guest.png');
  await click(button('.account-prompt', '注册'));
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll('.account-page input').length === 3 && !!document.querySelector('.account-page input[name=passwordConfirmation]')"), true);
  await screenshot('unified-mobile-account-register.png');
  await submitAccount('注册', 'demo_a');
  await waitFor("document.body.innerText.includes('暂无记录')");
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await db.user.count(), 1); passed(current);

  current = 'B02 首页指针跨店加入三道菜，候选页持久化显示';
  await nav('首页');
  await waitFor("document.querySelectorAll('.merchant-card .mini-dish').length >= 2");
  for (let index = 0; index < 2; index++) {
    const dish = `document.querySelector('.merchant-card').querySelectorAll('.mini-dish')[${index}]`;
    await click(`${dish}.querySelector('.qty-button--plus')`);
    await waitFor(`${dish}.querySelector('.qty-count')?.textContent === '1'`);
  }
  // The random pool is one option per group × shop, not per dish.
  await click("document.querySelectorAll('.merchant-card')[1]?.querySelector('.mini-dish .qty-button--plus')");
  await waitFor("document.querySelectorAll('.merchant-card')[1]?.querySelector('.mini-dish .qty-count')?.textContent === '1'");
  // 切换内容高度不同的分组时，袋子浮窗的顶部、分组栏不能随底部按钮跳动。
  await click("document.querySelector('.header-selection')");
  await waitFor("document.querySelectorAll('.candidate-panel .candidate-item').length === 3 && !document.querySelector('.candidate-panel').getAnimations().length");
  const cartPosition = () => evaluate(`['.candidate-panel', '.candidate-panel .group-tabs'].map(s => document.querySelector(s).getBoundingClientRect().top)`);
  const cartTop = await cartPosition();
  await click("document.querySelector('.candidate-panel .group-tab--add')");
  await waitFor("document.querySelectorAll('.candidate-panel .group-tab-slot').length === 2 && !!document.querySelector('.candidate-panel .candidate-empty')");
  assert.deepEqual(await cartPosition(), cartTop);
  await click("document.querySelector('.candidate-panel .group-tab-delete')");
  await click(button('.b-dialog', '确认删除'));
  await waitFor("document.querySelectorAll('.candidate-panel .group-tab-slot').length === 1 && document.querySelectorAll('.candidate-panel .candidate-item').length === 3");
  assert.deepEqual(await cartPosition(), cartTop);
  await click(button('.candidate-panel', '前往候选页'));
  await waitFor("document.querySelectorAll('.b-group-panel .b-shop-dish').length === 3");
  assert.equal(await evaluate("document.querySelectorAll('.b-group-panel .b-shop-card').length"), 2); passed(current);

  current = 'B03 随机弹窗只建议、不生成记录';
  await click("document.querySelector('.b-random-fab')");
  await waitFor("document.querySelector('.b-random-card') !== null");
  assert.equal(await db.record.count(), 0);
  await click("document.querySelector('.b-dialog button[aria-label=关闭]')"); passed(current);

  current = 'B04 同店多菜按平台选定，同时保存其余候选';
  const bundle = `Array.from(document.querySelectorAll('.b-group-panel .b-shop-card')).find(c => c.querySelectorAll('.b-shop-dish').length === 2)`;
  const shopName = await evaluate(`${bundle}.querySelector('h3').textContent`);
  const sameShop = `Array.from(document.querySelectorAll('.b-group-panel .b-shop-card')).find(c => c.querySelector('h3').textContent === ${JSON.stringify(shopName)})`;
  const choose = `${sameShop}?.querySelector('.b-offer-action button:not(:disabled)')`;
  await screenshot('unified-desktop-selection.png');
  await click(choose);
  await waitFor(`${sameShop}?.querySelector('.b-offer-row--picked .b-offer-action button')?.textContent === '已选定'`);
  assert.equal(await db.record.count({ where: { kind: 'SELECTED' } }), 1);
  assert.equal(await db.record.count({ where: { kind: 'CANDIDATE_NOT_SELECTED' } }), 1);
  assert.equal(await db.recordDish.count(), 3); passed(current);

  current = 'B05 下一餐同店再次选定，记录按店铺/次数分层';
  await click(`${sameShop}.querySelector('.qty-button--minus')`);
  await waitFor(`${sameShop}?.querySelectorAll('.b-shop-dish').length === 1`);
  // 上一次选定已过一餐（超过 4 小时），这次是新的一次用餐，不撤销上一条。
  await evaluate(`(() => { const key = Object.keys(localStorage).find(k => k.startsWith('wte.candidatePick.'));
    const pick = JSON.parse(localStorage.getItem(key)); pick.at -= 5 * 3600 * 1000; localStorage.setItem(key, JSON.stringify(pick)); })()`);
  await nav('记录'); await nav('候选');
  await waitFor(`${choose} != null`);
  await click(choose);
  await waitFor(`${sameShop}?.querySelector('.b-offer-row--picked .b-offer-action button')?.textContent === '已选定'`);
  assert.equal(await db.record.count({ where: { kind: 'SELECTED' } }), 2);
  await nav('记录');
  const recordShop = `Array.from(document.querySelectorAll('.shop-summary')).find(b => b.querySelector('.shop-title strong').textContent === ${JSON.stringify(shopName)})`;
  await waitFor(`${recordShop} != null`);
  await click(recordShop);
  await waitFor("document.querySelectorAll('.memory').length === 2");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.memory h3')).flatMap(h => h.textContent.split('、')).length"), 3); passed(current);
  const record = (await db.record.findMany({ include: { dishes: true } })).find(row => row.dishes.length === 2)!;

  current = 'B06 手机宽度布局、编辑弹窗与取消不写入';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await waitFor("!document.querySelector('.discovery-toast')"); await screenshot('mobile-records.png');
  const edit = "Array.from(document.querySelectorAll('.memory')).find(m => m.querySelector('.dish-thumb small')?.textContent === '2 道').querySelector('.edit-button')";
  await click(edit); await waitFor("document.querySelector('dialog[open]') !== null");
  await inputReason('取消后不能保存');
  await screenshot('unified-mobile-edit-dialog.png');
  await click("document.querySelector('dialog button[aria-label=关闭编辑]')");
  assert.equal((await db.record.findUniqueOrThrow({ where: { id: record.id } })).reason, null); passed(current);

  current = 'B07 断网保存不假成功，输入保留并可恢复重试';
  await click(edit); await waitFor("document.querySelector('dialog[open]') !== null");
  await inputReason('断网不能保存'); await offline(true);
  await click("document.querySelector('dialog button[type=submit]')");
  await waitFor("document.querySelector('dialog .error')?.textContent.length > 0 && !document.querySelector('dialog button[type=submit]').disabled");
  assert.equal((await db.record.findUniqueOrThrow({ where: { id: record.id } })).reason, null);
  assert.equal(await evaluate("document.querySelector('dialog textarea').value"), '断网不能保存');
  await screenshot('offline-save-error.png'); await offline(false); passed(current);

  current = 'B08 原因/推荐开关保存，刷新后仍保持';
  await inputReason('赶时间'); await click("document.querySelector('dialog input[type=checkbox]')");
  await click("document.querySelector('dialog button[type=submit]')");
  await waitFor("!document.querySelector('dialog') && document.body.innerText.includes('保存成功')");
  await waitFor("document.body.innerText.includes('赶时间') && document.body.innerText.includes('不参与推荐')");
  const edited = await db.record.findUniqueOrThrow({ where: { id: record.id } });
  assert.equal(edited.reason, '赶时间'); assert.equal(edited.useForRecommendation, false);
  await reloadOnTab('记录');
  await waitFor(`${recordShop} != null`);
  await click(recordShop); await waitFor("document.querySelectorAll('.memory').length === 2");
  assert.equal(await evaluate("document.body.innerText.includes('赶时间') && document.body.innerText.includes('不参与推荐')"), true); passed(current);

  current = 'B09 整次删除同步移除本次选定及关联未选，其他次和候选保留';
  await click(edit); await waitFor("document.querySelector('dialog[open]') !== null");
  await click("document.querySelector('dialog .danger-text')");
  await waitFor("document.querySelector('dialog button[type=submit]').textContent.includes('确认删除')");
  await click("document.querySelector('dialog button[type=submit]')");
  await waitFor("!document.querySelector('dialog') && document.body.innerText.includes('选定 1 次') && document.querySelectorAll('.memory').length === 1");
  assert.ok((await db.record.findUniqueOrThrow({ where: { id: record.id } })).deletedAt);
  assert.equal(await db.record.count({ where: { kind: 'SELECTED', deletedAt: null } }), 1);
  assert.equal(await db.record.count({ where: { kind: 'CANDIDATE_NOT_SELECTED', deletedAt: null } }), 1);
  assert.equal(await db.candidate.count({ where: { status: 'ACTIVE' } }), 2); passed(current);

  current = 'B10 展开候选未选明细、切回及重新进入正确店铺';
  await click(button('.filters', '候选未选'));
  await waitFor("document.querySelector('.shop-summary') !== null");
  await click("document.querySelector('.shop-summary')");
  await waitFor("document.querySelectorAll('.memory .candidate_not_selected').length === 1");
  await click(button('.filters', '全部记录'));
  await waitFor(`${recordShop} != null`);
  await click(recordShop);
  await click(button('.shop-row', '重新选择这家店'));
  await waitFor("document.querySelector('.shop-detail-page') !== null");
  assert.equal(await evaluate("document.querySelector('.detail-shop-header h1').textContent"), record.shopNameSnapshot); passed(current);

  current = 'B11 设置隐藏/显示随机工具，返回候选立即生效';
  await nav('个性化'); await click(button('.settings-form', '更多设置'));
  await waitFor("Array.from(document.querySelectorAll('label')).some(l => l.textContent.includes('显示“随机选一组”按钮'))");
  await click("Array.from(document.querySelectorAll('label')).find(l => l.textContent.includes('显示“随机选一组”按钮'))");
  const user = await db.user.findFirstOrThrow();
  for (let n = 0; n < 100; n++) {
    const row = await db.userSetting.findUniqueOrThrow({ where: { userId: user.id } });
    if (!JSON.parse(row.settingsJson).showRandom) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(JSON.parse((await db.userSetting.findUniqueOrThrow({ where: { userId: user.id } })).settingsJson).showRandom, false);
  await nav('候选'); await waitFor("document.querySelectorAll('.b-shop-card').length === 2");
  assert.equal(await evaluate("!!document.querySelector('.b-random-fab')"), false);
  await nav('个性化'); await click(button('.settings-form', '更多设置'));
  await waitFor("Array.from(document.querySelectorAll('label')).some(l => l.textContent.includes('显示“随机选一组”按钮'))");
  await click("Array.from(document.querySelectorAll('label')).find(l => l.textContent.includes('显示“随机选一组”按钮'))");
  await waitFor("document.querySelector('.toast') === null");
  await nav('候选'); await waitFor("!!document.querySelector('.b-random-fab')"); passed(current);

  current = 'B12 桌面布局与最终截图';
  await nav('记录'); await waitFor("document.querySelector('.shop-summary') !== null");
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await screenshot('desktop-records.png'); passed(current);

  current = 'B13 四页主题、排版与桌面/手机/窄屏布局一致';
  const visual: object[] = [];
  for (const [width, height, size] of [[1280, 900, 'desktop'], [390, 844, 'mobile'], [320, 740, 'small']] as const) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    let secondaryTitle: string | undefined;
    for (const [tab, selector, name] of [['首页', '.discovery-home', 'home'], ['候选', '.b-page', 'candidates'], ['记录', '.records-view', 'records'], ['个性化', '.page-content', 'settings']] as const) {
      await nav(tab);
      if (size === 'mobile' && (tab === '候选' || tab === '个性化')) await reloadOnTab(tab);
      await waitFor(`document.querySelector(${JSON.stringify(selector)}) !== null`);
      if (tab === '首页') await waitFor("document.querySelector('.merchant-card') !== null");
      if (tab === '候选') await waitFor("document.querySelector('.b-shop-card') !== null");
      if (tab === '记录') await waitFor("document.querySelector('.shop-summary') !== null");
      if (tab === '个性化') await waitFor("document.querySelector('input[role=switch]') !== null");
      const state = await evaluate(`(() => {
        const root = getComputedStyle(document.documentElement), page = document.querySelector(${JSON.stringify(selector)}), style = getComputedStyle(page);
        const heading = page.querySelector('.page-heading h1');
        const fonts = Array.from(page.querySelectorAll('button,input,textarea')).filter(el => el.getBoundingClientRect().width > 0).map(el => getComputedStyle(el).fontFamily);
        return { width:innerWidth, noOverflow:document.documentElement.scrollWidth <= innerWidth && page.scrollWidth <= page.clientWidth,
          font:style.fontFamily, fonts, color:style.color, background:getComputedStyle(document.querySelector('.discovery-app')).backgroundColor,
          canvas:root.getPropertyValue('--canvas').trim(), brand:root.getPropertyValue('--brand-strong').trim(),
          muted:root.getPropertyValue('--ink-muted').trim(), controlLine:root.getPropertyValue('--control-line').trim(),
          titleSize:heading ? getComputedStyle(heading).fontSize : null, titleTop:heading?.getBoundingClientRect().top };
      })()`);
      assert.equal(state.noOverflow, true, `${size}/${name} overflows horizontally`);
      assert.ok(state.fonts.every((font: string) => font === state.font), `${size}/${name} has mixed font stacks`);
      assert.equal(state.canvas, '#f5f5f7');
      assert.equal(state.color, 'rgb(29, 29, 31)');
      assert.equal(state.background, 'rgb(245, 245, 247)');
      assert.ok(contrast(state.brand, '#ffffff') >= 4.5, 'primary button text needs sufficient contrast');
      assert.ok(contrast(state.muted, state.canvas) >= 4.5, 'secondary text needs sufficient contrast');
      assert.ok(contrast(state.controlLine, '#ffffff') >= 3, 'input outlines need sufficient contrast');
      if (state.titleSize) {
        secondaryTitle ??= state.titleSize;
        assert.equal(state.titleSize, secondaryTitle, `${size} secondary titles differ`);
        assert.ok(state.titleTop >= 0 && state.titleTop < 160, `${size}/${name} did not reset its scroll position`);
      }
      visual.push({ page: name, viewport: size, ...state });
      await screenshot(`unified-${size}-${name}.png`);
    }
  }
  await writeFile(join(output, 'visual-checks.json'), JSON.stringify(visual, null, 2)); passed(current);

  current = 'B14 统一弹层的键盘循环、关闭与焦点返回';
  const key = async (key: string, code: number, modifiers = 0) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, modifiers });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, modifiers });
  };
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await nav('候选'); await waitFor("document.querySelector('.b-random-fab') !== null");
  await click("document.querySelector('.b-random-fab')"); await waitFor("document.querySelector('.b-dialog') !== null");
  await evaluate("Array.from(document.querySelectorAll('.b-dialog button:not(:disabled), .b-dialog input:not(:disabled)')).at(-1).focus()");
  await key('Tab', 9);
  assert.equal(await evaluate("document.activeElement === document.querySelector('.b-dialog button')"), true);
  await key('Tab', 9, 8);
  assert.equal(await evaluate("document.querySelector('.b-dialog').contains(document.activeElement)"), true);
  await key('Escape', 27); await waitFor("!document.querySelector('.b-dialog')");
  assert.equal(await evaluate("document.activeElement.classList.contains('b-random-fab')"), true);
  await nav('记录'); await waitFor("document.querySelector('.shop-summary') !== null");
  await click("document.querySelector('.shop-summary')"); await waitFor("document.querySelector('.edit-button') !== null");
  await click("document.querySelector('.edit-button')"); await waitFor("document.querySelector('dialog[open]') !== null");
  assert.equal(await evaluate("document.querySelector('dialog input[role=switch]') !== null"), true);
  await key('Escape', 27); await waitFor("!document.querySelector('dialog')");
  assert.equal(await evaluate("document.activeElement.classList.contains('edit-button')"), true); passed(current);

  current = 'B15 根入口默认进入全宽首页';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: appOrigin });
  await waitFor("document.querySelector('.merchant-card') !== null");
  assert.equal(await evaluate("document.querySelector('nav [aria-current=page]')?.textContent.trim()"), '首页');
  assert.equal(await evaluate("document.querySelector('.discovery-app').getBoundingClientRect().width"), await evaluate('document.documentElement.clientWidth'));
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await screenshot('unified-desktop-root-home.png'); passed(current);

  current = 'B16 推荐抽屉的桌面/手机布局和关闭';
  await cdp('Page.navigate', { url: `${appOrigin}/preview` });
  await waitFor("document.querySelector('.merchant-card') !== null");
  await click("document.querySelector('button[aria-label=打开帮我选]')");
  await waitFor("document.querySelectorAll('.recommend-item').length > 0");
  await screenshot('unified-desktop-recommendations.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.querySelector('.recommend-drawer').scrollWidth <= document.querySelector('.recommend-drawer').clientWidth"), true);
  assert.equal(await evaluate("document.querySelector('nav[aria-label=主导航]').getBoundingClientRect().bottom <= innerHeight"), true);
  const recommendation = await evaluate("Array.from(document.querySelectorAll('.recommend-item')).findIndex(row => row.querySelector(':scope > .qty-button--plus'))");
  assert.ok(recommendation >= 0);
  const row = `document.querySelectorAll('.recommend-item')[${recommendation}]`;
  const plus = `${row}.querySelector('.qty-button--plus')`;
  const rightEdge = await evaluate(`${plus}.getBoundingClientRect().right`);
  await click(plus);
  await waitFor(`${row}.querySelector('.qty-stepper') !== null`);
  assert.ok(Math.abs(await evaluate(`${plus}.getBoundingClientRect().right`) - rightEdge) < 1);
  await click(`${row}.querySelector('.qty-button--minus')`);
  await waitFor(`${row}.querySelector(':scope > .qty-button--plus') !== null`);
  assert.ok(Math.abs(await evaluate(`${plus}.getBoundingClientRect().right`) - rightEdge) < 1);
  await screenshot('unified-mobile-recommendations.png');
  assert.equal(await evaluate("document.querySelector('.taste-filter legend').textContent"), '偏好');
  await click("document.querySelector('.taste-custom')");
  await evaluate(`(() => {
    const input = document.querySelector('.taste-editor input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '芝士');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click("document.querySelector('.taste-apply')");
  await waitFor("document.querySelector('.taste-applied')?.textContent === '芝士' && document.querySelector('.recommend-item')?.textContent.includes('芝士')");
  // A second, unavailable preference must not hide direct cheese matches.
  await click("document.querySelector('.taste-custom')");
  await waitFor("document.querySelector('.taste-choices [aria-pressed=true]')?.textContent === '芝士'");
  await evaluate(`(() => {
    const input = document.querySelector('.taste-editor input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '无对应菜单偏好');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  // See results before pressing Confirm; tapping out to dismiss the keyboard keeps the selection.
  await waitFor("document.querySelector('.taste-editor') && document.querySelectorAll('.taste-applied').length === 2 && document.querySelector('.recommend-match')?.textContent === '芝士'");
  await evaluate("document.querySelector('.results-heading').dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))");
  await waitFor("!document.querySelector('.taste-editor') && document.querySelectorAll('.taste-applied').length === 2 && document.querySelector('.recommend-match')?.textContent === '芝士'");
  await click("document.querySelectorAll('.taste-applied')[1]");
  await waitFor("document.querySelectorAll('.taste-applied').length === 1 && document.querySelector('.recommend-item') && !document.querySelector('.recommend-match')");
  await click("document.querySelector('.taste-applied')");
  await waitFor("!document.querySelector('.taste-applied') && !!document.querySelector('.recommend-item')");
  await click("document.querySelector('.recommend-footer button')");
  await waitFor("!document.querySelector('.recommend-drawer').classList.contains('is-open')"); passed(current);

  current = 'B17 切换账号隔离候选、记录与首页推荐';
  const accountA = await accountData('/auth/me');
  const candidateCount = (await accountData('/candidates')).items.length;
  const recordCount = (await accountData('/records')).items.length;
  assert.ok(candidateCount > 0 && recordCount > 0);
  assert.equal(await evaluate(`fetch('/api/v1/me/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ consents: { taste: true, history: false }, preferences: { tasteWeights: { 香辣: 100 } } }) }).then(res => res.ok)`), true);
  const rankingA = await homeRanking();
  await nav('个性化');
  await click("document.querySelector('.account-trigger')");
  await click(button('.account-menu', '退出登录'));
  await waitFor("document.querySelector('nav [aria-current=page]').textContent.trim() === '首页'");
  assert.equal(await accountData('/auth/me'), null);
  const publicRanking = await homeRanking();
  await nav('个性化'); await click(button('.account-prompt', '注册'));
  await submitAccount('注册', 'demo_b');
  assert.notEqual((await accountData('/auth/me')).id, accountA.id);
  assert.equal((await accountData('/candidates')).items.length, 0);
  assert.equal((await accountData('/records')).items.length, 0);
  assert.equal((await accountData('/me/settings')).consents.taste, false);
  assert.deepEqual(await homeRanking(), publicRanking);
  assert.notDeepEqual(rankingA, publicRanking);
  await click("document.querySelector('.account-trigger')");
  await click(button('.account-menu', '退出登录'));
  await waitFor("!document.querySelector('.account-menu')");
  await nav('个性化'); await click(button('.account-prompt', '登录'));
  await submitAccount('登录', 'demo_a');
  assert.equal((await accountData('/auth/me')).id, accountA.id);
  assert.equal((await accountData('/candidates')).items.length, candidateCount);
  assert.equal((await accountData('/records')).items.length, recordCount);
  assert.deepEqual(await homeRanking(), rankingA); passed(current);

  current = 'B18 饮食偏好：手动值、点餐来源和撤回授权';
  await nav('个性化');
  await waitFor("document.querySelector('.settings-form') !== null");
  const dishName = (await accountData('/records')).items[0].dishes[0].dishNameSnapshot;
  const preference = `document.querySelector('input[aria-label="添加偏好"]')`;
  await evaluate(`(() => {
    const input = ${preference};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(dishName)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click("document.querySelector('button[aria-label=添加偏好]')");
  const slider = `Array.from(document.querySelectorAll('.taste-slider input')).find(e => e.getAttribute('aria-label') === ${JSON.stringify(dishName + '的推荐强度')})`;
  const historySwitch = `Array.from(document.querySelectorAll('.setting-title')).find(e => e.textContent === '历史记录')`;
  await waitFor(`${slider}?.value === '80' && !document.querySelector('.settings-form').disabled`);
  // Resizing a label must not move any hit target, even when crossing the midpoint.
  const layout = `(() => [${slider}.getBoundingClientRect().top, document.querySelector('.taste-cloud').clientHeight,
    Array.from(document.querySelectorAll('.taste-key'), w => [w.textContent, w.offsetLeft, w.offsetTop, w.offsetWidth, w.offsetHeight])])()`;
  const initial = await evaluate(layout);
  await evaluate(`${slider}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'mouse' }))`);
  for (const value of [60, 50, 40, 50, 80]) {
    await evaluate(`(() => {
      const input = ${slider};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${value}');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(`${slider}.value === '${value}' && !!document.querySelector('.taste-key[data-active=true]')`);
    assert.deepEqual(await evaluate(layout), initial);
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.taste-key-drift')).every(
      el => el.getAnimations().filter(a => a instanceof CSSAnimation).every(a => a.playState === 'paused'))`), true);
  }
  await evaluate(`${slider}.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, pointerType: 'mouse' }))`);
  await waitFor("!document.querySelector('.taste-key[data-active=true]')");
  assert.deepEqual(await evaluate(layout), initial);
  await click(historySwitch);
  await waitFor("document.body.innerText.includes('已结合 1 次点餐记录')");
  await click(`Array.from(document.querySelectorAll('.taste-key')).find(e => e.textContent.includes(${JSON.stringify(dishName)}))`);
  await waitFor(`document.querySelector('.taste-detail')?.textContent.includes(${JSON.stringify('近期点过：' + dishName)})`);
  assert.equal(await evaluate(`${slider}.value`), '80');
  await click(historySwitch);
  await waitFor("!document.body.innerText.includes('近期点过：') && !document.querySelector('.settings-form').disabled");
  const withdrawn = await accountData('/me/settings');
  assert.equal(withdrawn.consents.history, false);
  assert.equal(withdrawn.preferences.tasteWeights[dishName], 80);
  assert.equal(withdrawn.derived?.sources?.[dishName], undefined);
  passed(current);

  current = 'B19 选定后按浏览器返回可再次前往且只记一次，取消选定同时撤掉记录';
  const shop = await db.shop.create({ data: { name: '塔斯汀' } });
  const listing = await db.shopListing.create({ data: {
    id: '33d73d6a-dbd8-570f-a8c1-a8c3b9369775', shopId: shop.id, platformCode: 'MEITUAN',
    availability: 'AVAILABLE', etaMinutes: 30, deliveryFeeCents: 0,
  } });
  const dish = await db.dish.create({ data: { shopId: shop.id, name: '中国汉堡' } });
  await db.dishListing.create({ data: { shopId: shop.id, dishId: dish.id, shopListingId: listing.id,
    availability: 'AVAILABLE', priceCents: 1800, packagingFeeCents: 0, discountCents: 0 } });
  const dinner = await db.candidateGroup.create({ data: { userId: accountA.id, name: '晚餐', position: 1 } });
  await db.candidate.create({ data: { userId: accountA.id, groupId: dinner.id, dishId: dish.id } });
  // 只替换第三方门店的响应；实际点击、跨站导航、浏览器后退和选定写入都走真实流程。
  ws.addEventListener('message', event => {
    const { method, params } = JSON.parse(String(event.data));
    if (method === 'Fetch.requestPaused') void cdp('Fetch.fulfillRequest', {
      requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
      body: Buffer.from('<!doctype html><title>Store</title><link rel="icon" href="data:,">').toString('base64'),
    });
  });
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*://dpurl.cn/*' }] });
  await nav('候选');
  await click("document.querySelector('.b-group-bar [aria-label^=晚餐]')");
  await click(button('.b-filters', '价格'));
  const backLink = "document.querySelector('.b-group-panel .b-offer-row--picked a')";
  const before = await db.record.count();
  for (const action of [button('.b-group-panel', '选定'), backLink]) {
    await click(action);
    await waitFor("document.title === 'Store'");
    // 部分 Chromium 版本会自动将短链升级到 HTTPS。
    assert.equal(await evaluate('location.host + location.pathname'), 'dpurl.cn/ywAO9dFz');
    const { entries, currentIndex } = await cdp('Page.getNavigationHistory');
    assert.equal(entries[currentIndex - 1].url, `${appOrigin}/preview`);
    await cdp('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
    await waitFor(`${backLink}?.textContent === '前往店铺'`);
    assert.equal(await evaluate("document.querySelector('.b-group-bar [aria-pressed=true]')?.getAttribute('aria-label')"), '晚餐，1道菜');
    assert.equal(await evaluate(`${button('.b-filters', '价格')}?.getAttribute('aria-pressed')`), 'true');
    assert.equal(await evaluate("document.querySelector('.b-offer-selected')?.textContent"), '已选定');
    assert.equal(await db.record.count(), before + 1);
  }
  await nav('记录');
  await waitFor("document.querySelector('.shop-summary') !== null");
  await nav('候选');
  await waitFor(`${backLink}?.textContent === '前往店铺'`);
  // 之前的步骤可能留有本餐的选定，选定时已被撤掉；以选定后的有效记录数为准。
  const activeBefore = await db.record.count({ where: { deletedAt: null } }) - 1;
  await click(button('.b-group-panel', '取消选定'));
  await waitFor(`${button('.b-group-panel', '选定')} != null && !document.querySelector('.b-offer-selected')`);
  assert.equal(await db.record.count({ where: { deletedAt: null } }), activeBefore);
  // 取消后再选，是新的一条，不会撞上已删除的记录。
  await click(button('.b-group-panel', '选定'));
  await waitFor("document.title === 'Store'");
  assert.equal(await db.record.count({ where: { deletedAt: null } }), activeBefore + 1);
  await cdp('Fetch.disable');
  passed(current);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  results.push({ name: current, passed: false, error: message });
  console.error(`FAIL ${current}: ${message}`); process.exitCode = 1;
} finally {
  await writeFile(join(output, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), transport: 'real browser + pointer events + HTTP + SQLite', passed: results.filter(r => r.passed).length, totalPlanned: 19, results }, null, 2));
  if (ws?.readyState === WebSocket.OPEN) ws.close();
  chrome?.kill();
  await vite.close(); await app.close(); await database.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
