"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** List filters live in the URL (shareable, reload-safe, back button works). */
export function useQueryState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = useCallback((key: string, fallback = "") => params.get(key) ?? fallback, [params]);
  const hrefWith = useCallback(
    (changes: Record<string, string | number | undefined>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v === undefined || v === "") next.delete(k);
        else next.set(k, String(v));
      }
      const qs = next.toString();
      return qs ? `${pathname}?${qs}` : pathname;
    },
    [params, pathname]
  );
  /** Changes filters and goes back to page 1 unless a page is given. */
  const set = useCallback((changes: Record<string, string | number | undefined>) => router.push(hrefWith({ page: undefined, ...changes })), [router, hrefWith]);
  return { get, set, hrefWith, key: params.toString() };
}
