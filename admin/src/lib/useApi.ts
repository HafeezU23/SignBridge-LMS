import { useEffect, useRef, useState } from "react";
import { errorMessage } from "./api";

/**
 * Runs a service call and keeps its result. `key` names the request: when it changes the call runs
 * again, and the previous data stays on screen until the new one arrives (same as womens).
 */
export function useApi<T>(load: () => Promise<T>, key = "") {
  const loadRef = useRef(load);
  const [state, setState] = useState<{ key: string; data?: T; error: string } | null>(null);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((data) => !cancelled && setState({ key, data, error: "" }))
      .catch((e) => !cancelled && setState((prev) => ({ key, data: prev?.data, error: errorMessage(e) })));
    return () => {
      cancelled = true;
    };
  }, [key]);

  return { data: state?.data, error: state?.key === key ? state.error : "", loading: state?.key !== key };
}
