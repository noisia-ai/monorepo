import { clientContracts, type ClientContract } from "./client-contracts";
import { pickReaderFields } from "./reader-shape";
import { previewRequested } from "../navigation/listening-preview";
import { appSessionAudience } from "../navigation/app-navigation";

export function clientFields(contract: ClientContract, payload: unknown, team = false) {
  return team ? payload : pickReaderFields(clientContracts[contract], payload, contract) ?? {};
}

// Older output URLs have no workspace in the path. A preview can only narrow access.
export function teamReader(request: Request, user: { userType: string; primaryRole: string }, workspace?: string) {
  const preview = workspace ? previewRequested(request, workspace)
    : request.headers.get("cookie")?.split(";").some(pair => /^noisia-listening-preview-[^=]+=1$/.test(pair.trim()));
  return appSessionAudience(user) === "team" && !preview;
}

// GET variants outside the governed selector. A named view is never an
// authorization grant. The handler still checks the actor and workspace.
const native = ["all_conversations"] as const;
export const readerViews = {
  facets: ["mentions", "labeling"],
  listening: ["estimate"],
  "listening/metrics": native,
  mentions: native,
  "mentions/attributes": native,
  "topics-narratives": native,
  "topics-narratives/page": native,
  "topics-narratives/monitoring": native,
  "topics-narratives/[kind]/[termKey]": native,
  "topics-narratives/[kind]/[termKey]/inspection": native,
  "topics-narratives/[kind]/[termKey]/evidence": native
} as const;

export function validReaderView(request: Request, route: keyof typeof readerViews) {
  const values = new URL(request.url).searchParams.getAll("view");
  return !values.length || (values.length === 1 && readerViews[route].some(view => view === values[0]));
}
