// 只操作本次任务对应的菜单卡片和已核对的规格弹窗。
(async () => {
  const job = await chrome.runtime.sendMessage({ type: 'take' });
  if (!job) return;
  const shop = 'Super Model超模厨房（南京新街口店）';
  const beef = '「法式红酒慢炖牛肋条套餐」';
  const recipe = '1人份、8-10种应季烤蔬、「低碳」无主食、红酒慢炖牛肋 一份';
  const path = location.pathname + location.search;
  const norm = s => (s || '').normalize('NFKC').replace(/\s+/g, '');
  const text = el => (el.innerText ?? el.textContent).trim();
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const fail = message => { throw new Error(message); };
  let cancelled = false;
  const panel = document.createElement('aside');
  panel.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;background:#152d28;color:white;padding:12px;border-radius:12px;font:14px/1.5 sans-serif;max-width:70vw;box-shadow:0 2px 12px #0003';
  const label = document.createElement('span');
  const stop = document.createElement('button');
  stop.textContent = '停止';
  stop.style.marginLeft = '10px';
  stop.onclick = () => { cancelled = true; panel.remove(); };
  panel.append(label, stop);
  document.body.append(panel);
  const status = msg => { label.textContent = '今天吃什么 · ' + msg; };
  const correctShop = () => all('[class^="title_"],h1,h2').some(el => !el.childElementCount &&
    norm(text(el)) === norm(shop) && visible(el));
  function guard() {
    if (cancelled || path !== location.pathname + location.search ||
        Date.now() - job.time > 90000) fail('任务已停止');
  }
  async function wait(test, message, ms = 7000) {
    const until = Date.now() + ms;
    do {
      guard();
      const result = test();
      if (result) return result;
      await sleep(250);
    } while (Date.now() < until);
    fail(message);
  }
  function click(el) {
    guard();
    if (!correctShop() || !el?.isConnected || !visible(el) ||
        el.matches('[disabled],[aria-disabled=true]')) fail('请核对门店或商品状态');
    el.click();
  }
  function find(name, reveal = false) {
    const rows = all('[class^="spu_"]').filter(row => {
      const title = row.querySelector('[class^="name_"]');
      return title && visible(title) && norm(text(title)) === norm(name);
    });
    const options = rows.map(row => {
      const group = row.querySelector('.sqt-menu-add-buttons');
      const plus = group?.querySelector('[aria-label="选择规格"]');
      if (!plus || !visible(plus)) return null;
      const count = text(group);
      if (!/^\d*$/.test(count) || (!count && group.querySelector('[aria-label="查看已选规格"]')))
        fail('无法确认已有份数');
      return { row, plus, count: Number(count) };
    }).filter(Boolean);
    if (new Set(options.map(o => o.count)).size > 1) fail('重复菜品数量不一致');
    // 菜单离屏卡片有时只渲染空容器，滚入视口后再检查，绝不把空容器当作零份。
    if (reveal && !options.length) rows[0]?.scrollIntoView({ block: 'center' });
    return options[0];
  }
  function dialog() {
    return all('span,div,p').find(el => visible(el) && norm(text(el)).startsWith('已选规格:') &&
      !Array.from(el.children).some(child => norm(text(child)).startsWith('已选规格:')));
  }
  async function confirmRecipe(name, selected) {
    if (name !== beef) fail('需要手动选规格');
    let box = selected.parentElement;
    while (box && box !== document.body && !text(box).includes(beef)) box = box.parentElement;
    if (!box || box === document.body || box.querySelector('.sqt-menu-add-buttons') ||
        !norm(text(selected)).includes(norm('已选规格：' + recipe))) fail('套餐规格不符，请手动确认');
    const buttons = all('button,span,div', box).filter(el => visible(el) &&
      text(el) === '加入购物车' && !Array.from(el.children).some(c => text(c) === '加入购物车'));
    if (buttons.length !== 1) fail('请手动确认套餐');
    click(buttons[0]);
  }
  let current = '';
  const done = [];
  try {
    status('正在核对超模厨房门店');
    await wait(correctShop, '未确认南京新街口店，请手动加购', 20000);
    for (const { name, quantity } of job.items) {
      current = name;
      status('正在核对' + name);
      let item = await wait(() => find(name, true), '未找到可用加号，请手动加购', 12000);
      while (item.count < quantity) {
        if (dialog()) fail('请先确认已打开的规格框');
        item.row.scrollIntoView({ block: 'center' });
        await sleep(350);
        const before = item.count;
        item = find(name);
        if (!item || item.count !== before) fail('菜单已变化，请核对数量');
        // 美团把实际点击区域放在加号内部。点击外层会冒泡到商品卡片，打开详情。
        const hit = item.plus.querySelector('[class^="clickArea_"]');
        click(hit || item.plus);
        const changed = await wait(() => {
          const fresh = find(name);
          if (fresh && fresh.count > before) return { fresh };
          const selected = dialog();
          return selected && { selected };
        }, '未确认加购，请查看购物车');
        if (changed.selected) {
          await confirmRecipe(name, changed.selected);
          await sleep(500);
        }
        item = await wait(() => {
          const next = find(name);
          return next && next.count > before && next;
        }, '未确认数量，请查看购物车');
        if (item.count !== before + 1) fail('数量有变化，请核对');
      }
      done.push(name + ' × ' + item.count);
    }
    status('购物车已有 ' + done.join('、') + '，请核对规格和金额');
  } catch (err) {
    status([done.join('、'), current, err.message].filter(Boolean).join(' · '));
  } finally {
    stop.textContent = '关闭';
  }
})();
