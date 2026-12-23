import type { DraftTarget } from "../study-agent/stories";

export function storyPath(path: string, n: number, target: {study:string;revision?:number}, hash = "") {
  const params = target.revision !== undefined
    ? "?" + new URLSearchParams({ revision: String(target.revision) })
    : "";
  return path + "/historias/" + encodeURIComponent(target.study) + "/" + n + params + hash;
}
export function pagePath(path: string, n: number, draft?: DraftTarget, hash = "", slide?: string, story?: string) {
  const params = new URLSearchParams({ view: "page", fromStory: String(n) });
  if (draft) {
    params.set("study", draft.study);
    params.set("revision", String(draft.revision));
  }
  // A team member returning from a published story has no grant fragment.
  if (!draft && !hash) {
    const current = typeof location === "undefined" ? "" : location.pathname;
    const id = story ?? (current.startsWith(path + "/historias/") ? current.split("/").at(-2) : undefined);
    if (id && /^[a-f0-9]{32}$/.test(id)) params.set("story", id);
  }
  if (slide) params.set("slide", slide);
  return path + "?" + params + hash;
}
const key = "study-reading-mode";
export function rememberMode(mode: "stories" | "page") {
  try {
    sessionStorage.setItem(key, mode);
  } catch {
    /* Private browsing can disable storage. */
  }
}
export function opensStories() {
  if (new URLSearchParams(location.search).get("view") === "page") return false;
  try {
    const mode = sessionStorage.getItem(key);
    if (mode === "stories" || mode === "page") return mode === "stories";
  } catch {
    /* Use the device default. */
  }
  return !window.matchMedia("(min-width: 768px)").matches;
}

// A server action can still be settling when a shared reader switches views.
// Give the destination its own document so its navigation cannot be discarded
// by an update to the previous tree. Keep the share token in the fragment.
export function openShared(href: string, replace: boolean) {
  const destination = new URL(href, location.href);
  if (destination.origin !== location.origin) throw new Error("invalid_study_destination");
  if (replace) location.replace(destination.href);
  else location.assign(destination.href);
}

// Automatic redirects follow a server read. Let the current document finish
// a paint before unloading it, and cancel the redirect if the link changes.
export function redirectShared(href: string, onFailure?: () => void) {
  const source = location.href;
  let frame: number;
  let pending = true;
  const cancel = () => {
    pending = false;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  function navigate() {
    if (!pending) return;
    cancel();
    if (location.href !== source) return;
    try {
      openShared(href, true);
    } catch {
      onFailure?.();
    }
  }
  // A background tab may receive no animation frames until it is selected.
  const timer = setTimeout(navigate, 500);
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(navigate);
  });
  return cancel;
}

export function onlineStudyPath(base: string, { id, published }: { id: string; published: boolean }) {
  return base + "/online" + (published ? "?published=" : "?study=") + encodeURIComponent(id);
}
