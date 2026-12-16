import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dices, Soup, X } from 'lucide-react';
import {
  CANDIDATE_GROUP_NAME_MAX, chooseGroupShopListing, clearCandidateGroup, confirmGroupSelection, createCandidateGroup, createQuantityQueue,
  deleteCandidateGroup, fetchCandidateGroups, fetchCandidates, newRequestId, platformLabels, removeCandidate, renameCandidateGroup, setCandidateQuantity,
  type Candidate, type CandidateDish, type CandidateGroup, type CandidatePage, type ShopListing,
} from '../api/candidates';
import { fetchMySettings, type SettingsDTO } from '../api/profile';
import { requestMessage } from '../requestMessage';
import './candidates.css';
import { PageHeader } from '../components/PageHeader';
import { SwipeToDelete } from '../components/SwipeToDelete';
import { QuantityStepper } from '../components/QuantityStepper';
import { GroupTabs } from '../components/GroupTabs';
import { Toast, useToast } from '../components/Toast';
import { planGroup, yuan, type ShopPlan } from './groupPlan';

function Photo({ dish }: { dish: CandidateDish }) {
  return <img src={dish.imageUrl ?? '/food/fallback.svg'} alt={dish.name} onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/food/fallback.svg'; }} />;
}
export function CandidateDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <div className="b-overlay app-dialog-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div className="b-dialog app-dialog" ref={dialog} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    if (e.key === 'Tab') {
      const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)') ?? []);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { e.preventDefault(); first?.focus(); }
    }
  }}><header className="app-dialog-heading"><h2>{title}</h2><button className="app-dialog-close" aria-label="关闭" onClick={onClose}><X size={20} /></button></header>{children}</div></div>;
}

const itemKey = (item: { groupId: string; dishId: string }) => `${item.groupId}|${item.dishId}`;
// 一份的价钱：单菜报价减去其中的配送费（配送费按店算在店铺小计里）。
function unitPrice(item: Candidate, listing: ShopListing | null) {
  const offer = listing ? item.dish.offers.find(o => o.shopListingId === listing.id) : undefined;
  const total = offer?.price?.totalCents ?? null;
  if (!offer || total === null) return '金额未知';
  if (offer.availability !== 'AVAILABLE') return '这个平台暂不可点';
  return `${yuan(total - (offer.price?.components?.deliveryCents ?? 0))}/份`;
}

/**
 * 候选页：按分组看，组里先按平台、再按店铺分。每家店在哪个平台下单可以切换，
 * 默认取这组菜估价最低的平台；“就选这组”一次给每家店记一条选择，分组保留。
 */
export function CandidatesPage({ onHome, onRecords, groupId, onGroupChange }: {
  onHome: () => void; onRecords?: () => void; groupId?: string; onGroupChange?: (id: string) => void;
}) {
  const [groups, setGroups] = useState<CandidateGroup[] | null>(null);
  const [groupLimit, setGroupLimit] = useState(10);
  const [items, setItems] = useState<Candidate[]>([]);
  const [settings, setSettings] = useState<SettingsDTO | null>(null);
  const [chosen, setChosen] = useState(groupId);
  useEffect(() => setChosen(groupId), [groupId]);
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const { toast, notify, dismiss } = useToast();
  const [reload, setReload] = useState(0);
  const [nameDraft, setNameDraft] = useState('');
  const [confirming, setConfirming] = useState<'clear' | 'delete' | null>(null);
  // 同一份整组选择失败重试时沿用原来的 requestId，服务器据此不重复记。
  const pendingSelection = useRef<{ key: string; ids: Record<string, string> } | null>(null);
  const [quantities] = useState(() => createQuantityQueue(
    (key, quantity) => { const [group, dish] = key.split('|'); return setCandidateQuantity(dish!, quantity, group); },
    async (e) => { setError(requestMessage(e)); await refresh().catch(() => undefined); },
  ));

  const current = groups?.find(group => group.id === chosen) ?? groups?.[0];
  const groupItems = useMemo(() => items.filter(item => item.groupId === current?.id), [items, current?.id]);
  const plan = useMemo(() => planGroup(groupItems, current), [groupItems, current]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.groupId, (map.get(item.groupId) ?? 0) + 1);
    return map;
  }, [items]);
  useEffect(() => { setNameDraft(current?.name ?? ''); }, [current?.id, current?.name]);

  function apply(list: { items: CandidateGroup[]; limit: number }, page: CandidatePage) {
    setGroups(list.items); setGroupLimit(list.limit);
    setItems(page.items.map(item => ({ ...item, quantity: quantities.shown(itemKey(item)) ?? item.quantity })));
  }
  useEffect(() => {
    let ignore = false;
    setError('');
    void Promise.all([fetchCandidateGroups(), fetchCandidates(), fetchMySettings()]).then(([list, page, config]) => {
      if (!ignore) { apply(list, page); setSettings(config); }
    }).catch(e => { if (!ignore) setError(requestMessage(e)); });
    return () => { ignore = true; };
  }, [reload]);
  async function refresh() {
    const [list, page] = await Promise.all([fetchCandidateGroups(), fetchCandidates()]);
    apply(list, page);
  }
  async function action(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); dismiss();
    try { await work(); } catch (e) { setError(requestMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  function selectGroup(id: string) {
    setChosen(id); onGroupChange?.(id);
  }
  useEffect(() => {
    // 当前分组被删掉（或还没选过）时，跟着落到第一个分组上。
    if (groups?.length && current && current.id !== chosen) selectGroup(current.id);
  }, [groups, current?.id]);

  function changeQuantity(item: Candidate, next: number) {
    if (next < 1) { remove(item); return; }
    setItems(previous => previous.map(row => itemKey(row) === itemKey(item) ? { ...row, quantity: next } : row));
    quantities.set(itemKey(item), next);
  }
  function remove(item: Candidate) {
    void action(async () => {
      await quantities.settle(itemKey(item));
      await removeCandidate(item.dishId, item.groupId);
      await refresh();
    });
  }
  function choosePlatform(shopPlan: ShopPlan, listingId: string) {
    if (!current || shopPlan.listing?.id === listingId) return;
    const group = current.id, shopId = shopPlan.shop.id;
    void action(async () => {
      setGroups(previous => previous?.map(row => row.id !== group ? row
        : { ...row, shops: [...row.shops.filter(entry => entry.shopId !== shopId), { shopId, shopListingId: listingId }] }) ?? null);
      try {
        const updated = await chooseGroupShopListing(group, shopId, listingId);
        setGroups(previous => previous?.map(row => row.id === updated.id ? updated : row) ?? null);
      } catch (e) { await refresh().catch(() => undefined); throw e; }
    });
  }
  function createGroup() {
    void action(async () => {
      const group = await createCandidateGroup();
      setGroups(previous => [...previous ?? [], group]);
      selectGroup(group.id);
    });
  }
  function rename() {
    const name = nameDraft.trim();
    if (!current || !name || name === current.name) return;
    void action(async () => {
      const updated = await renameCandidateGroup(current.id, name);
      setGroups(previous => previous?.map(row => row.id === updated.id ? updated : row) ?? null);
      notify('success', '已改名');
    });
  }
  function confirmGroup() {
    if (!current || !plan.shops.length) return;
    const shops = plan.shops.map(shopPlan => ({ shopId: shopPlan.shop.id, shopListingId: shopPlan.listing?.id ?? null,
      dishIds: shopPlan.items.map(item => item.dishId).sort() }));
    const key = JSON.stringify(shops);
    if (pendingSelection.current?.key !== key) pendingSelection.current = { key, ids: Object.fromEntries(shops.map(shop => [shop.shopId, newRequestId()])) };
    const ids = pendingSelection.current.ids;
    void action(async () => {
      await confirmGroupSelection(shops.map(shop => ({ requestId: ids[shop.shopId]!, ...shop })));
      pendingSelection.current = null;
      notify('success', '已记录本次选择');
    });
  }
  const filled = groups?.filter(group => counts.get(group.id)) ?? [];
  function randomGroup() {
    const pick = filled[Math.floor(Math.random() * filled.length)];
    if (!pick) return;
    selectGroup(pick.id); setManage(false);
    notify('success', `随机选中「${pick.name}」`);
  }

  return <section className="b-page" aria-label="候选页面" aria-busy={busy}>
    <PageHeader title="我的候选" summary={current ? `${current.name} · ${groupItems.length} / ${settings?.settings.candidateLimit ?? '—'} 道菜` : '正在加载候选…'}
      actions={<button className="button button-ghost" disabled={busy || !current} onClick={() => setManage(!manage)}>{manage ? '完成' : '管理'}</button>} />
    {error && !confirming && <div className="b-error" role="alert">{error}<button disabled={busy} onClick={() => setReload(v => v + 1)}>重新加载</button></div>}
    <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismiss} className="b-notice" action={toast?.text === '已记录本次选择' && onRecords ? { label: '查看记录', onClick: onRecords } : undefined} />
    {groups && current && <>
      <GroupTabs groups={groups} current={current.id} counts={counts} onSelect={selectGroup} onCreate={createGroup} canCreate={groups.length < groupLimit} disabled={busy} />
      <div className="b-group-panel" role="region" aria-label={`${current.name}的菜`}>
        {manage && <form className="b-group-manage" onSubmit={e => { e.preventDefault(); rename(); }}>
          <label><span>分组名称</span><input value={nameDraft} maxLength={CANDIDATE_GROUP_NAME_MAX} onChange={e => setNameDraft(e.target.value)} /></label>
          <button type="submit" className="button button-ghost" disabled={busy || !nameDraft.trim() || nameDraft.trim() === current.name}>保存</button>
          <div className="b-group-manage-actions">
            <button type="button" disabled={busy || !groupItems.length} onClick={() => setConfirming('clear')}>清空这组</button>
            <button type="button" disabled={busy} onClick={() => setConfirming('delete')}>删除这组</button>
          </div>
        </form>}
        {!groupItems.length ? <div className="b-empty"><Soup size={34} strokeWidth={1.7} /><h2>这组还没有菜</h2><p>在首页点“+”，菜会加进当前分组。</p><button className="b-primary button button-primary" onClick={onHome}>去首页逛逛</button></div>
          : plan.sections.map(section => <section className="b-platform-section" key={section.platformCode ?? 'none'} aria-label={section.platformCode ? platformLabels[section.platformCode] : '平台待定'}>
            <h2><span className={`b-platform b-platform--${section.platformCode ?? 'NONE'}`}>{section.platformCode ? platformLabels[section.platformCode] : '平台待定'}</span>
              <small>{section.shops.length} 家店</small></h2>
            {section.shops.map(shopPlan => <article className="b-shop" key={shopPlan.shop.id} aria-label={shopPlan.shop.name}>
              <header><h3>{shopPlan.shop.name}</h3><strong>{yuan(shopPlan.totalCents)}</strong></header>
              {shopPlan.options.length > 1 && <div className="b-shop-platforms" role="group" aria-label={`${shopPlan.shop.name}的下单平台`}>
                {shopPlan.options.map(option => <button type="button" key={option.listing.id} aria-pressed={option.listing.id === shopPlan.listing?.id}
                  disabled={busy || !option.selectable} onClick={() => choosePlatform(shopPlan, option.listing.id)}>
                  <span>{platformLabels[option.listing.platformCode]}</span>
                  <small>{option.selectable ? yuan(option.totalCents) : '有菜不可点'}{option.selectable && option.listing.etaMinutes != null ? ` · ${option.listing.etaMinutes}分钟` : ''}</small>
                </button>)}
              </div>}
              {shopPlan.items.map(item => <SwipeToDelete key={item.dishId} className="b-swipe" label={`移除${item.dish.name}`} disabled={busy} onDelete={() => remove(item)}>
                <div className="b-shop-dish">
                  <Photo dish={item.dish} />
                  <div className="b-shop-dish-copy"><h4>{item.dish.name}</h4><small>{unitPrice(item, shopPlan.listing)}</small></div>
                  <QuantityStepper name={item.dish.name} quantity={item.quantity} disabled={busy} onChange={next => changeQuantity(item, next)} />
                </div>
              </SwipeToDelete>)}
            </article>)}
          </section>)}
      </div>
      {groupItems.length > 0 && <div className="b-group-bar">
        <div className="b-bar-orders">
          {plan.shops.length > 1 && <small>分 {plan.shops.length} 单</small>}
          <ul aria-label="各店估价">{plan.shops.map(shopPlan => <li key={shopPlan.shop.id}><span>{shopPlan.shop.name}</span><strong>{yuan(shopPlan.totalCents)}</strong></li>)}</ul>
        </div>
        <button className="b-primary button button-primary" disabled={busy} onClick={confirmGroup}>{busy ? '处理中…' : '就选这组'}</button>
      </div>}
      <footer className="b-footer">
        {settings?.settings.showRandom && filled.length > 1 && <button disabled={busy} onClick={randomGroup}><Dices size={21} />帮我随机选一组</button>}
        <button onClick={onHome}>返回首页</button>
      </footer>
    </>}
    {confirming && current && <CandidateDialog title={confirming === 'clear' ? `清空「${current.name}」？` : `删除「${current.name}」？`} onClose={() => { if (!busy) setConfirming(null); }}>
      <p>{confirming === 'clear' ? '这组里的菜会全部移出，分组保留。' : '这组和组里的菜会一起删掉。'}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="app-dialog-actions"><button className="button button-ghost" disabled={busy} onClick={() => setConfirming(null)}>取消</button>
        <button className="b-danger button button-danger" disabled={busy} onClick={() => void action(async () => {
          if (confirming === 'clear') await clearCandidateGroup(current.id);
          else { await deleteCandidateGroup(current.id); setManage(false); }
          await refresh(); setConfirming(null);
        })}>{confirming === 'clear' ? '确认清空' : '确认删除'}</button></div>
    </CandidateDialog>}
  </section>;
}
