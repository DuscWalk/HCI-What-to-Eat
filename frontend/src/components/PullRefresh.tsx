import { ArrowDown, LoaderCircle, RotateCw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const RELEASE_DISTANCE = 68;
type Phase = 'idle' | 'pulling' | 'armed' | 'refreshing';
const excluded = [
  'input:not([type=range])', 'textarea', 'select', 'dialog', '.toast', '.header-selection', '.shop-sort',
  '.qty-button', '.home-refresh-retry', '.home-pull', '.group-tabs.is-sortable', '.taste-slider-remove',
].join(',');

/** Only claim a downward, one-finger gesture that started at the top. Keep
 * gesture feedback local so dragging doesn't re-render the merchant grid. */
export function PullRefresh({ surface, loading, onRefresh, disabled = false, failed = false }: {
  surface?: RefObject<HTMLElement>; loading: boolean; onRefresh: () => void; disabled?: boolean; failed?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  // Parent renders (e.g. while a quantity is saved) must not detach a live gesture.
  const refresh = useRef(onRefresh);
  useLayoutEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
  // A cached response can finish in the same render as touchend. Never leave a
  // separate gesture lock waiting for a loading transition that may not occur.
  useLayoutEffect(() => {
    if (!surface || disabled || (phase === 'refreshing' && !loading)) setPhase('idle');
  }, [phase, loading, disabled, surface]);

  useLayoutEffect(() => {
    if (!surface) return;
    document.documentElement.classList.add('home-pull-enabled');
    return () => document.documentElement.classList.remove('home-pull-enabled');
  }, [surface]);

  useEffect(() => {
    if (!surface?.current) return;
    const page = surface.current;
    if (loading) setPhase(previous => previous === 'refreshing' ? previous : 'idle');
    let start: { x: number; y: number } | undefined;
    let pulling = false;
    let armed = false;
    let watchdog: number | undefined;

    function reset() {
      window.clearTimeout(watchdog);
      // Safari can report a negative offset during rubber-banding. Never reset a real scroll.
      if (pulling && window.scrollY < 0) document.documentElement.scrollTop = 0;
      start = undefined;
      pulling = armed = false;
      page.removeEventListener('touchmove', move);
    }
    function cancel() {
      reset();
      if (!loading) setPhase('idle');
    }
    function begin(event: TouchEvent) {
      if (start) cancel();
      if (page.hidden || page.inert || page.querySelector('dialog[open]')) return;
      if (event.touches.length !== 1 || window.scrollY > 0 || event.defaultPrevented
        || !(event.target instanceof Element)
        || event.target.closest(excluded)) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
      // Never put a blocking touchmove listener on ordinary vertical scrolling.
      page.addEventListener('touchmove', move, { passive: false });
    }
    function move(event: TouchEvent) {
      if (!start) return;
      if (event.touches.length !== 1 || window.scrollY > 0 || event.defaultPrevented) return cancel();
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
        if (dy <= Math.abs(dx)) return cancel();
        pulling = true;
      }
      if (event.cancelable) event.preventDefault();
      // If the browser loses touchend (e.g. a system gesture), drop the indicator anyway.
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(cancel, 3000);
      if (loading || disabled) return;
      armed = dy >= RELEASE_DISTANCE;
      setPhase(armed ? 'armed' : dy > 0 ? 'pulling' : 'idle');
    }
    function end(event: TouchEvent) {
      if (!start) return;
      if (pulling && event.cancelable) event.preventDefault();
      if (!armed || event.touches.length) return cancel();
      reset();
      setPhase('refreshing');
      refresh.current();
    }

    page.addEventListener('touchstart', begin, { passive: true });
    page.addEventListener('touchend', end);
    page.addEventListener('touchcancel', cancel);
    window.addEventListener('pagehide', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      reset();
      page.removeEventListener('touchstart', begin);
      page.removeEventListener('touchend', end);
      page.removeEventListener('touchcancel', cancel);
      window.removeEventListener('pagehide', cancel);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [surface, loading, disabled]);

  if (phase === 'idle') {
    if (!surface || !failed || loading || disabled) return null;
    return <button type="button" className="home-pull home-pull--retry" aria-label="刷新失败，重试" onClick={onRefresh}>
      <RotateCw size={15} aria-hidden /><span><span className="pull-retry-context">刷新失败，</span>重试</span>
    </button>;
  }
  return <div role="status" className={`home-pull home-pull--${phase}`}>
    {phase === 'refreshing' ? <LoaderCircle size={16} aria-hidden /> : <ArrowDown size={16} aria-hidden />}
    <span className="pull-label">{phase === 'refreshing' ? '正在刷新…' : phase === 'armed' ? '松开刷新' : '下拉刷新'}</span>
  </div>;
}
