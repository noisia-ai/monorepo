import { z } from "zod";
import { sourcePanel, sourceTool } from "@noisia/db/source-plans";
import { sourcesEnabled } from "@/lib/agent-tools/approved-sources";
import { chatSources } from "@/lib/agent-tools/brand-skills";
import { loadSignalWorkspaceContextForManagement } from "@/app/api/data-os/_lib/load";
import { getAppOrigin } from "@/lib/url/origin";
import { pool } from "@/lib/db";

type Context = { params: Promise<{ workspaceId: string }> };
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function current(ctx: Context) {
  const loaded = await loadSignalWorkspaceContextForManagement((await ctx.params).workspaceId);
  if ("response" in loaded) return loaded.response;
  if (loaded.session.appUser.userType !== "noisia_internal" || !sourcesEnabled()) return reply(null, 403);
  return sourcePanel(pool, loaded.workspace.id, loaded.session.appUser.id);
}
export async function GET(_request: Request, ctx: Context) {
  try {
    const panel = await current(ctx);
    return panel instanceof Response ? panel : reply(panel?.view ?? null);
  } catch {
    return reply(null, 403);
  }
}
const input = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("chat"),
      revision: z.string().uuid(),
      message: z.string().trim().min(1).max(1600),
      key: z.string().uuid(),
      locale: z.enum(["en-US", "es-MX"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("revert"),
      revision: z.string().uuid(),
      network: z.enum(["x", "tiktok", "instagram", "facebook", "youtube", "news", "maps"]),
      version: z.number().int().positive(),
      target: z.number().int().positive(),
    })
    .strict(),
]);
export async function POST(request: Request, ctx: Context) {
  const panel = await current(ctx);
  if (panel instanceof Response) return panel;
  if (request.headers.get("origin") !== getAppOrigin(request)) return reply(null, 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(null, 422);
  try {
    const data = parsed.data;
    if (!panel || panel.view.revision !== data.revision) return reply(null, 409);
    const s = panel.scope;
    if (data.action === "chat")
      return reply(
        await chatSources({ ...s, team: true }, s.engagement, s.revision, data.key, data.message, data.locale),
      );
    await sourceTool(pool, s, "fuentes__ajustar", {
      red: data.network,
      version: data.version,
      restaurar: data.target,
      motivo: "revert",
    });
    return reply({ ok: true });
  } catch {
    return reply(null, 409);
  }
}
