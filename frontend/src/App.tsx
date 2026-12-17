import { useEffect, useRef, useState } from 'react';
import { endAccountSession, fetchAccount, type Account, type AccountMode } from './api/account';
import { resetRemovals } from './candidateUndo';
import type { TabId } from './components/MainNavigation';
import { AccountMenu, AccountPage } from './pages/AccountPage';
import { DiscoveryPreview } from './preview/DiscoveryPreview';

const ACCOUNT_CHANGE_KEY = 'wte.accountChange';

export function App() {
  const [account, setAccount] = useState<Account | null>();
  const [form, setForm] = useState<AccountMode | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const target = useRef<TabId>('home');
  const returnFocus = useRef<HTMLElement | null>(null);
  const requestVersion = useRef(0);

  useEffect(() => {
    let mounted = true;
    async function refresh() {
      const version = ++requestVersion.current;
      try {
        const next = await fetchAccount();
        if (mounted && version === requestVersion.current) setAccount(next);
      } catch {
        if (mounted && version === requestVersion.current) setAccount(previous => previous ?? null);
      }
    }
    const onStorage = (event: StorageEvent) => { if (event.key === ACCOUNT_CHANGE_KEY) void refresh(); };
    const onSessionRequired = () => { void refresh(); };
    void refresh();
    window.addEventListener('storage', onStorage);
    window.addEventListener('wte:session-required', onSessionRequired);
    return () => {
      mounted = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('wte:session-required', onSessionRequired);
    };
  }, []);

  useEffect(() => { resetRemovals(); }, [account?.id]);

  function applyAccount(next: Account | null) {
    requestVersion.current++;
    setAccount(next);
    setForm(null);
    try { localStorage.setItem(ACCOUNT_CHANGE_KEY, String(Date.now())); } catch { /* Other tabs refresh when needed. */ }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError('');
    try {
      await endAccountSession();
      target.current = 'home';
      applyAccount(null);
    } catch {
      setSignOutError('退出登录失败，请重试。');
    } finally {
      setSigningOut(false);
    }
  }

  if (account === undefined) return <main className="page-content"><p role="status">正在加载…</p></main>;

  return <>
    <div hidden={form !== null}>
      <DiscoveryPreview key={account?.id ?? 'guest'} connectedCandidates initialTab={target.current} access={{
        account,
        openAccount(mode, tab) {
          target.current = tab;
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          setForm(mode);
        },
        accountMenu: account && <AccountMenu username={account.username} busy={signingOut} error={signOutError}
          onSignOut={() => void signOut()} />,
      }} />
    </div>
    {form && <AccountPage initialMode={form} onSuccess={applyAccount} onBack={() => {
      setForm(null);
      requestAnimationFrame(() => returnFocus.current?.focus());
    }} />}
  </>;
}
