import { navigateToStorefront, selectionUrl } from './storefronts';
import { forgetCandidateReturn, readCandidateReturn, rememberCandidateReturn } from './candidateReturn';
import { isCurrentPick, readPick, savePick, type PickedOffer } from '../candidatePick';
import { ApiError } from '../api/http';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Dices, GripHorizontal, Soup, Trash2, X } from 'lucide-react';
import {
  CANDIDATE_GROUP_NAME_MAX, cancelSelection, clearCandidateGroup, confirmSelection, createCandidateGroup, createQuantityQueue,
  deleteCandidateGroup, fetchCandidateGroups, fetchCandidates, newRequestId, platformLabels, removeCandidate, renameCandidateGroup, reorderCandidateGroups, setCandidateQuantity,
  type Candidate, type CandidateDish, type CandidateGroup, type CandidatePage, type PlatformCode,
} from '../api/candidates';
import { fetchMySettings, type SettingsDTO } from '../api/profile';
import { Toast, useToast } from '../components/Toast';
import { useTransientError } from '../components/useTransientError';
import { PullRefresh } from '../components/PullRefresh';
import { useRemoteData } from '../useRemoteData';
import { requestMessage } from '../requestMessage';
import './candidates.css';
import { MenuImage } from '../components/MenuImage';
import { PageHeader } from '../components/PageHeader';
import { SwipeToDelete } from '../components/SwipeToDelete';
import { candidateFlight } from '../components/candidateFlight';
import { QuantityStepper } from '../components/QuantityStepper';
import { GroupTabs } from '../components/GroupTabs';
import { UndoButton } from '../components/UndoButton';
import { forgetGroupRemovals, lastRemoval, restoreRemoval, settleRemovals, useDishRemoval, useRemovals, type Removal } from '../candidateUndo';
import { SegmentedControl } from '../components/controls';
import { dishUnitPrice, fastestShopIds, platformSavings, randomOptions, rankShopCards, yuan, type OfferSort, type PlatformFilter, type ShopOffer } from './groupPlan';

function Photo({ dish }: { dish: CandidateDish }) {
  return <MenuImage src={dish.imageUrl ?? '/food/fallback.svg'} alt={dish.name} />;
}
export function CandidateDialog({ title, children, onClose, initialFocus, dialogRef }: {
  title: string; children: ReactNode; onClose: () => void; initialFocus?: RefObject<HTMLInputElement>;
  dialogRef?: RefObject<HTMLDivElement>;
}) {
  const localDialog = useRef<HTMLDivElement>(null);
  const dialog = dialogRef ?? localDialog;
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (initialFocus?.current ?? dialog.current)?.focus({ preventScroll: true });
    initialFocus?.current?.select();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; previous?.focus({ preventScroll: true }); };
  }, [initialFocus, dialog]);
  return <div className="b-overlay app-dialog-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div className="b-dialog app-dialog" ref={dialog} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    if (e.key === 'Tab') {
      const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)') ?? []);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { e.preventDefault(); first?.focus(); }
    }
  }}><header className="app-dialog-heading"><h2>{title}</h2><button className="app-dialog-close" aria-label="关闭" onClick={onClose}><X size={20} /></button></header>{children}</div></div>;
}

export function GroupActionDialog({ action, name, busy, error, onCancel, onConfirm }: {
  action: 'clear' | 'delete'; name: string; busy: boolean; error?: string; onCancel: () => void; onConfirm: () => void;
}) {
  const label = action === 'clear' ? '清空' : '删除';
  return <CandidateDialog title={`${label}「${name}」？`} onClose={() => { if (!busy) onCancel(); }}>
    <p>{action === 'clear' ? '移除本组全部菜品；分组将保留。' : '将删除本分组及组内全部候选菜品。'}</p>
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className="app-dialog-actions"><button className="button button-ghost" disabled={busy} onClick={onCancel}>取消</button>
      <button className="b-danger button button-danger" disabled={busy} onClick={onConfirm}>确认{label}</button></div>
  </CandidateDialog>;
}

const itemKey = (item: { groupId: string; dishId: string }) => `${item.groupId}|${item.dishId}`;
const platformOptions = [{ value: 'ALL', label: '不限' }, { value: 'MEITUAN', label: '美团' }, { value: 'ELEME', label: '饿了么' }] as const;
const sortOptions = [{ value: 'ETA', label: '送达时间' }, { value: 'PRICE', label: '价格' }] as const;
const dishIdsOf = (offer: ShopOffer) => offer.items.map(item => item.dishId).sort();
const pickKey = (offer: ShopOffer) => `${offer.key}|${dishIdsOf(offer).join(',')}`;
const offerFeeNote = (offer: ShopOffer) => {
  const { deliveryFeeAtMinimumCents, deliveryFeeApproximate, deliveryFeeCents } = offer.listing;
  const approx = deliveryFeeApproximate ? '约' : '';
  const listedFee = deliveryFeeAtMinimumCents ?? deliveryFeeCents;
  const fee = offer.usesCouponDifference ? offer.deliveryCents : listedFee;
  if (fee != null && (offer.usesCouponDifference || (!offer.selectable && offer.listing.distanceMeters != null))) {
    return fee === 0 ? '免配送' : `配送${approx}${yuan(fee)}`;
  }
  if (!offer.selectable) return null;
  if (offer.listing.videoSample) return '录屏参考价，未计配送和打包费';
  const parts: string[] = [];
  if (offer.deliveryCents !== null) parts.push(offer.deliveryCents > 0 ? `配送${yuan(offer.deliveryCents)}` : '免配送');
  if (offer.packagingCents != null && offer.packagingCents > 0) parts.push(`打包${yuan(offer.packagingCents)}`);
  return parts.length ? parts.join(' / ') : null;
};

/**
 * 候选页：按分组、一店一卡展示。每张卡先列该店的菜品（图、名、份数、左划删除），
 * 底部直接对比这家店在美团/饿了么的报价（不能跨店下单，一行就是一单）；
 * 选定某一行即记一条“最终选定”，并跳转到平台商家页。返回后可再次打开已选店铺，不重复记录。
 */
export function CandidatesPage({ onHome, accountId, groupId, onGroupChange, refreshSurface }: {
  accountId?: string;
  refreshSurface?: RefObject<HTMLElement>;
  onHome: () => void; groupId?: string; onGroupChange?: (id: string) => void;
}) {
  const [groups, setGroups] = useState<CandidateGroup[] | null>(null);
  const [groupLimit, setGroupLimit] = useState(10);
  const [rows, setItems] = useState<Candidate[]>([]);
  const { pending, removeNow } = useDishRemoval();
  const items = useMemo(() => rows.filter(row => !pending.some(item => itemKey(item) === itemKey(row))), [rows, pending]);
  const [settings, setSettings] = useState<SettingsDTO | null>(null);
  const [chosen, setChosen] = useState(groupId);
  useEffect(() => setChosen(groupId), [groupId]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { toast, notify, dismiss } = useToast();
  const [error, setError] = useTransientError();
  const nameInput = useRef<HTMLInputElement>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'clear' | 'delete' | null>(null);
  const [returning, setReturning] = useState(() => readCandidateReturn(accountId));
  const [platform, setPlatform] = useState<PlatformFilter>(returning?.platform ?? 'ALL');
  const [sort, setSort] = useState<OfferSort>(returning?.sort ?? 'ETA');
  // 只标出当前选定的一家；换选后，上一家恢复「选定」。
  // 一餐只有一个最终选定：改选时撤掉上一条记录，再记新的一条。
  const [lastPick, setPicked] = useState<PickedOffer | null>(() => readPick(accountId));
  const picked = isCurrentPick(lastPick) ? lastPick : null;
  const [drawnKey, setDrawnKey] = useState<string | null>(returning?.drawnKey ?? null);
  const lastDrawn = useRef(drawnKey);
  const randomDialog = useRef<HTMLDivElement>(null);
  const pendingCartRecord = useRef<string>();
  // 同一项选定失败后重试沿用原来的 requestId，服务器据此不重复记；成功后即清掉。
  const requestIds = useRef(new Map<string, string>());
  const [quantities] = useState(() => createQuantityQueue(
    (key, quantity) => { const [group, dish] = key.split('|'); return setCandidateQuantity(dish!, quantity, group); },
    async (e) => { setError(requestMessage(e)); await refresh().catch(() => undefined); },
  ));

  const current = groups?.find(group => group.id === (returning?.groupId ?? chosen)) ?? groups?.[0];
  const groupItems = useMemo(() => items.filter(item => item.groupId === current?.id), [items, current?.id]);
  const shopCards = useMemo(() => rankShopCards(groupItems, platform, sort), [groupItems, platform, sort]);
  const fastestShops = useMemo(() => fastestShopIds(shopCards), [shopCards]);
  const removals = useRemovals();
  const undoable = lastRemoval(removals, current?.id, dishId => groupItems.some(item => item.dishId === dishId));
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.groupId, (map.get(item.groupId) ?? 0) + 1);
    return map;
  }, [items]);

  function apply(list: { items: CandidateGroup[]; limit: number }, page: CandidatePage) {
    setGroups(list.items); setGroupLimit(list.limit);
    setItems(page.items.map(item => ({ ...item, quantity: quantities.shown(itemKey(item)) ?? item.quantity })));
  }
  const snapshot = useRemoteData('candidates', true, async signal => {
    // Wait for queued writes so a refresh cannot restore a removed dish or older quantity.
    await Promise.all([settleRemovals(), quantities.flush()]);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return Promise.all([fetchCandidateGroups(signal), fetchCandidates('ACTIVE', undefined, signal), fetchMySettings(signal)]);
  }, 0);
  useEffect(() => {
    if (!snapshot.data) return;
    const [list, page, config] = snapshot.data;
    apply(list, page);
    setSettings(config);
  }, [snapshot.data]);
  const loadError = !groups && snapshot.error;
  async function refresh() {
    const [list, page] = await Promise.all([fetchCandidateGroups(), fetchCandidates()]);
    apply(list, page);
  }
  async function action(work: () => Promise<void>) {
    if (lock.current) return;
    snapshot.cancelRefresh();
    lock.current = true; setBusy(true); setError(''); dismiss();
    try { await settleRemovals(); await work(); } catch (e) { setError(requestMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  function selectGroup(id: string) {
    setChosen(id); onGroupChange?.(id);
  }
  useLayoutEffect(() => {
    if (!current) return;
    // 冷启动后退时等列表渲染完再恢复位置。原分组已删除则回到第一组。
    if (current.id !== chosen) selectGroup(current.id);
    if (returning) {
      if (current.id === returning.groupId) document.documentElement.scrollTop = returning.scrollTop;
      if (randomDialog.current) randomDialog.current.scrollTop = returning.dialogScrollTop;
      setReturning(undefined);
    }
  }, [groups, current?.id]);

  function changeQuantity(item: Candidate, next: number) {
    if (next < 1) { remove(item); return; }
    snapshot.cancelRefresh();
    setItems(previous => previous.map(row => itemKey(row) === itemKey(item) ? { ...row, quantity: next } : row));
    quantities.set(itemKey(item), next);
  }
  function remove(item: Candidate) {
    if (lock.current) return;
    snapshot.cancelRefresh();
    setError('');
    const key = itemKey(item);
    void removeNow({ groupId: item.groupId, dishId: item.dishId, name: item.dish.name }, async () => {
      await quantities.settle(key);
      await removeCandidate(item.dishId, item.groupId);
      setItems(previous => previous.filter(row => itemKey(row) !== key));
    }).catch(e => setError(requestMessage(e)));
  }
  function undo(removal: Removal) {
    void action(async () => {
      await restoreRemoval(removal);
      await refresh();
    });
  }
  function createGroup() {
    void action(async () => {
      const group = await createCandidateGroup();
      setGroups(previous => [...previous ?? [], group]);
      selectGroup(group.id);
    });
  }
  function moveGroup(from: number, to: number) {
    if (!groups || !groups[from] || !groups[to] || from === to || lock.current) return;
    const ordered = [...groups];
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved!);
    setGroups(ordered);
    void action(async () => {
      try {
        const list = await reorderCandidateGroups(ordered.map(group => group.id));
        setGroups(list.items);
      } catch (e) {
        setGroups(groups);
        throw e;
      }
    });
  }
  function startRename(group: Pick<CandidateGroup, 'id' | 'name'>) {
    snapshot.cancelRefresh();
    if (group.id !== current?.id) selectGroup(group.id);
    dismiss(); setError(''); setNameDraft(group.name);
  }
  function cancelRename() {
    if (lock.current) return;
    setNameDraft(null); setError('');
  }
  function rename() {
    const name = nameDraft?.trim();
    if (!current || !name || name === current.name) return;
    void action(async () => {
      const updated = await renameCandidateGroup(current.id, name);
      setNameDraft(null);
      notify('success', '保存成功');
      setGroups(previous => previous?.map(row => row.id === updated.id ? updated : row) ?? null);
    });
  }
  function rememberView() {
    if (!picked) { forgetCandidateReturn(); return; }
    if (!current) return;
    rememberCandidateReturn(accountId, {
      groupId: current.id, platform, sort, drawnKey,
      scrollTop: document.documentElement.scrollTop, dialogScrollTop: randomDialog.current?.scrollTop ?? 0,
    });
  }
  useLayoutEffect(() => {
    rememberView();
    savePick(accountId, picked);
  }, [picked?.recordId, picked?.key, picked?.at, current?.id, platform, sort, drawnKey]);
  function choose(offer: ShopOffer) {
    const key = pickKey(offer);
    if (!offer.selectable || lock.current || picked?.key === key) return;
    const requestId = requestIds.current.get(key) ?? newRequestId();
    requestIds.current.set(key, requestId);
    void action(async () => {
      // 改选（包括改了菜后重新选定同一家）先撤掉上一条，失败则保持原样。
      if (picked) {
        await removeRecord(picked.recordId);
        setPicked(null);
      }
      const [record] = await Promise.all([
        confirmSelection({ requestId, shopId: offer.shop.id, shopListingId: offer.listing.id, dishIds: dishIdsOf(offer) }),
        quantities.flush(),
      ]);
      requestIds.current.delete(key);
      pendingCartRecord.current = record.id;
      setPicked({ key, recordId: record.id, at: Date.now() });
    });
  }
  function openStore(event: MouseEvent<HTMLAnchorElement>, offer: ShopOffer, url: string) {
    if (!picked || lock.current) { event.preventDefault(); return; }
    rememberView();
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void action(async () => {
      // 同页跳转会中断尚未写完的份数更新。
      await quantities.flush();
      const transferCart = pendingCartRecord.current === picked.recordId
        && document.documentElement.dataset.wteCart === '1'
        && offer.listing.id === '44999d17-716d-4191-868d-bcb3c2b7a45b';
      pendingCartRecord.current = undefined;
      if (transferCart) {
        const job = { listing: offer.listing.id, time: Date.now(),
          items: offer.items.map(({ dish, quantity }) => ({ name: dish.name, quantity })) };
        navigateToStorefront(new URL('/cart-transfer.html#' + encodeURIComponent(JSON.stringify(job)), location.origin).href);
      } else {
        navigateToStorefront(url);
      }
    });
  }
  async function removeRecord(recordId: string) {
    // 记录已在别处删除时，同样视为已撤销。
    try { await cancelSelection(recordId); }
    catch (e) { if (!(e instanceof ApiError) || e.code !== 'NOT_FOUND') throw e; }
  }
  function cancelPick() {
    if (!picked) return;
    void action(async () => {
      await removeRecord(picked.recordId);
      setPicked(null);
    });
  }
  const pool = useMemo(() => groups ? randomOptions(groups, items, platform, sort) : [], [groups, items, platform, sort]);
  const showRandom = Boolean(settings?.settings.showRandom && pool.length > 1);
  const drawn = drawnKey ? pool.find(option => option.key === drawnKey) ?? null : null;
  function rollRandom() {
    if (!pool.length) return;
    const candidates = pool.length > 1 && lastDrawn.current ? pool.filter(option => option.key !== lastDrawn.current) : pool;
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0]!;
    lastDrawn.current = pick.key;
    setError('');
    setDrawnKey(pick.key);
  }
  function renderOffers(shopName: string, offers: ShopOffer[]) {
    const savings = platformSavings(offers);
    return <div className="b-shop-offers">
      {offers.length ? offers.map(offer => {
        const label = platformLabels[offer.listing.platformCode], done = picked?.key === pickKey(offer);
        const selectedStoreUrl = done ? selectionUrl(offer.listing) : undefined;
        const saving = savings.get(offer.key);
        const feeNote = offerFeeNote(offer);
        const price = offer.usesCouponDifference && offer.totalCents === null
          && offer.dishSubtotalCents !== null && offer.discountCents !== null
          ? `${yuan(Math.max(0, offer.dishSubtotalCents - offer.discountCents))} + 配送费`
          : offer.selectable || offer.usesCouponDifference
            ? offer.totalCents === null ? '暂无报价' : yuan(offer.totalCents)
            : '暂不可选';
        return <div key={offer.key} role="group" className={`b-offer-row${done ? ' b-offer-row--picked' : ''}`} aria-label={`${shopName}（${label}）`}>
          <div className="b-offer-info">
            <div className="b-offer-tags">
              <span className={`b-platform b-platform--${offer.listing.platformCode}`}>{label}</span>
              {saving != null && <span className="b-saving">省{yuan(saving)}</span>}
            </div>
            <div className="b-offer-meta">
              <p>{offer.etaMinutes == null ? '暂无配送时间' : `${offer.etaMinutes}分钟`}</p>
            </div>
          </div>
          <div className="b-offer-action">
            <div className="b-offer-price">
              <strong>{price}</strong>
              {feeNote && <small>{feeNote}</small>}
            </div>
            <div className="b-offer-cta">
              {selectedStoreUrl
                ? <a className="button button-primary" href={busy ? undefined : selectedStoreUrl} rel="noreferrer"
                    aria-disabled={busy || undefined} onClick={event => openStore(event, offer, selectedStoreUrl)}>前往店铺</a>
                : <button type="button" className="button button-primary" disabled={busy || done || !offer.selectable} onClick={() => choose(offer)}>{done ? '已选定' : '选定'}</button>}
              {done && <button type="button" className="b-offer-cancel" aria-label="取消选定" disabled={busy} onClick={cancelPick}>取消</button>}
            </div>
          </div>
        </div>;
      }) : <p className="b-offer-empty">暂无可选平台</p>}
    </div>;
  }

  return <section className={`b-page${showRandom ? ' b-page--with-random' : ''}`} aria-label="候选页面" aria-busy={busy}>
    <PullRefresh surface={refreshSurface} loading={snapshot.status === 'loading'} disabled={busy || nameDraft !== null || !!confirming || !!drawn}
      failed={Boolean(groups && snapshot.error)} onRefresh={snapshot.retry} />
    <PageHeader title="我的候选" summary={current ? `${current.name} · ${groupItems.length} / ${settings?.settings.candidateLimit ?? '—'} 道菜` : '正在加载候选…'}
      actions={<UndoButton className="button button-ghost b-undo" removal={undoable} disabled={busy} onUndo={undo} />} />
    {(loadError || (error && nameDraft === null && !confirming && !drawn)) && <div className="b-error" role="alert">{loadError || error}<button disabled={busy} onClick={() => { setError(''); snapshot.retry(); }}>重新加载</button></div>}
    {groups && current && <>
      <div className="b-group-bar">
        <GroupTabs groups={groups} current={current.id} counts={counts} onSelect={selectGroup} onCreate={createGroup}
          onMove={moveGroup} onRename={startRename} onDelete={() => setConfirming('delete')}
          canCreate={groups.length < groupLimit} disabled={busy} />
        <button type="button" className="b-group-clear" aria-label="清空本组" disabled={busy || !groupItems.length}
          onClick={() => setConfirming('clear')}><Trash2 size={15} aria-hidden="true" />清空<span>本组</span></button>
      </div>
      <div className="b-group-panel" role="region" aria-label={`${current.name}的菜`}>
        {!groupItems.length ? <div className="b-empty"><Soup size={34} strokeWidth={1.7} /><h2>本组暂无菜品</h2><p>点击菜品旁的“+”即可添加</p><button className="b-primary button button-primary" onClick={onHome}>前往首页</button></div>
          : <>
            <div className="b-filters">
              <div className="b-filter"><span aria-hidden="true">平台</span><SegmentedControl label="平台" value={platform} options={platformOptions} onChange={setPlatform} /></div>
              <div className="b-filter"><span aria-hidden="true">排序</span><SegmentedControl label="排序" value={sort} options={sortOptions} onChange={setSort} /></div>
            </div>
            {shopCards.length ? <ol className="b-shop-list" aria-label="可选店铺">{shopCards.map(card => {
              const totalCount = card.items.reduce((sum, item) => sum + item.quantity, 0);
              return <li key={card.shop.id}><article className="b-shop-card" aria-label={card.shop.name}>
                <header className="b-shop-head">
                  <div className="b-shop-title">
                    <h3>{card.shop.name}</h3>
                    {fastestShops.has(card.shop.id) && <span className="b-mark">最快</span>}
                  </div>
                  {totalCount > 1 && <span className="b-shop-count">共{totalCount}份</span>}
                </header>
                <div className="b-shop-dishes">
                  {card.items.map(item => {
                    const unit = dishUnitPrice(item, card.offers);
                    return <SwipeToDelete key={item.dishId} className="b-swipe" label={`移除${item.dish.name}`} disabled={busy} onDelete={() => remove(item)}>
                      <div className="b-shop-dish">
                        <Photo dish={item.dish} />
                        <div className="b-shop-dish-copy">
                          <h4>{item.dish.name}</h4>
                          {unit && <small>{unit}</small>}
                        </div>
                        <QuantityStepper name={item.dish.name} quantity={item.quantity} disabled={busy} onChange={(next, button) => {
                          if (next > item.quantity) candidateFlight(button)?.();
                          changeQuantity(item, next);
                        }} />
                      </div>
                    </SwipeToDelete>;
                  })}
                </div>
                {renderOffers(card.shop.name, card.offers)}
              </article></li>;
            })}</ol> : <p className="b-muted">{platform === 'ALL' ? '本组暂无可选店铺' : `${platformLabels[platform as PlatformCode]}暂无符合条件的店铺`}</p>}
          </>}
      </div>
      {showRandom && <button type="button" className="b-random-fab" aria-label="随机选一个" aria-haspopup="dialog" aria-expanded={Boolean(drawn)}
        disabled={busy} onClick={rollRandom}><Dices size={24} aria-hidden="true" /></button>}
    </>}
    {drawn && current && <CandidateDialog dialogRef={randomDialog} title={groups && groups.length > 1 ? `随机结果 · ${drawn.group.name}` : '随机结果'}
      onClose={() => { if (!busy) { setError(''); setDrawnKey(null); } }}>
      <article key={drawn.key} className="b-shop-card b-random-card" aria-label={drawn.card.shop.name}>
        <header className="b-shop-head">
          <div className="b-shop-title">
            <h3>{drawn.card.shop.name}</h3>
          </div>
          {(() => {
            const totalCount = drawn.card.items.reduce((sum, item) => sum + item.quantity, 0);
            return totalCount > 1 ? <span className="b-shop-count">共{totalCount}份</span> : null;
          })()}
        </header>
        <div className="b-shop-dishes">
          {drawn.card.items.map(item => {
            const unit = dishUnitPrice(item, drawn.card.offers);
            return <div key={item.dishId} className="b-shop-dish b-shop-dish--static">
              <Photo dish={item.dish} />
              <div className="b-shop-dish-copy">
                <h4>{item.dish.name}</h4>
                {unit && <small>{unit}</small>}
              </div>
              {item.quantity > 1 && <span className="b-dish-qty">×{item.quantity}</span>}
            </div>;
          })}
        </div>
        {renderOffers(drawn.card.shop.name, drawn.card.offers)}
      </article>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="app-dialog-actions">
        {drawn.group.id !== current.id && <button type="button" className="button button-ghost" disabled={busy}
          onClick={() => { selectGroup(drawn.group.id); setError(''); setDrawnKey(null); }}>查看该分组</button>}
        <button type="button" className="button button-ghost b-random-reroll" disabled={busy || pool.length < 2} onClick={rollRandom}>
          <Dices size={17} aria-hidden="true" />换一个
        </button>
      </div>
    </CandidateDialog>}
    {nameDraft !== null && current && <CandidateDialog title="修改分组名称" initialFocus={nameInput} onClose={cancelRename}>
      <form className="b-group-rename" onSubmit={e => { e.preventDefault(); rename(); }}>
        <input ref={nameInput} aria-label="分组名称" value={nameDraft} maxLength={CANDIDATE_GROUP_NAME_MAX} disabled={busy}
          onChange={e => { setError(''); setNameDraft(e.target.value); }} />
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="app-dialog-actions">
          <button type="button" className="button button-ghost" disabled={busy} onClick={cancelRename}>取消</button>
          <button type="submit" className="button button-primary" disabled={busy || !nameDraft.trim() || nameDraft.trim() === current.name}>保存</button>
        </div>
      </form>
    </CandidateDialog>}
    {confirming && current && <GroupActionDialog action={confirming} name={current.name} busy={busy} error={error}
      onCancel={() => setConfirming(null)} onConfirm={() => void action(async () => {
        if (confirming === 'clear') await clearCandidateGroup(current.id);
        else await deleteCandidateGroup(current.id);
        forgetGroupRemovals(current.id);
        await refresh(); setConfirming(null);
      })} />}
    <Toast toast={toast} onDismiss={dismiss} />
  </section>;
}
