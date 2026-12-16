"use client";
import { RouteRequest, useRouteRequest } from "./useRouteRequest";
import { useEffect, useRef, useState } from "react";

/** Keep the last successful response during a query change within one resource.
 * A new scope (including a change of actor), a null URL or any error clears it.
 * Consumers must disable edits on retained results. */
export function useRetainedRead<T>(url: string | null, scope: string, revision = 0, initial?: T) {
  const request = useRef<RouteRequest | null>(null);
  useRouteRequest(request);
  const [retry, bump] = useState(0);
  const [result, set] = useState<{ scope: string; url: string; revision: number; value: T | null }>();
  useEffect(() => {
    if (!url) {
      set(undefined);
      return;
    }
    if (initial !== undefined) {
      set({ scope, url, revision, value: initial });
      return;
    }
    const controller = new RouteRequest();
    request.current=controller;
    const settle = (value: T | null) => {
      if (!controller.stale) set({ scope, url, revision, value });
    };
    void fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => settle(response.ok ? ((await response.json()) as T) : null))
      .catch(() => settle(null));
    return () => controller.abort();
  }, [url, scope, revision, retry, initial, request]);
  const previous = url && result?.scope === scope ? result : undefined;
  const pending =
    !!url && initial === undefined && (!previous || previous.url !== url || previous.revision !== revision);
  return {
    data: !url ? undefined : (initial ?? (pending ? (previous?.value ?? undefined) : previous?.value)),
    pending,
    retry: () => {
      set(undefined);
      bump((n) => n + 1);
    },
  };
}
