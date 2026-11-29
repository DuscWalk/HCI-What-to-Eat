import { Check, Circle, Plus, TriangleAlert, X } from 'lucide-react';
import { useId, useState } from 'react';

export function TagEditor({
  title,
  fieldLabel,
  tone,
  presets,
  tags,
  onChange,
}: {
  title: string;
  /** Used for the accessible names of the input and add button, e.g. “口味”. */
  fieldLabel: string;
  tone: 'taste' | 'avoid';
  presets: string[];
  tags: string[];
  onChange: (tags: string[]) => Promise<boolean>;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  function addTag(raw: string, fromInput: boolean) {
    const tag = raw.trim();
    if (!tag) {
      setError('标签不能为空。');
      return;
    }
    if (tag.length > 32) {
      setError('每个标签最多 32 个字符。');
      return;
    }
    if (tags.includes(tag)) {
      setError('这个标签已添加。');
      return;
    }
    if (tags.length >= 20) {
      setError('每组最多 20 个标签，请先移除一项。');
      return;
    }
    setError('');
    void onChange([...tags, tag]).then((saved) => {
      if (saved && fromInput) setDraft('');
    });
  }

  function removeTag(tag: string) {
    setError('');
    void onChange(tags.filter((item) => item !== tag));
  }

  const customTags = tags.filter((tag) => !presets.includes(tag));

  return (
    <div className={`tag-editor tag-editor--${tone}`} role="group" aria-label={title}>
      <div className="tag-editor-head">
        <h3>{title}</h3>
        <span className="tag-count" aria-label={`已选 ${tags.length} 项，共可添加 20 项`}>
          <b>{tags.length}</b><span aria-hidden="true"> / 20</span>
        </span>
      </div>

      <div className="tag-list">
        {presets.map((tag) => {
          const selected = tags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              className="chip"
              aria-pressed={selected}
              onClick={() => {
                if (selected) removeTag(tag);
                else addTag(tag, false);
              }}
            >
              <span className="chip-icon" aria-hidden="true">
                {selected ? <Check size={13} strokeWidth={2.6} /> : <Circle size={13} strokeWidth={1.6} />}
              </span>
              {tag}
            </button>
          );
        })}
        {customTags.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip chip--custom"
            aria-label={`移除标签 ${tag}`}
            onClick={() => removeTag(tag)}
          >
            {tag}
            <X size={13} aria-hidden="true" />
          </button>
        ))}
      </div>

      <form
        className="field-pill"
        onSubmit={(event) => {
          event.preventDefault();
          addTag(draft, true);
        }}
      >
        <input
          id={id}
          aria-label={`自定义${fieldLabel}`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          placeholder={`添加自定义${fieldLabel}`}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError('');
          }}
        />
        <button className="field-action" type="submit" aria-label={`添加${fieldLabel}`} title={`添加${fieldLabel}`}>
          <Plus size={15} aria-hidden="true" />
          <span aria-hidden="true">添加</span>
        </button>
      </form>

      {error && (
        <p className="field-error" id={errorId} role="alert">
          <TriangleAlert size={14} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
