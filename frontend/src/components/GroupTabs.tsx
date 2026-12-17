import { Plus, ShoppingBag, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';

type Group = { id: string; name: string };

/** 候选分组标签：点哪个，哪个就是当前分组；“+”新建一组。 */
export function GroupTabs({ groups, current, counts, onSelect, onCreate, onDelete, canCreate, disabled = false }: {
  groups: Group[]; current?: string; counts: Map<string, number>;
  onSelect: (id: string) => void; onCreate: () => void; onDelete?: (group: Group) => void; canCreate: boolean; disabled?: boolean;
}) {
  const selected = useRef<HTMLDivElement>(null);
  const index = groups.findIndex(group => group.id === current);
  useLayoutEffect(() => {
    // 只滚动标签栏，切换或排序时不影响页面位置。
    const tab = selected.current, strip = tab?.parentElement;
    if (!tab || !strip) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < strip.scrollLeft) strip.scrollLeft = tab.offsetLeft;
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
  }, [current, index]);
  return <div className="group-tabs" role="group" aria-label="候选分组">
    {groups.map(group => {
      const active = group.id === current;
      const count = counts.get(group.id) ?? 0;
      return <div className="group-tab-slot" key={group.id} ref={active ? selected : undefined}>
        <button type="button" className={`group-tab${active && onDelete ? ' group-tab--closable' : ''}`} aria-pressed={active}
          aria-label={`${group.name}，${count}道菜`} onClick={() => onSelect(group.id)}>
          {active && <ShoppingBag size={15} aria-hidden="true" />}<span>{group.name}</span>{count > 0 && <small>{count}</small>}
        </button>
        {active && onDelete && <button type="button" className="group-tab-delete" aria-label={`删除分组「${group.name}」`}
          disabled={disabled} onClick={() => onDelete(group)}><X size={15} aria-hidden="true" /></button>}
      </div>;
    })}
    <button type="button" className="group-tab group-tab--add" aria-label="新建分组" disabled={disabled || !canCreate} onClick={onCreate}><Plus size={16} strokeWidth={2.4} /></button>
  </div>;
}
