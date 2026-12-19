import { useEffect, useRef, useState } from 'react';
import { tastePresets, type SettingsDTO } from '../api/profile';

const MAX_TASTES = 20;

export function isCustomTaste(value: string) {
  return value !== '不限' && !tastePresets.includes(value);
}

/** History suggestions and manual settings have independent consent. */
export function personalChoices({ preferences, consents, derived }: SettingsDTO) {
  const saved = consents?.taste ? Object.keys(preferences.tasteWeights) : [];
  const learned = consents?.history ? derived?.suggestions ?? [] : [];
  return [...new Set([...saved, ...learned])].filter(isCustomTaste);
}

type Draft = { toggled: string[]; text: string };

function toggleTag(tags: string[], tag: string) {
  return tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag];
}

export function TasteFilter({ value, extra, onChange, onError }: {
  value: string[]; extra: readonly string[]; onChange: (value: string[]) => void; onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const editing = draft !== null;
  // Settings can arrive while the editor is open. Apply only the changes the
  // user made to the latest authorized choices, without replacing their input.
  const checked = draft ? draft.toggled.reduce(toggleTag, value) : value;
  const field = useRef<HTMLFieldSetElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Keep checked shortcuts in place until confirmation, even for one-off entries.
  const choices = [...new Set([...extra, ...value.filter(isCustomTaste)])];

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

  function finish() {
    setDraft(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
    });
  }

  function withinLimit(tags: string[]) {
    if (tags.length <= MAX_TASTES) return true;
    onError(`最多可选择 ${MAX_TASTES} 项偏好`);
    return false;
  }

  function toggle(tag: string) {
    const next = toggleTag(checked, tag);
    if (!withinLimit(next)) return;
    if (draft) setDraft({ ...draft, toggled: toggleTag(draft.toggled, tag) });
    else onChange(next);
  }

  function apply() {
    if (!draft) return;
    const typed = draft.text.split(/[、,，]/).map(tag => tag.trim()).filter(Boolean);
    if (typed.some(tag => tag.length > 32)) return onError('每项偏好最多 32 个字');
    const next = typed.length === 1 && typed[0] === '不限' ? []
      : [...new Set([...checked, ...typed.filter(tag => tag !== '不限')])];
    if (!withinLimit(next)) return;
    onChange(next);
    finish();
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
        <button type="button" aria-pressed={!value.length} onClick={() => onChange([])}>不限</button>
        {tastePresets.map(tag => <button type="button" key={tag} aria-pressed={value.includes(tag)} onClick={() => toggle(tag)}>{tag}</button>)}
        <button type="button" ref={trigger} className="taste-custom" aria-pressed={value.some(isCustomTaste)}
          onClick={() => setDraft({ toggled: [], text: '' })}>自定义</button>
      </div>
    ) : (
      <div className="taste-editor-panel">
        <div className="condition-options taste-editor">
          <input autoFocus={!choices.length} aria-label="自定义饮食偏好" placeholder="可用顿号分隔" maxLength={MAX_TASTES * 33 - 1}
            autoComplete="off" enterKeyHint="done" value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                apply();
              }
            }} />
          <button type="button" onClick={finish}>取消</button>
          <button type="button" className="taste-apply" disabled={!draft.text.trim() && !draft.toggled.length} onClick={apply}>确定</button>
        </div>
        {choices.length > 0 && <div className="taste-choices" role="group" aria-label="已有偏好">
          {choices.map(tag => <button type="button" key={tag} aria-pressed={checked.includes(tag)}
            onMouseDown={event => { if (document.activeElement instanceof HTMLInputElement) event.preventDefault(); }}
            onClick={() => toggle(tag)}>{tag}</button>)}
        </div>}
      </div>
    )}
  </fieldset>;
}
