"use client";

import { useEffect } from "react";
import { Provider } from "react-redux";
import { restoreSession } from "@/redux/features/userSlice";
import { store } from "@/redux/store";

export function Providers({ children }: { children: React.ReactNode }) {
  // Asks the desktop app who is signed in (no bridge = a normal browser)
  useEffect(() => {
    void store.dispatch(restoreSession());
  }, []);

  return <Provider store={store}>{children}</Provider>;
}
