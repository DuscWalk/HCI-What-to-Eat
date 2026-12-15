import { CircleAlert, CircleCheck, LoaderCircle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastTone = 'pending' | 'success' | 'error';
export type ToastState = { id: number; tone: ToastTone; text: string };

const autoDismissMs: Record<ToastTone, number | null> = { pending: null, success: 3200, error: 6000 };

/**
 * Floating feedback layer: it never takes part in page flow, so saving or
 * clearing a setting cannot push the cards down and back up again.
 */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const sequence = useRef(0);
  const notify = useCallback((tone: ToastTone, text: string) => {
    setToast({ id: ++sequence.current, tone, text });
  }, []);
  const dismiss = useCallback(() => setToast(null), []);
  return { toast, notify, dismiss };
}

export function Toast({ toast, onDismiss, className = '', action }: {
  toast: ToastState | null; onDismiss: () => void; className?: string;
  action?: { label: string; onClick: () => void };
}) {
  useEffect(() => {
    if (!toast) return;
    const delay = action ? null : autoDismissMs[toast.tone];
    if (delay === null) return;
    const timer = window.setTimeout(onDismiss, delay);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss, Boolean(action)]);

  if (!toast) return null;
  const Icon = toast.tone === 'error' ? CircleAlert : toast.tone === 'success' ? CircleCheck : LoaderCircle;

  return (
    <div
      className={`toast toast--${toast.tone} ${className}`}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <span className="toast-icon" aria-hidden="true"><Icon size={17} /></span>
      <p className="toast-text">{toast.text}</p>
      {action && <button className="toast-action" type="button" onClick={action.onClick}>{action.label}</button>}
      <button className="toast-close" type="button" aria-label="关闭提示" onClick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
