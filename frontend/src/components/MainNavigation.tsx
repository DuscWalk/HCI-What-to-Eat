import { ClipboardList, House, ShoppingBasket, SlidersHorizontal } from 'lucide-react';

const tabs = [
  { id: 'home', label: '首页', Icon: House },
  { id: 'candidates', label: '候选', Icon: ShoppingBasket },
  { id: 'records', label: '记录', Icon: ClipboardList },
  { id: 'settings', label: '个性化', Icon: SlidersHorizontal },
] as const;

export type TabId = (typeof tabs)[number]['id'];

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
