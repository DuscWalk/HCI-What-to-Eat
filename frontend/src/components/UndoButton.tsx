import { Undo2 } from 'lucide-react';
import type { Removal } from '../candidateUndo';

/** 像编辑器里的撤销箭头：撤回当前分组里最近一次移除，没有可撤销的就置灰。 */
export function UndoButton({ removal, disabled, className, onUndo }: {
  removal: Removal | undefined; disabled?: boolean; className?: string; onUndo: (removal: Removal) => void;
}) {
  const label = removal ? `撤销移除${removal.name}` : '撤销';
  return <button type="button" className={className} aria-label={label} title={label} disabled={disabled || !removal}
    onClick={() => { if (removal) onUndo(removal); }}><Undo2 size={20} aria-hidden="true" /></button>;
}
