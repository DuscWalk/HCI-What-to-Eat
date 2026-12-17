import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const HOLD_MS = 300;
const SLOP = 9;

type Drag = { from: number; to: number; pitch: number; width: number; height: number; left: number; top: number };
type Press = {
  pointer: number; startX: number; startY: number; x: number; y: number; scroll: number;
  timer: number; frame?: number; scrolling: boolean;
  from: number; boxes: DOMRect[]; pitch: number;
};

/** 拖动时只移动相邻卡片的视觉位置；松手才提交一次完整顺序。 */
export function useGroupDrag(enabled: boolean, onMove?: (from: number, to: number) => void) {
  const strip = useRef<HTMLDivElement>(null);
  const press = useRef<Press>();
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<Drag>();

  // 松手后，仍在让位的卡片和悬浮卡片从当前屏幕位置平滑过渡到最终位置。
  const landing = useRef<Map<HTMLElement, { left: number; top: number }>>();
  useLayoutEffect(() => {
    if (drag || !landing.current) return;
    for (const [slot, start] of landing.current) {
      const end = slot.getBoundingClientRect();
      const x = start.left - end.left, y = start.top - end.top;
      if (Math.abs(x) + Math.abs(y) < 1) continue;
      slot.animate?.([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }],
        { duration: 180, easing: 'cubic-bezier(.2,.8,.25,1)' });
    }
    landing.current = undefined;
  }, [drag]);

  function clear() {
    const p = press.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    if (p.frame !== undefined) window.cancelAnimationFrame(p.frame);
    press.current = undefined;
    setDrag(undefined);
  }
  useEffect(() => {
    if (!enabled) return;
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') clear(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', clear);
      clear();
    };
  }, [enabled]);

  // 始终按按下时的卡片中心判定，避免宽度不同的分组在交换位置后反复跳动。
  function preview(p: Press, row: HTMLElement): Drag {
    const { left, top, width, height } = p.boxes[p.from]!;
    const dx = p.x - p.startX;
    const center = left + width / 2 + dx + row.scrollLeft - p.scroll;
    const to = p.boxes.filter((box, i) => i !== p.from && center > box.left + box.width / 2).length;
    return { from: p.from, to, pitch: p.pitch, width, height, left: left + dx, top: top + p.y - p.startY - 9 };
  }

  function down(e: PointerEvent<HTMLButtonElement>, from: number) {
    const row = strip.current;
    if (!enabled || !row || press.current || e.button !== 0 || e.isPrimary === false) return;
    suppressClick.current = false;
    const slots = Array.from(row.querySelectorAll<HTMLElement>('.group-tab-slot'));
    const boxes = slots.map(slot => slot.getBoundingClientRect());
    const slot = slots[from]!;
    // 下一项也可能是“+”，它只用于测距，不参与排序。
    const pitch = slot.nextElementSibling!.getBoundingClientRect().left - boxes[from]!.left;
    const p: Press = { pointer: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      scroll: row.scrollLeft, from, boxes, pitch, scrolling: false, timer: 0 };
    press.current = p;
    e.currentTarget.setPointerCapture?.(p.pointer);
    function followEdge() {
      if (press.current !== p || !row) return;
      const { left, right } = row.getBoundingClientRect();
      const edge = Math.max(0, p.x - right + 32) - Math.max(0, left + 32 - p.x);
      if (edge && Math.abs(p.x - p.startX) > SLOP) {
        const before = row.scrollLeft;
        row.scrollLeft += Math.sign(edge) * Math.min(9, Math.ceil(Math.abs(edge) / 4));
        if (row.scrollLeft !== before) setDrag(preview(p, row));
      }
      p.frame = window.requestAnimationFrame(followEdge);
    }
    p.timer = window.setTimeout(() => {
      suppressClick.current = true;
      setDrag(preview(p, row));
      followEdge();
    }, HOLD_MS);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.pointer !== e.pointerId) return;
    p.x = e.clientX; p.y = e.clientY;
    if (p.frame !== undefined) {
      setDrag(preview(p, e.currentTarget));
    } else if (p.scrolling || Math.hypot(p.x - p.startX, p.y - p.startY) > SLOP) {
      // 未长按就横划：只滚动标签栏，不切换分组。
      window.clearTimeout(p.timer);
      p.scrolling = true;
      suppressClick.current = true;
      e.currentTarget.scrollLeft = p.scroll + p.startX - p.x;
    }
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.pointer !== e.pointerId) return;
    if (p.frame !== undefined && e.type === 'pointerup') {
      const floating = preview(p, e.currentTarget);
      const { from, to } = floating;
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        const slots = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.group-tab-slot'));
        landing.current = new Map(slots.map((slot, i) => [slot, i === from ? floating : slot.getBoundingClientRect()]));
      }
      if (from !== to) onMove?.(from, to);
    }
    clear();
  }
  function keyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!enabled || !e.altKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    onMove?.(index, index + (e.key === 'ArrowLeft' ? -1 : 1));
  }
  function shift(index: number) {
    if (!drag) return 0;
    if (index > drag.from && index <= drag.to) return -drag.pitch;
    if (index < drag.from && index >= drag.to) return drag.pitch;
    return 0;
  }
  return { strip, drag, down, keyDown, shift, suppressClick,
    events: { onPointerMove: move, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish } };
}
