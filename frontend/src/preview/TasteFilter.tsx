import { ChevronDown } from 'lucide-react';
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
  const selected = extra.includes(value);
  const single = extra.length === 1 ? extra[0] : undefined;
  return <fieldset>
    <legend>{extra.length ? '偏好' : '口味'}</legend>
    <div className="condition-options taste-options">
      {standard.map(tag => <button key={tag} aria-pressed={value === tag} onClick={() => onChange(tag)}>{tag}</button>)}
      {single && single.length <= 3 ? (
        <button className="taste-extra" aria-pressed={selected} onClick={() => onChange(single)}>{single}</button>
      ) : extra.length > 0 && (
        <label className="taste-more" data-selected={selected}>
          <span aria-hidden="true">{selected ? value : '更多'}</span><ChevronDown aria-hidden="true" size={12} />
          <select aria-label="更多饮食偏好" value={selected ? value : ''} onChange={event => onChange(event.target.value)}>
            <option disabled value="">更多饮食偏好</option>
            {extra.map(tag => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </label>
      )}
    </div>
  </fieldset>;
}
