export const managedBeta = "managed-agents-2026-04-01";

type Sessions = {
  beta: {
    files: {
      list(args: {
        scope_id: string;
        betas: (typeof managedBeta)[];
      }): AsyncIterable<{ id: string; downloadable?: boolean | null }>;
      delete(id: string): Promise<unknown>;
    };
    sessions: { delete(id: string): Promise<unknown> };
  };
};

function missing(error: unknown) {
  return (error as { status?: number } | null)?.status === 404;
}
// The session, never a model-supplied filename, selects the outputs.
// Snapshot all pages before deleting so pagination cannot skip an extra copy.
export async function clearOutputs(client: Sessions, id: string) {
  if (!id) throw Error("file_scope");
  const outputs = new Set<string>();
  try {
    for await (const file of client.beta.files.list({ scope_id: id, betas: [managedBeta] })) {
      if (file.downloadable) outputs.add(file.id);
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
  let failed = false;
  for (const file of outputs) {
    try {
      await client.beta.files.delete(file);
    } catch (error) {
      if (!missing(error)) failed = true;
    }
  }
  // Keep the durable session deletion pending until all files are gone.
  if (failed) throw Error("output_cleanup");
}

export async function deleteRemote(client: Sessions, id: string) {
  await clearOutputs(client, id);
  try {
    await client.beta.sessions.delete(id);
  } catch (error) {
    if (!missing(error)) throw error;
  }
}
