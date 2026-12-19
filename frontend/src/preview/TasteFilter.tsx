import { useEffect, useRef, useState } from 'react';
import { tastePresets, type SettingsDTO } from '../api/profile';

const standard = ['不限', ...tastePresets];

/** History suggestions and manual settings have independent consent. */
export function personalChoices({ preferences, consents, derived }: SettingsDTO) {
  const saved = consents?.taste ? Object.keys(preferences.tasteWeights) : [];
  const learned = consents?.history ? derived?.suggestions ?? [] : [];
  return [...new Set([...saved, ...learned])].filter(tag => !standard.includes(tag));
}

export function TasteFilter({ value, extra, onChange }: {
  value: string; extra: readonly string[]; onChange: (value: string) => void;
}) {
  const custom = isCustomTaste(value);
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const field = useRef<HTMLFieldSetElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!editing) return;
    function dismiss(event: Event) {
      if (!field.current?.contains(event.target as Node)) setDraft(null);
    }
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [editing]);

  function finish(tag?: string) {
    if (tag) onChange(tag);
    setDraft(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
    });
  }

  return <fieldset ref={field} className="taste-filter" onKeyDown={event => {
    if (editing && event.key === 'Escape') {
      event.stopPropagation();
      if (!event.nativeEvent.isComposing) finish();
    }
  }}>
    <legend>偏好</legend>
    {draft === null ? (
      <div className="condition-options taste-options">
        {standard.map(tag => <button type="button" key={tag} aria-pressed={value === tag} onClick={() => onChange(tag)}>{tag}</button>)}
        <button type="button" ref={trigger} className="taste-custom" aria-pressed={custom}
          onClick={() => setDraft(custom ? value : '')}>自定义</button>
      </div>
    ) : (
      <>
        <div className="condition-options taste-editor">
          <input autoFocus aria-label="自定义饮食偏好" placeholder="例如：海鲜" maxLength={32}
            autoComplete="off" enterKeyHint="done" value={draft} onChange={event => setDraft(event.target.value)}
            onFocus={event => event.currentTarget.select()}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (draft.trim()) finish(draft.trim());
              }
            }} />
          <button type="button" onClick={() => finish()}>取消</button>
          <button type="button" className="taste-apply" disabled={!draft.trim()} onClick={() => finish(draft.trim())}>确定</button>
        </div>
        {extra.length > 0 && <div className="taste-choices" role="group" aria-label="已有偏好">
          {extra.map(tag => <button type="button" key={tag} aria-pressed={value === tag} onClick={() => finish(tag)}>{tag}</button>)}
        </div>}
      </>
    )}
  </fieldset>;
}

export function isCustomTaste(value: string) {
  return !standard.includes(value);
}
