import { Plus, ShoppingBag, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useGroupDrag } from './useGroupDrag';

type Group = { id: string; name: string };

/** 候选分组标签：点哪个，哪个就是当前分组；“+”新建一组。 */
export function GroupTabs({ groups, current, counts, onSelect, onCreate, onDelete, onMove, canCreate, disabled = false }: {
  groups: Group[]; current?: string; counts: Map<string, number>;
  onSelect: (id: string) => void; onCreate: () => void; onDelete?: (group: Group) => void; canCreate: boolean; disabled?: boolean;
  onMove?: (from: number, to: number) => void;
}) {
  const selected = useRef<HTMLDivElement>(null);
  const sortable = Boolean(onMove && groups.length > 1);
  const closable = Boolean(onDelete);
  const { strip, drag, down, keyDown, shift, suppressClick, events } = useGroupDrag(sortable && !disabled, onMove);
  useLayoutEffect(() => {
    // 只跟随主动切换的分组；拖动其他分组时保留手指所在位置。
    const tab = selected.current, row = strip.current;
    if (!tab || !row) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < row.scrollLeft) row.scrollLeft = tab.offsetLeft;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [current, strip, closable]);
  function label(group: Group) {
    const count = counts.get(group.id) ?? 0;
    return <>{group.id === current && <ShoppingBag size={15} aria-hidden="true" />}<span>{group.name}</span>{count > 0 && <small>{count}</small>}</>;
  }
  return <div ref={strip} className={`group-tabs${sortable ? ' is-sortable' : ''}${drag ? ' is-dragging' : ''}`} role="group" aria-label="候选分组" {...events}>
    {groups.map((group, index) => {
      const active = group.id === current;
      const offset = shift(index);
      return <div className={`group-tab-slot${drag?.from === index ? ' is-held' : ''}`} key={group.id} ref={active ? selected : undefined}
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}>
        <button type="button" className={`group-tab${active && onDelete ? ' group-tab--closable' : ''}`} aria-pressed={active}
          aria-label={`${group.name}，${counts.get(group.id) ?? 0}道菜`} aria-keyshortcuts={sortable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
          onPointerDown={e => down(e, index)} onKeyDown={e => keyDown(e, index)} onContextMenu={e => { if (sortable) e.preventDefault(); }}
          onClick={e => { if (!sortable || !suppressClick.current || !e.detail) onSelect(group.id); }}>
          {label(group)}
        </button>
        {active && onDelete && <button type="button" className="group-tab-delete" aria-label={`删除分组「${group.name}」`}
          disabled={disabled} onClick={() => onDelete(group)}><X size={15} aria-hidden="true" /></button>}
      </div>;
    })}
    <button type="button" className="group-tab group-tab--add" aria-label="新建分组" disabled={disabled || !canCreate} onClick={onCreate}><Plus size={16} strokeWidth={2.4} /></button>
    {drag && createPortal(<div aria-hidden="true" className="group-tab group-tab--floating"
      style={{ width: drag.width, height: drag.height, left: drag.left, top: drag.top }}>{label(groups[drag.from]!)}</div>, document.body)}
  </div>;
}
