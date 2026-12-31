import { clientFields, teamReader } from "@/lib/data-os/client-reader";
import { and, eq, sql } from "drizzle-orm";
import {
  brandKnowledgeSources,
  brandOsBriefs,
  brandOsCompetitors,
  brandOsLinks,
  brandOsProfiles,
  brandOsSeedSets,
  brandOsSeedTerms,
  brands,
  brandSeeds,
  competitors,
  dataAssets,
  lineageEdges,
  organizations,
  signalPopulationDefinitions,
  signalRefreshPolicies,
  signalWorkspacePopulationPointers,
  signalWorkspaceReports,
  signalWorkspaces,
  userBrandAccess,
  users
} from "@noisia/db";
import { db, pool } from "@/lib/db";
import { canCreateBrandOrTheme } from "@/lib/auth/roles";
import { canonicalClientBrandCreateRequestV1, clientBrandCreationDecisionV1 } from "@/lib/auth/client-brand-self-service";
import type { getAuthenticatedAppUser } from "@/lib/auth/session";
import { forbidden, validationError } from "@/lib/api/responses";
import { buildBrandDataOsFieldSpecs, type BrandDataOsFieldSpecs } from "@/lib/data-os/field-specs";
import { AUTOMATIC_BRAND_KNOWLEDGE_TITLE, buildAutomaticBrandContextText } from "@/lib/data-os/brand-automatic-knowledge";
import { brandCreationRequestDigestV1, storedBrandCreationRequestDigestV1 } from "@/lib/data-os/brand-creation-idempotency";
import {
  brandCreationConversationV1, brandCreationIntakeErrorResponse, brandCreationIntakeV1, findBrandCreationIntakeV1, linkBrandCreationConversationV1,
  writeBrandCreationIntakeV1
} from "@/lib/data-os/brand-creation-intake";
import { signalBrandOsCanonicalSnapshotHashV1 } from "@/lib/data-os/signal-governance-control-plane";
import { ensureBrandContextAfterCommittedMutationV1 } from "@/lib/data-os/signal-brand-context-preparation";
import { provisionBrandContextPolicyAfterCreationV1 } from "@/lib/data-os/brand-context-policy-provisioning";
import { createBrandSchema } from "@/lib/validation/brand";


type BrandIntakeTx = Pick<typeof db, "execute" | "insert" | "select" | "update">;
type BrandCreationActor = NonNullable<Awaited<ReturnType<typeof getAuthenticatedAppUser>>>["appUser"];

/** Shared UI/dev-test entry. The caller authenticates the actor; all creation authority,
 * transaction locks, canonicalization and replay checks remain in this service. */
export async function createBrandForActorV1(request: Request, actor: BrandCreationActor) {
  const internalCreation = canCreateBrandOrTheme(actor.primaryRole);
  const clientCreation = clientBrandCreationDecisionV1(actor);
  if (!internalCreation && !clientCreation.allowed) {
    return forbidden();
  }
  const mutationId = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (!mutationId) {
    return Response.json({ error: "idempotency_key_required", message: "La creación de marca requiere una clave idempotente." }, { status: 400 });
  }
  if (!UUID_PATTERN.test(mutationId)) {
    return Response.json({ error: "idempotency_key_invalid", message: "La solicitud de creación usa una clave idempotente inválida." }, { status: 400 });
  }
  const rawInput = asRecord(await request.json().catch(() => ({})));
  const canonicalInput = clientCreation.allowed
    ? canonicalClientBrandCreateRequestV1({ actor: actor, authority: clientCreation, mutationId, input: rawInput })
    : { ok: true as const, value: rawInput };
  if (!canonicalInput.ok) return clientBrandScopeForbidden();
  const parsed = createBrandSchema.safeParse(canonicalInput.value);
  if (!parsed.success) {
    return validationError(parsed.error);
  }
  if (parsed.data.preparation?.idempotency_key !== mutationId) {
    return Response.json({ error: "idempotency_key_mismatch", message: "La preparación debe usar la misma clave que la creación." }, { status: 422 });
  }
  if (parsed.data.mfp_opt_in && !(actor.userType === "noisia_internal"
    && ["noisia_admin","founder","admin"].includes(actor.primaryRole)
    && process.env.NOISIA_MENTION_FACETS_ENABLED === "true")) {
    return Response.json({error:"mfp_opt_in_forbidden"},{status:403});
  }
  // Optional: the brand's first engagement and the call it was read from. Without `intake` this is a no-op.
  const prepared = await brandCreationIntakeV1({ actor, database: pool, raw: rawInput.intake });
  if ("response" in prepared) return prepared.response;
  // Optional: the onboarding conversation this brand is created in. Without it this is a no-op.
  const onboarding = brandCreationConversationV1({ actor, raw: rawInput.onboarding_conversation_id });
  if ("response" in onboarding) return onboarding.response;

  let createdIntake: { engagement_id: string } | null = null;
  try {
    const created = await db.transaction(async (tx) => {
      if (clientCreation.allowed && !await lockClientBrandCreationAuthorityV1(tx, {
        actorUserId: actor.id,
        organizationId: clientCreation.organizationId
      })) return Promise.reject(new ClientBrandCreationAuthorityChanged());
      if (mutationId) {
        const [existingBrand] = await tx.select().from(brands).where(eq(brands.id, mutationId)).limit(1);
        if (existingBrand) {
          let expectedOrganizationId = parsed.data.organization_id ?? null;
          if (!expectedOrganizationId && parsed.data.organization_name) {
            const [existingOrganization] = await tx.select({ id: organizations.id }).from(organizations)
              .where(eq(organizations.slug, organizationSlug(parsed.data.organization_name.trim()))).limit(1);
            expectedOrganizationId = existingOrganization?.id ?? null;
          }
          if (!expectedOrganizationId || !sameCreatedBrandRequest(existingBrand, expectedOrganizationId, parsed.data)) {
            throw new BrandCreationIdempotencyConflict();
          }
          const [existingWorkspace] = await tx.select().from(signalWorkspaces)
            .where(eq(signalWorkspaces.brandId, existingBrand.id)).limit(1);
          if (!existingWorkspace || existingWorkspace.status !== "active"
              || existingWorkspace.organizationId !== expectedOrganizationId
              || existingWorkspace.timezone !== parsed.data.timezone
              || storedBrandCreationRequestDigestV1(existingWorkspace.metadata)
                !== brandCreationRequestDigestV1(expectedOrganizationId, parsed.data)) {
            throw new BrandCreationIdempotencyConflict();
          }
          if (clientCreation.allowed && !await verifyClientBrandCreationReplayV1(tx, {
            actorUserId: actor.id,
            brandId: existingBrand.id,
            workspaceMetadata: existingWorkspace.metadata
          })) throw new BrandCreationIdempotencyConflict();
          return { brand: existingBrand, signalWorkspace: existingWorkspace, replayed: true };
        }
      }
      let organizationId = parsed.data.organization_id;

      if (!organizationId && parsed.data.organization_name) {
        const orgName = parsed.data.organization_name.trim();
        const orgSlug = organizationSlug(orgName);
        const [org] = await tx
          .insert(organizations)
          .values({
            slug: orgSlug,
            legalName: orgName,
            displayName: orgName,
            hqCountry: null,
            industryPrimary: parsed.data.industry,
            isHolding: false,
            status: "active"
          })
          .onConflictDoUpdate({
            target: organizations.slug,
            set: {
              displayName: orgName,
              industryPrimary: parsed.data.industry,
              status: "active",
              updatedAt: new Date()
            }
          })
          .returning({ id: organizations.id });

        if (!org) {
          throw new Error("Organization could not be created.");
        }

        organizationId = org.id;
      }

      if (!organizationId) {
        throw new Error("Organization could not be resolved.");
      }

      const [createdBrand] = await tx
        .insert(brands)
        .values({
          id: mutationId || undefined,
          organizationId,
          slug: parsed.data.slug,
          name: parsed.data.name,
          displayName: parsed.data.display_name,
          industry: parsed.data.industry,
          industrySub: parsed.data.industry_sub,
          countries: parsed.data.countries,
          description: parsed.data.description,
          brandSeedHandles: parsed.data.brand_seed_handles,
          status: parsed.data.status,
          primaryBrandManagerUserId: parsed.data.primary_brand_manager_user_id
        })
        .onConflictDoNothing({ target: brands.id })
        .returning();

      if (!createdBrand) {
        const [existingBrand] = mutationId ? await tx.select().from(brands)
          .where(eq(brands.id, mutationId)).limit(1) : [];
        if (!existingBrand || !sameCreatedBrandRequest(existingBrand, organizationId, parsed.data)) {
          throw new BrandCreationIdempotencyConflict();
        }
        const [existingWorkspace] = await tx.select().from(signalWorkspaces)
          .where(eq(signalWorkspaces.brandId, existingBrand.id)).limit(1);
        if (!existingWorkspace || existingWorkspace.status !== "active"
            || existingWorkspace.organizationId !== organizationId
            || existingWorkspace.timezone !== parsed.data.timezone
            || storedBrandCreationRequestDigestV1(existingWorkspace.metadata)
              !== brandCreationRequestDigestV1(organizationId, parsed.data)) {
          throw new BrandCreationIdempotencyConflict();
        }
        if (clientCreation.allowed && !await verifyClientBrandCreationReplayV1(tx, {
          actorUserId: actor.id,
          brandId: existingBrand.id,
          workspaceMetadata: existingWorkspace.metadata
        })) throw new BrandCreationIdempotencyConflict();
        return { brand: existingBrand, signalWorkspace: existingWorkspace, replayed: true };
      }

      const signalWorkspace = await initializeBrandSignalWorkspace(tx, {
        organizationId,
        brandId: createdBrand.id,
        brandSlug: createdBrand.slug,
        timezone: parsed.data.timezone,
        createdByUserId: actor.id,
        creationRequestDigest: brandCreationRequestDigestV1(organizationId, parsed.data)
      });
      if (parsed.data.mfp_opt_in) {
        await tx.execute(sql`INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by)
          VALUES (${signalWorkspace.id}::uuid,'mention_facets',${actor.id}::uuid),
                 (${signalWorkspace.id}::uuid,'concept_membership',${actor.id}::uuid),
                 (${signalWorkspace.id}::uuid,'mfp_discovery',${actor.id}::uuid)`);
      }

      if (clientCreation.allowed) {
        const [granted] = await tx
          .insert(userBrandAccess)
          .values({
            userId: actor.id,
            brandId: createdBrand.id,
            accessLevel: clientCreation.accessLevel,
            grantedByUserId: actor.id
          })
          .onConflictDoNothing({ target: [userBrandAccess.userId, userBrandAccess.brandId] })
          .returning({ id: userBrandAccess.id });
        if (!granted) throw new ClientBrandCreationAuthorityChanged();
      }

      const brandAliases = uniqueStrings(parsed.data.brand_seed_handles);
      const brandDetectionPatterns = uniqueStrings([
        parsed.data.name,
        parsed.data.display_name ?? "",
        parsed.data.slug,
        ...brandAliases
      ]);

      const [insertedOwnedBrandSeed] = await tx
        .insert(brandSeeds)
        .values({
          canonicalName: parsed.data.display_name || parsed.data.name,
          aliases: brandAliases,
          detectionPatterns: brandDetectionPatterns,
          vertical: parsed.data.industry,
          subVertical: parsed.data.industry_sub,
          country: null,
          notes: "Created from Brand OS setup as the canonical owned brand seed.",
          active: true
        })
        .onConflictDoNothing({ target: brandSeeds.canonicalName })
        .returning({ id: brandSeeds.id });
      const [ownedBrandSeed] = insertedOwnedBrandSeed ? [insertedOwnedBrandSeed] : await tx
        .select({ id: brandSeeds.id })
        .from(brandSeeds)
        .where(eq(brandSeeds.canonicalName, parsed.data.display_name || parsed.data.name))
        .limit(1);

      const competitorSeedRefs: Array<{ name: string; seedId: string; priority: number }> = [];

      for (const [index, competitorName] of uniqueStrings(parsed.data.competitors).entries()) {
        const [insertedSeed] = await tx
          .insert(brandSeeds)
          .values({
            canonicalName: competitorName,
            aliases: [],
            detectionPatterns: [competitorName],
            vertical: parsed.data.industry,
            subVertical: parsed.data.industry_sub,
            country: null,
            active: true
          })
          .onConflictDoNothing({ target: brandSeeds.canonicalName })
          .returning({ id: brandSeeds.id });
        const [seed] = insertedSeed ? [insertedSeed] : await tx
          .select({ id: brandSeeds.id })
          .from(brandSeeds)
          .where(eq(brandSeeds.canonicalName, competitorName))
          .limit(1);

        if (!seed) continue;
        competitorSeedRefs.push({ name: competitorName, seedId: seed.id, priority: index + 1 });

        await tx
          .insert(competitors)
          .values({
            brandId: createdBrand.id,
            competitorBrandSeedId: seed.id,
            priority: index + 1,
            notes: "Created from Brand OS setup.",
            status: "current",
            effectiveFrom: new Date(),
            updatedAt: new Date()
          })
          .onConflictDoNothing();
      }

      const automaticKnowledge = buildAutomaticBrandContextText({
        name: createdBrand.displayName || createdBrand.name,
        description: parsed.data.description,
        industry: parsed.data.industry,
        industrySub: parsed.data.industry_sub,
        countries: parsed.data.countries,
        aliases: brandAliases,
        competitors: competitorSeedRefs.map((competitor) => competitor.name),
        notes: parsed.data.knowledge_notes
      });
      const [source] = await tx
        .insert(brandKnowledgeSources)
        .values({
          organizationId,
          brandId: createdBrand.id,
          studyCorpusId: null,
          sourceKind: "brand_os_context",
          title: AUTOMATIC_BRAND_KNOWLEDGE_TITLE,
          rawText: automaticKnowledge,
          extractedPayload: {
            summary: automaticKnowledge.slice(0, 1200),
            source: "automatic_brand_os",
            confirmed_additional_context: parsed.data.knowledge_notes?.trim() || null,
            recommended_use: ["query_composition", "analysis_context", "signal_editorial"]
          },
          status: "processed",
          createdByUserId: actor.id
        })
        .returning({ id: brandKnowledgeSources.id });
      const knowledgeSourceId = source?.id ?? null;

      await initializeBrandDataOsIntake(tx, {
        organizationId,
        brandId: createdBrand.id,
        brandName: createdBrand.displayName || createdBrand.name,
        brandSlug: createdBrand.slug,
        ownedBrandSeedId: ownedBrandSeed?.id ?? null,
        knowledgeSourceId,
        industry: parsed.data.industry ?? null,
        industrySub: parsed.data.industry_sub ?? null,
        countries: parsed.data.countries,
        aliases: brandAliases,
        competitors: competitorSeedRefs,
        description: parsed.data.description ?? null,
        createdByUserId: actor.id,
        snapshotHash: signalBrandOsCanonicalSnapshotHashV1({
          name: createdBrand.displayName || createdBrand.name,
          description: parsed.data.description ?? null,
          organization_id: organizationId,
          industry: parsed.data.industry ?? null,
          industry_sub: parsed.data.industry_sub ?? null,
          countries: parsed.data.countries,
          aliases: brandAliases,
          competitors: competitorSeedRefs.map((competitor) => ({
            name: competitor.name,
            seed_id: competitor.seedId
          })),
          knowledge_count: knowledgeSourceId ? 1 : 0
        })
      });

      // Last thing inside the transaction, and only on a first creation: a replay returned above adds nothing.
      if (prepared.intake) {
        createdIntake = await writeBrandCreationIntakeV1(tx, { actorUserId: actor.id, brandId: createdBrand.id, intake: prepared.intake });
      }
      if (onboarding.conversation_id) {
        await linkBrandCreationConversationV1(tx, { actorUserId: actor.id, brandId: createdBrand.id, conversationId: onboarding.conversation_id,
          engagementId: createdIntake?.engagement_id ?? null });
      }

      return { brand: createdBrand, signalWorkspace, replayed: false };
    });

    // A replay writes nothing, but its answer still names the engagement the first creation made.
    if (created.replayed && prepared.intake) {
      createdIntake = await findBrandCreationIntakeV1(pool, { actorUserId: actor.id, brandId: created.brand.id, intake: prepared.intake });
    }

    const processingPolicy = await provisionBrandContextPolicyAfterCreationV1({
      brandId: created.brand.id,
      workspaceId: created.signalWorkspace.id,
      actor: actor,
      enabled: created.brand.status === "active"
    });
    const preparation = await ensureBrandContextAfterCommittedMutationV1({
      brandId: created.brand.id,
      actor: actor,
      preparation: parsed.data.preparation,
      fallbackIdempotencyKey: `brand-create:${created.brand.id}`,
      enabled: created.brand.status === "active"
    });

    if(created.brand.status==="active")await import("../agent-tools/brand-memory")
      .then(({reconcileBrand})=>reconcileBrand(created.brand.id)).catch(()=>console.warn("brand_memory_pending"));
    return Response.json(clientFields("POST brands", {
      data: created.brand,
      signal_workspace: {
        id: created.signalWorkspace.id,
        slug: created.signalWorkspace.slug
      },
      brand_context_preparation: preparation,
      brand_context_policy: processingPolicy,
      ...(createdIntake ? { intake: createdIntake } : {}),
      replayed: created.replayed
    }, teamReader(request, actor)), { status: 201 });
  } catch (err) {
    if (err instanceof ClientBrandCreationAuthorityChanged) return clientBrandScopeForbidden();
    const intakeRefusal = brandCreationIntakeErrorResponse(err);
    if (intakeRefusal) return intakeRefusal;
    if (err instanceof BrandCreationIdempotencyConflict) {
      return Response.json({ error: "idempotency_conflict", message: "La clave idempotente ya corresponde a otra creación de marca." }, { status: 409 });
    }
    // Drizzle may wrap the PostgreSQL error. Only a slug constraint permits
    // the onboarding conversation to try another spelling.
    const cause = err instanceof Error ? err.cause : null;
    const violation = isUniqueViolation(err) ? err : isUniqueViolation(cause) ? cause : null;
    if (violation) {
      if (onboarding.conversation_id && violation.constraint !== "brands_slug_unique"
          && violation.constraint !== "uq_brands_org_slug") {
        return Response.json({ error: "creation_conflict" }, { status: 409 });
      }
      return Response.json(
        {
          error: "duplicate_brand",
          message: clientCreation.allowed
            ? "Ya existe una marca con ese identificador. Vuelve a intentar o abre la marca existente."
            : "Ya existe una marca con ese slug. Cambia el slug o abre la marca existente."
        },
        { status: 409 }
      );
    }
    throw err;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
class BrandCreationIdempotencyConflict extends Error {}
class ClientBrandCreationAuthorityChanged extends Error {}

async function lockClientBrandCreationAuthorityV1(
  tx: BrandIntakeTx,
  args: { actorUserId: string; organizationId: string }
) {
  const result = await tx.execute(sql`
    SELECT app_user.id
    FROM ${users} AS app_user
    JOIN ${organizations} AS organization
      ON organization.id = app_user.organization_id
    WHERE app_user.id = ${args.actorUserId}
      AND app_user.user_type = 'client'
      AND app_user.primary_role = 'client_admin'
      AND app_user.status = 'active'
      AND app_user.organization_id = ${args.organizationId}
      AND organization.status = 'active'
    FOR UPDATE OF app_user, organization
  `);
  const rows = (result as unknown as { rows?: unknown[] }).rows ?? [];
  return rows.length === 1;
}

async function verifyClientBrandCreationReplayV1(
  tx: BrandIntakeTx,
  args: { actorUserId: string; brandId: string; workspaceMetadata: unknown }
) {
  const metadata = asRecord(args.workspaceMetadata);
  if (metadata.created_by_user_id !== args.actorUserId) return false;
  const [grant] = await tx.select({ id: userBrandAccess.id }).from(userBrandAccess).where(and(
    eq(userBrandAccess.userId, args.actorUserId),
    eq(userBrandAccess.brandId, args.brandId),
    sql`${userBrandAccess.revokedAt} IS NULL`,
    sql`${userBrandAccess.accessLevel} IN ('comment','admin')`
  )).limit(1);
  return Boolean(grant);
}

function clientBrandScopeForbidden() {
  return Response.json({
    error: "client_brand_scope_forbidden",
    message: "La marca sólo puede crearse dentro de tu organización activa."
  }, { status: 403 });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function sameCreatedBrandRequest(
  brand: typeof brands.$inferSelect,
  organizationId: string,
  input: ReturnType<typeof createBrandSchema.parse>
) {
  const equalList = (left: string[] | null, right: string[]) => JSON.stringify(left ?? []) === JSON.stringify(right);
  return brand.organizationId === organizationId && brand.slug === input.slug && brand.name === input.name
    && brand.displayName === (input.display_name ?? null) && brand.industry === (input.industry ?? null)
    && brand.industrySub === (input.industry_sub ?? null) && equalList(brand.countries, input.countries)
    && brand.description === (input.description ?? null) && equalList(brand.brandSeedHandles, input.brand_seed_handles)
    && brand.status === input.status
    && brand.primaryBrandManagerUserId === (input.primary_brand_manager_user_id ?? null);
}

async function initializeBrandSignalWorkspace(
  tx: BrandIntakeTx,
  args: {
    organizationId: string;
    brandId: string;
    brandSlug: string;
    createdByUserId: string;
    timezone: string;
    creationRequestDigest: string;
  }
) {
  const [slugCollision] = await tx
    .select({ id: signalWorkspaces.id })
    .from(signalWorkspaces)
    .where(and(
      eq(signalWorkspaces.organizationId, args.organizationId),
      eq(signalWorkspaces.slug, args.brandSlug)
    ))
    .limit(1);
  const workspaceSlug = slugCollision
    ? `${args.brandSlug}-brand-${args.brandId.replaceAll("-", "").slice(0, 8)}`
    : args.brandSlug;
  const [inserted] = await tx
    .insert(signalWorkspaces)
    .values({
      organizationId: args.organizationId,
      brandId: args.brandId,
      slug: workspaceSlug,
      timezone: args.timezone,
      status: "active",
      metadata: {
        created_by: "brand-creation-v1",
        created_by_user_id: args.createdByUserId,
        creation_request_digest: args.creationRequestDigest,
        ownership: "workspace"
      }
    })
    .onConflictDoNothing()
    .returning({ id: signalWorkspaces.id, slug: signalWorkspaces.slug });
  const [workspace] = inserted
    ? [inserted]
    : await tx
        .select({ id: signalWorkspaces.id, slug: signalWorkspaces.slug })
        .from(signalWorkspaces)
        .where(and(
          eq(signalWorkspaces.organizationId, args.organizationId),
          eq(signalWorkspaces.brandId, args.brandId)
        ))
        .limit(1);
  if (!workspace) throw new Error("Signal workspace could not be created for the brand.");

  // The brand INSERT trigger can create this workspace before this initializer runs.
  // Both paths belong to the same new-brand transaction, after replay checks.
  await tx.execute(sql`INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by)
    VALUES(${workspace.id}::uuid,'mass_labeling',${args.createdByUserId}::uuid) ON CONFLICT DO NOTHING`);

  await tx.update(signalWorkspaces).set({
    timezone: args.timezone,
    metadata: sql`COALESCE(${signalWorkspaces.metadata}, '{}'::jsonb) || ${JSON.stringify({
      created_by: "brand-creation-v1",
      created_by_user_id: args.createdByUserId,
      creation_request_digest: args.creationRequestDigest,
      ownership: "workspace"
    })}::jsonb`,
    updatedAt: new Date()
  }).where(and(
    eq(signalWorkspaces.id, workspace.id),
    eq(signalWorkspaces.organizationId, args.organizationId),
    eq(signalWorkspaces.brandId, args.brandId)
  ));

  const [population] = await tx
    .insert(signalPopulationDefinitions)
    .values({
      workspaceId: workspace.id,
      populationKey: "primary-brand-operational",
      version: 1,
      purpose: "operational",
      status: "active",
      acceptanceStatus: "included",
      allowedScopes: ["primary_brand"],
      definitionHash: "sha256:1de7744849ac9904272a695372976f1ef6c5d3ddd3abb5f5855e81d571c01854",
      createdByUserId: args.createdByUserId,
      activatedByUserId: args.createdByUserId,
      activatedAt: new Date()
    })
    .onConflictDoNothing()
    .returning({ id: signalPopulationDefinitions.id });
  const [resolvedPopulation] = population
    ? [population]
    : await tx
        .select({ id: signalPopulationDefinitions.id })
        .from(signalPopulationDefinitions)
        .where(and(
          eq(signalPopulationDefinitions.workspaceId, workspace.id),
          eq(signalPopulationDefinitions.populationKey, "primary-brand-operational"),
          eq(signalPopulationDefinitions.version, 1)
        ))
        .limit(1);
  if (!resolvedPopulation) throw new Error("Signal operational population could not be created.");

  await tx.insert(signalWorkspacePopulationPointers).values({
    workspaceId: workspace.id,
    purpose: "operational",
    populationId: resolvedPopulation.id,
    promotedByUserId: args.createdByUserId
  }).onConflictDoNothing();
  await tx.insert(signalWorkspaceReports).values({
    workspaceId: workspace.id,
    reportKey: "triggers-barriers",
    title: "Triggers & Barriers",
    reportType: "strategic",
    status: "active"
  }).onConflictDoNothing();
  await tx.insert(signalRefreshPolicies).values({
    workspaceId: workspace.id,
    sourceKey: "workspace-manual-ingestion",
    adapterKey: "manual_import",
    cadence: "manual",
    timezone: args.timezone,
    enabled: false,
    ownerUserId: args.createdByUserId,
    metadata: { created_by: "brand-creation-v1" }
  }).onConflictDoNothing();

  return workspace;
}

export function organizationSlug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "organizacion";
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

async function initializeBrandDataOsIntake(
  tx: BrandIntakeTx,
  args: {
    organizationId: string;
    brandId: string;
    brandName: string;
    brandSlug: string;
    ownedBrandSeedId: string | null;
    knowledgeSourceId: string | null;
    industry: string | null;
    industrySub: string | null;
    countries: string[];
    aliases: string[];
    competitors: Array<{ name: string; seedId: string; priority: number }>;
    description: string | null;
    createdByUserId: string;
    snapshotHash: string;
  }
) {
  const brandFieldSpecs = buildBrandDataOsFieldSpecs(args);
  const profileId = await upsertBrandOsProfile(tx, args, brandFieldSpecs);
  const intakeAssetId = await createBrandIntakeAsset(tx, args, brandFieldSpecs);
  const briefId = await createBrandOsBrief(tx, profileId, args, brandFieldSpecs);
  const seedSetId = await upsertBrandOsSeedSet(tx, profileId, args, brandFieldSpecs);

  await insertSeedTerms(tx, seedSetId, args, brandFieldSpecs);
  await insertBrandOsCompetitors(tx, profileId, args, brandFieldSpecs);

  await upsertBrandOsLink(tx, profileId, "brand_os_profile", profileId, "brand", args.brandId, "represents", args);
  await upsertBrandOsLink(tx, profileId, "brand_os_brief", briefId, "brand", args.brandId, "documents", args);
  await upsertBrandOsLink(tx, profileId, "brand_os_seed_set", seedSetId, "brand", args.brandId, "seeds", args);
  await upsertBrandOsLink(tx, profileId, "brand_os_brief", briefId, "brand_os_seed_set", seedSetId, "defines", args);
  if (args.ownedBrandSeedId) {
    await upsertBrandOsLink(tx, profileId, "brand_os_seed_set", seedSetId, "brand_seed", args.ownedBrandSeedId, "defines_owned_seed", args);
  }
  if (args.knowledgeSourceId) {
    await upsertBrandOsLink(tx, profileId, "brand_os_brief", briefId, "brand_knowledge_source", args.knowledgeSourceId, "sourced_from", args);
  }

  for (const competitor of args.competitors) {
    await upsertBrandOsLink(
      tx,
      profileId,
      "brand_os_seed_set",
      seedSetId,
      "brand_seed",
      competitor.seedId,
      "references_competitor_seed",
      args
    );
  }

  await upsertLineage(tx, "data_asset", intakeAssetId, "brand", args.brandId, "creates", args);
  await upsertLineage(tx, "data_asset", intakeAssetId, "brand_os_profile", profileId, "initializes", args);
  await upsertLineage(tx, "data_asset", intakeAssetId, "brand_os_brief", briefId, "materializes", args);
  await upsertLineage(tx, "data_asset", intakeAssetId, "brand_os_seed_set", seedSetId, "materializes", args);
  if (args.ownedBrandSeedId) {
    await upsertLineage(tx, "data_asset", intakeAssetId, "brand_seed", args.ownedBrandSeedId, "defines", args);
  }
  if (args.knowledgeSourceId) {
    await upsertLineage(tx, "brand_knowledge_source", args.knowledgeSourceId, "brand_os_brief", briefId, "feeds", args);
  }
}

async function upsertBrandOsProfile(tx: BrandIntakeTx, args: { organizationId: string; brandId: string; brandName: string; industry: string | null; industrySub: string | null; countries: string[]; aliases: string[]; description: string | null; createdByUserId: string; snapshotHash: string }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  const [created] = await tx
    .insert(brandOsProfiles)
    .values({
      organizationId: args.organizationId,
      brandId: args.brandId,
      name: `${args.brandName} Brand OS`,
      status: "active",
      version: 1,
      metadata: {
        source: "brand-creation-v1",
        snapshot_hash: args.snapshotHash,
        intake_version: "data_os_cut_1",
        display_name: args.brandName,
        industry: args.industry,
        industry_sub: splitList(args.industrySub),
        countries: args.countries,
        aliases: args.aliases,
        description: args.description,
        brand_field_specs: brandFieldSpecs,
        created_by_user_id: args.createdByUserId
      }
    })
    .onConflictDoNothing()
    .returning({ id: brandOsProfiles.id });

  if (created?.id) return created.id;

  const [existing] = await tx
    .select({ id: brandOsProfiles.id })
    .from(brandOsProfiles)
    .where(and(eq(brandOsProfiles.brandId, args.brandId), eq(brandOsProfiles.version, 1)))
    .limit(1);

  if (!existing?.id) throw new Error("Data OS Brand OS profile was not created.");
  return existing.id;
}

async function createBrandIntakeAsset(tx: BrandIntakeTx, args: { organizationId: string; brandId: string; brandName: string; brandSlug: string; industry: string | null; industrySub: string | null; countries: string[]; aliases: string[]; competitors: Array<{ name: string }>; description: string | null }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  const [asset] = await tx
    .insert(dataAssets)
    .values({
      organizationId: args.organizationId,
      brandId: args.brandId,
      assetKind: "brand_os_intake",
      layer: "intake",
      name: `${args.brandSlug}: Brand OS intake`,
      description: `Manual Brand OS intake for ${args.brandName}.`,
      ownerTeam: "studio",
      sensitivity: "internal",
      status: "active",
      storageRef: `db://brands/${args.brandId}`,
      rowCount: 1,
      metadata: {
        source: "new_brand_form",
        brand_name: args.brandName,
        industry: args.industry,
        industry_sub: splitList(args.industrySub),
        countries: args.countries,
        aliases: args.aliases,
        competitors: args.competitors.map((competitor) => competitor.name),
        brand_field_specs: brandFieldSpecs,
        description_present: Boolean(args.description)
      }
    })
    .returning({ id: dataAssets.id });

  if (!asset?.id) throw new Error("Data OS intake asset was not created.");
  return asset.id;
}

async function createBrandOsBrief(tx: BrandIntakeTx, profileId: string, args: { brandId: string; brandName: string; knowledgeSourceId: string | null; industry: string | null; industrySub: string | null; countries: string[]; aliases: string[]; competitors: Array<{ name: string }>; description: string | null }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  const [brief] = await tx
    .insert(brandOsBriefs)
    .values({
      brandOsProfileId: profileId,
      knowledgeSourceId: args.knowledgeSourceId ?? undefined,
      briefType: "brand_intake",
      title: `${args.brandName} Brand OS intake`,
      summary: args.description ?? `${args.brandName} identity and category intake.`,
      sourceKind: "new_brand_form",
      status: "active",
      metadata: {
        source: "new_brand_form",
        brand_id: args.brandId,
        industry: args.industry,
        industry_sub: splitList(args.industrySub),
        countries: args.countries,
        aliases: args.aliases,
        competitors: args.competitors.map((competitor) => competitor.name),
        brand_field_specs: brandFieldSpecs
      }
    })
    .returning({ id: brandOsBriefs.id });

  if (!brief?.id) throw new Error("Data OS Brand OS brief was not created.");
  return brief.id;
}

async function upsertBrandOsSeedSet(tx: BrandIntakeTx, profileId: string, args: { brandName: string; industry: string | null; industrySub: string | null; countries: string[] }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  const name = `${args.brandName} identity seeds`;
  const [created] = await tx
    .insert(brandOsSeedSets)
    .values({
      brandOsProfileId: profileId,
      name,
      seedSetType: "brand_identity",
      status: "active",
      metadata: {
        source: "new_brand_form",
        industry: args.industry,
        industry_sub: splitList(args.industrySub),
        countries: args.countries,
        brand_field_specs: brandFieldSpecs
      }
    })
    .onConflictDoNothing()
    .returning({ id: brandOsSeedSets.id });

  if (created?.id) return created.id;

  const [existing] = await tx
    .select({ id: brandOsSeedSets.id })
    .from(brandOsSeedSets)
    .where(
      and(
        eq(brandOsSeedSets.brandOsProfileId, profileId),
        eq(brandOsSeedSets.seedSetType, "brand_identity"),
        eq(brandOsSeedSets.name, name)
      )
    )
    .limit(1);

  if (!existing?.id) throw new Error("Data OS seed set was not created.");
  return existing.id;
}

async function insertSeedTerms(tx: BrandIntakeTx, seedSetId: string, args: { brandName: string; brandSlug: string; aliases: string[]; countries: string[]; industry: string | null; industrySub: string | null; competitors: Array<{ name: string; seedId: string }> }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  const terms: Array<{ term: string; termType: string; weight: string; brandSeedId?: string }> = [
    { term: args.brandName, termType: "brand_name", weight: "1" },
    { term: args.brandSlug, termType: "brand_slug", weight: "0.9" },
    ...args.aliases.map((term) => ({ term, termType: "alias", weight: "0.9" })),
    ...args.countries.map((term) => ({ term, termType: "country", weight: "0.6" })),
    ...(args.industry ? [{ term: args.industry, termType: "industry", weight: "0.7" }] : []),
    ...splitList(args.industrySub).map((term) => ({ term, termType: "subindustry", weight: "0.7" })),
    ...args.competitors.map((competitor) => ({ term: competitor.name, termType: "competitor", weight: "0.55", brandSeedId: competitor.seedId }))
  ];

  for (const item of terms) {
    const spec = brandFieldSpecs.seed_terms.find((seedTerm) => seedTerm.term.toLowerCase() === item.term.toLowerCase() && seedTerm.term_type === item.termType);
    await tx
      .insert(brandOsSeedTerms)
      .values({
        seedSetId,
        term: compact(item.term, 240),
        termType: item.termType,
        brandSeedId: item.brandSeedId,
        weight: item.weight,
        metadata: {
          source: "new_brand_form",
          data_os_entity: "brand_seed_term",
          catalog_role: spec?.catalog_role ?? "brand_os_seed",
          field_spec: spec ?? null
        }
      })
      .onConflictDoNothing();
  }
}

async function insertBrandOsCompetitors(tx: BrandIntakeTx, profileId: string, args: { competitors: Array<{ name: string; seedId: string; priority: number }> }, brandFieldSpecs: BrandDataOsFieldSpecs) {
  for (const competitor of args.competitors) {
    const spec = brandFieldSpecs.competitors.find((item) => item.name.toLowerCase() === competitor.name.toLowerCase());
    await tx
      .insert(brandOsCompetitors)
      .values({
        brandOsProfileId: profileId,
        competitorName: competitor.name,
        competitorBrandSeedId: competitor.seedId,
        role: "competitor",
        priority: competitor.priority,
        metadata: {
          source: "new_brand_form",
          data_os_entity: "competitor_seed",
          field_spec: spec ?? null
        }
      })
      .onConflictDoNothing();
  }
}

async function upsertBrandOsLink(
  tx: BrandIntakeTx,
  profileId: string,
  sourceType: string,
  sourceId: string,
  targetType: string,
  targetId: string,
  relationType: string,
  args: { createdByUserId: string }
) {
  await tx
    .insert(brandOsLinks)
    .values({
      brandOsProfileId: profileId,
      sourceType,
      sourceId,
      targetType,
      targetId,
      relationType,
      metadata: { source: "new_brand_form", created_by_user_id: args.createdByUserId }
    })
    .onConflictDoNothing();
}

async function upsertLineage(
  tx: BrandIntakeTx,
  sourceType: string,
  sourceId: string,
  targetType: string,
  targetId: string,
  relationType: string,
  args: { createdByUserId: string }
) {
  await tx
    .insert(lineageEdges)
    .values({
      sourceType,
      sourceId,
      targetType,
      targetId,
      relationType,
      metadata: { source: "new_brand_form", created_by_user_id: args.createdByUserId }
    })
    .onConflictDoNothing();
}

function splitList(value: string | null | undefined) {
  return (value ?? "")
    .split(/\n|,/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 80);
}

function compact(value: string, maxLength = 240) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 3)}...` : clean;
}

function isUniqueViolation(error: unknown): error is { code: "23505"; constraint?: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}
