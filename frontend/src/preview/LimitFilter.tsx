import { useEffect, useRef, useState } from 'react';

const limits = {
  budget: { label: '预算', unit: '元', presets: [0, 15, 25, 40] },
  eta: { label: '送达', unit: '分钟', presets: [0, 10, 20, 30] },
};

/** Presets and typed limits both set the same maximum; zero represents 不限. */
export function LimitFilter({ kind, value, onChange, onError }: {
  kind: keyof typeof limits;
  value: number;
  onChange: (limit: number) => void;
  onError: (message: string) => void;
}) {
  const { label, unit, presets } = limits[kind];
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const custom = !presets.includes(value);
  const money = kind === 'budget';

  function parse(text: string) {
    if (!text) return 0;
    const format = money ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
    const number = Number(text);
    return format.test(text) && number > 0 && number < 10000 ? number : null;
  }

  function edit(text: string) {
    setDraft(text);
    window.clearTimeout(timer.current);
    const next = parse(text);
    if (next !== null) timer.current = window.setTimeout(() => onChange(next), 350);
  }

  function select(limit: number) {
    window.clearTimeout(timer.current);
    setDraft(null);
    onChange(limit);
  }

  function finish() {
    window.clearTimeout(timer.current);
    if (draft === null) return;
    const next = parse(draft);
    setDraft(null);
    if (next === null) onError(money ? '请输入有效预算，最多保留两位小数' : '请输入有效的整数分钟数');
    else onChange(next);
  }

  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="condition-options limit-options">
        {presets.map(limit => (
          <button type="button" key={limit} aria-pressed={value === limit} onClick={() => select(limit)}>
            {limit ? `${limit}${unit}` : '不限'}
          </button>
        ))}
        <label className="limit-custom" data-selected={custom}>
          <span aria-hidden="true">{custom ? `${value}${unit}` : '自定义'}</span>
          <input
            aria-label={money ? '自定义预算（元）' : '自定义送达时间（分钟）'}
            inputMode={money ? 'decimal' : 'numeric'} enterKeyHint="done" autoComplete="off"
            placeholder="自定义" value={draft ?? (custom ? String(value) : '')}
            onChange={event => edit(event.target.value.trim())} onBlur={finish}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
            }}
          />
        </label>
      </div>
    </fieldset>
  );
}
