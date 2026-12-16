import { Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, MapPin, Plus, Search, ShoppingBag, ShoppingCart, Soup, Sparkles, Star, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
import { distanceLabel, money } from './format';
import { fetchDiscovery, fetchDishRecommendations, type DisplayDish as PreviewDish, type DisplayShop as PreviewShop, type LiveConditions as PreviewConditions } from '../api/discovery';
import { MainNavigation, type TabId } from '../components/MainNavigation';
import { PlaceholderTab } from '../components/PlaceholderTab';
import { useRemoteData } from './useRemoteData';
import './discovery.css';
import { ApiError, ensureSession } from '../api/http';
import { addCandidate, fetchCandidates, removeCandidate, replaceCandidate, type Candidate } from '../api/candidates';
import { clearCandidates, fetchMySettings } from '../api/profile';
import { requestMessage } from '../requestMessage';
import { CandidateDialog, CandidatesPage } from '../pages/CandidatesPage';
import { RecordsPage } from '../features/records/RecordsPage';
import { SettingsPage } from '../pages/SettingsPage';
import { Toast, useToast } from '../components/Toast';

type Selection = { shop: PreviewShop; dish: PreviewDish };
const categories = ['全部美食', '奶茶咖啡', '家常炒菜', '米饭快餐', '粉面饺子', '轻食沙拉', '汉堡披萨', '甜品饮品', '麻辣烫冒菜', '烧烤炸串', '日韩料理'];

function FoodImage({ src, name, className = '', priority = false }: { src: string; name: string; className?: string; priority?: boolean }) {
  return <img className={`food-photo ${className}`} src={src} alt={name} loading={priority ? 'eager' : 'lazy'} onError={(event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = '/food/fallback.svg';
  }} />;
}

function Price({ value }: { value: number | null }) {
  return <span className={value === null ? 'price-unknown' : undefined}>{value === null ? '金额未知' : <>¥<b>{money(value)}</b></>}</span>;
}

function previewDishes(shop: PreviewShop, query: string) {
  if (shop.dishes.length <= 3) return shop.dishes;
  const term = query.trim();
  return [...shop.dishes].sort((a, b) =>
    Number(b.name.includes(term)) - Number(a.name.includes(term)) || (b.sales ?? 0) - (a.sales ?? 0)
  ).slice(0, 3);
}

function ShopMenu({ dishes, initialDish, renderAction }: {
  dishes: PreviewDish[];
  initialDish?: string;
  renderAction: (dish: PreviewDish) => React.ReactNode;
}) {
  const groups = useMemo(() => {
    const byCategory = new Map<string, PreviewDish[]>();
    for (const dish of [...dishes].sort((a, b) => (b.sales ?? 0) - (a.sales ?? 0))) {
      const category = dish.category || '其他';
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category)!.push(dish);
    }
    return Array.from(byCategory);
  }, [dishes]);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const target = useRef<number | null>(null);
  const grouped = groups.length > 1;

  function jump(index: number) {
    const menu = list.current;
    if (!menu) return;
    const section = menu.children[index] as HTMLElement;
    menu.scrollTop = section.offsetTop;
    target.current = menu.scrollTop;
    setActive(index);
  }

  function syncCategory() {
    const menu = list.current;
    if (!menu || menu.scrollTop === target.current) return;
    target.current = null;
    const bottom = menu.scrollHeight - menu.clientHeight - menu.scrollTop <= 1;
    let index = groups.length - 1;
    while (!bottom && index > 0 && (menu.children[index] as HTMLElement).offsetTop > menu.scrollTop + 1) index--;
    setActive(index);
  }

  useLayoutEffect(() => {
    if (!initialDish) return;
    const index = groups.findIndex(([, items]) => items.some(dish => dish.id === initialDish));
    if (index < 0) return;
    jump(index);
    const menu = list.current!;
    const row = menu.querySelector<HTMLElement>('[data-selected-dish]');
    if (row && row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = row.offsetTop - 36;
      target.current = menu.scrollTop;
    }
  }, [groups, initialDish]);

  useEffect(() => {
    const rail = nav.current;
    const button = rail?.children[active] as HTMLElement | undefined;
    if (!rail || !button) return;
    if (button.offsetTop < rail.scrollTop) rail.scrollTop = button.offsetTop;
    else if (button.offsetTop + button.offsetHeight > rail.scrollTop + rail.clientHeight)
      rail.scrollTop = button.offsetTop + button.offsetHeight - rail.clientHeight;
  }, [active]);

  return <div className="shop-menu">
    {grouped && <nav className="menu-rail" aria-label="店内分类" ref={nav}>
      {groups.map(([name], index) => <button key={name} aria-current={active === index ? 'true' : undefined}
        onClick={() => jump(index)}>{name}</button>)}
    </nav>}
    <div className="menu-scroll" ref={list} onScroll={syncCategory} tabIndex={0} role="region" aria-label="店内菜单">
      {groups.map(([name, items]) => <section key={name}>
        <h2>{grouped ? name : '菜单'}<small>{items.length} 道</small></h2>
        {items.map(dish => <article key={dish.id} className="detail-dish" data-selected-dish={initialDish === dish.id || undefined}>
          <FoodImage src={dish.image} name={dish.name} />
          <div className="detail-dish-copy">
            <h3>{dish.name}</h3>
            <p>{dish.taste} · 月售 {dish.sales ?? '未知'}</p>
            <Price value={dish.price} />
          </div>
          {renderAction(dish)}
        </article>)}
      </section>)}
      {!groups.length && <p>暂无菜品</p>}
    </div>
  </div>;
}

export function DiscoveryPreview({ connectedCandidates = false }: { connectedCandidates?: boolean }) {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [category, setCategory] = useState('全部美食');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('综合推荐');
  const [sortOpen, setSortOpen] = useState(false);
  const initialDish = useRef<string>();
  const [detail, setDetail] = useState<PreviewShop | null>(null);
  const [selected, setSelected] = useState<Selection[]>([]);
  const [candidateRows, setCandidateRows] = useState<Candidate[]>([]);
  const [replacement, setReplacement] = useState<Selection | null>(null);
  const [replaceFrom, setReplaceFrom] = useState('');
  const [candidateBusy, setCandidateBusy] = useState(false);
  const candidateLock = useRef(false);
  const { toast, notify, dismiss } = useToast();
  const setToast = (text: string) => notify('success', text);
  async function syncCandidates() {
    const page = await fetchCandidates();
    setCandidateRows(page.items);
    setSelected(page.items.map(({ dish }) => {
      const offer = dish.offers.find(o => o.id === dish.lowestComparableOfferId);
      return { shop: { id: dish.shop.id, name: dish.shop.name, eta: offer?.etaMinutes ?? null } as PreviewShop,
        dish: { id: dish.id, name: dish.name, image: dish.imageUrl ?? '/food/fallback.svg', price: offer?.price?.totalCents == null ? null : offer.price.totalCents / 100 } as PreviewDish };
    }));
  }
  useEffect(() => {
    if (connectedCandidates && (activeTab === 'home' || activeTab === 'records')) void ensureSession().then(syncCandidates).catch(e => notify('error', requestMessage(e)));
  }, [connectedCandidates, activeTab]);
  async function mutateCandidates(work: () => Promise<unknown>) {
    if (candidateLock.current) return;
    candidateLock.current = true; setCandidateBusy(true);
    try { await ensureSession(); await work(); await syncCandidates(); }
    catch (e) { notify('error', requestMessage(e)); }
    finally { candidateLock.current = false; setCandidateBusy(false); }
  }
  const [cartOpen, setCartOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [autoPopupSeconds, setAutoPopupSeconds] = useState<number | null>(null);
  const [autoPopupDue, setAutoPopupDue] = useState(false);
  const autoPopupUsed = useRef(false);
  const autoOpening = useRef(false);
  const [recommendation, setRecommendation] = useState({
    conditions: { budget: 0, eta: 0, taste: '不限' } satisfies PreviewConditions,
    batchIndex: 0,
  });
  const drawer = useRef<HTMLElement>(null);
  const helperButton = useRef<HTMLButtonElement>(null);
  const cartButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!detail) initialDish.current = undefined; }, [detail]);
  const detailPage = useRef<HTMLDivElement>(null);
  const homeSurface = useRef<HTMLDivElement>(null);
  const secondarySurface = useRef<HTMLElement>(null);
  const merchantList = useRef<HTMLElement>(null);
  const homeScroll = useRef(0);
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
  useEffect(() => {
    drawer.current?.toggleAttribute('inert', !helpOpen);
    if (helpOpen) {
      // An automatic popup must not take focus from someone who is searching or browsing.
      if (!autoOpening.current) drawer.current?.focus({ preventScroll: true });
      autoOpening.current = false;
    } else if (drawer.current?.contains(document.activeElement)) helperButton.current?.focus({ preventScroll: true });
  }, [helpOpen]);
  useEffect(() => {
    homeSurface.current?.toggleAttribute('inert', Boolean(detail));
    secondarySurface.current?.toggleAttribute('inert', Boolean(detail));
    if (!detail) return;
    setHelpOpen(false);
    setSortOpen(false);
    const previous = document.activeElement as HTMLElement | null;
    detailPage.current?.focus();
    return () => {
      homeSurface.current?.removeAttribute('inert');
      secondarySurface.current?.removeAttribute('inert');
      previous?.focus({ preventScroll: true });
    };
  }, [detail]);
  useEffect(() => {
    // Keep the user's browsing position and selections across the shared tabs.
    if (activeTab === 'home' && merchantList.current) merchantList.current.scrollTop = homeScroll.current;
  }, [activeTab]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (helpOpen) setHelpOpen(false);
      else if (cartOpen) { setCartOpen(false); cartButton.current?.focus(); }
      else if (detail) setDetail(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cartOpen, detail, helpOpen]);
  useEffect(() => {
    // Re-read on every return home so a change made on the settings tab applies at once.
    if (!connectedCandidates || activeTab !== 'home') return;
    let ignore = false;
    void ensureSession().then(fetchMySettings)
      .then((data) => { if (!ignore) setAutoPopupSeconds(data.settings.autoPopupAfterSeconds); })
      .catch(() => { /* Without settings the drawer simply stays manual. */ });
    return () => { ignore = true; };
  }, [connectedCandidates, activeTab]);
  useEffect(() => {
    // The countdown restarts whenever the user leaves the home tab.
    if (activeTab !== 'home' || autoPopupSeconds === null || autoPopupUsed.current) return;
    const timer = window.setTimeout(() => setAutoPopupDue(true), autoPopupSeconds * 1000);
    return () => { window.clearTimeout(timer); setAutoPopupDue(false); };
  }, [activeTab, autoPopupSeconds]);
  useEffect(() => {
    // Wait until shop details, the candidate panel and the replacement dialog are closed.
    if (!autoPopupDue || detail || cartOpen || replacement) return;
    setAutoPopupDue(false);
    if (autoPopupUsed.current) return;
    autoPopupUsed.current = true;
    autoOpening.current = true;
    setSortOpen(false);
    setHelpOpen(true);
  }, [autoPopupDue, detail, cartOpen, replacement]);
  useEffect(() => {
    // Opening the drawer once, by hand or automatically, ends automatic popups for this visit.
    if (helpOpen) autoPopupUsed.current = true;
  }, [helpOpen]);

  const has = (dish: PreviewDish) => selected.some((item) => item.dish.id === dish.id);
  function selectTab(tab: TabId) {
    dismiss();
    if (secondarySurface.current) secondarySurface.current.scrollTop = 0;
    if (activeTab === 'home') homeScroll.current = merchantList.current?.scrollTop ?? 0;
    setCartOpen(false); setHelpOpen(false); setSortOpen(false); setDetail(null); setActiveTab(tab);
  }
  function add(shop: PreviewShop, dish: PreviewDish) {
    if (has(dish)) { setToast('已在候选中'); return; }
    if (connectedCandidates) {
      void mutateCandidates(async () => {
        try { await addCandidate(dish.id); setToast(`已加入候选 · ${dish.name}`); }
        catch (e) {
          if (e instanceof ApiError && e.code === 'CANDIDATE_LIMIT_REACHED') { await syncCandidates(); setReplacement({ shop, dish }); setReplaceFrom(''); }
          else throw e;
        }
      });
      return;
    }
    setSelected((previous) => previous.some((item) => item.dish.id === dish.id) ? previous : [...previous, { shop, dish }]);
    setToast(`已加入候选 · ${dish.name}`);
  }
  function clearAllCandidates() {
    if (connectedCandidates) { void mutateCandidates(clearCandidates); return; }
    setSelected([]);
    setToast('已删除全部候选');
  }
  function remove(dishId: string) {
    if (connectedCandidates) { void mutateCandidates(() => removeCandidate(dishId)); return; }
    setSelected(previous => previous.filter(item => item.dish.id !== dishId));
  }
  function toggleCart() {
    setHelpOpen(false);
    setCartOpen((open) => !open);
  }
  function updateConditions(patch: Partial<PreviewConditions>) {
    setRecommendation((previous) => {
      const conditions = { ...previous.conditions, ...patch };
      if (conditions.budget === previous.conditions.budget && conditions.eta === previous.conditions.eta
        && conditions.taste === previous.conditions.taste) return previous;
      return { conditions, batchIndex: 0 };
    });
  }
  const { conditions, batchIndex } = recommendation;
  const { budget, eta, taste } = conditions;
  const browse = activeTab === 'records' ? { query: '', category: '全部美食', sort } : { query: query.trim(), category, sort };
  const homeData = useRemoteData(JSON.stringify(browse), true, signal => fetchDiscovery(browse, signal));
  const visible = homeData.status === 'ready' ? homeData.data ?? [] : [];
  function openRecordedShop(shopId: string) {
    const shop = visible.find(item => item.id === shopId);
    if (shop) setDetail(shop);
    else notify('error', homeData.status === 'loading' ? '正在加载菜单，请稍后再试' : homeData.error || '这家店暂不可用');
  }
  useEffect(() => {
    const shopId = new URLSearchParams(window.location.search).get('shopId');
    if (!shopId || homeData.status !== 'ready') return;
    const shop = homeData.data?.find(shop => shop.id === shopId);
    if (shop) setDetail(shop);
    else setToast('这家店暂不可用');
    window.history.replaceState(null, '', window.location.pathname);
  }, [homeData.status, homeData.data]);
  const recommendationData = useRemoteData(JSON.stringify([conditions, batchIndex]), helpOpen,
    (signal) => fetchDishRecommendations(conditions, batchIndex * 3, signal));
  const result = recommendationData.status === 'ready' ? recommendationData.data?.items ?? [] : [];
  const totalRecommendations = recommendationData.status === 'ready' ? recommendationData.data?.total ?? 0 : 0;
  const hasMore = recommendationData.status === 'ready' && (batchIndex + 1) * 3 < totalRecommendations;
  const batchCount = Math.ceil(totalRecommendations / 3);
  function nextBatch() {
    if (hasMore) setRecommendation((previous) => ({ ...previous, batchIndex: previous.batchIndex + 1 }));
  }
  function addButton(shop: PreviewShop, dish: PreviewDish, compact = false, cartIcon = false) {
    const added = has(dish);
    return <button type="button" className={`button pick-button ${compact ? 'pick-button--compact' : ''} ${added ? 'is-picked' : ''}`} aria-label={`${added ? '已加入' : '加入候选'}：${dish.name}`} aria-pressed={added} disabled={candidateBusy} onClick={() => add(shop, dish)}>
      {added ? <Check size={16} /> : cartIcon ? <ShoppingCart size={16} /> : <Plus size={16} />}{!compact && (added ? '已加入' : '加入候选')}
    </button>;
  }

  return <div className="discovery-app">
    <div className="preview-ribbon">演示数据 <span>· 虚构商家菜品 · 价格含打包配送</span></div>
    <div className="discovery-home" ref={homeSurface} hidden={activeTab !== 'home'} aria-hidden={detail ? true : undefined}>
    <header className="discovery-header">
      <a href="/preview" className="discovery-brand"><svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
        <path fill="#ffd43b" d="M3 20Q6 8 18 10T38 20Q37 37 21 37T3 20"/>
        <g stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 20H39Q36 36 21 36T3 20ZM14 39H28M22 18L36 3M28 18L42 8"/>
          <path d="M15 25Q19 31 25 25"/>
        </g>
      </svg><div>今天吃什么</div></a>
      <div className="discovery-location"><MapPin size={16} /><span>南大鼓楼校区</span></div>
      <div className="discovery-search"><Search size={21} /><input aria-label="搜索商家或菜品" placeholder="搜索商家、菜品" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={17} /></button>}</div>
      {!detail && <button ref={cartButton} className="header-selection" aria-label={`候选购物车，${selected.length}道菜`} aria-expanded={cartOpen} aria-controls="candidate-panel" onClick={toggleCart}><ShoppingBag size={19} /><span>我的候选</span>{selected.length > 0 && <b>{selected.length}</b>}</button>}
    </header>

    <main className="discovery-main" aria-label="美食首页">
      <section className="discovery-browse" aria-label="商家分类筛选">
        <div className="food-categories" role="group" aria-label="商家分类">{categories.map((label) => <button key={label} aria-pressed={category === label} className={`food-category ${category === label ? 'is-active' : ''}`} onClick={() => setCategory(label)}>{label}</button>)}</div>
      </section>

        <div className="shops-heading"><div><h2>{query ? '搜索结果' : category === '全部美食' ? '附近商家' : category}<small>{visible.length} 家</small></h2></div>
          <div className="shop-sort" ref={sortControl} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSortOpen(false); }} onKeyDown={(event) => { if (event.key === 'Escape') { setSortOpen(false); sortButton.current?.focus(); } }}>
            <button type="button" className="shop-sort-trigger" ref={sortButton} aria-label={`商家排序：${sort}`} aria-expanded={sortOpen} aria-controls="shop-sort-options" onClick={() => setSortOpen((open) => !open)}><span>{sort}</span><ChevronDown size={18} aria-hidden="true" /></button>
            {sortOpen && <div id="shop-sort-options" className="shop-sort-options" role="group" aria-label="商家排序选项">{['综合推荐', '评分优先', '距离最近'].map((option) => <button type="button" key={option} aria-pressed={sort === option} onClick={() => { setSort(option); setSortOpen(false); sortButton.current?.focus(); }}><span>{option}</span>{sort === option && <Check size={16} aria-hidden="true" />}</button>)}</div>}
          </div>
        </div>
      <section className="shops-section" ref={merchantList} tabIndex={0} aria-label="商家列表">
        <div className="shop-grid">{visible.map((shop) => <article className="merchant-card" key={shop.id} onClick={(event) => { if (!(event.target as HTMLElement).closest('button')) setDetail(shop); }}>
          <div className="merchant-top">
            <button className="merchant-identity" aria-label={`进入${shop.name}`} onClick={() => setDetail(shop)}>
              <FoodImage src={shop.image} name={shop.name} />
              <div>
                <div className="merchant-heading">
                  <h3>{shop.name}<ChevronRight size={16} /></h3>
                  <div className="merchant-tags">
                    {shop.tags.map(tag => <span key={tag}>{tag}</span>)}
                    <span className="merchant-category">{shop.category}</span>
                  </div>
                </div>
                <div className="merchant-metrics"><b><Star size={13} fill="currentColor" />{shop.rating?.toFixed(1) ?? '暂无评分'}</b><span>月售 {(shop.sales?.toLocaleString() ?? '未知')}</span><span>{distanceLabel(shop.distance)}</span><span>{shop.eta === null ? '时间未知' : `${shop.eta}分钟`}</span></div>
              </div>
            </button>
          </div>
          <div className="merchant-dishes">{previewDishes(shop, query).map((dish) => <div className="mini-dish" key={dish.id}><button className="mini-dish-open" aria-label={`查看${dish.name}`} onClick={() => { initialDish.current = dish.id; setDetail(shop); }}><div className="mini-dish-image"><FoodImage src={dish.image} name={dish.name} />{dish.tag && <span>{dish.tag}</span>}</div><h4>{dish.name}</h4><small className="mini-dish-sales">月售{dish.sales ?? '未知'}</small></button><div className="mini-dish-actions"><Price value={dish.price} />{addButton(shop, dish, true, true)}</div></div>)}</div>
        </article>)}</div>
        {homeData.status === 'loading' && <div className="discovery-empty" role="status">正在加载商家…</div>}
        {homeData.status === 'error' && <div className="discovery-empty"><h3>商家暂时加载失败</h3><p role="alert">{homeData.error}</p><button className="discovery-primary" onClick={homeData.retry}>重试加载</button></div>}
        {homeData.status === 'ready' && !visible.length && <div className="discovery-empty"><Search size={32} /><h3>暂时没找到这个味道</h3><p>试试其他关键词或分类。</p><button className="discovery-primary" onClick={() => { setQuery(''); setCategory('全部美食'); }}>查看全部商家</button></div>}
      </section>
    </main>
    </div>

    {activeTab !== 'home' && <main className="preview-secondary" aria-label="当前主页面" ref={secondarySurface}>
        {activeTab === 'records' ? <RecordsPage onChooseShop={openRecordedShop} />
          : activeTab === 'settings' ? <SettingsPage onOpenRecords={() => selectTab('records')} />
          : activeTab === 'candidates' && connectedCandidates ? <CandidatesPage onHome={() => selectTab('home')} onRecords={() => selectTab('records')} /> : <PlaceholderTab tab={activeTab} />}
        {activeTab === 'candidates' && !connectedCandidates && <section className="candidate-handoff"><h2>已保留 {selected.length} 道预览候选</h2><p>B 的候选页面尚未接入当前分支。返回首页后，已选菜品仍保留在候选浮窗中。</p><button className="discovery-primary" onClick={() => selectTab('home')}>返回首页</button></section>}
    </main>}

    {detail && <div className="shop-detail-page" ref={detailPage} role="region" tabIndex={-1} aria-label={`${detail.name}商家页面`}>
      <div className="detail-inner">
        <div className="detail-toolbar"><button className="detail-back" onClick={() => { setCartOpen(false); setDetail(null); }}><ChevronLeft size={19} />{activeTab === 'records' ? '返回记录' : '返回首页'}</button>
          <button ref={cartButton} className="menu-cart" aria-label={`候选购物车，${selected.length}道菜`} aria-expanded={cartOpen} aria-controls="candidate-panel" onClick={toggleCart}><ShoppingBag size={17} />{selected.length > 0 && <b>{selected.length}</b>}<span>候选</span></button>
        </div>
        <header className="detail-shop-header"><FoodImage src={detail.image} name={detail.name} /><div><h1>{detail.name}</h1><div className="detail-metrics"><b><Star size={15} fill="currentColor" />{(detail.rating?.toFixed(1) ?? '暂无评分')}</b><span>月售 {(detail.sales?.toLocaleString() ?? '未知')}</span><span>{distanceLabel(detail.distance)}</span><span><Clock3 size={14} />{detail.eta === null ? '时间未知' : `${detail.eta}分钟`}</span></div><div className="merchant-tags">{detail.tags.map((tag) => <span key={tag}>{tag}</span>)}</div></div></header>
        <ShopMenu dishes={detail.dishes} initialDish={initialDish.current} renderAction={dish => addButton(detail, dish, true)} />
      </div>
    </div>}

    {activeTab === 'home' && !detail && <button ref={helperButton} className={`help-fab ${helpOpen ? 'help-fab--hidden' : ''}`} aria-label="打开帮我选" aria-haspopup="dialog" aria-expanded={helpOpen} aria-controls="recommend-drawer" onClick={() => { setCartOpen(false); setSortOpen(false); setHelpOpen(true); }}><Sparkles size={19} /><div>帮我选</div></button>}

    {cartOpen && <aside id="candidate-panel" className="candidate-panel" aria-label="候选购物车">
      <header><h2>我的候选 <small>{selected.length}</small></h2><button className="discovery-icon" aria-label="收起候选购物车" onClick={() => { setCartOpen(false); cartButton.current?.focus(); }}><X size={20} /></button></header>
      <div className="candidate-scroll">{!selected.length ? <div className="candidate-empty"><ShoppingBag size={34} /><h3>暂无候选</h3></div> : selected.map(({ shop, dish }) => <article className="candidate-item" key={dish.id}>
        <FoodImage src={dish.image} name={dish.name} />
        <div><h3>{dish.name}</h3><p>{shop.name}</p><div className="candidate-price"><Price value={dish.price} /><small>{shop.eta === null ? '送达时间未知' : `${shop.eta}分钟`}</small></div></div>
        <button className="remove-candidate" aria-label={`移除${dish.name}`} disabled={candidateBusy} onClick={() => remove(dish.id)}><Trash2 size={16} /></button>
      </article>)}</div>
      <footer><div className="candidate-summary"><p>已选 <b>{selected.length}</b> 道菜 · <b>{new Set(selected.map((item) => item.shop.id)).size}</b> 家店</p><button className="clear-candidates" disabled={candidateBusy || !selected.length} onClick={clearAllCandidates}>全部删除</button></div><button className="discovery-primary" disabled={candidateBusy || !selected.length} onClick={() => selectTab('candidates')}>去下单</button></footer>
    </aside>}

    <aside id="recommend-drawer" ref={drawer} className={`recommend-drawer ${helpOpen ? 'is-open' : ''}`} role="dialog" aria-modal="false" aria-hidden={!helpOpen} aria-labelledby="recommend-heading" tabIndex={-1}>
      <div className="recommend-shell"><header className="recommend-header"><div><span className="recommend-symbol"><Sparkles size={21} /></span><h2 id="recommend-heading">帮你选一顿好饭</h2></div></header>
        <div className="recommend-scroll"><section className="recommend-conditions" aria-label="本次条件"><fieldset><legend>预算</legend><div className="condition-options">{[0, 20, 25, 30].map((value) => <button key={value} aria-pressed={budget === value} onClick={() => updateConditions({ budget: value })}>{value ? `${value}元内` : '不限'}</button>)}</div></fieldset><fieldset><legend>送达</legend><div className="condition-options">{[0, 25, 30, 40].map((value) => <button key={value} aria-label={value ? value + "分钟内" : "不限"} aria-pressed={eta === value} onClick={() => updateConditions({ eta: value })}>{value ? `${value}分钟` : '不限'}</button>)}</div></fieldset><fieldset><legend>口味</legend><div className="condition-options">{['不限', '家常', '清淡', '香辣', '酸辣', '甜口'].map((value) => <button key={value} aria-pressed={taste === value} onClick={() => updateConditions({ taste: value })}>{value}</button>)}</div></fieldset><button className="discovery-primary recommend-submit" disabled={!hasMore} onClick={nextBatch}><Sparkles size={17} />换一批</button></section>
          <section className="recommend-results" aria-label="推荐结果" aria-live="polite">
            <div className="results-heading"><h3>{recommendationData.status === 'loading' ? '正在推荐…' : recommendationData.status === 'error' ? '推荐暂时不可用' : result.length ? '推荐菜品' : '这次暂时没有合适的'}</h3><span>{totalRecommendations ? `第 ${batchIndex + 1} / ${batchCount} 批` : '0 个推荐'}</span></div>
            {recommendationData.status === 'error' && <div className="recommend-no-result"><p role="alert">{recommendationData.error}</p><button className="discovery-primary" onClick={recommendationData.retry}>重试推荐</button></div>}
            {recommendationData.status === 'ready' && !result.length && <div className="recommend-no-result"><Soup size={30} /><p>暂无匹配菜品</p></div>}
            {result.map(({ shop, dish }) => <article className="recommend-item" key={dish.id}><FoodImage src={dish.image} name={dish.name} /><div><h4>{dish.name}</h4><p>{shop.name}</p><small><Star size={12} fill="currentColor" /> {shop.rating ?? '暂无评分'} · {shop.eta === null ? '送达时间未知' : `${shop.eta}分钟`}</small><Price value={dish.price} /></div>{addButton(shop, dish, true)}</article>)}
            {result.length > 0 && !hasMore && <p className="recommend-exhausted" role="status">已看完符合条件的菜品</p>}
          </section>
        </div><footer className="recommend-footer"><button onClick={() => setHelpOpen(false)}><ChevronLeft size={18} />收起</button></footer>
      </div>
    </aside>
    <MainNavigation active={activeTab} onSelect={selectTab} className="discovery-nav" />
    {replacement && <CandidateDialog title="候选已满" onClose={() => { if (!candidateBusy) setReplacement(null); }}><p>选择一个移出，加入「{replacement.dish.name}」</p><fieldset disabled={candidateBusy} className="b-offers"><legend>替换哪个候选？</legend>{candidateRows.map(row => <label key={row.dishId}><input type="radio" name="replace-from" checked={replaceFrom === row.dishId} onChange={() => setReplaceFrom(row.dishId)} />{row.dish.name} · {row.dish.shop.name}</label>)}</fieldset><button className="b-primary" disabled={candidateBusy || !replaceFrom} onClick={() => void mutateCandidates(async () => { await replaceCandidate(replaceFrom, replacement.dish.id); setReplacement(null); setToast('已替换候选'); })}>替换所选候选</button><button className="b-secondary" disabled={candidateBusy} onClick={() => setReplacement(null)}>暂不添加</button></CandidateDialog>}
    <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismiss} className="discovery-toast" />
  </div>;
}
