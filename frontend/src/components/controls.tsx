import { Minus, Plus } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';

type SegmentValue = string | number | null;

export function SegmentedControl<T extends SegmentValue>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const index = options.findIndex((option) => option.value === value);
  const style = {
    '--seg-count': options.length,
    '--seg-index': Math.max(index, 0),
  } as CSSProperties;

  return (
    <div
      className={`segmented${index < 0 ? ' segmented--idle' : ''}`}
      role="group"
      aria-label={label}
      style={style}
    >
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function SettingToggle({
  title,
  description,
  checked,
  icon,
  extra,
  onChange,
  disabled = false,
}: {
  title: string;
  description?: string;
  checked: boolean;
  icon?: ReactNode;
  /** Shown under the description, e.g. a link to where the data can be corrected. */
  extra?: ReactNode;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="setting-row setting-toggle">
      {icon && <span className="setting-icon" aria-hidden="true">{icon}</span>}
      <div className="setting-copy">
        <label className="setting-title" htmlFor={id}>{title}</label>
        {description && <p className="setting-desc" id={hintId}>{description}</p>}
        {extra && <div className="setting-extra">{extra}</div>}
      </div>
      <span className="switch">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-describedby={description ? hintId : undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
      </span>
    </div>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`减少${label}`}
        title={`减少${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <output aria-label={`当前${label}`} aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={`增加${label}`}
        title={`增加${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
