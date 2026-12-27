import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { dateLabel, labels, request, type MemoryRecord, type Page, type ShopHistory } from './records.api';
import { PullRefresh } from '../../components/PullRefresh';
import { useRemoteData } from '../../useRemoteData';
import { forgetPickedRecord } from '../../candidatePick';
import { apiRequest, ensureSession } from '../../api/http';
import { Calendar, ChevronDown, ChevronRight, Utensils, Store, X } from 'lucide-react';
import { Toast, useToast } from '../../components/Toast';
import { useTransientError } from '../../components/useTransientError';
import { MenuImage } from '../../components/MenuImage';
import { PageHeader } from '../../components/PageHeader';
import { SegmentedControl, SettingToggle } from '../../components/controls';
import './records.css';

const recordDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
const visibleKinds = ['', 'SELECTED', 'CANDIDATE_NOT_SELECTED'] as const;
type RecordFilter = (typeof visibleKinds)[number];
const filterOptions = visibleKinds.map(value => ({ value, label: value ? labels[value] : '全部记录' }));
const timeRanges = [
  { value: 'ALL', label: '全部' },
  { value: 'TODAY', label: '今天' },
  { value: '3D', label: '近3天' },
  { value: '7D', label: '近7天' },
] as const;
type TimeRange = (typeof timeRanges)[number]['value'] | 'CUSTOM';
function rangeStartIso(range: Exclude<TimeRange, 'CUSTOM'>): string {
  if (range === 'ALL') return '';
  const now = new Date();
  if (range === 'TODAY') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const days = range === '3D' ? 3 : 7;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}
function localDateBounds(startDate: string, endDate: string): { from: string; to: string } {
  const [a, b] = startDate && endDate && startDate > endDate ? [endDate, startDate] : [startDate, endDate];
  const parse = (ymd: string, endOfDay: boolean) => {
    const [y, m, d] = ymd.split('-').map(Number);
    if (!y || !m || !d) return '';
    return (endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0)).toISOString();
  };
  return { from: a ? parse(a, false) : '', to: b ? parse(b, true) : '' };
}
function shortDate(ymd: string) {
  return ymd.slice(5).replace('-', '/');
}
const historyFilter = (kind: RecordFilter, from: string, to: string) =>
  `${kind ? `&kind=${kind}` : ''}&source=USER_ACTION${from ? `&from=${encodeURIComponent(from)}` : ''}${to ? `&to=${encodeURIComponent(to)}` : ''}`;

function Pagination({ page, total, size, change }: { page: number; total: number; size: number; change: (page: number) => void }) {
  if (total <= size) return null;
  return <nav className="pagination" aria-label="分页">
    <button className="button button-ghost" disabled={page === 1} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} / {Math.max(1, Math.ceil(total / size))} 页</span>
    <button className="button button-ghost" disabled={page * size >= total} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}

function RecordEditor({ record, accountId, close, saved }: { record: MemoryRecord; accountId?: string; close: () => void; saved: (deleted: boolean) => void }) {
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
      if (deleting) { await request(`/records/${record.id}`, { method: 'DELETE' }); forgetPickedRecord(accountId, record.id); }
      else {
        const body = record.kind === 'CANDIDATE_NOT_SELECTED'
          ? { reason: reason || null }
          : { reason: reason || null, useForRecommendation: use };
        await request(`/records/${record.id}`, { method: 'PATCH', body });
      }
      saved(deleting); close();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="app-dialog" ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="editor-title">
    <form onSubmit={submit}>
      <div className="app-dialog-heading"><h2 id="editor-title">{deleting ? '删除本次记录？' : '编辑记录'}</h2><button type="button" className="app-dialog-close" aria-label="关闭编辑" disabled={busy} onClick={close}><X size={20} /></button></div>
      <p className="muted">{record.shopNameSnapshot} · {dateLabel(record.occurredAt)}</p>
      <p className="dish-summary">{record.dishes.map(d => d.dishNameSnapshot).join('、') || '暂无菜品明细'}</p>
      {deleting ? (
        record.kind === 'SELECTED' && <p className="delete-note">删除后将同步移除本次决策关联的候选未选记录。</p>
      ) : <>
        <label className="field-label" htmlFor="memory-reason">备注选择原因<span>选填</span></label>
        <textarea id="memory-reason" rows={4} maxLength={200} value={reason} disabled={busy} onChange={e => { setError(''); setReason(e.target.value); }} placeholder="例如：配送快、价格合适" />
        <div className="character-count">{reason.length} / 200</div>
        {record.kind !== 'CANDIDATE_NOT_SELECTED' && (
          <div className="consent-row">
            <SettingToggle
              title="用于个性化推荐"
              checked={use}
              disabled={busy}
              onChange={value => { setError(''); setUse(value); }}
            />
          </div>
        )}
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions app-dialog-actions">
        {deleting ? <button type="button" className="button button-ghost" disabled={busy} onClick={() => setDeleting(false)}>返回编辑</button> : <button type="button" className="danger-text button button-quiet-danger" disabled={busy} onClick={() => setDeleting(true)}>删除本次记录</button>}
        <button className={`button ${deleting ? 'button-danger' : 'button-primary'}`} disabled={busy} type="submit">{busy ? '处理中…' : deleting ? '确认删除' : '保存修改'}</button>
      </div>
    </form>
  </dialog>;
}

function ShopDetails({ shop, kind, from, to, accountId, changed, revision }: {
  shop: ShopHistory; kind: RecordFilter; from: string; to: string; accountId?: string; changed: (deleted: boolean) => void; revision: number;
}) {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<MemoryRecord | null>(null);
  const path = `/records?shopId=${shop.shopId}&page=${page}&pageSize=10${historyFilter(kind, from, to)}`;
  const { data, error, retry } = useRemoteData(path, true, signal => apiRequest<Page<MemoryRecord>>(path, { signal }), revision);
  useEffect(() => {
    if (data && !data.items.length && page > 1) setPage(page - 1);
  }, [data, page]);
  return <div className="shop-details">
    {error && <p role="alert" className="error">{error} <button onClick={retry}>重试</button></p>}
    {!data ? !error && <p role="status" className="muted">加载中…</p> : <>
      {data.items.map(record => <article className="memory" key={record.id}>
        <span className="dish-thumb" aria-hidden="true">
          <Utensils size={19} />
          {record.dishes[0]?.imageUrl && <MenuImage src={record.dishes[0].imageUrl} alt="" hideOnError />}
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
    {editing && <RecordEditor record={editing} accountId={accountId} close={() => setEditing(null)} saved={changed} />}
  </div>;
}

export function RecordsPage({ onChooseShop, hasAccount = false, accountId, refreshSurface }: {
  onChooseShop?: (shopId: string) => void; hasAccount?: boolean; accountId?: string; refreshSurface?: RefObject<HTMLElement>;
} = {}) {
  const [kind, setKind] = useState<RecordFilter>('');
  const [timeRange, setTimeRange] = useState<TimeRange>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [startDraft, setStartDraft] = useState('');
  const [endDraft, setEndDraft] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const path = `/records/shops?page=${page}&pageSize=10${historyFilter(kind, from, to)}`;
  const { data, status, error, retry } = useRemoteData(path, true, async signal => {
    if (!hasAccount) await ensureSession();
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return apiRequest<Page<ShopHistory>>(path, { signal });
  }, revision);
  useEffect(() => {
    if (data && !data.items.length && page > 1) setPage(page - 1);
  }, [data, page]);
  const { toast, notify, dismiss } = useToast();
  function refresh(deleted: boolean) {
    setRevision(r => r + 1);
    notify('success', deleted ? '已删除记录' : '保存成功');
  }
  function selectTimeRange(next: Exclude<TimeRange, 'CUSTOM'>) {
    setTimeRange(next);
    setFrom(rangeStartIso(next));
    setTo('');
    setDatePickerOpen(false);
    setPage(1);
    setOpen(null);
  }
  function applyCustomDate(event: FormEvent) {
    event.preventDefault();
    if (!startDraft && !endDraft) { selectTimeRange('ALL'); return; }
    const bounds = localDateBounds(startDraft, endDraft);
    setTimeRange('CUSTOM');
    setFrom(bounds.from);
    setTo(bounds.to);
    setDatePickerOpen(false);
    setPage(1);
    setOpen(null);
  }
  const customDateLabel = timeRange === 'CUSTOM'
    ? (startDraft && endDraft
      ? (startDraft === endDraft ? shortDate(startDraft) : `${shortDate(startDraft)}–${shortDate(endDraft)}`)
      : startDraft ? `${shortDate(startDraft)}起` : `至${shortDate(endDraft)}`)
    : '自选日期';
  return <div className="records-view">
    <PullRefresh surface={refreshSurface} loading={status === 'loading'} failed={Boolean(data && error)}
      onRefresh={() => setRevision(r => r + 1)} />
    <section id="records">
      <PageHeader title="我的记录" summary={data ? `${data.total} 家店` : undefined} />
      <section className="records-section" aria-labelledby="records-heading">
        <h2 id="records-heading" className="sr-only">历史店铺</h2>
        <div className="filters">
          <SegmentedControl
            label="按记录类型筛选"
            value={kind}
            options={filterOptions}
            onChange={value => { setKind(value); setPage(1); setOpen(null); }}
          />
          <div className="time-filters" role="group" aria-label="按时间筛选">
            {timeRanges.map(option => (
              <button
                key={option.value}
                type="button"
                className="time-chip"
                aria-pressed={timeRange === option.value}
                onClick={() => selectTimeRange(option.value)}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              className="time-chip time-chip--custom"
              aria-expanded={datePickerOpen}
              aria-pressed={timeRange === 'CUSTOM'}
              onClick={() => setDatePickerOpen(prev => !prev)}
            >
              <Calendar size={13} aria-hidden="true" />
              <span>{customDateLabel}</span>
            </button>
          </div>
          {datePickerOpen && (
            <form className="custom-date-panel" onSubmit={applyCustomDate}>
              <div className="custom-date-inputs">
                <label className="date-field" onClick={e => { const input = e.currentTarget.querySelector('input'); try { input?.showPicker?.(); } catch { /* ignore */ } }}>
                  <span className={startDraft ? 'date-field-value' : 'date-field-placeholder'}>{startDraft || '开始日期'}</span>
                  <input type="date" aria-label="开始日期" value={startDraft} onChange={e => setStartDraft(e.target.value)} />
                </label>
                <span className="custom-date-sep" aria-hidden="true">至</span>
                <label className="date-field" onClick={e => { const input = e.currentTarget.querySelector('input'); try { input?.showPicker?.(); } catch { /* ignore */ } }}>
                  <span className={endDraft ? 'date-field-value' : 'date-field-placeholder'}>{endDraft || '结束日期'}</span>
                  <input type="date" aria-label="结束日期" value={endDraft} onChange={e => setEndDraft(e.target.value)} />
                </label>
              </div>
              <div className="custom-date-actions">
                <button type="button" className="button button-ghost" onClick={() => { setStartDraft(''); setEndDraft(''); selectTimeRange('ALL'); }}>清空</button>
                <button type="submit" className="button button-primary">确定</button>
              </div>
            </form>
          )}
        </div>
        {error && !data ? <div className="state-panel" role="alert"><h3>加载失败</h3><p>{error}</p><button className="button button-ghost" onClick={retry}>重试</button></div> : !data ? <div className="state-panel" role="status">加载中…</div> : !data.items.length ? <div className="state-panel empty"><h3>{timeRange !== 'ALL' ? '该时间段暂无记录' : kind ? '暂无此类记录' : '暂无记录'}</h3></div> : <>
          <div className="shop-list">{data.items.map(shop => <section className="shop-card" key={shop.shopId}>
            <div className={`shop-row${open === shop.shopId ? ' shop-row--open' : ''}`}>
              <button className="shop-summary" aria-expanded={open === shop.shopId} aria-controls={`details-${shop.shopId}`} onClick={() => setOpen(open === shop.shopId ? null : shop.shopId)}>
                <span className="shop-photo" aria-hidden="true">
                  <Store size={20} />
                  {shop.imageUrl && <MenuImage src={shop.imageUrl} alt="" hideOnError />}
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
                  </span>
                </span>
                <ChevronDown className="expand-symbol" size={16} aria-hidden="true" />
              </button>
              {open === shop.shopId && onChooseShop && <button className="shop-again" onClick={() => onChooseShop(shop.shopId)}>
                重新选择这家店<ChevronRight size={14} aria-hidden="true" />
              </button>}
            </div>
            {open === shop.shopId && <div id={`details-${shop.shopId}`}><ShopDetails shop={shop} kind={kind} from={from} to={to} accountId={accountId} changed={refresh} revision={revision} /></div>}
          </section>)}</div>
          <Pagination page={page} total={data.total} size={10} change={p => { setPage(p); setOpen(null); }} />
        </>}
      </section>
    </section>
    <Toast toast={toast} onDismiss={dismiss} />
  </div>;
}
