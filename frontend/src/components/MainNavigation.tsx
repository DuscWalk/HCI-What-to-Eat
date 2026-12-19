import { ClipboardList, House, ShoppingBasket, SlidersHorizontal } from 'lucide-react';

const tabs = [
  { id: 'home', label: '首页', Icon: House },
  { id: 'candidates', label: '候选', Icon: ShoppingBasket },
  { id: 'records', label: '记录', Icon: ClipboardList },
  { id: 'settings', label: '个性化', Icon: SlidersHorizontal },
] as const;

export type TabId = (typeof tabs)[number]['id'];

// Keep the tab on this history entry only: reload restores it, a new visit starts at home.
export function restoreMainTab(accountId: string | null): TabId {
  if (new URLSearchParams(window.location.search).get('shopId')) return 'home';
  try {
    const saved = window.history.state?.wteTab;
    if (saved?.accountId === accountId) return tabs.find(({ id }) => id === saved.tab)?.id ?? 'home';
  } catch { /* History may be unavailable in an embedded browser. */ }
  return 'home';
}

export function rememberMainTab(accountId: string | null, tab: TabId) {
  try {
    const state = window.history.state;
    const saved = state?.wteTab;
    if (tab === 'home' && !saved) return;
    if (saved?.accountId === accountId && saved.tab === tab) return;
    window.history.replaceState({ ...state, wteTab: tab === 'home' ? null : { accountId, tab } }, '');
  } catch { /* Switching tabs still works without history access. */ }
}

/** The existing four-tab template, shared by the app and the isolated A preview. */
export function MainNavigation({ active, onSelect, className = '' }: {
  active: TabId; onSelect: (tab: TabId) => void; className?: string;
}) {
  return <nav className={`bottom-nav ${className}`} aria-label="主导航">
    {tabs.map(({ id, label, Icon }) => <button key={id} type="button"
      aria-current={active === id ? 'page' : undefined} onClick={() => onSelect(id)}>
      <span className="nav-icon" aria-hidden="true"><Icon size={20} strokeWidth={active === id ? 2.25 : 1.9} /></span>
      <span className="nav-label">{label}</span>
    </button>)}
  </nav>;
}
