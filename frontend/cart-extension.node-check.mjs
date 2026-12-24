import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const script = file => readFileSync(new URL('../edge-cart/' + file + '.js', import.meta.url), 'utf8');
const name = '黑椒意大利面 一份';
const job = { listing: '44999d17-716d-4191-868d-bcb3c2b7a45b', time: Date.now(), items: [{ name, quantity: 2 }] };
const menu = 'https://h5.waimai.meituan.com/waimai/mindex/menu';

test('one-time transfer is bound to the correct tab, page and lifetime', async () => {
  const storage = {};
  let listener;
  const chrome = {
    storage: { session: { set: obj => Object.assign(storage, obj), get: () => storage, remove: k => delete storage[k] } },
    runtime: { onMessage: { addListener: fn => listener = fn } },
    tabs: { onRemoved: { addListener() {} } },
  };
  vm.runInNewContext(script('worker'), { chrome, URL });
  const send = (id, url, type, job) => new Promise(resolve =>
    listener({ type, job }, { tab: { id }, frameId: 0, url }, resolve));
  const local = 'http://localhost:5173/cart-transfer.html';
  assert.equal(await send(1, local, 'prepare', { ...job, time: 0 }), null);
  assert.equal(await send(1, local, 'prepare', job), true);
  assert.equal(await send(2, menu, 'take'), null);
  assert.equal(await send(1, 'https://example.org/', 'take'), null);
  assert.equal(await send(1, menu, 'take'), job);
  assert.equal(await send(1, menu, 'take'), null);
});

async function run(initial, target, spec = false) {
  const dish = spec ? '「法式红酒慢炖牛肋条套餐」' : name;
  const row = '<div class="spu_123"><span class="name_x">' + dish +
    '</span><div class="sqt-menu-add-buttons"><i></i><span aria-label="选择规格"><span class="clickArea_qHUDMY"></span></span></div></div>';
  const { window } = new JSDOM('<div class="title_X4W1xy ellipsis_tbmFBA">Super Model超模厨房（南京新街口店）</div>' + row + row +
    '<button>去结算</button>', { url: menu, runScripts: 'outside-only' });
  const doc = window.document;
  window.HTMLElement.prototype.getClientRects = () => [{}];
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.chrome = { runtime: { sendMessage: async () => ({ ...job, items: [{ name: dish, quantity: target }] }) } };
  let clicks = 0, checkout = 0;
  const render = () => doc.querySelectorAll('i').forEach(i => i.textContent = initial || '');
  render();
  doc.querySelector('button').onclick = () => checkout++;
  doc.querySelectorAll('[class^="clickArea_"]').forEach(btn => btn.onclick = () => {
    clicks++;
    if (!spec) { initial++; render(); return; }
    const box = doc.createElement('div');
    box.innerHTML = '<div>' + dish + '</div><span>已选规格：1人份、8-10种应季烤蔬、「低碳」无主食、红酒慢炖牛肋 一份</span><button>加入购物车</button>';
    box.querySelector('button').onclick = () => { initial++; render(); box.remove(); };
    doc.body.append(box);
  });
  await window.eval(script('cart'));
  assert.match(doc.querySelector('aside').textContent, /购物车已有/);
  assert.equal(checkout, 0);
  window.close();
  return [initial, clicks];
}
test('duplicate cards, quantity delta, and preserving existing items', async () => {
  assert.deepEqual(await run(1, 2), [2, 1]);
  assert.deepEqual(await run(3, 1), [3, 0]);
  assert.deepEqual(await run(0, 2), [2, 2]);
});
test('known beef combo default recipe', async () => assert.deepEqual(await run(0, 1, true), [1, 1]));
