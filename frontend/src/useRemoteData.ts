import { useEffect, useRef, useState } from 'react';
import { requestMessage } from './requestMessage';

/** A key change hides old results immediately; aborted or late responses cannot replace current data. */
export function useRemoteData<T>(key: string, enabled: boolean, load: (signal: AbortSignal) => Promise<T>, refresh?: number) {
  const pending = useRef<AbortController | null>(null);
  const loader = useRef(load);
  loader.current = load;
  const [attempt, setAttempt] = useState(0);
  type State = { key: string; refresh?: number; status: 'loading' | 'ready' | 'error'; data?: T; error?: string };
  const [state, setState] = useState<State>({ key, refresh, status: 'loading' });
  function retry() {
    setState(previous => ({ ...previous, status: 'loading', error: undefined }));
    setAttempt(previous => previous + 1);
  }
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    pending.current = controller;
    // Only retain data on a refresh of the same query, never across a change of filter.
    setState(previous => ({ key, refresh, status: 'loading',
      data: refresh !== undefined && previous.key === key ? previous.data : undefined }));
    // A stalled response (including its JSON body) must release the spinner.
    // Keep same-query cards on failure; never resurrect a previous search.
    function fail(error: string) {
      setState(previous => ({ key, refresh, status: 'error', error,
        data: refresh !== undefined && previous.key === key ? previous.data : undefined }));
    }
    const timeout = window.setTimeout(() => {
      fail('加载超时，请重试。');
      controller.abort();
    }, 8_000);
    function finish() {
      window.clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
    controller.signal.addEventListener('abort', finish, { once: true });
    void loader.current(controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, refresh, status: 'ready', data });
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      fail(requestMessage(error));
      controller.abort(); // Also stop sibling requests in a failed batch.
    }).finally(finish);
    return () => controller.abort();
  }, [key, enabled, attempt, refresh]);
  // Report a pending refresh on the first render, before the effect runs. This
  // lets home hide personalized badges immediately after a consent change.
  const current: State = state.key !== key ? { key, status: 'loading' }
    : state.refresh !== refresh ? { key, status: 'loading', data: state.data } : state;
  // An edit wins over any older in-flight read, even if its response arrives last.
  function cancelRefresh() {
    if (!pending.current) return;
    pending.current.abort();
    setState(previous => previous.data === undefined ? previous : { ...previous, status: 'ready', error: undefined });
  }
  function replace(data: T) {
    cancelRefresh();
    setState({ key, refresh, status: 'ready', data });
  }
  return { ...current, retry, cancelRefresh, replace };
}
