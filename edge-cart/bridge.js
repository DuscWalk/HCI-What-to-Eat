if (location.origin === 'http://localhost:5173') {
  if (location.pathname === '/cart-transfer.html') {
    const payload = location.hash.slice(1);
    history.replaceState(null, '', location.pathname);
    (async () => {
      try {
        const job = JSON.parse(decodeURIComponent(payload));
        await chrome.runtime.sendMessage({ type: 'prepare', job });
      } finally {
        location.replace('https://dpurl.cn/hXHjBhrz');
      }
    })();
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.dataset.wteCart = '1';
    }, { once: true });
  }
}
