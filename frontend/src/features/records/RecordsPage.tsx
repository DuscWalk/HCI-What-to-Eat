import { useEffect, useRef, useState, type FormEvent } from 'react';
import { dateLabel, labels, request, type MemoryRecord, type Page, type RecordKind, type ShopHistory } from './records.api';
import { ensureSession } from '../../api/http';
import { ChevronDown, ChevronRight, Utensils, Store, X } from 'lucide-react';
import { Toast, useToast } from '../../components/Toast';
import { useTransientError } from '../../components/useTransientError';
import { PageHeader } from '../../components/PageHeader';
import { SettingToggle } from '../../components/controls';
import './records.css';

const recordDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });

function Pagination({ page, total, size, change }: { page: number; total: number; size: number; change: (page: number) => void }) {
  if (total <= size) return null;
  return <nav className="pagination" aria-label="分页">
    <button className="button button-ghost" disabled={page === 1} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} / {Math.max(1, Math.ceil(total / size))} 页</span>
    <button className="button button-ghost" disabled={page * size >= total} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}

function RecordEditor({ record, close, saved }: { record: MemoryRecord; close: () => void; saved: (deleted: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState(record.reason ?? '');
  const [use, setUse] = useState(record.useForRecommendation);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useTransientError();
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
      saved(deleting); close();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="app-dialog" ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="editor-title">
    <form onSubmit={submit}>
      <div className="app-dialog-heading"><h2 id="editor-title">{deleting ? '删除本次记录？' : '编辑记录'}</h2><button type="button" className="app-dialog-close" aria-label="关闭编辑" disabled={busy} onClick={close}><X size={20} /></button></div>
      <p className="muted">{record.shopNameSnapshot} · {dateLabel(record.occurredAt)}</p>
      <p className="dish-summary">{record.dishes.map(d => d.dishNameSnapshot).join('、') || '暂无菜品明细'}</p>
      {!deleting && <>
        <label className="field-label" htmlFor="memory-reason">备注选择原因<span>选填</span></label>
        <textarea id="memory-reason" rows={4} maxLength={200} value={reason} disabled={busy} onChange={e => { setError(''); setReason(e.target.value); }} placeholder="例如：配送快、价格合适" />
        <div className="character-count">{reason.length} / 200</div>
        <div className="consent-row"><SettingToggle title="用于个性化推荐" checked={use} disabled={busy} onChange={value => { setError(''); setUse(value); }} /></div>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions app-dialog-actions">
        {deleting ? <button type="button" className="button button-ghost" disabled={busy} onClick={() => setDeleting(false)}>返回编辑</button> : <button type="button" className="danger-text button button-quiet-danger" disabled={busy} onClick={() => setDeleting(true)}>删除本次记录</button>}
        <button className={`button ${deleting ? 'button-danger' : 'button-primary'}`} disabled={busy} type="submit">{busy ? '处理中…' : deleting ? '确认删除' : '保存修改'}</button>
      </div>
    </form>
  </dialog>;
}

function ShopDetails({ shop, changed }: { shop: ShopHistory; changed: (deleted: boolean) => void }) {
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
    {error ? <p role="alert" className="error">{error} <button onClick={() => setRevision(r => r + 1)}>重试</button></p> : !data ? <p role="status" className="muted">加载中…</p> : <>
      {data.items.map(record => <article className="memory" key={record.id}>
        <span className="dish-thumb" aria-hidden="true">
          <Utensils size={19} />
          {record.dishes[0]?.imageUrl && <img src={record.dishes[0].imageUrl} alt="" onError={e => { e.currentTarget.hidden = true; }} />}
          {record.dishes.length > 1 && <small>{record.dishes.length} 道</small>}
        </span>
        <div className="memory-content">
          <h3>{record.dishes.map(d => d.dishNameSnapshot).join('、') || '暂无菜品明细'}</h3>
          <div className="memory-meta">
            <span className={`kind ${record.kind.toLowerCase()}`}>{labels[record.kind]}</span>
            {record.platformCode && <span>{record.platformCode === 'MEITUAN' ? '美团' : '饿了么'}</span>}
            {!record.useForRecommendation && <span>不参与推荐</span>}
          </div>
          <time dateTime={record.occurredAt}>{dateLabel(record.occurredAt)}</time>
          {record.reason && <p className="reason">{record.reason}</p>}
        </div>
        <button className="edit-button button button-ghost" onClick={() => setEditing(record)}>编辑</button>
      </article>)}
      {!data.items.length && <p className="muted">暂无记录</p>}
      <Pagination page={page} total={data.total} size={10} change={setPage} />
    </>}
    {editing && <RecordEditor record={editing} close={() => setEditing(null)} saved={deleted => { setRevision(r => r + 1); changed(deleted); }} />}
  </div>;
}

export function RecordsPage({ onChooseShop, hasAccount = false }: { onChooseShop?: (shopId: string) => void; hasAccount?: boolean } = {}) {
  const [kind, setKind] = useState<RecordKind | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<ShopHistory> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (hasAccount) { setReady(true); return; }
    let ignore = false;
    setError('');
    ensureSession().then(() => { if (!ignore) setReady(true); })
      .catch(e => { if (!ignore) setError(e.message); });
    return () => { ignore = true; };
  }, [hasAccount, retry]);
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
  const { toast, notify, dismiss } = useToast();
  function refresh(deleted: boolean) {
    setRevision(r => r + 1);
    if (deleted) dismiss();
    else notify('success', '保存成功');
  }
  return <div className="records-view">
    <section id="records">
      <PageHeader title="我的记录" summary={data ? `${data.total} 家店` : undefined} />
      <section className="records-section" aria-labelledby="records-heading">
        <h2 id="records-heading" className="sr-only">历史店铺</h2>
        <div className="filters" role="group" aria-label="按记录类型筛选">{(['', 'SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED'] as const).map(value => <button className="filter-chip" key={value} aria-pressed={kind === value} onClick={() => { setKind(value); setPage(1); setOpen(null); }}>{value ? labels[value] : '全部记录'}</button>)}</div>
        {error ? <div className="state-panel" role="alert"><h3>加载失败</h3><p>{error}</p><button className="button button-ghost" onClick={() => { setRetry(r => r + 1); setRevision(r => r + 1); }}>重试</button></div> : !data ? <div className="state-panel" role="status">加载中…</div> : !data.items.length ? <div className="state-panel empty"><h3>{kind ? '暂无此类记录' : '暂无记录'}</h3></div> : <>
          <div className="shop-list">{data.items.map(shop => <section className="shop-card" key={shop.shopId}>
            <div className="shop-row">
              <button className="shop-summary" aria-expanded={open === shop.shopId} aria-controls={`details-${shop.shopId}`} onClick={() => setOpen(open === shop.shopId ? null : shop.shopId)}>
                <span className="shop-photo" aria-hidden="true">
                  <Store size={20} />
                  {shop.imageUrl && <img alt="" src={shop.imageUrl} onError={event => { event.currentTarget.hidden = true; }} />}
                </span>
                <span className="shop-info">
                  <span className="shop-title">
                    <strong>{shop.shopName}</strong>
                    {open !== shop.shopId && <time dateTime={shop.lastOccurredAt} title={dateLabel(shop.lastOccurredAt)}>
                      <span className="sr-only">最近记录</span>{recordDate.format(new Date(shop.lastOccurredAt))}
                    </time>}
                  </span>
                  <span className="shop-counts">
                    {shop.counts.selected > 0 && <span>选定 {shop.counts.selected} 次</span>}
                    {shop.counts.candidateNotSelected > 0 && <span>候选未选 {shop.counts.candidateNotSelected} 次</span>}
                    {shop.counts.previouslyOrdered > 0 && <span>曾点过 {shop.counts.previouslyOrdered} 次（模拟）</span>}
                  </span>
                </span>
                <ChevronDown className="expand-symbol" size={16} aria-hidden="true" />
              </button>
              {open === shop.shopId && onChooseShop && <button className="shop-again" onClick={() => onChooseShop(shop.shopId)}>
                重新选择这家店<ChevronRight size={14} aria-hidden="true" />
              </button>}
            </div>
            {open === shop.shopId && <div id={`details-${shop.shopId}`}><ShopDetails shop={shop} changed={refresh} /></div>}
          </section>)}</div>
          <Pagination page={page} total={data.total} size={10} change={p => { setPage(p); setOpen(null); }} />
        </>}
      </section>
    </section>
    <Toast toast={toast} onDismiss={dismiss} />
  </div>;
}
