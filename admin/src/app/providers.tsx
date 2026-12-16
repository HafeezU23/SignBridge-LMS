"use client";

import { useEffect } from "react";
import { Provider } from "react-redux";
import { whenSessionEnds } from "@/lib/api";
import { restoreSession, signedOut } from "@/redux/features/userSlice";
import { store } from "@/redux/store";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    whenSessionEnds(() => store.dispatch(signedOut()));
    void store.dispatch(restoreSession());
  }, []);
  return <Provider store={store}>{children}</Provider>;
}
