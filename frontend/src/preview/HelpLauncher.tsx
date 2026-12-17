import { Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import './helpLauncher.css';

export type HelpOrigin = { bounds: DOMRect; direction?: { x: number; y: number } };
const POINTER_SLOP = 5; // 仅过滤按下时的指尖抖动，不要求拖到某个位置。

export function HelpLauncher({ button, open, hint, setHint, onOpen }: {
  button: RefObject<HTMLButtonElement>; open: boolean;
  hint: boolean; setHint: (show: boolean) => void; onOpen: (origin: HelpOrigin) => void;
}) {
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null);
  const suppressClick = useRef(false);
  const [paused, setPaused] = useState(false);
  const showHint = hint && !open;
  useEffect(() => {
    if (!showHint || paused) return;
    const timer = window.setTimeout(() => setHint(false), 8000);
    return () => window.clearTimeout(timer);
  }, [showHint, paused, setHint]);

  function expand(direction?: HelpOrigin['direction']) {
    if (button.current) onOpen({ bounds: button.current.getBoundingClientRect(), direction });
  }
  function swipe(event: PointerEvent<HTMLButtonElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < POINTER_SLOP) return;
    suppressClick.current = true;
    // 识别向内轻划后立即展开。只取方向，划动距离不影响速度或展开幅度。
    if (dx < -distance * .22 || dy > distance * .22) return;
    gesture.current = null;
    expand({ x: Math.max(0, dx / distance), y: Math.max(0, -dy / distance) });
  }
  function end(event: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    // 快划可能只有按下和抬起两个采样点。
    if (event.type === 'pointerup') swipe(event);
    else suppressClick.current = true;
    gesture.current = null;
  }
  return <div className={`help-anchor${open ? ' help-anchor--hidden' : ''}`}>
    {showHint && <div className="help-hint" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <button type="button" aria-controls="recommend-drawer" onClick={() => expand()}>还没想好吃什么？点我试试！</button>
      <button type="button" aria-label="关闭提醒" onClick={() => { setHint(false); button.current?.focus({ preventScroll: true }); }}><X size={15} /></button>
    </div>}
    <button ref={button} type="button" className="help-fab"
      aria-label="打开帮我选" aria-haspopup="dialog" aria-expanded={open} aria-controls="recommend-drawer"
      onPointerDown={event => {
        if (open || gesture.current || event.button !== 0) return;
        suppressClick.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }} onPointerMove={swipe} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      // 面板可能在手指抬起前已盖住入口，阻止浏览器把这次触摸合成对下层按钮的点击。
      onTouchEnd={event => { if (suppressClick.current && event.cancelable) event.preventDefault(); }}
      onClick={event => {
        if (!open && (!suppressClick.current || event.detail === 0)) expand();
      }}>
      <Sparkles size={19} aria-hidden="true" />帮我选
    </button>
  </div>;
}
