import { randomUUID } from "node:crypto";

import {
  authorizeBrandCallTranscriptUploadV1, BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, brandIntakeAgentCapMicroUsdV1, completeBrandIntakeAgentRunV1,
  failBrandIntakeAgentRunV1, loadBrandCallTranscriptV1, recordBrandCallTranscriptTextV1, registerBrandCallTranscriptV1, reserveBrandIntakeAgentRunV1
} from "@noisia/db";
import { getTranslations } from "next-intl/server";

import { callAnthropicTool, countAnthropicInputTokens } from "@/lib/anthropic/messages";
import { pool } from "@/lib/db";
import type { TranscriptIntakeDeps } from "@/lib/engagements/transcript-intake-service";
import { readTranscriptPdf } from "@/lib/engagements/transcript-pdf-text";
import { getTranscriptObject, putTranscriptObject, TranscriptStorageError } from "@/lib/engagements/transcript-storage";
import { TRANSCRIPT_TO_INTAKE_MODEL } from "@/lib/engagements/transcript-to-intake";
import type { TranscriptUploadDeps } from "@/lib/engagements/transcript-upload-service";

/** The real database, the real private storage and the PDF reader behind an upload. */
export function transcriptUploadDeps(): TranscriptUploadDeps {
  return {
    authorize: (actor_user_id) => authorizeBrandCallTranscriptUploadV1({ database: pool, actor_user_id }),
    newId: () => randomUUID(),
    // One line a person or a job can search for. The scheduled clean-up of NOI-167 reads these.
    orphaned: (storage_key) => console.warn(JSON.stringify({ event: "transcript_object_orphaned", storage_key })),
    put: (args) => putTranscriptObject(args),
    readPdf: (bytes) => readTranscriptPdf(bytes),
    register: (args) => registerBrandCallTranscriptV1({ database: pool, ...args }),
    recordText: (args) => recordBrandCallTranscriptTextV1({ database: pool, ...args })
  };
}

/**
 * The real database, storage and provider behind the agent that reads a
 * call. The brief is always shown to the model with its English labels,
 * whatever language the person reads the screen in, so the same call is the
 * same request.
 */
export async function transcriptIntakeDeps(): Promise<TranscriptIntakeDeps> {
  const t = await getTranslations({ locale: "en-US", namespace: "Briefs" });
  return {
    labels: {
      field: (key) => t(`fields.${key}.label`),
      option: (field, option) => t(`options.${field}.${option}`),
      kind: (kind) => t(`templates.${kind}.title`)
    },
    costLimit: BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1,
    costCap: (estimate) => brandIntakeAgentCapMicroUsdV1(TRANSCRIPT_TO_INTAKE_MODEL, estimate),
    countTokens: (request) => countAnthropicInputTokens(request),
    callTool: (request) => callAnthropicTool(request),
    loadTranscript: (args) => loadBrandCallTranscriptV1({ database: pool, ...args }),
    readText: async (transcript) => {
      if (!transcript.text_storage_key) throw new TranscriptStorageError("transcript_storage_failed");
      return new TextDecoder("utf-8").decode(await getTranscriptObject(transcript.text_storage_key));
    },
    reserveRun: (args) => reserveBrandIntakeAgentRunV1({ database: pool, kind: "transcript_to_intake", ...args }),
    completeRun: (args) => completeBrandIntakeAgentRunV1({ database: pool, ...args }),
    failRun: (args) => failBrandIntakeAgentRunV1({ database: pool, ...args })
  };
}
