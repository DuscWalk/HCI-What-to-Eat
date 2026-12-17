import { Plus, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { useTransientError } from './useTransientError';

/** One-line input that adds a single tag; validation happens before any request. */
export function TagInput({
  label,
  placeholder,
  isTaken,
  fullMessage,
  onAdd,
}: {
  /** Accessible name of the input and the add button, e.g. “添加口味”. */
  label: string;
  placeholder: string;
  isTaken: (tag: string) => boolean;
  /** When set, the target list is full and this message is shown instead of adding. */
  fullMessage: string | null;
  onAdd: (tag: string) => Promise<boolean>;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const [draft, setDraft] = useState('');
  const [error, setError] = useTransientError();

  function submit() {
    const tag = draft.trim();
    const problem = !tag ? '请输入口味名称'
      : tag.length > 32 ? '口味名称不能超过 32 个字符'
        : isTaken(tag) ? '该口味已添加'
          : fullMessage;
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    void onAdd(tag).then((saved) => {
      if (saved) setDraft('');
    });
  }

  return (
    <>
      <form
        className="field-pill"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          id={id}
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError('');
          }}
        />
        <button className="field-action" type="submit" aria-label={label} title={label}>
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
    </>
  );
}
