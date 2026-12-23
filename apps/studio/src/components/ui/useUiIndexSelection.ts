"use client";

import { useSearchParams } from "next/navigation";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useOwnsPage } from "./useRouteRequest";
import tokens from "../../../../../packages/ui-tokens/tokens.json";

export const wideIndex = `(min-width: ${tokens.breakpoint.desktop})`;

function listenToDesktop(refresh: () => void) {
  const match = window.matchMedia?.(wideIndex);
  match?.addEventListener("change", refresh);
  return () => match?.removeEventListener("change", refresh);
}

export function useDesktopWidth() {
  return useSyncExternalStore(listenToDesktop, () => window.matchMedia?.(wideIndex).matches ?? false, () => null);
}

// Keep the breakpoint in sync with the side-by-side layout of UiReadingList.
const detail = `(min-width: ${tokens.breakpoint.detail})`;
function listenToWidth(refresh: () => void) {
  const match = window.matchMedia?.(detail);
  match?.addEventListener("change", refresh);
  return () => match?.removeEventListener("change", refresh);
}

/** Enough space for a full table and a separate reading column. */
export function useWideDetail() {
  return useSyncExternalStore(listenToWidth, () => window.matchMedia?.(detail).matches ?? false, () => false);
}

/** The caller supplies public selection keys, never private identifiers. */
export function useUiIndexSelection(param: string, keys: string[], first = keys[0]) {
  const [selected, setSelected] = useState<string | null>(null);
  const ownsPage = useOwnsPage();
  const routeKey = useSearchParams()?.get(param);
  const options = JSON.stringify(keys);
  useLayoutEffect(() => {
    const valid: string[] = JSON.parse(options);
    if (!valid.length) { setSelected(null); return; }
    const wide = window.matchMedia(wideIndex);
    function read() {
      if (!ownsPage()) return;
      const url = new URL(window.location.href);
      const current = url.searchParams.get(param);
      const next = current && valid.includes(current) ? current : wide.matches ? first ?? null : null;
      if (current !== next && url.protocol.startsWith("http")) {
        if (next) url.searchParams.set(param, next); else url.searchParams.delete(param);
        window.history.replaceState(window.history.state, "", url);
      }
      setSelected(next);
    }
    read();
    wide.addEventListener("change", read);
    window.addEventListener("popstate", read);
    return () => {
      wide.removeEventListener("change", read);
      window.removeEventListener("popstate", read);
    };
  }, [options, first, param, ownsPage, routeKey]);

  function select(key: string | null) {
    if (!ownsPage() || key && !keys.includes(key)) return;
    const url = new URL(window.location.href);
    const history = window.history;
    const phone = !window.matchMedia(wideIndex).matches;
    if (url.protocol.startsWith("http")) {
      if (key) url.searchParams.set(param, key); else url.searchParams.delete(param);
      if (phone && !key && history.state?.uiStack === param) {
        history.back();
        return;
      }
      if (phone && key && !selected) history.pushState({ uiStack: param }, "", url);
      else history.replaceState(history.state, "", url);
    }
    setSelected(key);
  }
  return [selected && keys.includes(selected) ? selected : null, select] as const;
}
