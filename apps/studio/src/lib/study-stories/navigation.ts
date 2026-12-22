import type { DraftTarget } from "../study-agent/stories";

export function storyPath(path: string, n: number, target: {study:string;revision?:number}, hash = "") {
  const params = target.revision !== undefined
    ? "?" + new URLSearchParams({ revision: String(target.revision) })
    : "";
  return path + "/historias/" + encodeURIComponent(target.study) + "/" + n + params + hash;
}
export function pagePath(path: string, n: number, draft?: DraftTarget, hash = "", slide?: string) {
  const params = new URLSearchParams({ view: "page", fromStory: String(n) });
  if (draft) {
    params.set("study", draft.study);
    params.set("revision", String(draft.revision));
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
