const listing = '44999d17-716d-4191-868d-bcb3c2b7a45b';
const pending = new Set();
const keyFor = id => 'cart:' + id;
const store = chrome.storage.session;

function valid(job) {
  return job?.listing === listing && Number.isFinite(job.time) &&
    Math.abs(Date.now() - job.time) < 90000 &&
    Array.isArray(job.items) && job.items.length > 0 && job.items.length <= 12 &&
    job.items.every(i => typeof i?.name === 'string' && i.name.trim() && i.name.length <= 150 &&
      Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= 10);
}

async function handle(message, sender) {
  if (sender.frameId !== 0 || !sender.tab || !sender.url) return null;
  const url = new URL(sender.url);
  const key = keyFor(sender.tab.id);
  if (message.type === 'prepare' && url.origin === 'http://localhost:5173' &&
      url.pathname === '/cart-transfer.html' && valid(message.job)) {
    await store.set({ [key]: message.job });
    return true;
  }
  if (message.type !== 'take' || url.origin !== 'https://h5.waimai.meituan.com' ||
      url.pathname !== '/waimai/mindex/menu' || pending.has(key)) return null;
  pending.add(key);
  try {
    const job = (await store.get(key))[key];
    if (!job) return null;
    await store.remove(key);
    return valid(job) ? job : null;
  } finally {
    pending.delete(key);
  }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, () => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener(id => store.remove(keyFor(id)));
