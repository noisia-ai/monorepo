import type Anthropic from "@anthropic-ai/sdk";
import { trackUpload } from "@noisia/db/agent-platform";
import { pool } from "@/lib/db";
import { mountMemory } from "./brand-memory";
import { managedTransport, sessionSpec, type managedSettings } from "./managed-transport";
import { mountSurvey } from "./sandbox";

export function sessionTransport(
  client: Anthropic,
  config: ReturnType<typeof managedSettings>,
  store: string | null,
  orphan: (remote: string) => Promise<void>,
  csv?: string,
) {
  const spec = sessionSpec(config, store ? [mountMemory(store)] : []);
  if (!csv) return managedTransport(client, spec);
  if (!store || !["estudio", "analista"].includes(config.profile)) throw Error("file_scope");
  // Validate network isolation before uploading bytes, register orphan cleanup
  // before linking the file and never bridge one session to another.
  return {
    ...managedTransport(client, spec),
    async create() {
      let file: string | undefined;
      const remote = await managedTransport(client, spec, async () => {
        const resource = await mountSurvey(client, csv);
        file = resource.file_id;
        try {
          await trackUpload(pool, file);
        } catch {
          await client.beta.files.delete(file);
          throw Error("upload_unavailable");
        }
        return [resource];
      }).create();
      if (file)
        try {
          await trackUpload(pool, file, remote);
        } catch {
          await orphan(remote);
          throw Error("upload_unavailable");
        }
      return remote;
    },
  };
}
