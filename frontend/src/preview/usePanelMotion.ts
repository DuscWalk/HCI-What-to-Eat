import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { HelpOrigin } from './HelpLauncher';

/** 逻辑上立即关闭，只为倒放保留外壳；中途改变方向时从当前帧折返。 */
export function usePanelMotion(open: boolean, ref: RefObject<HTMLElement>, frames: (panel: HTMLElement) => Keyframe[] | null,
  duration: number, easing: string) {
  const [retained, setRetained] = useState(false);
  const visible = open || retained;
  const motion = useRef<Animation | null>(null);
  useLayoutEffect(() => () => {
    motion.current?.cancel();
    motion.current = null;
  }, [visible]);
  useLayoutEffect(() => {
    const panel = ref.current;
    panel?.toggleAttribute('inert', !open);
    if (!visible || !panel?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      motion.current?.cancel();
      setRetained(false);
      return;
    }
    let animation = motion.current;
    if (animation?.playState === 'running') {
      animation.reverse();
    } else {
      // 每次重新测量：分组内容、按钮位置和屏幕尺寸在展开期间都可能变化。
      const keyframes = frames(panel);
      if (!keyframes) { setRetained(false); return; }
      animation = panel.animate(keyframes, open ? { duration, easing } : {
        duration: 190, easing: 'ease-in-out', direction: 'reverse', fill: 'forwards',
      });
      motion.current = animation;
    }
    if (open) setRetained(true);
    animation.onfinish = () => { if (!open) setRetained(false); };
  }, [open, visible]);
  return visible;
}

export function bagFrames(panel: HTMLElement, origin?: DOMRect | null): Keyframe[] | null {
  const box = panel.getBoundingClientRect();
  if (!origin?.width || !origin.height || !box.width || !box.height) return null;
  const dx = origin.left + origin.width / 2 - (box.left + box.width / 2);
  const dy = origin.top + origin.height / 2 - (box.top + box.height / 2);
  return [
    { transform: `translate(${dx}px, ${dy}px) scale(${36 / box.width}, ${36 / box.height})`, borderRadius: '50%', opacity: .25 },
    { transform: 'translate(0, 0) scale(1.012)', borderRadius: 'var(--radius-xl)', opacity: 1, offset: .8 },
    { transform: 'translate(0, 0) scale(1)' },
  ];
}

export function helpFrames(panel: HTMLElement, bounds: DOMRect | undefined, direction: HelpOrigin['direction']): Keyframe[] | null {
  if (!bounds) return null;
  const left = bounds.left - panel.offsetLeft, top = bounds.top - panel.offsetTop;
  const right = Math.max(0, panel.offsetWidth - left - bounds.width);
  const bottom = Math.max(0, panel.offsetHeight - top - bounds.height);
  const reach = Math.min(200, panel.offsetWidth * .55, panel.offsetHeight * .32);
  // 左下角留在原处，先让顺着手势的那条边长出来，再铺满面板。
  const up = direction ? Math.min(top, 32 + reach * direction.y) : top * .38;
  const across = direction ? Math.min(right, 32 + reach * direction.x) : right * .38;
  panel.style.transformOrigin = `${left + bounds.width / 2}px ${top + bounds.height / 2}px`;
  return [
    { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round 24px)`, transform: 'scale(1)', backgroundColor: 'var(--ink)' },
    { clipPath: `inset(${top - up}px ${right - across}px 0px 0px round 32px)`, backgroundColor: 'var(--brand-soft)', offset: .36 },
    { clipPath: 'inset(0px round 0px)', transform: 'scale(1.009)', backgroundColor: 'var(--surface)', offset: .88 },
    { clipPath: 'inset(0px round 0px)', transform: 'scale(1)' },
  ];
}
