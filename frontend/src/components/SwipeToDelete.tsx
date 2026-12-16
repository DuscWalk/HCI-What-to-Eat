import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

type SwipeHandlers = {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
};

/**
 * 横向拖动手势。纵向移动交给页面滚动（元素需设 touch-action: pan-y），
 * 横向移动超过 8px 才接管；拖动结束后吞掉随之而来的那次点击，免得误触按钮。
 * onEnd 的 velocity 单位为 px/ms，负数表示向左甩。
 */
export function useHorizontalSwipe({ onMove, onEnd, enabled = true }: {
  onMove: (dx: number) => void;
  onEnd: (dx: number, velocity: number) => void;
  enabled?: boolean;
}): SwipeHandlers {
  const gesture = useRef<{ id: number; x: number; y: number; mode: 'pending' | 'drag' | 'scroll'; lastX: number; lastT: number; velocity: number } | null>(null);
  const swallowClick = useRef(false);

  function finish(event: PointerEvent<HTMLElement>, cancelled: boolean) {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    if (g.mode !== 'drag') return;
    if (!cancelled) {
      swallowClick.current = true;
      window.setTimeout(() => { swallowClick.current = false; }, 0);
    }
    onEnd(cancelled ? 0 : event.clientX - g.x, cancelled ? 0 : g.velocity);
  }

  return {
    onPointerDown(event) {
      if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, mode: 'pending', lastX: event.clientX, lastT: event.timeStamp, velocity: 0 };
    },
    onPointerMove(event) {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const dx = event.clientX - g.x;
      const dy = event.clientY - g.y;
      if (g.mode === 'pending') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        g.mode = Math.abs(dx) > Math.abs(dy) ? 'drag' : 'scroll';
        if (g.mode === 'drag') event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      if (g.mode !== 'drag') return;
      // 采样间隔太短时时间戳不可靠（真机指针事件至少隔约 8ms），不据此算速度。
      const dt = event.timeStamp - g.lastT;
      if (dt >= 4) {
        g.velocity = (event.clientX - g.lastX) / dt;
        g.lastX = event.clientX;
        g.lastT = event.timeStamp;
      }
      onMove(dx);
    },
    onPointerUp: (event) => finish(event, false),
    onPointerCancel: (event) => finish(event, true),
    onClickCapture(event) {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

const ACTION_WIDTH = 80;

/**
 * 左划删除：内容跟手左移，露出右侧红色“删除”按钮，点按钮才删除。
 * 划开后点内容或点别处会合上；键盘 Tab 到删除按钮时自动划开。
 */
export function SwipeToDelete({ label, onDelete, disabled = false, className = '', children }: {
  label: string;
  onDelete: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const base = open ? -ACTION_WIDTH : 0;
  const swipe = useHorizontalSwipe({
    enabled: !disabled,
    onMove: (dx) => setDrag(Math.min(0, Math.max(-ACTION_WIDTH * 1.25, base + dx))),
    onEnd: (dx, velocity) => {
      const end = base + dx;
      setOpen(velocity < -0.4 || (velocity <= 0.4 && end < -ACTION_WIDTH / 2));
      setDrag(null);
    },
  });

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (!row.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function onContentClick(event: MouseEvent<HTMLElement>) {
    swipe.onClickCapture(event);
    if (event.isPropagationStopped() || !open) return;
    // 已划开时点内容只合上，不触发内容里的操作。
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  }
  function onDeleteBlur(event: FocusEvent<HTMLButtonElement>) {
    if (!row.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
  }

  return <div ref={row} className={`swipe-row ${open ? 'is-open' : ''} ${drag !== null ? 'is-swiping' : ''} ${className}`}
    onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
    <div className="swipe-content" style={{ transform: `translateX(${drag ?? base}px)` }}
      onPointerDown={swipe.onPointerDown} onPointerMove={swipe.onPointerMove} onPointerUp={swipe.onPointerUp}
      onPointerCancel={swipe.onPointerCancel} onClickCapture={onContentClick}>
      {children}
    </div>
    <button type="button" className="swipe-delete" aria-label={label} disabled={disabled}
      onFocus={() => setOpen(true)} onBlur={onDeleteBlur} onClick={onDelete}>删除</button>
  </div>;
}
