import { useEffect, useMemo, useRef, useState } from 'react';
import { tastePresets, type SettingsDTO } from '../api/profile';

const MAX_TASTES = 20;
const PREVIEW_DELAY = 260;

export function isCustomTaste(value: string) {
  return value !== '不限' && !tastePresets.includes(value);
}

/** History suggestions and manual settings have independent consent. */
export function personalChoices({ preferences, consents, derived }: SettingsDTO) {
  const saved = consents?.taste ? Object.keys(preferences.tasteWeights) : [];
  const learned = consents?.history ? derived?.suggestions ?? [] : [];
  return [...new Set([...saved, ...learned])].filter(isCustomTaste);
}

type Draft = { toggled: string[]; text: string; composing?: boolean };

function toggleTag(tags: string[], tag: string) {
  return tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag];
}

function parseSelection(checked: string[], text: string) {
  const typed = text.split(/[、,，]/).map(tag => tag.trim()).filter(Boolean);
  if (typed.some(tag => tag.length > 32)) return '每项偏好最多 32 个字';
  if (typed.length === 1 && typed[0] === '不限') return [];
  const next = [...new Set([...checked, ...typed.filter(tag => tag !== '不限')])];
  return next.length > MAX_TASTES ? `最多可选择 ${MAX_TASTES} 项偏好` : next;
}

export function TasteFilter({ value, extra, loading, onRetry, onChange, onPreview, onError }: {
  loading?: boolean; onRetry?: () => void;
  value: string[]; extra: readonly string[]; onChange: (value: string[]) => void;
  onPreview: (value: string[] | null) => void; onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  // The editor stays based on the last confirmed selection, not on its own
  // preview. Replacing 牛 with 牛肉 must not leave 牛 in the request.
  const toggled = draft?.toggled;
  const checked = useMemo(() => toggled ? toggled.reduce(toggleTag, value) : value, [toggled, value]);
  const selection = useMemo(() => parseSelection(checked, draft?.text ?? ''), [checked, draft?.text]);
  const dirty = !!(draft?.text.trim() || draft?.toggled.length);
  const field = useRef<HTMLFieldSetElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Keep checked shortcuts in place until confirmation, even for one-off entries.
  const choices = [...new Set([...extra, ...value.filter(isCustomTaste)])];

  useEffect(() => {
    if (!draft || !dirty || typeof selection === 'string') {
      onPreview(null);
      return;
    }
    if (draft.composing) return;
    // Coalesce consecutive taps; never send unfinished IME syllables.
    const timer = window.setTimeout(() => onPreview(selection), PREVIEW_DELAY);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, selection, onPreview]);

  function finish(restoreFocus = true) {
    onPreview(null);
    setDraft(null);
    if (restoreFocus) requestAnimationFrame(() => {
      if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
    });
  }

  function apply(restoreFocus = true) {
    if (!draft || draft.composing) return;
    if (typeof selection === 'string') return onError(selection);
    if (dirty) onChange(selection);
    finish(restoreFocus);
  }

  useEffect(() => {
    if (!draft) return;
    // Tapping away to hide a phone keyboard should keep the visible results.
    // Only explicit cancellation (including Escape) discards the changes.
    function dismiss(event: Event) {
      if (!field.current?.contains(event.target as Node)) apply(false);
    }
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [draft, selection, onChange, onError]);

  function toggle(tag: string) {
    const next = toggleTag(checked, tag);
    if (next.length > MAX_TASTES) return onError(`最多可选择 ${MAX_TASTES} 项偏好`);
    if (draft) setDraft({ ...draft, toggled: toggleTag(draft.toggled, tag) });
    else onChange(next);
  }

  return <fieldset ref={field} className="taste-filter" onKeyDown={event => {
    if (draft && event.key === 'Escape') {
      event.stopPropagation();
      if (!event.nativeEvent.isComposing && !draft.composing) finish();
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
          <input autoFocus={!choices.length && !loading && !onRetry} aria-label="自定义饮食偏好" placeholder="可用顿号分隔" maxLength={MAX_TASTES * 33 - 1}
            autoComplete="off" enterKeyHint="done" value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })}
            onCompositionStart={() => setDraft({ ...draft, composing: true })}
            onCompositionEnd={event => setDraft({ ...draft, composing: false, text: event.currentTarget.value })}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && !draft.composing) {
                event.preventDefault();
                apply();
              }
            }} />
          <button type="button" onClick={() => finish()}>取消</button>
          <button type="button" className="taste-apply" disabled={!dirty} onClick={() => apply()}>确定</button>
        </div>
        {(loading || onRetry) && <div className="taste-choices taste-load-status" role="status">
          {loading ? '正在加载偏好…' : <>偏好加载失败<button type="button" onClick={onRetry}>重试</button></>}
        </div>}
        {choices.length > 0 && <div className="taste-choices" role="group" aria-label="已有偏好">
          {choices.map(tag => <button type="button" key={tag} aria-pressed={checked.includes(tag)}
            onMouseDown={event => { if (document.activeElement instanceof HTMLInputElement) event.preventDefault(); }}
            onClick={() => toggle(tag)}>{tag}</button>)}
        </div>}
      </div>
    )}
  </fieldset>;
}
