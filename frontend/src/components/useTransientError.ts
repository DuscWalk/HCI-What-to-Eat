import { useCallback, useEffect, useState } from 'react';

/** Repeating the same validation error restarts its timeout. */
export function useTransientError() {
  const [error, setError] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(timer);
  }, [error]);
  const show = useCallback((message: string) => setError(message ? { message } : null), []);
  return [error?.message ?? '', show] as const;
}
