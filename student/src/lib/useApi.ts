import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./api";

/**
 * Runs a service call and keeps its result. `key` names the request: when it changes the call runs
 * again, and the previous data stays on screen until the new one arrives (same as womens).
 * `reload()` runs it again after a change (data stays on screen meanwhile); `setData` updates it in place.
 */
export function useApi<T>(load: () => Promise<T>, key = "") {
  const loadRef = useRef(load);
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error: string } | null>(null);
  const current = `${key}#${round}`;

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((data) => !cancelled && setState({ key: current, data, error: "" }))
      .catch((e) => !cancelled && setState((prev) => ({ key: current, data: prev?.data, error: errorMessage(e) })));
    return () => {
      cancelled = true;
    };
  }, [current]);

  const reload = useCallback(() => setRound((r) => r + 1), []);
  const setData = useCallback((update: (data: T) => T) => setState((prev) => (prev?.data === undefined ? prev : { ...prev, data: update(prev.data) })), []);

  return { data: state?.data, error: state?.key === current ? state.error : "", loading: state?.key !== current, reload, setData };
}
