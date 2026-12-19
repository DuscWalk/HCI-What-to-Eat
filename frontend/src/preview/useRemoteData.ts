import { useEffect, useRef, useState } from 'react';
import { requestMessage } from '../requestMessage';

/** A key change hides old results immediately; aborted or late responses cannot replace current data. */
export function useRemoteData<T>(key: string, enabled: boolean, load: (signal: AbortSignal) => Promise<T>, refresh?: number) {
  const loader = useRef(load);
  loader.current = load;
  const [attempt, setAttempt] = useState(0);
  type State = { key: string; refresh?: number; status: 'loading' | 'ready' | 'error'; data?: T; error?: string };
  const [state, setState] = useState<State>({ key, refresh, status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    // Only a same-key refresh can retain cards. Don't show the previous search or
    // drawer results, or restore the old list if navigating back during a search.
    setState(previous => ({ key, refresh, status: 'loading',
      data: refresh !== undefined && previous.key === key ? previous.data : undefined }));
    // A stalled response (including its JSON body) must release the spinner.
    // Keep same-query cards on failure; never resurrect a previous search.
    function fail(error: string) {
      setState(previous => ({ key, refresh, status: 'error', error,
        data: refresh !== undefined && previous.key === key ? previous.data : undefined }));
    }
    const timeout = window.setTimeout(() => {
      controller.abort();
      fail('加载超时，请重试。');
    }, 8_000);
    void loader.current(controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, refresh, status: 'ready', data });
    }, (error: unknown) => {
      if (!controller.signal.aborted) fail(requestMessage(error));
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [key, enabled, attempt, refresh]);
  // Report a pending refresh on the first render, before the effect runs. This
  // lets home hide personalized badges immediately after a consent change.
  const current: State = state.key !== key ? { key, status: 'loading' }
    : state.refresh !== refresh ? { key, status: 'loading', data: state.data } : state;
  return { ...current, retry: () => setAttempt((value) => value + 1) };
}
