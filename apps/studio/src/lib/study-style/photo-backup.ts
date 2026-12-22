import { createHash } from "node:crypto";
import type { StyleScope } from "@noisia/db/study-book/style-layers";

// Independent of Postgres. The object path alone still identifies the charge
// if the second PUT fails. Retrying the same bytes writes the same pair.
export async function backupPhoto(
  scope: StyleScope,
  file: Buffer,
  metadata: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
  transport = fetch,
) {
  const url = env.SUPABASE_URL?.replace(/\/$/, "");
  const bucket = env.SUPABASE_STORAGE_BUCKET_IMPORTS ?? env.SUPABASE_STORAGE_BUCKET_CORPUS_FILES ?? "corpus-files";
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !scope.studyId || !scope.organizationId || !scope.brandId) throw Error("backup_unavailable");
  const sha256 = createHash("sha256").update(file).digest("hex");
  const { receipt, scene, sceneHash, date } = metadata;
  const path = [
    "study-photo-recovery",
    scope.organizationId,
    scope.brandId,
    scope.workspaceId ?? "unassigned",
    scope.studyId,
    typeof receipt === "string" ? receipt : "legacy",
    sha256,
  ]
    .map(encodeURIComponent)
    .join("/");
  const put = async (ext: string, contentType: string, bytes: Buffer) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await transport(url + "/storage/v1/object/" + encodeURIComponent(bucket) + "/" + path + ext, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: {
            apikey: key,
            ...(key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {}),
            "Content-Type": contentType,
            "x-upsert": "true",
          },
          body: new Uint8Array(bytes),
        });
        await response.body?.cancel();
        if (response.ok) return;
        if (response.status >= 400 && response.status < 500 && ![408,409,425,429].includes(response.status)) break;
      } catch {
        /* A lost acknowledgement is safe to retry. */
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    throw Error("backup_unavailable");
  };
  await put(".png", "image/png", file);
  const record = { scope, receipt, scene, sceneHash, date, sha256, bytes: file.length, object: path + ".png" };
  await put(".json", "application/json", Buffer.from(JSON.stringify(record)));
}
