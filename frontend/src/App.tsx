import { ClipboardList, House, LoaderCircle, ShoppingBasket, SlidersHorizontal, Utensils, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ensureSession } from './api';
import { PlaceholderTab } from './components/PlaceholderTab';
import { SettingsPage } from './pages/SettingsPage';
import { requestMessage } from './requestMessage';

const tabs = [
  { id: 'home', label: '首页', Icon: House },
  { id: 'candidates', label: '候选', Icon: ShoppingBasket },
  { id: 'records', label: '记录', Icon: ClipboardList },
  { id: 'settings', label: '个性化', Icon: SlidersHorizontal },
] as const;

type TabId = (typeof tabs)[number]['id'];

type SessionState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

export function App() {
  const [active, setActive] = useState<TabId>('settings');
  const [session, setSession] = useState<SessionState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    let ignore = false;
    void ensureSession().then(
      () => { if (!ignore) setSession({ kind: 'ready' }); },
      (error: unknown) => { if (!ignore) setSession({ kind: 'error', message: requestMessage(error) }); },
    );
    return () => { ignore = true; };
  }, [attempt]);

  const sessionLabel = session.kind === 'ready' ? '已连接' : session.kind === 'error' ? '未连接' : '连接中';

  return (
    <div className="stage">
      <div className="app-frame">
        <header className="app-bar">
          <span className="brand-mark" aria-hidden="true"><Utensils size={18} strokeWidth={2.2} /></span>
          <span className="brand-name">今天吃什么</span>
          <span className={`session-pill session-pill--${session.kind}`} aria-label={`匿名会话${sessionLabel}`}>
            <span className="dot" aria-hidden="true" />
            <span aria-hidden="true">{sessionLabel}</span>
          </span>
        </header>

        <main className="app-main" ref={main}>
          {session.kind === 'loading' && (
            <div className="page-content">
              <div className="state-card">
                <span className="state-icon" aria-hidden="true"><LoaderCircle className="spin" size={22} /></span>
                <p role="status">正在初始化会话…</p>
              </div>
            </div>
          )}

          {session.kind === 'error' && (
            <div className="page-content">
              <div className="state-card" data-tone="error">
                <span className="state-icon" aria-hidden="true"><WifiOff size={22} /></span>
                <h1>暂时连不上</h1>
                <p role="alert">初始化会话失败。{session.message}</p>
                <button className="button button-primary" type="button" onClick={() => {
                  setSession({ kind: 'loading' });
                  setAttempt((previous) => previous + 1);
                }}>重试会话</button>
              </div>
            </div>
          )}

          {session.kind === 'ready' && (
            <>
              <div hidden={active !== 'settings'}><SettingsPage /></div>
              {active !== 'settings' && <PlaceholderTab tab={active} />}
            </>
          )}
        </main>

        {session.kind === 'ready' && <div className="nav-fade" aria-hidden="true" />}
        {session.kind === 'ready' && (
          <nav className="bottom-nav" aria-label="主导航">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={active === id ? 'page' : undefined}
                onClick={() => {
                  if (active === id) return;
                  setActive(id);
                  if (main.current) main.current.scrollTop = 0;
                }}
              >
                <span className="nav-icon" aria-hidden="true">
                  <Icon size={20} strokeWidth={active === id ? 2.25 : 1.9} />
                </span>
                <span className="nav-label">{label}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
