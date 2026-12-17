import { Minus, Plus } from 'lucide-react';
import { CANDIDATE_MAX_QUANTITY } from '../api/candidates';

/** 美团式加购：没加时是一个黄色“+”，加了以后是“− 份数 +”，减到 0 就移出。 */
export function QuantityStepper({ name, quantity, disabled = false, onChange }: {
  name: string; quantity: number; disabled?: boolean; onChange: (next: number, button: HTMLButtonElement) => void;
}) {
  if (!quantity) return <button type="button" className="qty-button qty-button--plus" aria-label={`加入候选：${name}`} disabled={disabled} onClick={e => onChange(1, e.currentTarget)}><Plus size={16} strokeWidth={2.6} /></button>;
  return <div className="qty-stepper" role="group" aria-label={`${name}的份数`}>
    <button type="button" className="qty-button qty-button--minus" aria-label={`${quantity === 1 ? '移出候选' : '减少一份'}：${name}`} disabled={disabled} onClick={e => onChange(quantity - 1, e.currentTarget)}><Minus size={16} strokeWidth={2.6} /></button>
    <output className="qty-count" aria-live="polite">{quantity}</output>
    <button type="button" className="qty-button qty-button--plus" aria-label={`增加一份：${name}`} disabled={disabled || quantity >= CANDIDATE_MAX_QUANTITY} onClick={e => onChange(quantity + 1, e.currentTarget)}><Plus size={16} strokeWidth={2.6} /></button>
  </div>;
}
