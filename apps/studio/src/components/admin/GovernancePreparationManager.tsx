"use client";
import {
  UiSheet,
  UiSection,
  UiStack,
  UiProperty,
  UiProperties,
  UiFormGrid,
  UiDisclosure,
} from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiTable } from "../ui/UiTable";
import { UiLabeledInput } from "../ui/UiField";
import { UiNotice } from "../ui/UiFeedback";
import { UiSelectField } from "../ui/primitives/inputs";
import { Overlay } from "../ui/primitives/surfaces";
import { Button as UiButton } from "../ui/primitives/button";
import { statusTone } from "../admin/AdminWorkspacePrimitives";

import { ArrowRight } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { formatAdminDate } from "@/components/admin/AdminWorkspacePrimitives";
import { WorkspaceTimezoneField } from "@/components/admin/WorkspaceTimezoneField";
import type { SignalGovernancePreparationV1 } from "@/lib/data-os/signal-governance-control-plane";

type Drawer =
  | { kind: "quality" }
  | { kind: "retention" }
  | { kind: "licensing" }
  | { kind: "provenance"; sourceId: string }
  | { kind: "identity" }
  | { kind: "timezone" }
  | null;

const USAGES = [
  "client-derived-metrics",
  "client-mention-list",
  "client-text-or-excerpt",
  "internal-qa",
  "llm-processing",
  "strategic-analysis",
] as const;

export function GovernancePreparationManager({
  initial,
  workspaceId,
  onChanged,
}: {
  initial: SignalGovernancePreparationV1;
  workspaceId: string;
  onChanged?: () => Promise<void>;
}) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  const locale = useLocale();
  const router = useRouter();
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryKeys = useRef(new Map<string, string>());
  const readyCount = initial.checklist.filter((item) => item.state === "ready").length;
  const source =
    drawer?.kind === "provenance"
      ? (initial.sources.find((item) => item.source_id === drawer.sourceId) ?? null)
      : null;
  const technical = useMemo(
    () => ({
      readyCompilations: initial.governed_views.ready_compilations,
      currentBindings: initial.governed_views.current_bindings,
      stale: initial.governed_views.stale_or_invalidated,
    }),
    [initial],
  );

  const submit = async (command: Record<string, unknown>) => {
    const requestIdentity = JSON.stringify(command);
    const idempotencyKey = retryKeys.current.get(requestIdentity) ?? crypto.randomUUID();
    retryKeys.current.set(requestIdentity, idempotencyKey);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/data-os/signal/${workspaceId}/governance`, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(command),
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? t("errors.command"));
      retryKeys.current.delete(requestIdentity);
      setDrawer(null);
      if (onChanged) await onChanged();
      else router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t("errors.command"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <UiSheet>
        <UiSection
          title={t("title")}
          description={t("subtitle")}
          actions={
            <UiTag tone={statusTone(readyCount === initial.checklist.length ? "good" : "warning")}>
              {" "}
              {t("progress", { ready: readyCount, total: initial.checklist.length })}
            </UiTag>
          }
        >
          <UiStack>
            <UiProperties>
              {initial.checklist.map((item) => (
                <UiProperty
                  key={item.key}
                  label={t(`items.${item.key}.title`)}
                  action={actionForChecklist(item.key, item.action, setDrawer, submit, t)}
                >
                  <UiStack>
                    <span>{item.blocker ? t(`blockers.${item.blocker}`) : t(`items.${item.key}.ready`)}</span>
                    <UiTag tone={statusTone(tone(item.state))}> {t(`states.${item.state}`)}</UiTag>
                  </UiStack>
                </UiProperty>
              ))}
            </UiProperties>
          </UiStack>
        </UiSection>
      </UiSheet>

      <UiSheet>
        <UiSection title={t("authorities.title")} description={t("authorities.subtitle")}>
          <UiStack>
            <UiProperties>
              <PolicyRows
                kind="quality"
                timezone={initial.workspace.timezone}
                rows={initial.policies.quality}
                onActivate={(version) =>
                  void submit({
                    action: "activate-policy",
                    policy_kind: "quality-policy",
                    policy_version: version,
                  })
                }
                onCreate={() => setDrawer({ kind: "quality" })}
                busy={busy}
              />
              <PolicyRows
                kind="retention"
                timezone={initial.workspace.timezone}
                rows={initial.policies.retention}
                onActivate={(version) =>
                  void submit({
                    action: "activate-policy",
                    policy_kind: "retention-policy",
                    policy_version: version,
                  })
                }
                onCreate={() => setDrawer({ kind: "retention" })}
                busy={busy}
              />
              <PolicyRows
                kind="licensing"
                timezone={initial.workspace.timezone}
                rows={initial.policies.licensing}
                onActivate={(version) =>
                  void submit({
                    action: "activate-policy",
                    policy_kind: "licensing-policy",
                    policy_version: version,
                  })
                }
                onCreate={() => setDrawer({ kind: "licensing" })}
                busy={busy}
              />
            </UiProperties>
          </UiStack>
        </UiSection>
      </UiSheet>

      <UiSheet>
        <UiSection title={t("provenance.title")} description={t("provenance.subtitle")}>
          <UiStack>
            {initial.sources.length === 0 ? (
              <UiStack>
                <strong>{t("provenance.empty")}</strong>
              </UiStack>
            ) : (
              <UiTable
                label={t("provenance.title")}
                columns={["source", "imports", "authority", "action"].map((key) => ({
                  label: t(`provenance.` + key),
                }))}
                rows={initial.sources.map((item) => ({
                  key: item.source_id,
                  cells: [
                    <UiStack key="source">
                      <strong>{item.name}</strong>
                      <span>{item.scope ?? t("states.not_available")}</span>
                    </UiStack>,
                    item.imports,
                    <UiTag key="state"
                      tone={statusTone(
                        item.active_source_binding && item.unbound_imports === 0 ? "good" : "warning",
                      )}
                    >
                      {" "}
                      {item.active_source_binding ? t("states.ready") : t("states.blocked")}
                    </UiTag>,
                    <UiChipRow key="actions">
                      {item.binding_drafts.map((draft) => (
                        <UiButton
                          variant="secondary"
                          disabled={busy}
                          key={`${draft.scope}:${draft.binding_version}`}
                          onClick={() =>
                            void submit({
                              action: "activate-provenance-binding",
                              source_id: item.source_id,
                              import_batch_id: draft.import_batch_id,
                              binding_version: draft.binding_version,
                            })
                          }
                          type="button"
                        >
                          {t("actions.activate", { version: draft.binding_version })}
                        </UiButton>
                      ))}
                      <UiButton
                        variant="secondary"
                        onClick={() => setDrawer({ kind: "provenance", sourceId: item.source_id })}
                        type="button"
                      >
                        {t("actions.configure")}
                        <ArrowRight aria-hidden size={14} />
                      </UiButton>
                    </UiChipRow>,
                  ],
                }))}
              />
            )}
          </UiStack>
        </UiSection>
      </UiSheet>

      <UiDisclosure title={t("technical.title")}>
        <UiProperties>
          <UiProperty label={t("technical.brandOs")}>
            v{initial.identities.brand_os_profile_version ?? "—"}
          </UiProperty>
          <UiProperty label={t("technical.identities")}>
            {initial.identities.competitors +
              initial.identities.categories +
              initial.identities.references +
              1}
          </UiProperty>
          <UiProperty label={t("technical.assertions")}>
            {initial.semantic_review.approved_eligible}
          </UiProperty>
          <UiProperty label={t("technical.compilations")}>{technical.readyCompilations}</UiProperty>
          <UiProperty label={t("technical.bindings")}>{technical.currentBindings}</UiProperty>
          <UiProperty label={t("technical.stale")}>{technical.stale}</UiProperty>
        </UiProperties>
      </UiDisclosure>

      {drawer ? (
        <Overlay
          kind="sheet"
          open
          title={t(`drawers.${drawer.kind}.title`)}
          onOpenChange={(open) => {
            if (!open) (() => !busy && setDrawer(null))();
          }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            {drawer.kind === "quality" ? <QualityForm busy={busy} error={error} submit={submit} /> : null}
            {drawer.kind === "retention" ? <RetentionForm busy={busy} error={error} submit={submit} /> : null}
            {drawer.kind === "licensing" ? <LicensingForm busy={busy} error={error} submit={submit} /> : null}
            {drawer.kind === "identity" ? <IdentityForm busy={busy} error={error} submit={submit} /> : null}
            {drawer.kind === "timezone" ? (
              <TimezoneForm busy={busy} error={error} initial={initial.workspace.timezone} submit={submit} />
            ) : null}
            {drawer.kind === "provenance" && source ? (
              <ProvenanceForm
                busy={busy}
                error={error}
                source={source}
                submit={submit}
                locale={locale}
                timezone={initial.workspace.timezone}
              />
            ) : null}
          </UiStack>
        </Overlay>
      ) : null}
    </>
  );
}

function PolicyRows({
  busy,
  kind,
  onActivate,
  onCreate,
  rows,
  timezone,
}: {
  busy: boolean;
  kind: "quality" | "retention" | "licensing";
  onActivate: (version: number) => void;
  onCreate: () => void;
  timezone: string;
  rows: Array<{
    policy_version: number;
    status: string;
    effective_from: string;
    effective_to: string | null;
    approved_by: string | null;
    approved_at: string | null;
  }>;
}) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  const locale = useLocale();
  const current = rows.find((row) => row.status === "active") ?? rows[0] ?? null;
  const draft = rows.find((row) => row.status === "draft") ?? null;
  return (
    <UiProperty
      label={t(`authorities.${kind}`)}
      action={
        <UiChipRow>
          {draft ? (
            <UiButton
              variant="secondary"
              disabled={busy}
              onClick={() => onActivate(draft.policy_version)}
              type="button"
            >
              {t("actions.activate", { version: draft.policy_version })}
            </UiButton>
          ) : null}
          <UiButton variant="secondary" onClick={onCreate} type="button">
            {t("actions.newVersion")}
          </UiButton>
        </UiChipRow>
      }
    >
      <UiStack>
        <span>
          {current
            ? t("authorities.approval", {
                actor: current.approved_by ?? t("authorities.serverActor"),
                date: formatAdminDate(current.approved_at ?? current.effective_from, locale, {
                  dateStyle: "medium",
                  timeZone: timezone,
                }),
              })
            : t("authorities.missing")}
        </span>
        {current ?
        <span>
          v{current.policy_version}
          <UiTag tone={statusTone(current.status === "active" ? "good" : "warning")}>
            {" "}
            {t(`states.${current.status}`)}
          </UiTag>
        </span> : <UiTag tone="warning">{t("states.not_available")}</UiTag>}
      </UiStack>
    </UiProperty>
  );
}

function QualityForm({ busy, error, submit }: FormProps) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) =>
        submit({
          action: "create-quality-draft",
          min_quality_score: numberOrNull(form.get("min_quality_score")),
          required_quality_flags: csv(form.get("required_quality_flags")),
          forbidden_quality_flags: csv(form.get("forbidden_quality_flags")),
          canonical_root_disposition: String(form.get("canonical_root_disposition")),
          effective_from: dateTime(form.get("effective_from")),
          effective_to: dateTime(form.get("effective_to")),
        })
      }
    >
      <UiLabeledInput
        label={t("fields.minScore")}
        hint={t("fields.minScoreHelp")}
        max={100}
        min={0}
        name="min_quality_score"
        type="number"
      />
      <UiLabeledInput
        label={t("fields.requiredFlags")}
        hint={t("fields.csvHelp")}
        name="required_quality_flags"
      />
      <UiLabeledInput label={t("fields.forbiddenFlags")} name="forbidden_quality_flags" />
      <UiSelectField
        label={t("fields.rootDisposition")}
        defaultValue="evaluate"
        name="canonical_root_disposition"
        options={[
          { value: "evaluate", label: t("values.evaluate") },
          { value: "blocked", label: t("values.blocked") },
          { value: "not_available", label: t("values.notAvailable") },
        ]}
      />
      <EffectiveWindowFields />
    </DecisionForm>
  );
}

function RetentionForm({ busy, error, submit }: FormProps) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) =>
        submit({
          action: "create-retention-draft",
          retention_state: String(form.get("retention_state")),
          retention_mode: String(form.get("retention_mode")),
          retain_until: dateTime(form.get("retain_until")),
          expiry_action: String(form.get("expiry_action")),
          approval_evidence: String(form.get("approval_evidence") ?? "") || null,
          effective_from: dateTime(form.get("effective_from")),
          effective_to: dateTime(form.get("effective_to")),
        })
      }
    >
      <UiSelectField
        label={t("fields.retentionState")}
        defaultValue="not_available"
        name="retention_state"
        options={[...decisionOptions(t)]}
      />
      <UiSelectField
        label={t("fields.retentionMode")}
        defaultValue="not_available"
        name="retention_mode"
        options={[
          { value: "indefinite", label: t("values.indefinite") },
          { value: "until", label: t("values.until") },
          { value: "not_available", label: t("values.notAvailable") },
        ]}
      />
      <UiLabeledInput label={t("fields.retainUntil")} name="retain_until" type="datetime-local" />
      <UiSelectField
        label={t("fields.expiryAction")}
        defaultValue="not_available"
        name="expiry_action"
        options={[
          { value: "block_use", label: t("values.blockUse") },
          { value: "review_required", label: t("values.reviewRequired") },
          { value: "not_available", label: t("values.notAvailable") },
        ]}
      />
      <ApprovalEvidenceField />
      <EffectiveWindowFields />
    </DecisionForm>
  );
}

function LicensingForm({ busy, error, submit }: FormProps) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) =>
        submit({
          action: "create-licensing-draft",
          usages: USAGES.map((usage) => ({ usage_purpose: usage, decision: String(form.get(usage)) })),
          approval_evidence: String(form.get("approval_evidence") ?? "") || null,
          effective_from: dateTime(form.get("effective_from")),
          effective_to: dateTime(form.get("effective_to")),
        })
      }
    >
      <p>{t("fields.licensingHelp")}</p>
      {USAGES.map((usage) => (
        <UiSelectField
          key={usage}
          label={t(`usages.${usage}`)}
          defaultValue="not_available"
          name={usage}
          options={[...decisionOptions(t)]}
        />
      ))}
      <ApprovalEvidenceField />
      <EffectiveWindowFields />
    </DecisionForm>
  );
}

function ProvenanceForm({
  busy,
  error,
  locale,
  source,
  submit,
  timezone,
}: FormProps & {
  locale: string;
  timezone: string;
  source: SignalGovernancePreparationV1["sources"][number];
}) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) =>
        submit({
          action: "create-provenance-binding-draft",
          source_id: source.source_id,
          import_batch_id: String(form.get("import_batch_id") ?? "") || null,
          effective_from: dateTime(form.get("effective_from")),
          effective_to: dateTime(form.get("effective_to")),
        })
      }
    >
      <p>{t("provenance.body", { source: source.name })}</p>
      <UiSelectField
        label={t("provenance.scope")}
        hint={t("provenance.scopeHelp")}
        defaultValue=""
        name="import_batch_id"
        options={[
          { value: "", label: t("provenance.sourceLevel") },
          ...source.completed_imports.map((item) => ({
            value: item.import_batch_id,
            label:
              item.label +
              " · " +
              formatAdminDate(item.created_at, locale, { dateStyle: "medium", timeZone: timezone }),
          })),
        ]}
      />
      <EffectiveWindowFields />
    </DecisionForm>
  );
}

function IdentityForm({ busy, error, submit }: FormProps) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) =>
        submit({
          action: "upsert-identity",
          entity_type: String(form.get("entity_type")),
          canonical_name: String(form.get("canonical_name")),
          external_id: String(form.get("external_id") ?? "") || null,
        })
      }
    >
      <UiSelectField
        label={t("fields.identityType")}
        name="entity_type"
        options={[
          { value: "category", label: t("values.category") },
          { value: "reference", label: t("values.reference") },
        ]}
      />
      <UiLabeledInput
        label={t("fields.canonicalName")}
        maxLength={240}
        minLength={2}
        name="canonical_name"
        required
      />
      <UiLabeledInput label={t("fields.externalId")} maxLength={240} name="external_id" />
    </DecisionForm>
  );
}

export function TimezoneForm({ busy, error, initial, submit }: FormProps & { initial: string }) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  const [timezone, setTimezone] = useState(initial);
  return (
    <DecisionForm
      busy={busy}
      error={error}
      onSubmit={(form) => submit({ action: "update-timezone", timezone: String(form.get("timezone")) })}
    >
      <WorkspaceTimezoneField
        ariaLabel={t("fields.timezone")}
        disabled={busy}
        hint={t("fields.timezoneHelp")}
        label={t("fields.timezone")}
        onChange={setTimezone}
        value={timezone}
      />
    </DecisionForm>
  );
}

type FormProps = {
  busy: boolean;
  error: string | null;
  submit: (command: Record<string, unknown>) => Promise<void>;
};

function DecisionForm({
  busy,
  children,
  error,
  onSubmit,
}: {
  busy: boolean;
  children: React.ReactNode;
  error: string | null;
  onSubmit: (form: FormData) => Promise<void>;
}) {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        {children}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
        <UiButton variant="primary" disabled={busy} type="submit">
          {busy ? t("actions.saving") : t("actions.createDraft")}
        </UiButton>
      </UiStack>
    </form>
  );
}

function EffectiveWindowFields() {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <UiFormGrid>
      <UiLabeledInput label={t("fields.effectiveFrom")} name="effective_from" type="datetime-local" />
      <UiLabeledInput label={t("fields.effectiveTo")} name="effective_to" type="datetime-local" />
    </UiFormGrid>
  );
}

function ApprovalEvidenceField() {
  const t = useTranslations("AdminWorkspace.data.preparation");
  return (
    <UiLabeledInput
      label={t("fields.approvalEvidence")}
      hint={t("fields.approvalEvidenceHelp")}
      maxLength={1000}
      minLength={8}
      name="approval_evidence"
      required
      rows={4}
    />
  );
}

function decisionOptions(t: ReturnType<typeof useTranslations>) {
  return [
    { value: "allowed", label: t("values.allowed") },
    { value: "prohibited", label: t("values.prohibited") },
    { value: "not_available", label: t("values.notAvailable") },
  ];
}
function actionForChecklist(
  key: SignalGovernancePreparationV1["checklist"][number]["key"],
  action: string | null,
  open: (drawer: Drawer) => void,
  submit: (command: Record<string, unknown>) => Promise<void>,
  t: ReturnType<typeof useTranslations>,
) {
  if (!action) return undefined;
  if (action === "reconcile-brand-os") {
    return (
      <UiChipRow>
        <UiButton variant="secondary" onClick={() => open({ kind: "identity" })} type="button">
          {t("actions.manageIdentity")}
        </UiButton>
        <UiButton
          variant="secondary"
          onClick={() => void submit({ action: "reconcile-brand-os" })}
          type="button"
        >
          {t("actions.reconcileIdentity")}
        </UiButton>
      </UiChipRow>
    );
  }
  const kind =
    key === "quality"
      ? "quality"
      : key === "retention"
        ? "retention"
        : key === "licensing"
          ? "licensing"
          : key === "timezone"
            ? "timezone"
            : null;
  return kind ? (
    <UiButton variant="secondary" onClick={() => open({ kind })} type="button">
      {t("actions.resolve")}
    </UiButton>
  ) : undefined;
}

function tone(state: string): "good" | "warning" | "not_available" {
  if (state === "ready") return "good";
  if (state === "not_available") return "not_available";
  return "warning";
}

function csv(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function numberOrNull(value: FormDataEntryValue | null) {
  const normalized = String(value ?? "").trim();
  return normalized ? Number(normalized) : null;
}

function dateTime(value: FormDataEntryValue | null) {
  const normalized = String(value ?? "").trim();
  return normalized ? new Date(normalized).toISOString() : null;
}
