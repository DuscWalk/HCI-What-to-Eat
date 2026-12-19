import { ArrowDown, LoaderCircle } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';

const RELEASE_DISTANCE = 68;
type Phase = 'idle' | 'pulling' | 'armed' | 'refreshing';

/** Only claim a downward, one-finger gesture that started at the top. Keep
 * gesture feedback local so dragging doesn't re-render the merchant grid. */
export function HomeRefresh({ surface, loading, onRefresh }: {
  surface: RefObject<HTMLElement>; loading: boolean; onRefresh: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');

  useEffect(() => {
    document.documentElement.classList.add('home-pull-enabled');
    return () => document.documentElement.classList.remove('home-pull-enabled');
  }, []);

  useEffect(() => {
    if (loading) return;
    setPhase('idle');
    if (!surface.current) return;
    const home = surface.current;
    let start: { x: number; y: number } | undefined;
    let pulling = false;
    let armed = false;
    let submitted = false;

    function reset() {
      start = undefined;
      pulling = armed = false;
      home.removeEventListener('touchmove', move);
    }
    function cancel() {
      reset();
      setPhase('idle');
    }
    function begin(event: TouchEvent) {
      if (submitted) return;
      if (start) cancel();
      if (event.touches.length !== 1 || window.scrollY > 0 || event.defaultPrevented
        || !(event.target instanceof Element)
        || event.target.closest('input, textarea, select, .header-selection, .shop-sort, .qty-button, .home-refresh-retry')) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
      // Never put a blocking touchmove listener on ordinary vertical scrolling.
      home.addEventListener('touchmove', move, { passive: false });
    }
    function move(event: TouchEvent) {
      if (!start) return;
      if (event.touches.length !== 1 || window.scrollY > 0) return cancel();
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
        if (dy <= Math.abs(dx)) return cancel();
        pulling = true;
      }
      if (event.cancelable) event.preventDefault();
      armed = dy >= RELEASE_DISTANCE;
      setPhase(armed ? 'armed' : dy > 0 ? 'pulling' : 'idle');
    }
    function end(event: TouchEvent) {
      if (!start) return;
      if (pulling && event.cancelable) event.preventDefault();
      if (!armed || event.touches.length) return cancel();
      reset();
      submitted = true;
      setPhase('refreshing');
      onRefresh();
    }

    home.addEventListener('touchstart', begin, { passive: true });
    home.addEventListener('touchend', end);
    home.addEventListener('touchcancel', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      reset();
      home.removeEventListener('touchstart', begin);
      home.removeEventListener('touchend', end);
      home.removeEventListener('touchcancel', cancel);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [surface, loading, onRefresh]);

  if (phase === 'idle') return null;
  return <div role="status" className={`home-pull home-pull--${phase}`}>
    {phase === 'refreshing' ? <LoaderCircle size={16} aria-hidden /> : <ArrowDown size={16} aria-hidden />}
    {phase === 'refreshing' ? '正在刷新…' : phase === 'armed' ? '松开刷新' : '下拉刷新'}
  </div>;
}
