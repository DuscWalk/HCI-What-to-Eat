import { useEffect, useRef, useState } from 'react';
import { requestMessage } from '../requestMessage';

/** A key change hides old results immediately; aborted or late responses cannot replace current data. */
export function useRemoteData<T>(key: string, enabled: boolean, load: (signal: AbortSignal) => Promise<T>) {
  const loader = useRef(load);
  loader.current = load;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; status: 'loading' | 'ready' | 'error'; data?: T; error?: string }>({ key, status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ key, status: 'loading' });
    void loader.current(controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, status: 'ready', data });
    }, (error: unknown) => {
      if (!controller.signal.aborted) setState({ key, status: 'error', error: requestMessage(error) });
    });
    return () => controller.abort();
  }, [key, enabled, attempt]);
  return { ...(state.key === key ? state : { key, status: 'loading' as const }), retry: () => setAttempt((value) => value + 1) };
}
