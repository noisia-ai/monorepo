"use client";

import { usePathname } from "next/navigation";
import { useCallback, useLayoutEffect, useRef } from "react";

// The address can change before Next commits the new tree. Keep both checks:
// cancel on a router commit or pop, and check the live path when the response settles.
export class RouteRequest extends AbortController {
  constructor(readonly path = window.location.pathname) { super(); }
  get stale() {
    return this.signal.aborted || this.path !== window.location.pathname;
  }
}

export function useRouteRequest(current: {readonly current: RouteRequest | null}) {
  const route = usePathname();
  useLayoutEffect(() => {
    const cancel = () => {
      if (current.current?.stale) current.current.abort();
    };
    cancel();
    window.addEventListener("popstate", cancel);
    return () => window.removeEventListener("popstate", cancel);
  }, [current, route]);
  useLayoutEffect(() => () => current.current?.abort(), [current]);
}

// For a single page (detail, table, index), a delayed close or resize must
// never add a selection to a different page that happens to be mounting.
export function useOwnsPage() {
  const path = useRef<string | null>(null);
  useLayoutEffect(() => {
    path.current = window.location.pathname;
    return () => { path.current = null; };
  }, []);
  return useCallback(() => path.current === window.location.pathname, []);
}
