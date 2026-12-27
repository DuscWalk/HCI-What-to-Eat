import { Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, MapPin, Search, ShoppingBag, Soup, Sparkles, Star, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { Account, AccountMode } from '../api/account';
import { distanceLabel, money } from './format';
import { fetchDiscovery, fetchDishRecommendations, type DisplayDish as PreviewDish, type DisplayShop as PreviewShop, type LiveConditions as PreviewConditions, type RecommendationReason } from '../api/discovery';
import { MainNavigation, rememberMainTab, type TabId } from '../components/MainNavigation';
import { SwipeToDelete } from '../components/SwipeToDelete';
import { PlaceholderTab } from '../components/PlaceholderTab';
import { LimitFilter } from './LimitFilter';
import { isCustomTaste, personalChoices, TasteFilter } from './TasteFilter';
import { useRemoteData } from '../useRemoteData';
import { PullRefresh } from '../components/PullRefresh';
import './discovery.css';
import { HelpLauncher, type HelpOrigin } from './HelpLauncher';
import { bagFrames, helpFrames, usePanelMotion } from './usePanelMotion';
import { usePanelGestures } from './usePanelGestures';
import { ApiError, ensureSession } from '../api/http';
import { addCandidate, CANDIDATE_MAX_QUANTITY, clearCandidateGroup, createCandidateGroup, createQuantityQueue, deleteCandidateGroup, fetchCandidateGroups, fetchCandidates, removeCandidate, replaceCandidate, setCandidateQuantity, type Candidate } from '../api/candidates';
import { DEFAULT_RECOMMENDATION_COUNT, fetchMySettings } from '../api/profile';
import { candidateFlight } from '../components/candidateFlight';
import { MenuImage } from '../components/MenuImage';
import { QuantityStepper } from '../components/QuantityStepper';
import { GroupTabs } from '../components/GroupTabs';
import { GroupDropOverlay, useDishGroupDrag, type DropTarget } from './DishGroupDropZone';
import { BlindBoxDialog, BlindBoxRunner, useShowBlindBox } from './BlindBox';
import { requestMessage } from '../requestMessage';
import { CandidateDialog, CandidatesPage, GroupActionDialog } from '../pages/CandidatesPage';
import { RecordsPage } from '../features/records/RecordsPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AccountPrompt } from '../pages/AccountPage';
import { Toast, useToast } from '../components/Toast';
import { UndoButton } from '../components/UndoButton';
import { forgetGroupRemovals, forgetRemoval, lastRemoval, recordRemoval, restoreRemoval, settleRemovals, useDishRemoval, useRemovals, type Removal } from '../candidateUndo';

type DishPick = { shop: PreviewShop; dish: PreviewDish };
type Selection = DishPick & { groupId: string; quantity: number };
type GroupRef = { id: string; name: string };
// 不连后端时（只在测试里）用本地分组。
const LOCAL_GROUP: GroupRef = { id: 'local-1', name: '分组1' };
const GROUP_KEY = 'wte.candidateGroup';
const pickKey = (groupId: string, dishId: string) => `${groupId}|${dishId}`;
// A revoked/deleted personal choice must not be sent on the next home visit.
function refreshChoices(current: { conditions: PreviewConditions; extra: string[]; pageSize: number; batchIndex: number },
  extra: string[], pageSize: number) {
  const { conditions } = current;
  const tasteTags = conditions.tasteTags.filter(tag => !current.extra.includes(tag) || extra.includes(tag));
  const reset = tasteTags.length !== conditions.tasteTags.length;
  return { extra, pageSize, conditions: reset ? { ...conditions, tasteTags } : conditions,
    batchIndex: reset || pageSize !== current.pageSize ? 0 : current.batchIndex };
}

const defaultCategories = ['全部美食', '奶茶咖啡', '家常炒菜', '米饭快餐', '粉面饺子', '轻食沙拉', '汉堡披萨', '甜品饮品', '麻辣烫冒菜', '烧烤炸串', '日韩料理'];

function menuCategories(shops: PreviewShop[]) {
  if (!shops.length || !shops.every(shop => shop.isSample)) return defaultCategories;
  // Match the server's multi-label filter; keep the order stable across personalized refreshes.
  const labels = new Set(shops.flatMap(shop => shop.category.normalize('NFKC').split(/[、,;|/]+/u))
    .map(label => label.trim()).filter(Boolean));
  return [...defaultCategories.filter(label => label === '全部美食' || labels.has(label)),
    ...[...labels].filter(label => !defaultCategories.includes(label)).sort()];
}

function Price({ value }: { value: number | null }) {
  return <span className={value === null ? 'price-unknown' : undefined}>{value === null ? '金额未知' : <>¥<b>{money(value)}</b></>}</span>;
}

function dishSales(dish: PreviewDish) {
  return dish.sales == null ? '未知' : String(dish.sales) + (dish.salesLowerBound ? '+' : '');
}

function previewDishes(shop: PreviewShop, query: string, categorySelected: boolean) {
  if (!categorySelected && !query.trim() && shop.dishes.length <= 3 && !shop.matchedDishIds?.length) return shop.dishes;
  const matchOrder = new Map(shop.matchedDishIds?.map((id, index) => [id, index]));
  const priority = (id: string) => matchOrder.get(id) ?? matchOrder.size;
  return [...shop.dishes].sort((a, b) =>
    priority(a.id) - priority(b.id)
    || Number(Boolean(a.snapshotNote)) - Number(Boolean(b.snapshotNote))
    || (b.sales ?? 0) - (a.sales ?? 0)
  ).slice(0, 3);
}

// 与 discovery.css 的 --detail-bar、分组标题高度和底部导航留白一致。
const MENU_STICKY_TOP = 44;
const MENU_HEADING_HEIGHT = 36;
const MENU_BOTTOM_CLEARANCE = 96;

function ReasonTag({ reason, placeholder = false }: { reason?: RecommendationReason; placeholder?: boolean }) {
  if (!reason) return null;
  return <span className={placeholder ? 'reason-space' : 'reason-tag'} aria-hidden={placeholder}>
    {reason.kind === 'FREQUENT' ? '常点' : reason.tag}
  </span>;
}

function ShopMenu({ dishes, searchMatchIds, relatedDishLabels, searchTerm, initialDish, renderAction, renderNote, dragProps, draggingDishId }: {
  dishes: PreviewDish[];
  searchMatchIds?: string[];
  relatedDishLabels?: Record<string, string>;
  searchTerm: string;
  initialDish?: string;
  renderAction: (dish: PreviewDish) => React.ReactNode;
  renderNote?: (dish: PreviewDish) => React.ReactNode;
  dragProps?: (dish: PreviewDish) => Record<string, unknown>;
  draggingDishId?: string;
}) {
  const groups = useMemo(() => {
    const remaining = new Map(dishes.map(dish => [dish.id, dish]));
    const matches: PreviewDish[] = [];
    for (const id of [...(searchMatchIds ?? []), ...Object.keys(relatedDishLabels ?? {})]) {
      const dish = remaining.get(id);
      if (!dish) continue;
      matches.push(dish);
      remaining.delete(id);
    }
    const byCategory = new Map<string, PreviewDish[]>();
    for (const dish of [...remaining.values()].sort((a, b) => (b.sales ?? 0) - (a.sales ?? 0))) {
      const category = dish.category || '其他';
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category)!.push(dish);
    }
    const sections = Array.from(byCategory, ([name, items]) => ({ id: `category:${name}`, name, items }));
    if (matches.length) sections.unshift({ id: 'search', name: '刚刚搜过', items: matches });
    return sections;
  }, [dishes, searchMatchIds, relatedDishLabels]);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const target = useRef<number | null>(null);
  const grouped = groups.length > 1;
  // 菜单随整页滚动（手机浏览器可收起地址栏），左侧分类和分组标题吸在商家页顶栏下面。
  const page = () => document.documentElement;
  const pageTop = (element: HTMLElement) => element.getBoundingClientRect().top + page().scrollTop;
  function scrollPage(top: number) {
    page().scrollTop = Math.max(0, top);
    target.current = page().scrollTop;
  }

  function jump(index: number) {
    const section = list.current?.children[index] as HTMLElement | undefined;
    if (!section) return;
    scrollPage(pageTop(section) - MENU_STICKY_TOP);
    setActive(index);
  }

  useEffect(() => {
    function syncCategory() {
      const menu = list.current;
      const scrollTop = page().scrollTop;
      if (!menu || scrollTop === target.current) return;
      target.current = null;
      const bottom = page().scrollHeight - page().clientHeight - scrollTop <= 1;
      let index = groups.length - 1;
      while (!bottom && index > 0 && (menu.children[index] as HTMLElement).getBoundingClientRect().top > MENU_STICKY_TOP + 1) index--;
      setActive(index);
    }
    window.addEventListener('scroll', syncCategory, { passive: true });
    return () => window.removeEventListener('scroll', syncCategory);
  }, [groups]);

  useLayoutEffect(() => {
    // 换店时从商家页顶部开始；从首页点某道菜进来时，若那道菜不在屏幕内，就滚到它所在的分类。
    scrollPage(0);
    setActive(0);
    const index = initialDish ? groups.findIndex(({ items }) => items.some(dish => dish.id === initialDish)) : -1;
    if (index < 0) return;
    setActive(index);
    const row = list.current?.querySelector<HTMLElement>('[data-selected-dish]');
    const visibleBottom = window.innerHeight - MENU_BOTTOM_CLEARANCE;
    if (!row || row.getBoundingClientRect().bottom <= visibleBottom) return;
    jump(index);
    if (row.getBoundingClientRect().bottom > visibleBottom) scrollPage(pageTop(row) - MENU_STICKY_TOP - MENU_HEADING_HEIGHT);
  }, [groups, initialDish]);

  useEffect(() => {
    const rail = nav.current;
    const button = rail?.children[active] as HTMLElement | undefined;
    if (!rail || !button) return;
    if (button.offsetTop < rail.scrollTop) rail.scrollTop = button.offsetTop;
    else if (button.offsetTop + button.offsetHeight > rail.scrollTop + rail.clientHeight)
      rail.scrollTop = button.offsetTop + button.offsetHeight - rail.clientHeight;
  }, [active]);

  return <div className={`shop-menu ${grouped ? 'has-rail' : ''}`}>
    {grouped && <nav className="menu-rail" aria-label="店内分类" ref={nav}>
      {groups.map(({ id, name }, index) => <button key={id} aria-current={active === index ? 'true' : undefined}
        onClick={() => jump(index)}>{name}</button>)}
    </nav>}
    <div className="menu-scroll" ref={list} role="region" aria-label="店内菜单">
      {groups.length > 0 }
      {groups.map(({ id, name, items }) => <section key={id}>
        <h2>
          {grouped || id === 'search' ? name : '菜单'}
          {id === 'search' && <span className="menu-search-term">{searchTerm}</span>}
          <small>{items.length} 道</small>
        </h2>
        {items.map(dish => <article key={dish.id} className={`detail-dish${draggingDishId === dish.id ? ' is-drag-source' : ''}`} data-selected-dish={initialDish === dish.id || undefined} {...dragProps?.(dish)}>
          <MenuImage className="food-photo" src={dish.image} alt={dish.name} />
          <div className="detail-dish-copy">
            <h3>{dish.name}</h3>
            <p>{[dish.tag || dish.taste, `月售 ${dishSales(dish)}`].filter(Boolean).join(' · ')}</p>
            {renderNote?.(dish)}
            <Price value={dish.price} />
          </div>
          {renderAction(dish)}
        </article>)}
      </section>)}
      {!groups.length && <p>暂无菜品</p>}
    </div>
  </div>;
}

type AccountAccess = {
  account: Account | null;
  checking: boolean;
  checkAccount: () => void;
  openAccount: (mode: AccountMode, tab: TabId) => void;
  accountMenu: ReactNode;
};

export function DiscoveryPreview({ connectedCandidates = false, initialTab = 'home', access }: {
  connectedCandidates?: boolean; initialTab?: TabId; access?: AccountAccess;
}) {
  const guest = Boolean(access && !access.account);
  const prepareSession = () => access ? Promise.resolve() : ensureSession();
  const groupKey = access?.account ? `${GROUP_KEY}.${access.account.id}` : GROUP_KEY;
  const sampleView = new URLSearchParams(location.search).get('view');
  const [activeTab, setActiveTab] = useState<TabId>(() => sampleView === 'five' || sampleView === 'nine' ? 'home' : initialTab);
  const accountId = access && (access.account?.id ?? null);
  useLayoutEffect(() => {
    if (accountId !== undefined) rememberMainTab(accountId, activeTab);
  }, [accountId, activeTab]);
  const [homeRevision, setHomeRevision] = useState(0);
  // Revalidate on tab return without randomly reshuffling the user's scroll position.
  const [homeSeed, setHomeSeed] = useState(Math.random);
  const refreshHome = useCallback(() => {
    setHomeSeed(Math.random());
    setHomeRevision(previous => previous + 1);
  }, []);
  const discoverySessionReady = useRef(false);
  const [category, setCategory] = useState('全部美食');
  const [categories, setCategories] = useState(defaultCategories);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('综合推荐');
  const [sortOpen, setSortOpen] = useState(false);
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
  const showBlindBox = useShowBlindBox(accountId);
  const initialDish = useRef<string>();
  const [detail, setDetail] = useState<PreviewShop | null>(null);
  // 候选按分组放：picks 是所有分组的菜，首页的加减只作用于当前分组。
  const [storedPicks, setPicks] = useState<Selection[]>([]);
  const { pending, removeNow } = useDishRemoval();
  const picks = useMemo(() => storedPicks.filter(row => !pending.some(item => item.groupId === row.groupId && item.dishId === row.dish.id)), [storedPicks, pending]);
  const [groups, setGroups] = useState<GroupRef[]>(connectedCandidates ? [] : [LOCAL_GROUP]);
  const [groupLimit, setGroupLimit] = useState(10);
  const [groupId, setGroupId] = useState(() => { try { return guest ? '' : localStorage.getItem(groupKey) ?? ''; } catch { return ''; } });
  const currentGroup = groups.find(group => group.id === groupId) ?? groups[0];
  const selected = useMemo(() => picks.filter(item => item.groupId === currentGroup?.id), [picks, currentGroup?.id]);
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of picks) counts.set(item.groupId, (counts.get(item.groupId) ?? 0) + 1);
    return counts;
  }, [picks]);
  function chooseGroup(id: string) {
    setGroupId(id);
    try { localStorage.setItem(groupKey, id); } catch { /* 存不下就只在本次访问里记住 */ }
  }
  const [candidateRows, setCandidateRows] = useState<Candidate[]>([]);
  const [replacement, setReplacement] = useState<DishPick | null>(null);
  const [replaceFrom, setReplaceFrom] = useState('');
  const [groupAction, setGroupAction] = useState<{ action: 'clear' | 'delete'; group: GroupRef } | null>(null);
  const removals = useRemovals();
  // 未连服务器时，撤销靠这里记下的原条目和位置放回去。
  const localRemoved = useRef(new Map<string, { item: Selection; index: number }>());
  const [candidateBusy, setCandidateBusy] = useState(false);
  const candidateLock = useRef(false);
  const { toast, notify, dismiss } = useToast();
  // 份数先在界面上改好，再按“分组|菜”逐个写回服务器；连点时只发最后的份数。
  const [quantities] = useState(() => createQuantityQueue(
    async (key, quantity) => { const [group, dish] = key.split('|'); await prepareSession(); return setCandidateQuantity(dish!, quantity, group); },
    async (e) => { notify('error', requestMessage(e)); await syncCandidates().catch(() => undefined); },
  ));
  async function syncCandidates() {
    const [list, page] = await Promise.all([fetchCandidateGroups(), fetchCandidates()]);
    setGroups(list.items); setGroupLimit(list.limit);
    setCandidateRows(page.items);
    setPicks(page.items.map(({ groupId: group, dish, quantity }) => {
      const offer = dish.offers.find(o => o.id === dish.lowestComparableOfferId)
        ?? (dish.offers.length === 1 && dish.shop.platformListings.some(l => l.snapshotDate) ? dish.offers[0] : undefined);
      const cents = offer?.price?.components?.dishCents ?? offer?.price?.totalCents;
      return { groupId: group, shop: { id: dish.shop.id, name: dish.shop.name, eta: offer?.etaMinutes ?? null } as PreviewShop,
        dish: { id: dish.id, name: dish.name, image: dish.imageUrl ?? '/food/fallback.svg', price: cents == null ? null : cents / 100 } as PreviewDish,
        quantity: quantities.shown(pickKey(group, dish.id)) ?? quantity ?? 1 };
    }));
    return list.items;
  }
  useEffect(() => {
    if (connectedCandidates && !guest && (activeTab === 'home' || activeTab === 'records')) void prepareSession().then(settleRemovals).then(syncCandidates).catch(e => notify('error', requestMessage(e)));
  }, [connectedCandidates, guest, activeTab]);
  async function mutateCandidates(work: () => Promise<unknown>) {
    if (candidateLock.current) return;
    candidateLock.current = true; setCandidateBusy(true);
    try { await prepareSession(); await settleRemovals(); await work(); return await syncCandidates(); }
    catch (e) { notify('error', requestMessage(e)); }
    finally { candidateLock.current = false; setCandidateBusy(false); }
  }
  const [cartOpen, setCartOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [previewTags, setPreviewTags] = useState<string[] | null>(null);
  const [homeSettingsStatus, setHomeSettingsStatus] = useState<'loading' | 'ready' | 'error'>(
    connectedCandidates && !guest ? 'loading' : 'ready');
  const [settingsRetry, setSettingsRetry] = useState(0);
  const [autoPopupDue, setAutoPopupDue] = useState(false);
  const autoPopupUsed = useRef(false);
  const [hint, setHint] = useState(false);
  const helpOrigin = useRef<HelpOrigin | null>(null);
  const [recommendation, setRecommendation] = useState({
    conditions: { budget: 0, eta: 0, tasteTags: [] as string[] } satisfies PreviewConditions,
    extra: [] as string[],
    batchIndex: 0,
    pageSize: DEFAULT_RECOMMENDATION_COUNT,
  });
  const drawer = useRef<HTMLElement>(null);
  const dishDragging = useRef(false);
  const panelGestures = usePanelGestures({
    drawer, helpOpen, cartOpen, openCart, closeCart: () => setCartOpen(false),
    closeHelp() {
      if (dishDragging.current) return;
      // 触摸划回时不把抽屉的键盘焦点环传给入口。键盘收起仍恢复焦点。
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && drawer.current?.contains(focused)) focused.blur();
      setHelpOpen(false);
    },
  });
  const cartPanel = useRef<HTMLElement>(null);
  const cartList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // 只复位新分组的列表，保留外框及其展开动画的生命周期。
    if (cartList.current) cartList.current.scrollTop = 0;
  }, [currentGroup?.id]);
  const cartOrigin = useRef<DOMRect | null>(null);
  const helperButton = useRef<HTMLButtonElement>(null);
  const cartButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!detail) initialDish.current = undefined; }, [detail]);
  const detailPage = useRef<HTMLDivElement>(null);
  const homeSurface = useRef<HTMLDivElement>(null);
  const secondarySurface = useRef<HTMLElement>(null);
  const merchantList = useRef<HTMLElement>(null);
  const homeScroll = useRef(0);
  const detailReturnScroll = useRef(0);
  const sortControl = useRef<HTMLDivElement>(null);
  const sortButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!sortOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!sortControl.current?.contains(event.target as Node)) setSortOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [sortOpen]);

  useEffect(() => {
    document.body.classList.add('discovery-body');
    return () => { document.body.classList.remove('discovery-body'); };
  }, []);
  useLayoutEffect(() => {
    if (!helpOpen && drawer.current?.contains(document.activeElement)) helperButton.current?.focus({ preventScroll: true });
  }, [helpOpen]);
  const cartVisible = usePanelMotion(cartOpen, cartPanel, panel => {
    // 推荐里的袋子会随抽屉消失，收回时以当前页面上可见的袋子为准。
    const target = cartButton.current;
    const bounds = cartOpen ? cartOrigin.current : (target?.querySelector('svg') ?? target)?.getBoundingClientRect();
    return bagFrames(panel, bounds);
  }, 270, 'cubic-bezier(.22,.68,.3,1)');
  const helpVisible = usePanelMotion(helpOpen, drawer, panel => {
    const bounds = helpOpen ? helpOrigin.current?.bounds : helperButton.current?.getBoundingClientRect();
    return helpFrames(panel, bounds, helpOrigin.current?.direction);
  }, 260, 'ease-out');
  useLayoutEffect(() => {
    if (helpOpen) drawer.current?.focus({ preventScroll: true });
  }, [helpOpen]);
  useEffect(() => {
    homeSurface.current?.toggleAttribute('inert', Boolean(detail));
    secondarySurface.current?.toggleAttribute('inert', Boolean(detail));
    if (!detail) return;
    setHelpOpen(false);
    setSortOpen(false);
    const previous = document.activeElement as HTMLElement | null;
    detailPage.current?.focus({ preventScroll: true });
    // 商家页也整页滚动（手机浏览器可收起地址栏）；回到首页或记录时恢复打开前的浏览位置。商家页从哪里开始由菜单定位。
    return () => {
      homeSurface.current?.removeAttribute('inert');
      secondarySurface.current?.removeAttribute('inert');
      previous?.focus({ preventScroll: true });
      document.documentElement.scrollTop = detailReturnScroll.current;
    };
  }, [detail]);
  useLayoutEffect(() => {
    // 整页滚动（手机浏览器才会随滚动收起地址栏）：回到首页恢复浏览位置，其他页从顶部开始。
    document.documentElement.scrollTop = activeTab === 'home' ? homeScroll.current : 0;
  }, [activeTab]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (hint) setHint(false);
      else if (helpOpen) setHelpOpen(false);
      else if (cartOpen) { setCartOpen(false); cartButton.current?.focus(); }
      else if (detail) setDetail(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cartOpen, detail, helpOpen, hint]);
  useEffect(() => {
    // A settings retry in an open drawer isn't a new visit: don't re-arm the reminder.
    if (activeTab !== 'home') {
      autoPopupUsed.current = false;
      setAutoPopupDue(false);
    }
  }, [activeTab]);
  useEffect(() => {
    // Start each home visit with the latest saved reminder setting.
    if (!connectedCandidates || guest || activeTab !== 'home') return;
    const enteredAt = performance.now();
    let cancelled = false;
    let timer: number | undefined;
    void prepareSession().then(() => fetchMySettings())
      .then(profile => {
        if (cancelled) return;
        setHomeSettingsStatus('ready');
        const { settings } = profile;
        const pageSize = settings.recommendationCount ?? DEFAULT_RECOMMENDATION_COUNT;
        setRecommendation(current => refreshChoices(current, personalChoices(profile), pageSize));
        if (settings.autoPopupAfterSeconds === null || autoPopupUsed.current) return;
        const remaining = settings.autoPopupAfterSeconds * 1000 - (performance.now() - enteredAt);
        timer = window.setTimeout(() => setAutoPopupDue(true), Math.max(0, remaining));
      })
      .catch(() => {
        if (cancelled) return;
        setRecommendation(current => refreshChoices(current, [], current.pageSize));
        setHomeSettingsStatus('error');
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setHomeSettingsStatus('loading');
    };
  }, [connectedCandidates, guest, activeTab, settingsRetry]);
  useEffect(() => {
    if (activeTab !== 'home' || detail || cartOpen || replacement || groupAction || sortOpen || helpOpen) {
      setHint(false);
      return;
    }
    if (!autoPopupDue || autoPopupUsed.current) return;
    autoPopupUsed.current = true;
    setHint(true);
  }, [autoPopupDue, activeTab, detail, cartOpen, replacement, groupAction, sortOpen, helpOpen]);

  function openHelp(origin: HelpOrigin) {
    if (guest) { access?.openAccount('login', 'home'); return; }
    autoPopupUsed.current = true;
    helpOrigin.current = origin;
    setHint(false);
    setCartOpen(false);
    setSortOpen(false);
    setHelpOpen(true);
  }

  function openDetail(shop: PreviewShop, dishId?: string) {
    // 首页或记录页隐藏前记下浏览位置，否则页面变短后滚动位置会被截断。
    if (!detail) {
      detailReturnScroll.current = document.documentElement.scrollTop;
      if (activeTab === 'home') homeScroll.current = detailReturnScroll.current;
    }
    initialDish.current = dishId;
    setDetail(shop);
  }
  function selectTab(tab: TabId) {
    dismiss();
    if (activeTab === 'home' && !detail) homeScroll.current = document.documentElement.scrollTop;
    if (connectedCandidates && tab === 'home' && activeTab !== 'home') setHomeRevision(previous => previous + 1);
    setCartOpen(false); setHelpOpen(false); setSortOpen(false); setDetail(null); setActiveTab(tab);
  }
  function add(shop: PreviewShop, dish: PreviewDish, fly?: () => void) {
    if (guest) { access?.openAccount('login', 'home'); return; }
    const group = currentGroup;
    if (!group || quantityOf(dish)) return;
    if (connectedCandidates) {
      void mutateCandidates(async () => {
        try { await addCandidate(dish.id, group.id); fly?.(); }
        catch (e) {
          if (e instanceof ApiError && e.code === 'CANDIDATE_LIMIT_REACHED') { await syncCandidates(); setReplacement({ shop, dish }); setReplaceFrom(''); }
          else throw e;
        }
      });
      return;
    }
    setPicks(previous => [...previous, { groupId: group.id, shop, dish, quantity: 1 }]);
    fly?.();
  }
  function addToGroup(shop: PreviewShop, dish: PreviewDish, target: DropTarget) {
    if (guest) { access?.openAccount('login', 'home'); return; }
    if (target === 'NEW') {
      if (groups.length >= groupLimit) { notify('error', `最多创建 ${groupLimit} 个分组`); return; }
      if (connectedCandidates) {
        void mutateCandidates(async () => {
          const created = await createCandidateGroup();
          await addCandidate(dish.id, created.id);
          notify('success', `已新建「${created.name}」并加入`);
        });
        return;
      }
      let n = groups.length + 1;
      while (groups.some(group => group.name === `分组${n}`)) n++;
      const created = { id: `local-${Date.now()}`, name: `分组${n}` };
      setGroups(previous => [...previous, created]);
      setPicks(previous => [...previous, { groupId: created.id, shop, dish, quantity: 1 }]);
      notify('success', `已新建「${created.name}」并加入`);
      return;
    }
    const group = groups.find(item => item.id === target);
    if (!group) return;
    if (picks.some(item => item.groupId === group.id && item.dish.id === dish.id)) {
      notify('success', `已在「${group.name}」中`);
      return;
    }
    if (connectedCandidates) {
      void mutateCandidates(async () => {
        try {
          await addCandidate(dish.id, group.id);
          notify('success', `已加入「${group.name}」`);
        } catch (e) {
          if (e instanceof ApiError && e.code === 'CANDIDATE_LIMIT_REACHED') {
            chooseGroup(group.id);
            await syncCandidates();
            setReplacement({ shop, dish });
            setReplaceFrom('');
          } else throw e;
        }
      });
      return;
    }
    setPicks(previous => [...previous, { groupId: group.id, shop, dish, quantity: 1 }]);
    notify('success', `已加入「${group.name}」`);
  }
  const dishDrag = useDishGroupDrag({
    enabled: !candidateBusy && !cartOpen && !groupAction && !replacement,
    onStart: () => {
      if (guest) { access?.openAccount('login', 'home'); return false; }
    },
    onDrop: addToGroup,
  });
  dishDragging.current = Boolean(dishDrag.drag);
  const draggedDishGroups = useMemo(() => {
    if (!dishDrag.drag) return new Set<string>();
    return new Set(picks.filter(item => item.dish.id === dishDrag.drag!.dish.id).map(item => item.groupId));
  }, [dishDrag.drag, picks]);
  async function confirmGroupAction() {
    if (!groupAction) return;
    const { action, group } = groupAction;
    setGroupAction(null);
    if (connectedCandidates) {
      const next = await mutateCandidates(async () => {
        if (action === 'delete') await deleteCandidateGroup(group.id);
        else await clearCandidateGroup(group.id);
        forgetGroupRemovals(group.id);
      });
      if (action === 'delete' && next?.[0]) chooseGroup(next[0].id);
      return;
    }
    setPicks(previous => previous.filter(item => item.groupId !== group.id));
    forgetGroupRemovals(group.id);
    if (action === 'delete') {
      const remaining = groups.filter(item => item.id !== group.id);
      if (!remaining.length) remaining.push(LOCAL_GROUP);
      setGroups(remaining);
      chooseGroup(remaining[0]!.id);
    }
  }
  function createGroup() {
    if (connectedCandidates) {
      void mutateCandidates(async () => { chooseGroup((await createCandidateGroup()).id); });
      return;
    }
    let n = groups.length + 1;
    while (groups.some(group => group.name === `分组${n}`)) n++;
    const group = { id: `local-${Date.now()}`, name: `分组${n}` };
    setGroups(previous => [...previous, group]);
    chooseGroup(group.id);
  }
  function remove(dishId: string) {
    const group = currentGroup;
    if (!group) return;
    const index = picks.findIndex(item => item.groupId === group.id && item.dish.id === dishId);
    const removal = { groupId: group.id, dishId, name: picks[index]?.dish.name ?? '' };
    if (connectedCandidates) {
      if (candidateLock.current || index < 0) return;
      void removeNow(removal, async () => {
        await prepareSession();
        await quantities.settle(pickKey(group.id, dishId));
        await removeCandidate(dishId, group.id);
        setPicks(previous => previous.filter(item => item.groupId !== group.id || item.dish.id !== dishId));
        setCandidateRows(previous => previous.filter(item => item.groupId !== group.id || item.dishId !== dishId));
      }).catch(e => notify('error', requestMessage(e)));
      return;
    }
    if (index >= 0) localRemoved.current.set(pickKey(group.id, dishId), { item: picks[index]!, index });
    setPicks(previous => previous.filter(item => item.groupId !== group.id || item.dish.id !== dishId));
    recordRemoval(removal);
  }
  function undoRemoval(removal: Removal) {
    if (connectedCandidates) { void mutateCandidates(() => restoreRemoval(removal)); return; }
    const key = pickKey(removal.groupId, removal.dishId);
    const saved = localRemoved.current.get(key);
    localRemoved.current.delete(key);
    forgetRemoval(removal);
    if (saved) setPicks(previous => [...previous.slice(0, saved.index), saved.item, ...previous.slice(saved.index)]);
  }
  function quantityOf(dish: PreviewDish) {
    return selected.find(item => item.dish.id === dish.id)?.quantity ?? 0;
  }
  function changeQuantity(dish: PreviewDish, next: number) {
    const group = currentGroup;
    if (!group) return;
    if (next < 1) { remove(dish.id); return; }
    const quantity = Math.min(CANDIDATE_MAX_QUANTITY, next);
    setPicks(previous => previous.map(item => item.groupId === group.id && item.dish.id === dish.id ? { ...item, quantity } : item));
    if (connectedCandidates) quantities.set(pickKey(group.id, dish.id), quantity);
  }
  /** 这道菜还在哪些别的分组里，给菜品图上的小标记用。 */
  function groupNote(dish: PreviewDish) {
    // 按这道菜所在的全部分组计数，换到哪个分组看都一样；只在当前分组里时，步进器已经说明了，不再标。
    const homes = groups.filter(group => picks.some(item => item.groupId === group.id && item.dish.id === dish.id));
    if (!homes.some(group => group.id !== currentGroup?.id)) return null;
    return <small className="dish-group-note" title={homes.map(group => group.name).join('、')}>
      {homes.length === 1 ? `已在${homes[0]!.name}` : `已在${homes.length}个分组`}</small>;
  }
  function openCart(trigger: HTMLButtonElement) {
    if (guest) { access?.openAccount('login', 'candidates'); return; }
    cartOrigin.current = (trigger.querySelector('svg') ?? trigger).getBoundingClientRect();
    setHelpOpen(false);
    setCartOpen(true);
  }
  function toggleCart(event: MouseEvent<HTMLButtonElement>) {
    if (cartOpen) setCartOpen(false);
    else openCart(event.currentTarget);
  }
  function updateConditions(patch: Partial<PreviewConditions>) {
    setRecommendation((previous) => {
      const conditions = { ...previous.conditions, ...patch };
      if (conditions.budget === previous.conditions.budget && conditions.eta === previous.conditions.eta
        && conditions.tasteTags.length === previous.conditions.tasteTags.length
        && conditions.tasteTags.every((tag, i) => tag === previous.conditions.tasteTags[i])) return previous;
      return { ...previous, conditions, batchIndex: 0 };
    });
  }
  const { conditions: applied, pageSize } = recommendation;
  const settingsPending = connectedCandidates && !guest && homeSettingsStatus === 'loading';
  const visibleTags = useMemo(() => settingsPending
    ? applied.tasteTags.filter(tag => !recommendation.extra.includes(tag))
    : applied.tasteTags, [settingsPending, applied.tasteTags, recommendation.extra]);
  // Preview on page one without losing the confirmed filters or page on Cancel.
  const conditions = previewTags ? { ...applied, tasteTags: previewTags } : applied;
  const batchIndex = previewTags ? 0 : recommendation.batchIndex;
  const { budget, eta, tasteTags } = conditions;
  const customTastes = tasteTags.filter(isCustomTaste);
  const browse = activeTab === 'records' ? { query: '', category: '全部美食', sort } : { query: query.trim(), category, sort };
  const browseKey = JSON.stringify(browse);
  const homeData = useRemoteData(browseKey, activeTab === 'home' || activeTab === 'records', async signal => {
    if (connectedCandidates && !access && !discoverySessionReady.current) {
      await ensureSession().then(() => { discoverySessionReady.current = true; }).catch(() => undefined);
    }
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return fetchDiscovery({ ...browse, homeSeed }, signal, guest);
  }, homeRevision);
  // Only rebuild tabs from a complete menu, never from a search or a selected category.
  useEffect(() => {
    if (homeData.status === 'ready' && homeData.data && !browse.query && browse.category === '全部美食') {
      setCategories(menuCategories(homeData.data));
    }
  }, [homeData.status, homeData.data, browse.query, browse.category]);
  const allShops = homeData.data ?? [];
  const visible = allShops;
  function openRecordedShop(shopId: string) {
    const shop = visible.find(item => item.id === shopId);
    if (shop) openDetail(shop);
    else notify('error', homeData.status === 'loading' ? '正在加载菜单，请稍后再试' : homeData.error || '该店铺已下架');
  }
  useEffect(() => {
    const url = new URL(window.location.href);
    const shopId = url.searchParams.get('shopId');
    if (!shopId || homeData.status !== 'ready') return;
    const shop = homeData.data?.find(shop => shop.id === shopId);
    if (shop) openDetail(shop);
    else notify('error', '暂未找到该店铺');
    url.searchParams.delete('shopId');
    try { window.history.replaceState(window.history.state, '', url); } catch { /* The shop can still open. */ }
  }, [homeData.status, homeData.data]);
  const recommendationData = useRemoteData(JSON.stringify([conditions, batchIndex, pageSize, settingsPending]), helpOpen && !settingsPending, (signal) =>
    fetchDishRecommendations(conditions, batchIndex * pageSize, {
      signal, hasAccount: Boolean(access?.account), pageSize,
    }));
  const result = recommendationData.status === 'ready' ? recommendationData.data?.items ?? [] : [];
  const totalRecommendations = recommendationData.status === 'ready' ? recommendationData.data?.total ?? 0 : 0;
  const batchCount = Math.ceil(totalRecommendations / pageSize);
  const hasMore = batchIndex + 1 < batchCount;
  const showTotal = tasteTags.length > 1;
  const showBatch = !showTotal || batchCount > 1;
  function nextBatch() {
    if (hasMore) setRecommendation((previous) => ({ ...previous, batchIndex: previous.batchIndex + 1 }));
  }
  // 美团式加购，加的是当前分组里的份数。
  function addButton(shop: PreviewShop, dish: PreviewDish) {
    if (dish.snapshotNote) return <small className="snapshot-note">{dish.snapshotNote}</small>;
    const quantity = quantityOf(dish);
    return <QuantityStepper name={dish.name} quantity={quantity} disabled={!guest && (candidateBusy || !currentGroup)}
      onChange={(next, button) => {
        const fly = next > quantity ? candidateFlight(button) : undefined;
        if (!quantity) { add(shop, dish, fly); return; }
        changeQuantity(dish, next);
        fly?.();
      }} />;
  }
  const cartLabel = `候选购物车，${currentGroup?.name ?? '分组'}，${selected.length}道菜`;

  return <div className="discovery-app" {...panelGestures}>
    <div className="discovery-home" ref={homeSurface} hidden={activeTab !== 'home' || Boolean(detail)}>
    <div className="discovery-top">
    <header className="discovery-header">
      <a href="/preview" className="discovery-brand">
        <img src="/chopick.svg" alt="筷选 Chopick" width="182" height="40" />
      </a>
      <div className="discovery-location"><MapPin size={16} /><span>南大鼓楼校区</span></div>
      <div className="discovery-search"><Search size={21} /><input aria-label="搜索商家或菜品" placeholder="搜索商家、菜品" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={17} /></button>}</div>
      {!detail && <button ref={cartButton} className="header-selection" aria-label={cartLabel} aria-expanded={cartOpen} aria-controls="candidate-panel" onClick={toggleCart}><ShoppingBag size={19} /><span>我的候选</span>{currentGroup && <em>{currentGroup.name}</em>}{selected.length > 0 && <b>{selected.length}</b>}</button>}
    </header>
    <div className="discovery-filters">
      <section className="discovery-browse" aria-label="商家分类筛选">
        <div className="food-categories" role="group" aria-label="商家分类">{categories.map((label) => <button key={label} aria-pressed={category === label} className={`food-category ${category === label ? 'is-active' : ''}`} onClick={() => setCategory(label)}>{label}</button>)}</div>
      </section>

        <div className="shops-heading"><div><h2>{query ? '搜索结果' : category === '全部美食' ? '附近商家' : category}{(homeData.status === 'ready' || visible.length > 0) && <small>{visible.length} 家</small>}</h2></div>
          {homeData.status === 'error' && visible.length > 0 ? (
            <button type="button" className="home-refresh-retry" aria-label="刷新失败，重试" onClick={homeData.retry}>
              <span>刷新失败，</span>重试
            </button>
          ) : showBlindBox && visible.length > 0 && (
            <BlindBoxRunner onOpen={() => setBlindBoxOpen(true)} />
          )}
          <div className="shop-sort" ref={sortControl} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSortOpen(false); }} onKeyDown={(event) => { if (event.key === 'Escape') { setSortOpen(false); sortButton.current?.focus(); } }}>
            <button type="button" className="shop-sort-trigger" ref={sortButton} aria-label={`商家排序：${sort}`} aria-expanded={sortOpen} aria-controls="shop-sort-options" onClick={() => setSortOpen((open) => !open)}><span>{sort}</span><ChevronDown size={18} aria-hidden="true" /></button>
            {sortOpen && <div id="shop-sort-options" className="shop-sort-options" role="group" aria-label="商家排序选项">{['综合推荐', '评分优先', '距离最近'].map((option) => <button type="button" key={option} aria-pressed={sort === option} onClick={() => { setSort(option); setSortOpen(false); sortButton.current?.focus(); }}><span>{option}</span>{sort === option && <Check size={16} aria-hidden="true" />}</button>)}</div>}
          </div>
        </div>
    </div>
    {activeTab === 'home' && !detail && !helpVisible && !cartVisible && !sortOpen && !blindBoxOpen && !groupAction && !replacement && (
      <PullRefresh key={browseKey} surface={homeSurface} loading={homeData.status === 'loading'} onRefresh={refreshHome} />
    )}
    </div>

    <main className="discovery-main" aria-label="美食首页">
      <section className="shops-section" ref={merchantList} tabIndex={0} aria-label="商家列表">
        <div className="shop-grid">{visible.map((shop, index) => <article className="merchant-card" key={shop.id} onClick={(event) => { if (dishDrag.suppressClick.current) return; if (!(event.target as HTMLElement).closest('button')) openDetail(shop); }}>
          <div className="merchant-top">
            <button className="merchant-identity" aria-label={`进入${shop.name}`} onClick={() => openDetail(shop)}>
              {shop.image && <MenuImage className="food-photo" src={shop.image} alt={shop.name} priority={index === 0} />}
              <div>
                <div className="merchant-heading">
                  <h3><span>{shop.name}</span><ChevronRight size={16} /></h3>
                </div>
                <div className="merchant-meta-row">
                  <div className="merchant-metrics"><b><Star size={13} fill="currentColor" />{shop.rating?.toFixed(1) ?? '暂无评分'}</b><span>月售 {(shop.sales?.toLocaleString() ?? '未知')}</span><span>{distanceLabel(shop.distance)}</span><span>{shop.eta === null ? '暂无配送时间' : `${shop.eta}分钟`}</span></div>
                  <div className="merchant-tags">
                    <ReasonTag reason={shop.reason} placeholder={homeData.status !== 'ready'} />
                    {shop.tags.map(tag => <span key={tag}>{tag}</span>)}
                  </div>
                </div>
              </div>
            </button>
          </div>
          <div className="merchant-dishes">{previewDishes(shop, query, category !== '全部美食').map((dish) => <div className={`mini-dish${dishDrag.drag?.dish.id === dish.id ? ' is-drag-source' : ''}`} key={dish.id} {...dishDrag.bindDish(shop, dish)}><button className="mini-dish-open" aria-label={`查看${dish.name}`} onClick={() => { if (!dishDrag.suppressClick.current) openDetail(shop, dish.id); }}><div className="mini-dish-image"><MenuImage wide priority={index === 0} className="food-photo" src={dish.image} alt={dish.name} />{dish.tag && <span>{dish.tag}</span>}{groupNote(dish)}</div><h4>{dish.name}</h4><small className="mini-dish-sales">月售{dishSales(dish)}</small></button><div className="mini-dish-actions"><Price value={dish.price} />{addButton(shop, dish)}</div></div>)}</div>
        </article>)}</div>
        {homeData.status === 'loading' && !visible.length && <div className="discovery-empty" role="status">正在加载商家…</div>}
        {homeData.status === 'error' && !visible.length && <div className="discovery-empty"><h3>商家列表加载失败</h3><p role="alert">{homeData.error}</p><button className="discovery-primary" onClick={homeData.retry}>重新加载</button></div>}
        {homeData.status === 'ready' && !visible.length && <div className="discovery-empty"><Search size={32} /><h3>暂无相关商家</h3><button className="discovery-primary" onClick={() => { setQuery(''); setCategory('全部美食'); }}>查看全部商家</button></div>}
      </section>
    </main>
    </div>

    {activeTab !== 'home' && <main className="preview-secondary" aria-label="当前主页面" ref={secondarySurface} hidden={Boolean(detail)}>
        {guest ? <>
          <PullRefresh key={activeTab} surface={secondarySurface} loading={Boolean(access?.checking)} onRefresh={() => access?.checkAccount()} />
          <AccountPrompt tab={activeTab} open={mode => access?.openAccount(mode, activeTab)} />
        </>
          : activeTab === 'records' ? <RecordsPage refreshSurface={detail ? undefined : secondarySurface} onChooseShop={openRecordedShop} hasAccount={Boolean(access?.account)} accountId={access?.account?.id} />
          : activeTab === 'settings' ? <SettingsPage refreshSurface={secondarySurface} accountId={access?.account?.id} onOpenRecords={() => selectTab('records')} accountMenu={access?.accountMenu} />
          : activeTab === 'candidates' && connectedCandidates ? <CandidatesPage refreshSurface={secondarySurface} accountId={access?.account?.id} onHome={() => selectTab('home')} groupId={groupId} onGroupChange={chooseGroup} /> : <PlaceholderTab tab={activeTab} />}
        {activeTab === 'candidates' && !connectedCandidates && <section className="candidate-handoff"><h2>已保留 {selected.length} 道预览候选</h2><p>B 的候选页面尚未接入当前分支。返回首页后，已选菜品仍保留在候选浮窗中。</p><button className="discovery-primary" onClick={() => selectTab('home')}>返回首页</button></section>}
    </main>}

    {detail && <div className="shop-detail-page" ref={detailPage} role="region" tabIndex={-1} aria-label={`${detail.name}商家页面`}>
      <div className="detail-inner">
        <div className="detail-toolbar"><button className="detail-back" onClick={() => { setCartOpen(false); setDetail(null); }}><ChevronLeft size={19} />{activeTab === 'records' ? '返回记录' : '返回首页'}</button>
          <button ref={cartButton} className="menu-cart" aria-label={cartLabel} aria-expanded={cartOpen} aria-controls="candidate-panel" onClick={toggleCart}><ShoppingBag size={17} />{selected.length > 0 && <b>{selected.length}</b>}<span>{currentGroup?.name ?? '候选'}</span></button>
        </div>
        <header className="detail-shop-header">{detail.image && <MenuImage className="food-photo" src={detail.image} alt={detail.name} />}<div><h1>{detail.name}</h1><div className="detail-metrics"><b><Star size={15} fill="currentColor" />{(detail.rating?.toFixed(1) ?? '暂无评分')}</b><span>月售 {(detail.sales?.toLocaleString() ?? '未知')}</span><span>{distanceLabel(detail.distance)}</span><span><Clock3 size={14} />{detail.eta === null ? '暂无配送时间' : `${detail.eta}分钟`}</span></div><div className="merchant-tags">{detail.branchUnverified && <span>分店待核实</span>}{detail.tags.map((tag) => <span key={tag}>{tag}</span>)}</div></div></header>
        <ShopMenu dishes={detail.dishes} searchTerm={query.trim()}
          searchMatchIds={activeTab === 'home' && query.trim() ? detail.nameMatchedDishIds : undefined}
          relatedDishLabels={activeTab === 'home' && query.trim() ? detail.relatedDishLabels : undefined}
          initialDish={initialDish.current} renderAction={dish => addButton(detail, dish)} renderNote={groupNote}
          dragProps={dish => dishDrag.bindDish(detail, dish)} draggingDishId={dishDrag.drag?.dish.id} />
      </div>
    </div>}

    {activeTab === 'home' && !detail && <HelpLauncher button={helperButton} open={helpOpen}
      hint={hint} setHint={setHint} onOpen={openHelp} />}

    {cartVisible && <aside id="candidate-panel" aria-hidden={!cartOpen} ref={cartPanel} className="candidate-panel" aria-label="候选购物车">
      <header><h2>我的候选</h2><div className="candidate-panel-actions">
        <UndoButton className="discovery-icon" removal={lastRemoval(removals, currentGroup?.id, dishId => selected.some(item => item.dish.id === dishId))} disabled={candidateBusy} onUndo={undoRemoval} />
        <button className="discovery-icon" aria-label="收起候选购物车" onClick={() => { setCartOpen(false); cartButton.current?.focus(); }}><X size={20} /></button>
      </div></header>
      <GroupTabs groups={groups} current={currentGroup?.id} counts={groupCounts} onSelect={chooseGroup} onCreate={createGroup} onDelete={group => setGroupAction({ action: 'delete', group })} canCreate={groups.length < groupLimit} disabled={candidateBusy} />
      <div ref={cartList} className="candidate-scroll">{!selected.length ? <div className="candidate-empty"><ShoppingBag size={34} /><h3>本组暂无菜品</h3><p>点击菜品旁的“+”即可添加</p></div> : selected.map(({ shop, dish }) => <SwipeToDelete key={`${currentGroup?.id}:${dish.id}`} label={`移除${dish.name}`} disabled={candidateBusy} onDelete={() => remove(dish.id)}><article className="candidate-item">
        <MenuImage className="food-photo" src={dish.image} alt={dish.name} />
        <div><h3>{dish.name}</h3><p>{shop.name}</p><div className="candidate-price"><Price value={dish.price} /><small>{shop.eta === null ? '暂无配送时间' : `${shop.eta}分钟`}</small>{addButton(shop, dish)}</div></div>
      </article></SwipeToDelete>)}</div>
      <footer><div className="candidate-summary"><p>已选 <b>{selected.length}</b> 道菜 · <b>{new Set(selected.map((item) => item.shop.id)).size}</b> 家店铺</p><button className="clear-candidates" disabled={candidateBusy || !selected.length} onClick={() => currentGroup && setGroupAction({ action: 'clear', group: currentGroup })}>清空本组</button></div><button className="discovery-primary" disabled={candidateBusy || !selected.length} onClick={() => selectTab('candidates')}>前往候选页</button></footer>
    </aside>}

    <aside id="recommend-drawer" ref={drawer} className={`recommend-drawer${helpOpen ? ' is-open' : helpVisible ? ' is-closing' : ''}`} role="dialog" aria-modal="false" aria-hidden={!helpOpen} aria-labelledby="recommend-heading" tabIndex={-1}>
      <div className="recommend-shell"><header className="recommend-header"><div><span className="recommend-symbol"><Sparkles size={21} /></span><h2 id="recommend-heading">帮我选</h2></div>
        <button type="button" className="recommend-bag" aria-controls="candidate-panel" onClick={toggleCart} aria-label={`查看候选：${currentGroup?.name ?? '当前分组'}`}>
          <ShoppingBag size={17} /><span>{currentGroup?.name ?? '候选'}</span>
        </button>
      </header>
        <section className="recommend-conditions" aria-label="本次条件">
          <LimitFilter kind="budget" value={budget} onChange={budget => updateConditions({ budget })} onError={message => notify('error', message)} />
          <LimitFilter kind="eta" value={eta} onChange={eta => updateConditions({ eta })} onError={message => notify('error', message)} />
          <TasteFilter key={String(helpOpen)}
            value={visibleTags} onPreview={setPreviewTags}
            extra={settingsPending ? [] : recommendation.extra} loading={settingsPending}
            onRetry={homeSettingsStatus === 'error' ? () => setSettingsRetry(attempt => attempt + 1) : undefined}
            onChange={tasteTags => updateConditions({ tasteTags })} onError={message => notify('error', message)} />
          <button className="discovery-primary recommend-submit" disabled={!hasMore} onClick={nextBatch}><Sparkles size={17} />换一批</button>
        </section>
        <section className="recommend-results" aria-label="推荐结果" aria-live="polite">
          <div className="results-heading">
            <h3>{settingsPending || recommendationData.status === 'loading' ? '正在推荐…' : recommendationData.status === 'error' ? '推荐加载失败' : result.length ? '推荐菜品' : '暂无符合条件的菜品'}</h3>
            {totalRecommendations > 0 && (
              <span>
                {showTotal && `共 ${totalRecommendations} 道`}
                {showTotal && showBatch && ' · '}
                {showBatch && <span>第 {batchIndex + 1} / {batchCount} 批</span>}
              </span>
            )}
          </div>
          {!settingsPending && customTastes.length > 0 && (
            <div className="taste-applied-list" role="group" aria-label="已选自定义偏好">
              {customTastes.map(tag => (
                <button type="button" key={tag} className="taste-applied" aria-label={`清除偏好筛选：${tag}`}
                  onClick={() => updateConditions({ tasteTags: tasteTags.filter(item => item !== tag) })}>
                  <span>{tag}</span><X size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <div className="recommend-scroll">
            {recommendationData.status === 'error' && <div className="recommend-no-result"><p role="alert">{recommendationData.error}</p><button className="discovery-primary" onClick={recommendationData.retry}>重新加载</button></div>}
            {recommendationData.status === 'ready' && !result.length && <div className="recommend-no-result"><Soup size={30} /><p>{tasteTags.length > 1 ? '试试减少偏好，或放宽其他条件' : '请尝试调整筛选条件'}</p></div>}
            {result.map(({ shop, dish, novelty, reason, matchedTasteTags }) => (
              <article className={`recommend-item${dishDrag.drag?.dish.id === dish.id ? ' is-drag-source' : ''}`} key={dish.id} {...dishDrag.bindDish(shop, dish)}>
                <MenuImage className="food-photo" src={dish.image} alt={dish.name} />
                <div className="recommend-item-copy">
                  <h4>{dish.name}</h4>
                  <p className="recommend-shop">
                    {matchedTasteTags && tasteTags.length > 1 && (
                      <span className="recommend-match reason-tag" title={matchedTasteTags.join('、')}>
                        {matchedTasteTags.length === tasteTags.length ? '全部匹配' : matchedTasteTags.join('、')}
                      </span>
                    )}
                    {novelty && (
                      <span className="novelty-tag">{novelty === 'FAMILIAR_SHOP_NEW_DISH' ? '熟店尝新' : '高分尝新'}</span>
                    )}
                    {!novelty && !tasteTags.length && <ReasonTag reason={reason} />}
                    {shop.name}
                  </p>
                  {groupNote(dish)}
                  <small><Star size={12} fill="currentColor" /> {shop.rating ?? '暂无评分'} · {shop.eta === null ? '暂无配送时间' : `${shop.eta}分钟`}</small>
                  <Price value={dish.price} />
                </div>
                {addButton(shop, dish)}
              </article>
            ))}
            {result.length > 0 && !hasMore && <p className="recommend-exhausted" role="status">已展示全部推荐菜品</p>}
          </div>
        </section>
        <footer className="recommend-footer"><button onClick={() => setHelpOpen(false)}><ChevronLeft size={18} />收起</button></footer>
      </div>
    </aside>
    <div className="nav-fade" aria-hidden="true" />
    <MainNavigation active={activeTab} onSelect={selectTab} className="discovery-nav" />
    {groupAction && <GroupActionDialog action={groupAction.action} name={groupAction.group.name} busy={candidateBusy}
      onCancel={() => setGroupAction(null)} onConfirm={() => void confirmGroupAction()} />}
    {replacement && <CandidateDialog title={`${currentGroup?.name ?? '当前分组'}已满`} onClose={() => { if (!candidateBusy) setReplacement(null); }}><p>请选择一道菜品，替换为「{replacement.dish.name}」</p><fieldset disabled={candidateBusy} className="b-offers"><legend className="sr-only">选择要移除的菜品</legend>{candidateRows.filter(row => row.groupId === currentGroup?.id).map(row => <label key={row.dishId}><input type="radio" name="replace-from" checked={replaceFrom === row.dishId} onChange={() => setReplaceFrom(row.dishId)} />{row.dish.name} · {row.dish.shop.name}</label>)}</fieldset><button className="b-primary" disabled={candidateBusy || !replaceFrom} onClick={() => void mutateCandidates(async () => { await replaceCandidate(replaceFrom, replacement.dish.id, currentGroup?.id); setReplacement(null); })}>确认替换</button><button className="b-secondary" disabled={candidateBusy} onClick={() => setReplacement(null)}>取消</button></CandidateDialog>}
    {blindBoxOpen && (
      <BlindBoxDialog
        shops={allShops}
        onClose={() => setBlindBoxOpen(false)}
        onInspect={(shop, dishId) => openDetail(shop, dishId)}
      />
    )}
    <GroupDropOverlay
      drag={dishDrag.drag}
      hovered={dishDrag.hovered}
      panelRef={dishDrag.panelRef}
      groups={groups}
      currentGroupId={currentGroup?.id}
      counts={groupCounts}
      dishGroupIds={draggedDishGroups}
      canCreate={groups.length < groupLimit}
    />
    <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismiss} className="discovery-toast" />
  </div>;
}
