import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dices, MinusCircle, Soup, X } from 'lucide-react';
import { chooseCandidateOffer, confirmSelection, fetchCandidates, platformLabels, randomCandidate, removeCandidate, restoreCandidate, type CandidateDish, type CandidatePage, type Offer, type SelectionInput } from '../api/candidates';
import { clearCandidates, fetchMySettings, type SettingsDTO } from '../api/profile';
import { requestMessage } from '../requestMessage';
import './candidates.css';

function Photo({ dish }: { dish: CandidateDish }) {
  return <img src={dish.imageUrl ?? '/food/fallback.svg'} alt={dish.name} onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/food/fallback.svg'; }} />;
}
function quote(offer?: Offer) {
  if (!offer) return '暂无可比报价';
  if (offer.priceStatus === 'INVALID') return '报价异常';
  return `${offer.price?.totalCents == null ? '金额未知' : `¥${(offer.price.totalCents / 100).toFixed(2)}`} · ${offer.etaMinutes == null ? '送达时间未知' : `预计${offer.etaMinutes}分钟送达`}${offer.availability === 'AVAILABLE' ? '' : ' · 暂不可用'}`;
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
  return <div className="b-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div className="b-dialog" ref={dialog} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    if (e.key === 'Tab') {
      const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)') ?? []);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { e.preventDefault(); first?.focus(); }
    }
  }}><header><h2>{title}</h2><button aria-label="关闭" onClick={onClose}><X size={20} /></button></header>{children}</div></div>;
}

export function CandidatesPage({ onHome, onRecords }: { onHome: () => void; onRecords?: () => void }) {
  const [data, setData] = useState<CandidatePage | null>(null);
  const [settings, setSettings] = useState<SettingsDTO | null>(null);
  const [status, setStatus] = useState('ACTIVE');
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [suggestion, setSuggestion] = useState<CandidateDish | null>(null);
  const [selection, setSelection] = useState<{ dish: CandidateDish; input: SelectionInput } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  useEffect(() => {
    let ignore = false;
    setData(null); setError('');
    void Promise.all([fetchCandidates(status), fetchMySettings()]).then(([page, config]) => {
      if (!ignore) { setData(page); setSettings(config); }
    }).catch(e => { if (!ignore) setError(requestMessage(e)); });
    return () => { ignore = true; };
  }, [status, reload]);
  async function action(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (e) { setError(requestMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function refresh() { setData(await fetchCandidates(status)); }
  function select(dish: CandidateDish) {
    setSuggestion(null);
    setSelection({ dish, input: { requestId: crypto.randomUUID(), shopId: dish.shop.id, shopListingId: null, dishIds: [dish.id] } });
  }
  const items = data?.items ?? [];
  return <section className="b-page" aria-label="候选页面" aria-busy={busy}>
    <div className="b-heading"><div><h1>{manage ? '管理候选' : '这一顿，选哪个？'}</h1><p>{data ? `${data.total} / ${settings?.settings.candidateLimit ?? '—'} 个${status === 'ACTIVE' ? '候选' : status === 'DELETED' ? '已移除' : '已过期'}` : '正在加载候选…'}</p></div><button disabled={busy} onClick={() => { setManage(!manage); setStatus('ACTIVE'); }}>{manage ? '完成' : '管理'}</button></div>
    {error && <div className="b-error" role="alert">{error}<button disabled={busy} onClick={() => setReload(v => v + 1)}>重新加载</button></div>}
    {notice && <p className="b-notice" role="status">{notice}{notice === '已记录本次选择' && onRecords && <button onClick={onRecords}>查看记录</button>}</p>}
    {manage && <div className="b-tabs" aria-label="候选状态">{[['ACTIVE', '当前候选'], ['DELETED', '已移除'], ['EXPIRED', '已过期']].map(([key, label]) => <button disabled={busy} key={key} aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</button>)}</div>}
    {data && !items.length && <div className="b-empty"><Soup size={82} strokeWidth={1} /><h2>{status === 'ACTIVE' ? '还没有候选' : '这里还没有候选'}</h2><p>去逛逛，把想吃的菜加进来</p><button className="b-primary" onClick={onHome}>去首页逛逛</button></div>}
    <div className="b-list">{items.map(item => <article className="b-card" key={item.dishId}><div className="b-dish"><Photo dish={item.dish} /><div><h2>{item.dish.name}</h2><p>{item.dish.shop.name}</p><small>单菜估算 <strong>{quote(item.dish.offers.find(o => o.id === item.dish.lowestComparableOfferId))}</strong></small></div>{manage ? status === 'ACTIVE' ? <button disabled={busy} aria-label={`移除${item.dish.name}`} className="b-remove" onClick={() => void action(async () => { await removeCandidate(item.dishId); await refresh(); })}><MinusCircle size={22} /></button> : <button disabled={busy || !data?.capabilities.restoreConfigured || !item.canRestore} onClick={() => void action(async () => { await restoreCandidate(item.dishId); await refresh(); })}>恢复</button> : <button className="b-pick" disabled={busy} onClick={() => select(item.dish)}>选这家</button>}</div>
      {!manage && <fieldset className="b-offers" disabled={busy}><legend className="sr-only">{item.dish.name}的平台报价</legend><label><input type="radio" name={item.dishId} checked={item.chosenListingId === null} onChange={() => void action(async () => { await chooseCandidateOffer(item.dishId, null); await refresh(); })} />不指定平台</label>{item.dish.offers.map(offer => <label key={offer.id}><span className={`b-platform b-platform--${offer.platformCode}`}>{platformLabels[offer.platformCode]}</span><span>{quote(offer)}</span>{offer.id === item.dish.lowestComparableOfferId && <em>最低价</em>}{offer.id === item.chosenListingId && <em>已选平台</em>}<input aria-label={`${item.dish.name}选择${platformLabels[offer.platformCode]}`} type="radio" name={item.dishId} checked={offer.id === item.chosenListingId} disabled={offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID'} onChange={() => void action(async () => { await chooseCandidateOffer(item.dishId, offer.id); await refresh(); })} /></label>)}{item.chosenListingId && item.chosenListingState !== 'AVAILABLE' && <p role="status">已选平台当前{item.chosenListingState === 'INVALID' ? '报价异常' : '不可用或信息未知'}，选择仍保留。</p>}</fieldset>}
      {manage && status !== 'ACTIVE' && !item.canRestore && <p className="b-muted">{item.restoreBlockedReason === 'LIMIT_REACHED' ? '候选已满，暂不可恢复' : '恢复规则尚未配置，暂不可用'}</p>}
    </article>)}</div>
    {manage ? <section className="b-policy"><h2>候选保留</h2><button disabled>按餐次清理 · 暂不可用</button><button disabled>恢复已移除项 · {data?.capabilities.restoreConfigured ? '请查看上方列表' : '暂不可用'}</button><p>保留与恢复规则待确认</p><button className="b-danger" disabled={busy || !data || status !== 'ACTIVE' || !items.length} onClick={() => setClearOpen(true)}>清空候选</button></section> : <footer className="b-footer">{settings?.settings.showRandom && <button disabled={busy || !data} onClick={() => void action(async () => { const { item } = await randomCandidate(); setSuggestion(item); if (!item) setNotice('暂无可抽取候选'); })}><Dices size={21} />帮我随机选一个</button>}<button onClick={onHome}>继续逛逛</button></footer>}
    {suggestion && <CandidateDialog title="这次试试这道？" onClose={() => setSuggestion(null)}><div className="b-suggestion"><Photo dish={suggestion} /><h3>{suggestion.name}</h3><p>{suggestion.shop.name}</p><p>{quote(suggestion.offers.find(o => o.id === suggestion.lowestComparableOfferId))}</p><small>从当前候选中随机抽取</small></div><button className="b-primary" disabled={busy} onClick={() => select(suggestion)}>就选这家</button><button className="b-secondary" disabled={busy} onClick={() => void action(async () => { const result = await randomCandidate(); setSuggestion(result.item); if (!result.item) setNotice('暂无可抽取候选'); })}>再抽一次</button></CandidateDialog>}
    {selection && <CandidateDialog title={`选定${selection.dish.shop.name}？`} onClose={() => { if (!busy) setSelection(null); }}><fieldset disabled={busy} className="b-offers"><legend>本次菜品</legend>{items.filter(item => item.dish.shop.id === selection.dish.shop.id).map(item => <label key={item.dishId}><input type="checkbox" checked={selection.input.dishIds.includes(item.dishId)} onChange={event => setSelection({ ...selection, input: { ...selection.input, requestId: crypto.randomUUID(), dishIds: event.target.checked ? [...selection.input.dishIds, item.dishId] : selection.input.dishIds.filter(id => id !== item.dishId) } })} />{item.dish.name}</label>)}</fieldset><fieldset disabled={busy} className="b-offers b-selection-platforms">
  <legend>选择平台（可选）</legend>
  {[{ id: '', label: '不指定平台', available: true, offer: undefined as Offer | undefined },
    ...selection.dish.shop.platformListings.map(listing => ({
      id: listing.id, label: platformLabels[listing.platformCode], available: listing.availability === 'AVAILABLE',
      offer: selection.dish.offers.find(offer => offer.shopListingId === listing.id),
    }))].map(listing => <label className="b-selection-option" key={listing.id}>
      <input type="radio" name="selection-platform" checked={(selection.input.shopListingId ?? '') === listing.id}
        disabled={!listing.available} onChange={() => setSelection({ ...selection, input: {
          ...selection.input, requestId: crypto.randomUUID(), shopListingId: listing.id || null,
        } })} />
      <span className="b-selection-copy"><span>{listing.label}{!listing.available && ' · 暂不可用'}</span>
        {listing.id && <small>{listing.offer ? quote(listing.offer) : '金额未知 · 送达时间未知'}</small>}
      </span>
    </label>)}
</fieldset>
<p className="b-selection-note">单菜估价，非整单金额。</p><button className="b-primary" disabled={busy || !selection.input.dishIds.length} onClick={() => void action(async () => { await confirmSelection(selection.input); setSelection(null); setNotice('已记录本次选择'); })}>确认选定</button>{error && <p role="alert">{error}</p>}<button className="b-secondary" disabled={busy} onClick={() => setSelection(null)}>再想想</button></CandidateDialog>}
    {clearOpen && <CandidateDialog title="清空当前候选？" onClose={() => { if (!busy) setClearOpen(false); }}><p>清空后恢复能力暂不可用。</p><button className="b-danger" disabled={busy} onClick={() => void action(async () => { await clearCandidates(); setClearOpen(false); await refresh(); })}>确认清空</button>{error && <p role="alert">{error}</p>}</CandidateDialog>}
  </section>;
}
