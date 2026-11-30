import { ClipboardList, House, ShoppingBasket, SlidersHorizontal } from 'lucide-react';

type PlaceholderId = 'home' | 'candidates' | 'records' | 'settings';

const placeholders: Record<PlaceholderId, {
  label: string;
  Icon: typeof House;
  owner: string;
}> = {
  home: {
    label: '首页',
    Icon: House,
    owner: '模块 A · 首页与推荐',
  },
  candidates: {
    label: '候选',
    Icon: ShoppingBasket,
    owner: '模块 B · 候选与选定',
  },
  records: {
    label: '记录',
    Icon: ClipboardList,
    owner: '模块 C · 记录与记忆',
  },
  settings: {
    label: '个性化',
    Icon: SlidersHorizontal,
    owner: '模块 D · 个性化与设置',
  },
};

/** Each module replaces its placeholder when explicitly integrated. */
export function PlaceholderTab({ tab }: { tab: PlaceholderId }) {
  const { label, Icon, owner } = placeholders[tab];
  return (
    <div className="page-content">
      <header className="page-hero">
        <h1>{label}</h1>
      </header>
      <section className="placeholder-card">
        <span className="placeholder-icon" aria-hidden="true"><Icon size={30} strokeWidth={1.7} /></span>
        <p>模块待接入</p>
        <span className="placeholder-owner">{owner}</span>
      </section>
    </div>
  );
}
