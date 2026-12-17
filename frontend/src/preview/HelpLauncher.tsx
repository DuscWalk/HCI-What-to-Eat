import { Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import './helpLauncher.css';

export type Point = { x: number; y: number };
const rest = { x: 0, y: 0, progress: 0 };
const POINTER_SLOP = 5; // 仅过滤按下时的指尖抖动，不要求拖到某个位置。

// 在局部横轴上画两条相切曲线，再整体旋转到手势方向。拉远时根部和腰部一起变细。
function Tether({ x, y }: Point) {
  const d = Math.hypot(x, y);
  if (d < 1 || d >= 110) return null;
  const r = 19 * (1 - d / 110);
  const waist = r * .45;
  const path = `M0 ${-r} C${d * .26} ${-r} ${d * .3} ${-waist} ${d * .5} ${-waist} S${d * .74} -20 ${d} -20
    L${d} 20 C${d * .74} 20 ${d * .7} ${waist} ${d * .5} ${waist} S${d * .26} ${r} 0 ${r} Z`;
  return <svg className="help-tether" aria-hidden="true" width="1" height="1" opacity={Math.min(1, (110 - d) / 24)}>
    <g transform={`rotate(${Math.atan2(y, x) * 180 / Math.PI})`}>
      <circle r={r} /><path d={path} />
    </g>
  </svg>;
}

export function HelpLauncher({ button, drawer, open, hint, setHint, onOpen }: {
  button: RefObject<HTMLButtonElement>; drawer: RefObject<HTMLElement>; open: boolean;
  hint: boolean; setHint: (show: boolean) => void; onOpen: (origin: Point) => void;
}) {
  const gesture = useRef<(Point & { id: number }) | null>(null);
  const suppressClick = useRef(false);
  const frame = useRef<number | null>(null);
  const [offset, setOffset] = useState(rest);
  const [paused, setPaused] = useState(false);
  const progress = Math.min(1, offset.progress / .44);
  const showHint = hint && !open && offset === rest;
  useEffect(() => {
    if (!showHint || paused) return;
    const timer = window.setTimeout(() => setHint(false), 8000);
    return () => window.clearTimeout(timer);
  }, [showHint, paused, setHint]);
  useLayoutEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  function origin() {
    const box = button.current!.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }
  function swipe(event: PointerEvent<HTMLButtonElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < POINTER_SLOP) return;
    suppressClick.current = true;
    // 左下角向右、向上或斜向内轻划即接管，之后的移动、抬手或取消都不影响飞行。
    if (dx < -distance * .22 || dy > distance * .22) return;
    gesture.current = null;
    const panel = drawer.current!;
    const landing = { x: panel.offsetWidth / 2, y: panel.offsetHeight / 2 };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onOpen(landing);
      return;
    }
    const from = origin();
    const lead = Math.min(1, 16 / distance);
    let begin: number | undefined;
    function glide(now: number) {
      begin ??= now;
      const t = Math.min(1, (now - begin) / 330);
      if (t === 1) {
        frame.current = null;
        setOffset(rest);
        onOpen(landing);
        return;
      }
      const slide = t * t * (3 - 2 * t);
      setOffset({
        x: dx * lead * (1 - slide) + (landing.x - from.x) * slide,
        y: dy * lead * (1 - slide) + (landing.y - from.y) * slide,
        progress: t,
      });
      frame.current = requestAnimationFrame(glide);
    }
    frame.current = requestAnimationFrame(glide);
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
      <button type="button" aria-controls="recommend-drawer" onClick={() => onOpen(origin())}>已经逛很久啦！点我试试</button>
      <button type="button" aria-label="关闭提醒" onClick={() => { setHint(false); button.current?.focus({ preventScroll: true }); }}><X size={15} /></button>
    </div>}
    <button ref={button} type="button" className={`help-fab${progress === 1 ? ' is-flying' : ''}`}
      aria-label="打开帮我选" aria-haspopup="dialog" aria-expanded={open} aria-controls="recommend-drawer"
      onPointerDown={event => {
        if (open || frame.current !== null || gesture.current || event.button !== 0) return;
        suppressClick.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }} onPointerMove={swipe} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      // 面板可能在手指抬起前已盖住入口，阻止浏览器把这次触摸合成对下层按钮的点击。
      onTouchEnd={event => { if (suppressClick.current && event.cancelable) event.preventDefault(); }}
      onClick={event => {
        if (!open && frame.current === null && (!suppressClick.current || event.detail === 0)) onOpen(origin());
      }}>
      <Tether {...offset} />
      <span className="help-drop" style={{ transform: `translate3d(${offset.x}px,${offset.y}px,0)` }}>
        <span className="help-skin" style={{ clipPath: `inset(0 ${progress * 28}% round 30px)` }} />
        <span className="help-star" style={{ left: `${progress * 50}%`, transform: `translateX(${16 - 25.5 * progress}px) rotate(${progress * 30}deg)` }}><Sparkles size={19} /></span>
        <span className="help-text" style={{ opacity: Math.max(0, 1 - progress * 1.8) }}>帮我选</span>
      </span>
    </button>
  </div>;
}
