import { useCallback, useEffect, useRef, useState } from 'react';
import { endAccountSession, fetchAccount, type Account, type AccountMode } from './api/account';
import { resetRemovals } from './candidateUndo';
import { restoreMainTab, type TabId } from './components/MainNavigation';
import { AccountMenu, AccountPage } from './pages/AccountPage';
import { DiscoveryPreview } from './preview/DiscoveryPreview';
import { superModel } from './preview/superModel';

const ACCOUNT_CHANGE_KEY = 'wte.accountChange';

export function App() {
  const [session, setSession] = useState<{ account: Account | null; initialTab: TabId }>();
  const [form, setForm] = useState<{ mode: AccountMode; tab: TabId } | null>(null);
  const [checking, setChecking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const returnFocus = useRef<HTMLElement | null>(null);
  const requestVersion = useRef(0);

  const checkAccount = useCallback(async () => {
    const version = ++requestVersion.current;
    setChecking(true);
    try {
      const next = await fetchAccount();
      if (version === requestVersion.current) {
        setSession({ account: next, initialTab: restoreMainTab(next?.id ?? null) });
      }
    } catch {
      if (version === requestVersion.current) {
        const initialTab = restoreMainTab(null);
        setSession(previous => previous ?? { account: null, initialTab });
      }
    } finally {
      if (version === requestVersion.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === ACCOUNT_CHANGE_KEY) void checkAccount(); };
    void checkAccount();
    window.addEventListener('storage', onStorage);
    window.addEventListener('wte:session-required', checkAccount);
    return () => {
      requestVersion.current++;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('wte:session-required', checkAccount);
    };
  }, [checkAccount]);

  useEffect(() => { resetRemovals(); }, [session?.account?.id]);

  function applyAccount(next: Account | null) {
    requestVersion.current++;
    setChecking(false);
    setSession({ account: next, initialTab: next && form ? form.tab : 'home' });
    setForm(null);
    try { localStorage.setItem(ACCOUNT_CHANGE_KEY, String(Date.now())); } catch { /* Other tabs refresh when needed. */ }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError('');
    try {
      await endAccountSession();
      applyAccount(null);
    } catch {
      setSignOutError('退出登录失败，请重试。');
    } finally {
      setSigningOut(false);
    }
  }

  if (!session) return <main className="page-content"><p role="status">正在加载…</p></main>;

  const { account, initialTab } = session;
  return <>
    <div hidden={form !== null}>
      <DiscoveryPreview key={account?.id ?? 'guest'} connectedCandidates localShop={superModel} initialTab={initialTab} access={{
        account, checking, checkAccount,
        openAccount(mode, tab) {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          setForm({ mode, tab });
        },
        accountMenu: account && <AccountMenu username={account.username} busy={signingOut} error={signOutError}
          onSignOut={() => void signOut()} />,
      }} />
    </div>
    {form && <AccountPage initialMode={form.mode} onSuccess={applyAccount} onBack={() => {
      setForm(null);
      requestAnimationFrame(() => returnFocus.current?.focus());
    }} />}
  </>;
}
