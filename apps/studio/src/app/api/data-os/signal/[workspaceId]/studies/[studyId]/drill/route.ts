import { teamReader } from "@/lib/data-os/client-reader";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { z } from "zod";
import { pool } from "@/lib/db";
import { isSignalListeningEnabled, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { drill } from "@/lib/study-agent/drill";
import { loadSignalWorkspaceContextForTopics, topicResponse } from "../../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const request = z
  .object({
    token: z.string().regex(/^(?:row|\d{13})\.[a-f0-9]{64}$/),
    link: z
      .string()
      .regex(/^[\w-]{43}$/)
      .optional(),
  })
  .strict();
export async function POST(req: Request, context: { params: Promise<{ workspaceId: string; studyId: string }> }) {
  const { workspaceId, studyId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(req.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const unavailable = () => topicResponse({ error: "study_unavailable" }, 404);
  const {
    workspace,
    session: { appUser },
  } = loaded;
  if (
    !isSignalListeningEnabled() ||
    workspace.subject.type !== "brand" ||
    !z.string().uuid().safeParse(studyId).success
  )
    return unavailable();
  try {
    const { token, link } = request.parse(await req.json());
    const items = await drill(
      pool,
      {
        workspace: workspaceId,
        actor: appUser.id,
        brand: workspace.subject.id,
        organization: workspace.organizationId,
        team: readsWholeListeningSetup(appUser) && teamReader(req, appUser, workspaceId),
      },
      token,
      link,
      studyId,
    );
    return signalReaderResponse(req, loaded, "POST studies/[studyId]/drill", { items });
  } catch {
    return unavailable();
  }
}
