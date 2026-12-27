import { Dices, ExternalLink, Store, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DisplayDish, DisplayShop } from '../api/discovery';
import { MenuImage } from '../components/MenuImage';
import { money } from './format';

type PoolEntry = { shop: DisplayShop; dish: DisplayDish };

const QUIPS = [
  '命运替你翻牌了',
  '别纠结，就吃这口',
  '盲盒开出今日好运',
  '这一顿交给天意',
  '随手一抽，居然不错',
];

function pickRandom(pool: PoolEntry[], avoidDishId?: string): PoolEntry | null {
  if (!pool.length) return null;
  const candidates = pool.length > 1 && avoidDishId ? pool.filter(entry => entry.dish.id !== avoidDishId) : pool;
  return candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0]!;
}

const BUBBLE_LINES = ['吃啥呀?', '好纠结…', '抽一顿?'] as const;
const BLINDBOX_PREF_KEY = 'wte.showBlindBox';
const BLINDBOX_PREF_EVENT = 'wte:blindbox-pref';

function prefKey(accountId?: string | null) {
  return accountId ? `${BLINDBOX_PREF_KEY}.${accountId}` : BLINDBOX_PREF_KEY;
}

export function readShowBlindBox(accountId?: string | null): boolean {
  try {
    return localStorage.getItem(prefKey(accountId)) === '1';
  } catch {
    return false;
  }
}

export function saveShowBlindBox(accountId: string | null | undefined, show: boolean) {
  try {
    localStorage.setItem(prefKey(accountId), show ? '1' : '0');
  } catch { /* 存储受限时仅当前会话生效 */ }
  window.dispatchEvent(new Event(BLINDBOX_PREF_EVENT));
}

export function useShowBlindBox(accountId?: string | null): boolean {
  const [show, setShow] = useState(() => readShowBlindBox(accountId));
  useEffect(() => {
    const sync = () => setShow(readShowBlindBox(accountId));
    sync();
    window.addEventListener(BLINDBOX_PREF_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(BLINDBOX_PREF_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [accountId]);
  return show;
}

/** 首页标题与排序之间：一手扶额低头思考、一手看手机慢踱步的盲盒小人。 */
export function BlindBoxRunner({ onOpen, disabled = false }: { onOpen: () => void; disabled?: boolean }) {
  const [lineIndex, setLineIndex] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      setLineIndex(prev => (prev + 1) % BUBBLE_LINES.length);
    }, 11000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <button
      type="button"
      className="blindbox-runner"
      disabled={disabled}
      onClick={onOpen}
      aria-label="随手抽一顿盲盒"
      title="纠结吃啥？点我随手抽一顿"
    >
      <span className="blindbox-track" aria-hidden="true">
        <span className="blindbox-actor">
          <span className="blindbox-bubble" key={lineIndex}>{BUBBLE_LINES[lineIndex]}</span>
          <span className="blindbox-runner-body">
            <svg className="blindbox-figure" viewBox="0 0 36 34" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              {/* 地面投影 */}
              <ellipse className="blindbox-shadow" cx="15" cy="31.2" rx="6" ry="1.5" fill="rgba(18, 18, 20, 0.13)" stroke="none" />
              {/* 后腿 & 前腿（小步慢踱） */}
              <path className="blindbox-leg-b" d="M14.3 20.6 l-1.1 4.8 l-0.6 4.4" />
              <path className="blindbox-leg-f" d="M14.9 20.6 l1.3 4.8 l-0.2 4.4" />
              {/* 背后轻松背着的一只手（留出负空间，不糊成一坨） */}
              <path d="M14.6 14.2 l-3.2 2.4 l1.6 2.2" />
              {/* 微弓的思考躯干 */}
              <path className="blindbox-torso" d="M15.6 11.8 Q14 16 14.6 20.6" />
              {/* 前方低头捧手机的手 */}
              <g className="blindbox-arm-phone">
                <path d="M15.4 14.6 l4 2.2 l3.2 -1.2" />
                <rect x="22.2" y="10.8" width="4.4" height="6.8" rx="1.1" transform="rotate(18 24.4 14.2)" fill="#fff8d6" stroke="currentColor" strokeWidth="1.4" />
              </g>
              {/* 干净的黄色小脑袋（无多余遮挡线） */}
              <g className="blindbox-head-group">
                <circle cx="16.4" cy="7.6" r="4.2" fill="var(--brand)" />
                <circle cx="15" cy="6.1" r="1" fill="#fff8d6" stroke="none" />
                <circle cx="18.3" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
              </g>
            </svg>
          </span>
        </span>
      </span>
    </button>
  );
}

/** 纯娱乐、无限次随机抽一餐的盲盒弹窗（不写记录，可直接跳转门店或进店看看）。 */
export function BlindBoxDialog({
  shops,
  onClose,
  onInspect,
}: {
  shops: DisplayShop[];
  onClose: () => void;
  onInspect: (shop: DisplayShop, dishId: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const timerRef = useRef<number[]>([]);
  const pool = useMemo<PoolEntry[]>(
    () => shops.flatMap(shop => shop.dishes.map(dish => ({ shop, dish }))),
    [shops],
  );
  const [entry, setEntry] = useState<PoolEntry | null>(() => pickRandom(pool));
  const [rolling, setRolling] = useState(false);
  const [quip, setQuip] = useState(() => QUIPS[Math.floor(Math.random() * QUIPS.length)]!);

  function clearTimers() {
    for (const id of timerRef.current) window.clearTimeout(id);
    timerRef.current = [];
  }

  function roll(avoidDishId?: string) {
    if (!pool.length) return;
    clearTimers();
    const finalPick = pickRandom(pool, avoidDishId);
    const nextQuip = QUIPS[Math.floor(Math.random() * QUIPS.length)]!;
    if (pool.length === 1) {
      setEntry(finalPick);
      setQuip(nextQuip);
      setRolling(false);
      return;
    }
    setRolling(true);
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      timerRef.current.push(window.setTimeout(() => {
        setEntry(pickRandom(pool));
      }, i * 80));
    }
    timerRef.current.push(window.setTimeout(() => {
      setEntry(finalPick);
      setQuip(nextQuip);
      setRolling(false);
    }, steps * 80 + 40));
  }

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    node?.showModal();
    roll();
    return () => {
      clearTimers();
      node?.close();
      previous?.focus();
    };
  }, []);

  const url = entry?.shop.storefrontUrl;

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog blindbox-dialog"
      aria-labelledby="blindbox-title"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === dialogRef.current) onClose(); }}
    >
      <div className="app-dialog-heading">
        <h2 id="blindbox-title">{rolling ? '盲盒摇一摇…' : quip}</h2>
        <button type="button" className="app-dialog-close" aria-label="关闭盲盒" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {entry ? (
        <div className={`blindbox-card${rolling ? ' is-rolling' : ''}`}>
          <div className="blindbox-photo">
            <MenuImage className="food-photo" src={entry.dish.image} alt={entry.dish.name} />
          </div>
          <div className="blindbox-info">
            <h3>{entry.dish.name}</h3>
            <p className="blindbox-shop">{entry.shop.name}</p>
            <div className="blindbox-meta">
              <strong>{entry.dish.price == null ? '看店内价' : `¥${money(entry.dish.price)}`}</strong>
              {entry.shop.eta != null && <span>约 {entry.shop.eta} 分钟</span>}
            </div>
          </div>
        </div>
      ) : (
        <p className="blindbox-empty">暂无可抽取的菜品</p>
      )}
      <div className="blindbox-actions">
        <button type="button" className="button button-ghost" disabled={rolling || !pool.length} onClick={() => roll(entry?.dish.id)}>
          <Dices size={16} aria-hidden="true" />再抽一次
        </button>
        {entry && (
          <button
            type="button"
            className={`button ${url ? 'button-ghost' : 'button-primary'}`}
            disabled={rolling}
            onClick={() => { onClose(); onInspect(entry.shop, entry.dish.id); }}
          >
            <Store size={15} aria-hidden="true" />进店看看
          </button>
        )}
        {entry && url && (
          <a
            className={`button button-primary${rolling ? ' is-disabled' : ''}`}
            href={rolling ? undefined : url}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={rolling || undefined}
          >
            直接去吃<ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </div>
    </dialog>
  );
}
