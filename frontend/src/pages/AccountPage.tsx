import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ChevronLeft, ClipboardList, ShoppingBasket, SlidersHorizontal } from 'lucide-react';
import { ApiError } from '../api/http';
import { authenticate, type Account, type AccountMode } from '../api/account';
import type { TabId } from '../components/MainNavigation';
import './account.css';

const guestSections = {
  candidates: { title: '候选', description: '管理候选菜品与分组。', Icon: ShoppingBasket },
  records: { title: '我的记录', description: '查看已保存的用餐记录。', Icon: ClipboardList },
  settings: { title: '个性化', description: '设置饮食偏好与推荐授权。', Icon: SlidersHorizontal },
};

export function AccountPrompt({ tab, open }: { tab: Exclude<TabId, 'home'>; open: (mode: AccountMode) => void }) {
  const { title, description, Icon } = guestSections[tab];
  return <div className="page-content account-prompt">
    <section className="account-card account-prompt-card" aria-labelledby="account-prompt-title">
      <span className="account-prompt-icon" aria-hidden="true"><Icon size={25} /></span>
      <h1 id="account-prompt-title">{title}</h1>
      <p>{description}</p>
      <button className="button button-primary" type="button" onClick={() => open('login')}>登录</button>
      <button className="text-link account-register-link" type="button" onClick={() => open('register')}>注册</button>
    </section>
  </div>;
}

export function AccountMenu({ username, busy, error, onSignOut }: {
  username: string; busy: boolean; error: string; onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return <div className="account-menu" ref={container} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }}>
    <button ref={trigger} className="account-trigger" type="button" aria-label={`账号 ${username}`} title={username}
      aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(previous => !previous)}>
      {Array.from(username).slice(0, 2).join('')}
    </button>
    <div id={panelId} className="account-menu-panel" hidden={!open}>
      <button className="account-signout" type="button" onClick={onSignOut} disabled={busy}>{busy ? '正在退出…' : '退出登录'}</button>
      {error && <p className="account-error" role="alert">{error}</p>}
    </div>
  </div>;
}

export function AccountPage({ initialMode, onBack, onSuccess }: {
  initialMode: AccountMode;
  onBack: () => void;
  onSuccess: (account: Account) => void;
}) {
  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const registering = mode === 'register';
  const action = registering ? '注册' : '登录';

  useEffect(() => { heading.current?.focus(); }, [mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const username = String(fields.get('username')).trim();
    const password = String(fields.get('password'));
    if (!/^[\p{L}\p{N}_-]{2,24}$/u.test(username)) {
      setError('请输入 2–24 位账号，仅可使用文字、数字、下划线或短横线。');
      return;
    }
    if (registering && fields.get('passwordConfirmation') !== password) {
      setError('两次输入的密码不一致。');
      return;
    }
    setError('');
    setBusy(true);
    try {
      onSuccess(await authenticate(mode, username, password));
    } catch (error) {
      setError(error instanceof ApiError && ['INVALID_CREDENTIALS', 'USERNAME_TAKEN', 'NETWORK_ERROR'].includes(error.code)
        ? error.message : `${action}失败，请稍后重试。`);
    } finally {
      setBusy(false);
    }
  }

  return <main className="account-page">
    <button className="detail-back" type="button" onClick={onBack} disabled={busy}><ChevronLeft size={19} />返回</button>
    <div className="account-card">
      <h1 tabIndex={-1} ref={heading}>{action}</h1>
      <form onSubmit={submit} aria-busy={busy} onChange={() => setError('')}>
        <label>账号<input name="username" autoComplete="username" maxLength={24} autoCapitalize="none" spellCheck={false} required /></label>
        <div className="account-field">
          <label>密码<input key={mode} name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
            minLength={6} maxLength={128} aria-describedby={registering ? 'account-password-hint' : undefined} required /></label>
          {registering && <small id="account-password-hint">至少 6 个字符</small>}
        </div>
        {registering && <label>确认密码<input name="passwordConfirmation" type="password" autoComplete="new-password"
          maxLength={128} required /></label>}
        {error && <p className="account-error" role="alert">{error}</p>}
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? `正在${action}…` : action}</button>
      </form>
      <p className="account-switch">{registering ? '已有账号？' : '还没有账号？'} <button type="button" className="text-link"
        disabled={busy} onClick={() => { setError(''); setMode(registering ? 'login' : 'register'); }}>{registering ? '去登录' : '去注册'}</button></p>
    </div>
  </main>;
}
