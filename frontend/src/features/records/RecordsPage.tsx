import { useEffect, useRef, useState, type FormEvent } from 'react';
import { dateLabel, labels, request, type MemoryRecord, type Page, type RecordKind, type ShopHistory } from './records.api';
import { ensureSession } from '../../api/http';
import { Plus, Minus, X } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { SettingToggle } from '../../components/controls';
import { Toast, useToast } from '../../components/Toast';
import './records.css';

function Pagination({ page, total, size, change }: { page: number; total: number; size: number; change: (page: number) => void }) {
  if (total <= size) return null;
  return <nav className="pagination" aria-label="分页">
    <button className="button button-ghost" disabled={page === 1} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} / {Math.max(1, Math.ceil(total / size))} 页</span>
    <button className="button button-ghost" disabled={page * size >= total} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}

function RecordEditor({ record, close, saved }: { record: MemoryRecord; close: () => void; saved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState(record.reason ?? '');
  const [use, setUse] = useState(record.useForRecommendation);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); previous?.focus(); };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (deleting) await request(`/records/${record.id}`, { method: 'DELETE' });
      else await request(`/records/${record.id}`, { method: 'PATCH', body: { reason: reason || null, useForRecommendation: use } });
      saved(); close();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="app-dialog" ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="editor-title">
    <form onSubmit={submit}>
      <div className="app-dialog-heading"><h2 id="editor-title">{deleting ? '删除本次记录？' : '编辑记录'}</h2><button type="button" className="app-dialog-close" aria-label="关闭编辑" disabled={busy} onClick={close}><X size={20} /></button></div>
      <p className="muted">{record.shopNameSnapshot} · {dateLabel(record.occurredAt)}</p>
      <p className="dish-summary">{record.dishes.map(d => d.dishNameSnapshot).join('、') || '未记录菜品明细'}</p>
      {deleting ? <p className="delete-explanation">本次记录及菜品将一并删除。</p> : <>
        <label className="field-label" htmlFor="memory-reason">选择原因<span>选填</span></label>
        <textarea id="memory-reason" rows={4} maxLength={200} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} placeholder="如：赶时间" />
        <div className="character-count">{reason.length} / 200</div>
        <div className="consent-row"><SettingToggle title="用于推荐" checked={use} disabled={busy} onChange={setUse} /></div>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions app-dialog-actions">
        {deleting ? <button type="button" className="button button-ghost" disabled={busy} onClick={() => setDeleting(false)}>返回编辑</button> : <button type="button" className="danger-text button button-quiet-danger" disabled={busy} onClick={() => setDeleting(true)}>删除本次记录</button>}
        <button className={`button ${deleting ? 'button-danger' : 'button-primary'}`} disabled={busy} type="submit">{busy ? '处理中…' : deleting ? '确认删除' : '保存修改'}</button>
      </div>
    </form>
  </dialog>;
}

function ShopDetails({ shop, changed, onChooseShop }: { shop: ShopHistory; changed: () => void; onChooseShop?: (shopId: string) => void }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page<MemoryRecord> | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<MemoryRecord | null>(null);
  useEffect(() => {
    let ignore = false;
    setData(null); setError('');
    request<Page<MemoryRecord>>(`/records?shopId=${shop.shopId}&page=${page}&pageSize=10`)
      .then(result => {
        if (ignore) return;
        if (!result.items.length && page > 1) setPage(page - 1);
        else setData(result);
      }).catch(e => { if (!ignore) setError(e.message); });
    return () => { ignore = true; };
  }, [shop.shopId, page, revision]);
  return <div className="shop-details">
    {onChooseShop && <p className="shop-again"><button className="button button-ghost" onClick={() => onChooseShop(shop.shopId)}>重新选择这家店</button></p>}
    {error ? <p role="alert" className="error">{error} <button onClick={() => setRevision(r => r + 1)}>重试</button></p> : !data ? <p role="status" className="muted">加载中…</p> : <>
      {data.items.map(record => <article className="memory" key={record.id}>
        <div className="memory-marker" aria-hidden="true" />
        <div className="memory-content">
          <div className="memory-topline"><span className={`kind ${record.kind.toLowerCase()}`}>{labels[record.kind]}</span><time dateTime={record.occurredAt}>{dateLabel(record.occurredAt)}</time></div>
          <ul className="dishes">{record.dishes.map(d => <li key={d.dishId}>{d.dishNameSnapshot}</li>)}</ul>
          {!record.dishes.length && <p className="muted">未记录菜品明细</p>}
          <div className="memory-meta">{record.platformCode && <span>{record.platformCode === 'MEITUAN' ? '美团' : '饿了么'}</span>}{!record.useForRecommendation && <span>不用于推荐</span>}</div>
          {record.reason && <p className="reason">“{record.reason}”</p>}
          <button className="edit-button" onClick={() => setEditing(record)}>编辑</button>
        </div>
      </article>)}
      {!data.items.length && <p className="muted">暂无记录</p>}
      <Pagination page={page} total={data.total} size={10} change={setPage} />
    </>}
    {editing && <RecordEditor record={editing} close={() => setEditing(null)} saved={() => { setRevision(r => r + 1); changed(); }} />}
  </div>;
}

export function RecordsPage({ onChooseShop }: { onChooseShop?: (shopId: string) => void } = {}) {
  const [kind, setKind] = useState<RecordKind | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<ShopHistory> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [revision, setRevision] = useState(0);
  const { toast, notify, dismiss } = useToast();
  useEffect(() => {
    let ignore = false;
    setError('');
    ensureSession().then(() => { if (!ignore) setReady(true); })
      .catch(e => { if (!ignore) setError(e.message); });
    return () => { ignore = true; };
  }, [retry]);
  useEffect(() => {
    if (!ready) return;
    let ignore = false;
    setError(''); setData(null);
    request<Page<ShopHistory>>(`/records/shops?page=${page}&pageSize=10${kind ? `&kind=${kind}` : ''}`)
      .then(result => {
        if (ignore) return;
        if (!result.items.length && page > 1) setPage(page - 1);
        else setData(result);
      }).catch(e => { if (!ignore) setError(e.message); });
    return () => { ignore = true; };
  }, [ready, kind, page, revision]);
  function refresh() { notify('success', '已更新'); setRevision(r => r + 1); }
  return <div className="records-view">
    <section id="records">
      <PageHeader title="我的记录" summary={data ? `${data.total} 家店` : undefined} />
      <section className="records-section" aria-labelledby="records-heading">
        <h2 id="records-heading" className="sr-only">历史店铺</h2>
        <div className="filters" role="group" aria-label="按记录类型筛选">{(['', 'SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED'] as const).map(value => <button className="filter-chip" key={value} aria-pressed={kind === value} onClick={() => { setKind(value); setPage(1); setOpen(null); dismiss(); }}>{value ? labels[value] : '全部记录'}</button>)}</div>
        {error ? <div className="state-panel" role="alert"><h3>加载失败</h3><p>{error}</p><button className="button button-ghost" onClick={() => { setRetry(r => r + 1); setRevision(r => r + 1); }}>重试</button></div> : !data ? <div className="state-panel" role="status">加载中…</div> : !data.items.length ? <div className="state-panel empty"><h3>{kind ? '暂无此类记录' : '暂无记录'}</h3></div> : <>
          <div className="shop-list">{data.items.map((shop, index) => <section className="shop-card" key={shop.shopId}>
            <button className="shop-summary" aria-expanded={open === shop.shopId} aria-controls={`details-${shop.shopId}`} onClick={() => setOpen(open === shop.shopId ? null : shop.shopId)}>
              <span className="shop-number" aria-hidden="true">{String((page - 1) * 10 + index + 1).padStart(2, '0')}</span>
              <span className="shop-info"><strong>{shop.shopName}</strong><span className="shop-counts">{shop.counts.selected > 0 && <span>选定 {shop.counts.selected} 次</span>}{shop.counts.candidateNotSelected > 0 && <span>候选未选 {shop.counts.candidateNotSelected} 次</span>}{shop.counts.previouslyOrdered > 0 && <span>曾点过 {shop.counts.previouslyOrdered} 次（模拟）</span>}</span><span className="last-time">最近记录 · {dateLabel(shop.lastOccurredAt)}</span></span>
              <span className="expand-symbol" aria-hidden="true">{open === shop.shopId ? <Minus size={20} /> : <Plus size={20} />}</span>
            </button>
            {open === shop.shopId && <div id={`details-${shop.shopId}`}><ShopDetails shop={shop} changed={refresh} onChooseShop={onChooseShop} /></div>}
          </section>)}</div>
          <Pagination page={page} total={data.total} size={10} change={p => { setPage(p); setOpen(null); }} />
        </>}
      </section>
    </section>
    <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismiss} />
  </div>;
}
