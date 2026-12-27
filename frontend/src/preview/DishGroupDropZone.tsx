import { Check, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { MenuImage } from '../components/MenuImage';
import type { DisplayDish as PreviewDish, DisplayShop as PreviewShop } from '../api/discovery';

const HOLD_MS = 260;
const SLOP = 10;

export type DropTarget = string | 'NEW';
export type DragGroup = { id: string; name: string };

type ActiveDrag = {
  shop: PreviewShop;
  dish: PreviewDish;
  x: number;
  y: number;
};

type PressState = {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  shop: PreviewShop;
  dish: PreviewDish;
  timer: number;
  active: boolean;
};

/**
 * 长按菜品并拖动到分组投放区：
 * - 未达到长按时长就滑动时立即取消，不干扰正常列表滚动；
 * - 达到长按时长后唤出分组投放区，松手即加入对应分组或新建分组并加入。
 */
export function useDishGroupDrag({
  enabled,
  onStart,
  onDrop,
}: {
  enabled: boolean;
  onStart?: () => boolean | void;
  onDrop: (shop: PreviewShop, dish: PreviewDish, target: DropTarget) => void;
}) {
  const press = useRef<PressState>();
  const panelRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef<DropTarget | null>(null);
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const [hovered, setHovered] = useState<DropTarget | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  function hitTest(x: number, y: number): DropTarget | null {
    const panel = panelRef.current;
    if (!panel) return null;
    const zones = panel.querySelectorAll<HTMLElement>('[data-drop-group]');
    for (const zone of zones) {
      const rect = zone.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return (zone.dataset.dropGroup as DropTarget | undefined) ?? null;
      }
    }
    return null;
  }

  function updateHovered(next: DropTarget | null) {
    if (hoveredRef.current === next) return;
    hoveredRef.current = next;
    setHovered(next);
  }

  function clear() {
    const current = press.current;
    if (current) {
      window.clearTimeout(current.timer);
      press.current = undefined;
    }
    hoveredRef.current = null;
    setHovered(null);
    setDrag(null);
  }

  useEffect(() => {
    if (!enabled) clear();
  }, [enabled]);

  useEffect(() => {
    function onPointerMove(e: globalThis.PointerEvent) {
      const current = press.current;
      if (!current || current.pointerId !== (e.pointerId ?? 0)) return;
      current.x = e.clientX;
      current.y = e.clientY;
      if (!current.active) {
        if (Math.hypot(current.x - current.startX, current.y - current.startY) > SLOP) {
          clear();
        }
        return;
      }
      setDrag({ shop: current.shop, dish: current.dish, x: current.x, y: current.y });
      updateHovered(hitTest(current.x, current.y));
    }

    function onPointerFinish(e: globalThis.PointerEvent) {
      const current = press.current;
      if (!current || current.pointerId !== (e.pointerId ?? 0)) return;
      if (current.active && e.type === 'pointerup') {
        const target = hitTest(e.clientX, e.clientY) ?? hoveredRef.current;
        const { shop, dish } = current;
        clear();
        if (target) onDropRef.current(shop, dish, target);
        // 延迟清除 click 拦截，防止松手瞬间触发底层卡片的点击跳转。
        window.setTimeout(() => { suppressClick.current = false; }, 80);
        return;
      }
      clear();
      if (suppressClick.current) window.setTimeout(() => { suppressClick.current = false; }, 80);
    }

    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape' && press.current) clear();
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerFinish);
    window.addEventListener('pointercancel', onPointerFinish);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerFinish);
      window.removeEventListener('pointercancel', onPointerFinish);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', clear);
      clear();
    };
  }, []);

  useEffect(() => {
    if (!drag) return;
    const preventScroll = (e: TouchEvent) => { e.preventDefault(); };
    window.addEventListener('touchmove', preventScroll, { passive: false });
    return () => window.removeEventListener('touchmove', preventScroll);
  }, [Boolean(drag)]);

  function bindDish(shop: PreviewShop, dish: PreviewDish) {
    return {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (!enabled || press.current || (e.button != null && e.button !== 0) || e.isPrimary === false) return;
        if (dish.snapshotNote) return;
        if ((e.target as HTMLElement).closest('.qty-stepper, .qty-button, input, a')) return;
        suppressClick.current = false;
        const state: PressState = {
          pointerId: e.pointerId ?? 0,
          startX: e.clientX,
          startY: e.clientY,
          x: e.clientX,
          y: e.clientY,
          shop,
          dish,
          active: false,
          timer: 0,
        };
        press.current = state;
        state.timer = window.setTimeout(() => {
          if (press.current !== state) return;
          if (onStartRef.current?.() === false) {
            clear();
            return;
          }
          state.active = true;
          suppressClick.current = true;
          navigator.vibrate?.(12);
          setDrag({ shop: state.shop, dish: state.dish, x: state.x, y: state.y });
        }, HOLD_MS);
      },
      onDragStart(e: React.DragEvent<HTMLElement>) {
        if (enabled && !dish.snapshotNote) e.preventDefault();
      },
      onContextMenu(e: React.MouseEvent<HTMLElement>) {
        if (enabled && !dish.snapshotNote && !(e.target as HTMLElement).closest('.qty-stepper, .qty-button, input, a')) {
          e.preventDefault();
        }
      },
    };
  }

  return { drag, hovered, panelRef, suppressClick, bindDish };
}

function shortGroupLabel(name: string) {
  const match = name.match(/^分组(\d+)$/);
  return match ? match[1]! : name;
}

export function GroupDropOverlay({
  drag,
  hovered,
  panelRef,
  groups,
  currentGroupId,
  counts,
  dishGroupIds,
  canCreate,
}: {
  drag: ActiveDrag | null;
  hovered: DropTarget | null;
  panelRef: React.RefObject<HTMLDivElement>;
  groups: DragGroup[];
  currentGroupId?: string;
  counts: Map<string, number>;
  dishGroupIds: ReadonlySet<string>;
  canCreate: boolean;
}) {
  if (!drag) return null;

  return createPortal(
    <>
      <div className="group-drop-backdrop" role="region" aria-label="拖入分组投放区">
        <div className="group-drop-panel" ref={panelRef}>
          <div className="group-drop-zones">
            {groups.map(group => {
              const isOver = hovered === group.id;
              const hasDish = dishGroupIds.has(group.id);
              const isCurrent = group.id === currentGroupId;
              const count = counts.get(group.id) ?? 0;
              return (
                <div
                  key={group.id}
                  data-drop-group={group.id}
                  aria-label={group.name}
                  className={`group-drop-zone${isOver ? ' is-over' : ''}${isCurrent ? ' is-current' : ''}${hasDish ? ' is-present' : ''}`}
                >
                  <strong className="group-drop-zone-name">{shortGroupLabel(group.name)}</strong>
                  <small>{hasDish ? <Check size={11} aria-hidden="true" /> : `${count} 道`}</small>
                </div>
              );
            })}
            {canCreate && (
              <div
                data-drop-group="NEW"
                aria-label="新建分组"
                className={`group-drop-zone group-drop-zone--new${hovered === 'NEW' ? ' is-over' : ''}`}
              >
                <Plus size={19} strokeWidth={2} aria-hidden="true" />
              </div>
            )}
          </div>
        </div>
      </div>
      <div
        className={`dish-drag-ghost${hovered ? ' is-locked' : ''}`}
        aria-hidden="true"
        style={{ left: drag.x, top: drag.y }}
      >
        <MenuImage className="food-photo" src={drag.dish.image} alt="" />
        <span>{drag.dish.name}</span>
      </div>
    </>,
    document.body,
  );
}
