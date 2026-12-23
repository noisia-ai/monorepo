import { listWorkspaceOptions, findWorkspace, findLegacyWorkspace } from "@noisia/db/studio-brand-access";
import { cache } from "react";
import {
  SignalBackendContractError,
  canonicalizeSignalTimezone,
  validateSignalWorkspaceIdentityV1
} from "@noisia/query-engine";

export type SignalWorkspaceCorpusRole = "operational" | "strategic" | "legacy";

export type SignalWorkspaceUser = {
  id: string;
  userType: string;
  organizationId: string | null;
};

export type SignalWorkspaceLookup =
  | { workspaceId: string; workspaceSlug?: never; organizationId?: string }
  | { workspaceId?: never; workspaceSlug: string; organizationId?: string };

export type SignalWorkspaceCorpus = {
  id: string;
  name: string | null;
  role: SignalWorkspaceCorpusRole;
  status: string;
  validFrom: string;
  methodologySlug: string | null;
  outputId: string | null;
};

export type ResolvedSignalWorkspace = {
  contractVersion: "signal-backend-v1";
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  subject: { type: "brand" | "theme"; id: string };
  timezone: string;
  status: string;
  corpora: SignalWorkspaceCorpus[];
};

export function requireOperationalCorpus(
  workspace: Pick<ResolvedSignalWorkspace, "corpora">
) {
  const operational = workspace.corpora.filter(
    (corpus) => corpus.role === "operational"
  );
  if (operational.length === 0) {
    throw new SignalBackendContractError(
      "not_available",
      "Workspace has no active operational corpus."
    );
  }
  if (operational.length > 1) {
    throw new SignalBackendContractError(
      "not_available",
      "Workspace operational corpus contract is ambiguous.",
      { operational_corpora: operational.length }
    );
  }
  return operational[0]!;
}

export type SignalWorkspaceStoreRow = Omit<ResolvedSignalWorkspace, "contractVersion"> & {
  hasBrandAccess: boolean;
};

type NormalizedSignalWorkspaceLookup = (
  | { workspaceId: string; workspaceSlug?: never }
  | { workspaceId?: never; workspaceSlug: string }
) & { organizationId: string | null };

export type SignalWorkspaceOption = {
  id: string;
  slug: string;
  name: string;
  subjectType: "brand" | "theme";
};

export interface SignalWorkspaceResolverStore {
  loadWorkspace(lookup: NormalizedSignalWorkspaceLookup, userId: string): Promise<SignalWorkspaceStoreRow | null>;
  loadWorkspaceForLegacyOutput?(outputId: string, userId: string): Promise<SignalWorkspaceStoreRow | null>;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export function canAccessSignalWorkspace(user: SignalWorkspaceUser, row: SignalWorkspaceStoreRow) {
  if (user.userType === "noisia_internal") return true;
  if (!user.organizationId || user.organizationId !== row.organizationId) return false;
  return row.subject.type === "theme" || row.hasBrandAccess;
}

export async function resolveSignalWorkspaceWithStore(
  store: SignalWorkspaceResolverStore,
  user: SignalWorkspaceUser,
  lookup: SignalWorkspaceLookup
): Promise<ResolvedSignalWorkspace | null> {
  const normalized = normalizeLookup(user, lookup);
  const row = await store.loadWorkspace(normalized, user.id);
  if (!row || !canAccessSignalWorkspace(user, row)) return null;
  return publicWorkspace(row);
}

const byId = cache((user: SignalWorkspaceUser, workspaceId: string) =>
  resolveSignalWorkspaceWithStore(postgresSignalWorkspaceStore, user, { workspaceId })
);

export async function resolveSignalWorkspaceForUser(
  user: SignalWorkspaceUser,
  lookup: SignalWorkspaceLookup
) {
  if (lookup.workspaceId && lookup.organizationId === undefined) return byId(user, lookup.workspaceId);
  return resolveSignalWorkspaceWithStore(postgresSignalWorkspaceStore, user, lookup);
}

export async function resolveLegacyOutputSignalWorkspaceForUser(
  user: SignalWorkspaceUser,
  outputId: string,
  store: SignalWorkspaceResolverStore = postgresSignalWorkspaceStore
) {
  const normalizedOutputId = outputId.trim().toLowerCase();
  if (!UUID_PATTERN.test(normalizedOutputId)) return null;
  const row = await store.loadWorkspaceForLegacyOutput?.(normalizedOutputId, user.id);
  if (!row || !canAccessSignalWorkspace(user, row)) return null;
  return publicWorkspace(row);
}

export async function listSignalWorkspaceOptionsForUser(
  user: SignalWorkspaceUser
): Promise<SignalWorkspaceOption[]> {
  const { pool } = await import("@/lib/db");
  const result = await listWorkspaceOptions(pool, user);
  return result.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    subjectType: row.subject_type
  }));
}

function normalizeLookup(
  user: SignalWorkspaceUser,
  lookup: SignalWorkspaceLookup
): NormalizedSignalWorkspaceLookup {
  const organizationId = (lookup.organizationId ?? user.organizationId)?.trim().toLowerCase();
  if (
    (!organizationId || !UUID_PATTERN.test(organizationId))
    && user.userType !== "noisia_internal"
  ) {
    throw new Error("organizationId is required and must be a UUID when resolving a Signal workspace.");
  }
  if (lookup.workspaceId) {
    const workspaceId = lookup.workspaceId.trim().toLowerCase();
    if (!UUID_PATTERN.test(workspaceId)) throw new Error("workspaceId must be a UUID.");
    return { workspaceId, organizationId: organizationId ?? null };
  }
  if (!lookup.workspaceSlug) throw new Error("workspaceSlug is required.");
  const workspaceSlug = lookup.workspaceSlug.trim().toLowerCase();
  if (!SLUG_PATTERN.test(workspaceSlug)) throw new Error("workspaceSlug must be canonical.");
  return { workspaceSlug, organizationId: organizationId as string };
}

function publicWorkspace(row: SignalWorkspaceStoreRow): ResolvedSignalWorkspace {
  const identity = validateSignalWorkspaceIdentityV1({
    workspace_id: row.id,
    organization_id: row.organizationId,
    workspace_slug: row.slug,
    subject: row.subject,
    timezone: canonicalizeSignalTimezone(row.timezone)
  });
  return {
    contractVersion: identity.contract_version,
    id: identity.workspace_id,
    organizationId: identity.organization_id,
    slug: identity.workspace_slug,
    name: row.name,
    subject: identity.subject,
    timezone: identity.timezone,
    status: row.status,
    corpora: row.corpora
  };
}

const postgresSignalWorkspaceStore: SignalWorkspaceResolverStore = {
  async loadWorkspace(lookup, userId) {
    const { pool } = await import("@/lib/db");
    return mapWorkspaceRow(await findWorkspace(pool, lookup, userId));
  },

  async loadWorkspaceForLegacyOutput(outputId, userId) {
    const { pool } = await import("@/lib/db");
    return mapWorkspaceRow(await findLegacyWorkspace(pool, outputId, userId));
  }
};

function mapWorkspaceRow(input: unknown): SignalWorkspaceStoreRow | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const brandId = typeof row.brand_id === "string" ? row.brand_id : null;
  const themeId = typeof row.theme_id === "string" ? row.theme_id : null;
  if ((!brandId && !themeId) || (brandId && themeId)) return null;
  const corpora = Array.isArray(row.corpora) ? row.corpora : [];
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    slug: String(row.slug),
    name: typeof row.subject_name === "string" ? row.subject_name : String(row.slug),
    subject: brandId ? { type: "brand", id: brandId } : { type: "theme", id: themeId as string },
    timezone: String(row.timezone),
    status: String(row.status),
    hasBrandAccess: row.has_brand_access === true,
    corpora: corpora.map((item) => {
      const corpus = item as Record<string, unknown>;
      return {
        id: String(corpus.id),
        name: corpus.name == null ? null : String(corpus.name),
        role: String(corpus.role) as SignalWorkspaceCorpusRole,
        status: String(corpus.status),
        validFrom: new Date(String(corpus.validFrom)).toISOString(),
        methodologySlug:
          typeof corpus.methodologySlug === "string" ? corpus.methodologySlug : null,
        outputId: typeof corpus.outputId === "string" ? corpus.outputId : null
      };
    })
  };
}
