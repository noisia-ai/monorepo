import { readSignalSemanticContext } from "@noisia/db/studio-studies";
import { embedTexts, getEmbeddingModel, hasEmbeddingProvider, vectorLiteral } from "@noisia/query-engine";
import { pool } from "@/lib/db";
import { isUndefinedTableError } from "@/lib/db/errors";

export type SemanticMatch = {
  source_type: "knowledge_source" | "mention";
  source_id: string | null;
  mention_id: string | null;
  title: string | null;
  text: string;
  similarity: number;
  platform: string | null;
  published_at: string | null;
  metadata: Record<string, unknown>;
};

export { buildSignalSemanticContextSql } from "@noisia/db/studio-studies";

export async function retrieveSignalSemanticContext(args: {
  outputId: string;
  corpusId: string;
  query: string;
  limit?: number;
}): Promise<{ matches: SemanticMatch[]; embeddingAvailable: boolean }> {
  const query = args.query.trim();
  if (!query) return { matches: [], embeddingAvailable: hasEmbeddingProvider() };
  if (!hasEmbeddingProvider()) return { matches: [], embeddingAvailable: false };

  const embeddingModel = getEmbeddingModel();
  const [embedded] = await embedTexts({
    inputs: [{ id: "query", text: query.slice(0, 4000) }],
    batchSize: 1,
    inputType: "query",
    model: embeddingModel
  });
  if (!embedded) return { matches: [], embeddingAvailable: false };

  const limit = Math.min(Math.max(args.limit ?? 12, 1), 30);
  const result = await querySignalSemanticContext({
    outputId: args.outputId,
    corpusId: args.corpusId,
    embedding: vectorLiteral(embedded.embedding),
    limit,
    embeddingModel
  });

  return {
    embeddingAvailable: true,
    matches: result.rows.map((row) => ({
      source_type: row.source_type,
      source_id: row.source_id,
      mention_id: row.mention_id,
      title: row.title,
      text: row.text,
      similarity: Number(row.similarity ?? 0),
      platform: row.platform,
      published_at: row.published_at,
      metadata: recordValue(row.metadata)
    }))
  };
}

async function querySignalSemanticContext(args: {
  outputId: string;
  corpusId: string;
  embedding: string;
  limit: number;
  embeddingModel: string;
}) {
  try {
    return await readSignalSemanticContext(pool, args, true);
  } catch (error) {
    if (!isUndefinedTableError(error)) throw error;
    return readSignalSemanticContext(pool, args, false);
  }
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}
