import { Plus, ShoppingBag } from 'lucide-react';

/** 候选分组标签：点哪个，哪个就是当前分组；“+”新建一组。 */
export function GroupTabs({ groups, current, counts, onSelect, onCreate, canCreate, disabled = false }: {
  groups: { id: string; name: string }[]; current?: string; counts: Map<string, number>;
  onSelect: (id: string) => void; onCreate: () => void; canCreate: boolean; disabled?: boolean;
}) {
  return <div className="group-tabs" role="group" aria-label="候选分组">
    {groups.map(group => <button type="button" key={group.id} className="group-tab" aria-pressed={group.id === current}
      aria-label={`${group.name}，${counts.get(group.id) ?? 0}道菜`} onClick={() => onSelect(group.id)}>
      {group.id === current && <ShoppingBag size={15} aria-hidden="true" />}<span>{group.name}</span>{(counts.get(group.id) ?? 0) > 0 && <small>{counts.get(group.id)}</small>}
    </button>)}
    <button type="button" className="group-tab group-tab--add" aria-label="新建分组" disabled={disabled || !canCreate} onClick={onCreate}><Plus size={16} strokeWidth={2.4} /></button>
  </div>;
}
