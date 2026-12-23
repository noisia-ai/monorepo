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
    const id = story ?? (current.startsWith(path + "/historias/") ? current.replace(/\/+$/, "").split("/").at(-2) : undefined);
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

// Older numeric links name a position only. Never interpret it as a study
// or use the first publication when there is more than one candidate.
export function legacyStoryTarget(segment:string, studies:readonly {id:string;published:boolean}[], published?:string) {
  if (/^[a-f0-9]{32}$/.test(segment)) return published ? null : {position:1,storyId:segment};
  if (!/^[1-9]\d?$/.test(segment)) return null;
  const position = Number(segment);
  const available = studies.filter(row=>row.published);
  if (published !== undefined)
    return available.some(row=>row.id===published) ? {position,study:published} : null;
  return available.length===1 ? {position,study:available[0]!.id} : {position};
}
