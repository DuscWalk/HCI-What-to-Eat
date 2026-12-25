import { Plus, ShoppingBag, X } from 'lucide-react';
import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useGroupDrag } from './useGroupDrag';

type Group = { id: string; name: string };
const DOUBLE_TAP_MS = 350;

/** 共用分组栏；只有候选页提供双击改名、长按排序。 */
export function GroupTabs({ groups, current, counts, onSelect, onCreate, onDelete, onRename, onMove, canCreate, disabled = false }: {
  groups: Group[]; current?: string; counts: Map<string, number>;
  onSelect: (id: string) => void; onCreate: () => void; onDelete?: (group: Group) => void; canCreate: boolean; disabled?: boolean;
  onRename?: (group: Group) => void; onMove?: (from: number, to: number) => void;
}) {
  const selected = useRef<HTMLDivElement>(null);
  const lastTap = useRef<{ id: string; time: number; x: number; y: number; switched: boolean }>();
  const selectedName = groups.find(group => group.id === current)?.name;
  const sortable = Boolean(onMove && groups.length > 1);
  const { strip, drag, down, keyDown, shift, suppressClick, events } = useGroupDrag(sortable && !disabled, onMove);
  useLayoutEffect(() => {
    // 切换或改名后让当前标签和叉都可见；拖动其他分组时不抢滚动位置。
    const tab = selected.current, row = strip.current;
    if (!tab || !row) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < row.scrollLeft) row.scrollLeft = tab.offsetLeft;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [current, selectedName, strip]);

  // 部分手机连续点按只发出两次 click；第一下仍立即选中，不等双击计时结束。
  function activate(e: MouseEvent<HTMLButtonElement>, group: Group, close = false) {
    const prev = lastTap.current;
    lastTap.current = undefined;
    if (!close && sortable && suppressClick.current && e.detail) return;
    if (onRename && e.detail && prev?.id === group.id && e.timeStamp - prev.time <= DOUBLE_TAP_MS) {
      // 选中后卡片变宽，刚出现的叉可能恰好落在第一次点按的位置。
      if (!close || (prev.switched && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 16)) {
        onRename(group);
        return;
      }
    }
    if (close) { onDelete?.(group); return; }
    if (onRename && e.detail) {
      lastTap.current = { id: group.id, time: e.timeStamp, x: e.clientX, y: e.clientY, switched: group.id !== current };
    }
    onSelect(group.id);
  }
  function label(group: Group) {
    const count = counts.get(group.id) ?? 0;
    return <>{group.id === current && <ShoppingBag size={15} aria-hidden="true" />}<span>{group.name}</span>{count > 0 && <small>{count}</small>}</>;
  }
  const shortcuts = [onRename && 'F2', sortable && 'Alt+ArrowLeft Alt+ArrowRight'].filter(Boolean).join(' ');
  return <div ref={strip} className={`group-tabs${sortable ? ' is-sortable' : ''}${drag ? ' is-dragging' : ''}`} role="group" aria-label="候选分组" {...events}>
    {groups.map((group, index) => {
      const active = group.id === current;
      const offset = shift(index);
      return <div className={`group-tab-slot${drag?.from === index ? ' is-held' : ''}`} key={group.id} ref={active ? selected : undefined}
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}>
        <button type="button" className={`group-tab${active && onDelete ? ' group-tab--closable' : ''}`} aria-pressed={active}
          aria-label={`${group.name}，${counts.get(group.id) ?? 0}道菜`} aria-keyshortcuts={shortcuts || undefined} disabled={disabled && !!onRename}
          title={onRename ? (sortable ? '双击改名，长按拖动排序' : '双击改名') : undefined}
          onPointerDown={e => down(e, index)} onContextMenu={e => { if (sortable) e.preventDefault(); }}
          onKeyDown={e => {
            if (onRename && e.key === 'F2') { e.preventDefault(); onRename(group); }
            else keyDown(e, index);
          }}
          onClick={e => activate(e, group)}
          onDoubleClick={e => {
            if (!suppressClick.current && (!e.detail || lastTap.current)) onRename?.(group);
            lastTap.current = undefined;
          }}>
          {label(group)}
        </button>
        {active && onDelete && <button type="button" className="group-tab-delete" aria-label={`删除分组「${group.name}」`}
          disabled={disabled} onClick={e => activate(e, group, true)}><X size={15} aria-hidden="true" /></button>}
      </div>;
    })}
    <button type="button" className="group-tab group-tab--add" aria-label="新建分组" disabled={disabled || !canCreate} onClick={onCreate}><Plus size={16} strokeWidth={2.4} /></button>
    {drag && createPortal(<div aria-hidden="true" className="group-tab group-tab--floating"
      style={{ width: drag.width, height: drag.height, left: drag.left, top: drag.top }}>{label(groups[drag.from]!)}</div>, document.body)}
  </div>;
}
