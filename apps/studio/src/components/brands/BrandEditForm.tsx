"use client";

import { type FormEvent, type KeyboardEvent, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import {
  UiSheet,
  UiFormGrid,
  UiFormGridWide,
  UiSection,
  UiStack,
  UiSelectField,
  UiField,
  UiLabeledInput,
  UiSelectOne,
  UiSelectMany,
  UiChipRow,
  UiButton,
  UiNotice,
  type UiOption,
} from "@/components/ui";
import { BrandMarkets } from "./BrandMarkets";
import { useBrandContextPreparation } from "./BrandContextPreparationNotice";
import { DEFAULT_WORKSPACE_TIMEZONE, isIanaTimezone, workspaceTimezoneOptions } from "@/lib/timezone-catalog";

import { INDUSTRY_OPTIONS, INDUSTRY_SEARCH_ALIASES, subindustriesForIndustry } from "@/lib/industry-catalog";
import { slugify } from "@/lib/slug";

type EditableBrand = {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  displayName: string | null;
  industry: string | null;
  industrySub: string | null;
  countries: string[] | null;
  description: string | null;
  brandSeedHandles: string[] | null;
  status: string;
  timezone: string;
};

type OrganizationOption = {
  id: string;
  name: string;
};

const industryOptions: UiOption[] = INDUSTRY_OPTIONS.map((industry) => ({
  value: industry,
  label: industry,
  keywords: INDUSTRY_SEARCH_ALIASES.get(industry) ?? []
}));

export function BrandEditForm({
  brand,
  organizations,
  clientContext,
}: {
  brand: EditableBrand;
  organizations: OrganizationOption[];
  clientContext?: { workspaceSlug: string; organizationName: string };
}) {
  const t = useTranslations("BrandEdit");
  const brandT = useTranslations("BrandOs.form");
  const router = useRouter();
  const preparation = useBrandContextPreparation(false);
  const [organizationOptions, setOrganizationOptions] = useState(organizations);
  const [selectedOrgId, setSelectedOrgId] = useState(brand.organizationId);
  const [showOrgCreate, setShowOrgCreate] = useState(false);
  const [newOrgLegalName, setNewOrgLegalName] = useState("");
  const [newOrgDisplayName, setNewOrgDisplayName] = useState("");
  const [newOrgSlug, setNewOrgSlug] = useState("");
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);
  const [orgCreateError, setOrgCreateError] = useState<string | null>(null);
  const [industryValue, setIndustryValue] = useState(brand.industry ?? "");
  const [timezoneValue, setTimezoneValue] = useState(isIanaTimezone(brand.timezone) ? brand.timezone : DEFAULT_WORKSPACE_TIMEZONE);
  const [statusValue, setStatusValue] = useState(brand.status);
  const [subindustryValues, setSubindustryValues] = useState(splitList(brand.industrySub ?? ""));
  const [countryValues, setCountryValues] = useState(brand.countries ?? []);
  const [aliasValues, setAliasValues] = useState(brand.brandSeedHandles ?? []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subindustryOptions = useMemo(
    () => subindustriesForIndustry(industryValue).map((subindustry) => ({ value: subindustry, label: subindustry })),
    [industryValue]
  );

  function preventImplicitSubmit(event: KeyboardEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement | null;
    if (event.key !== "Enter") return;
    if (target?.tagName === "TEXTAREA" || target?.tagName === "BUTTON") return;
    event.preventDefault();
  }

  async function createOrganization() {
    setOrgCreateError(null);
    setIsCreatingOrg(true);

    const legalName = newOrgLegalName.trim();
    const displayName = newOrgDisplayName.trim();
    const slug = slugify(newOrgSlug.trim() || legalName);

    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          legal_name: legalName,
          display_name: displayName,
          hq_country: null,
          industry_primary: industryValue || brand.industry || "",
          status: "active"
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(formatApiError(json, t("fallbackCreateOrgError"), brandT("fieldFallback"), brandT("invalidFallback")));
      const created = json?.data as { id?: string; displayName?: string | null; legalName?: string | null } | undefined;
      if (!created?.id) throw new Error(t("fallbackCreateOrgError"));

      const option = {
        id: created.id,
        name: created.displayName ?? created.legalName ?? legalName
      };
      setOrganizationOptions((current) => [...current, option].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedOrgId(option.id);
      setNewOrgLegalName("");
      setNewOrgDisplayName("");
      setNewOrgSlug("");
      setShowOrgCreate(false);
    } catch (err) {
      setOrgCreateError(err instanceof Error ? err.message : t("fallbackCreateOrgError"));
    } finally {
      setIsCreatingOrg(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || !timezoneValue) return;
    setError(null);

    const form = new FormData(event.currentTarget);
    const editablePayload = {
      name: String(form.get("name") ?? "").trim(),
      display_name: String(form.get("display_name") ?? "").trim(),
      industry: industryValue.trim(),
      industry_sub: subindustryValues.join(", "),
      countries: countryValues.map((item) => item.toUpperCase()),
      description: String(form.get("description") ?? "").trim(),
      brand_seed_handles: aliasValues,
      timezone: String(form.get("timezone") ?? brand.timezone)
    };
    const payload = clientContext ? editablePayload : {
      ...editablePayload,
      organization_id: selectedOrgId,
      slug: slugify(String(form.get("slug") ?? "").trim()),
      status: String(form.get("status") ?? "active")
    };

    setIsSubmitting(true);
    try {
      const action = `edit-brand:${brand.id}`;
      const intent = preparation.forUnfundedRequest(action, payload);
      const res = await fetch(`/api/brands/${brand.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...payload, preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(formatApiError(json, t("fallbackSaveError"), brandT("fieldFallback"), brandT("invalidFallback")));
      preparation.accepted(action);
      router.push(clientContext
        ? `/signal/${encodeURIComponent(clientContext.workspaceSlug)}/manage/brand-os`
        : json?.brand_context_preparation?.error_code
          ? `/go/brand/${brand.id}/brand-os`
          : `/go/brand/${brand.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackSaveError"));
    } finally {
      // Refresh can preserve the current form, including its local state.
      setIsSubmitting(false);
    }
  }

  const id = useId();
  const choice = useTranslations("UiSystem.choice");
  const words = {
    remove: (name: string) => choice("remove", { name }),
    custom: (text: string) => choice("custom", { text }),
    empty: choice("empty"),
  };
  const zones = useMemo(() => workspaceTimezoneOptions(brand.timezone), [brand.timezone]);
  return (
    <form onKeyDown={preventImplicitSubmit} onSubmit={onSubmit}>
      <UiStack>
        <UiSheet>
          <UiSection title={t("formTitle")}>
            {clientContext ? (
              <UiNotice>
                {brandT("organization")} · {clientContext.organizationName}
              </UiNotice>
            ) : (
              <>
                <UiSelectField
                  label={brandT("organization")}
                  name="organization_id"
                  value={selectedOrgId}
                  options={organizationOptions.map((org) => ({ value: org.id, label: org.name }))}
                  onChange={setSelectedOrgId}
                />
                <UiChipRow>
                  <UiButton expanded={showOrgCreate} onClick={() => setShowOrgCreate((value) => !value)}>
                    {showOrgCreate ? t("cancelCreateOrganization") : t("newOrganization")}
                  </UiButton>
                </UiChipRow>
              </>
            )}
            {showOrgCreate && !clientContext && (
              <UiSection title={t("createOrganizationTitle")} description={t("createOrganizationEyebrow")}>
                <UiFormGrid>
                  <UiLabeledInput
                    label={t("orgLegalName")}
                    minLength={2}
                    maxLength={180}
                    value={newOrgLegalName}
                    onChange={(text) => {
                      setNewOrgLegalName(text);
                      if (!newOrgSlug.trim()) setNewOrgSlug(slugify(text));
                    }}
                  />
                  <UiLabeledInput
                    label={t("orgDisplayName")}
                    maxLength={180}
                    value={newOrgDisplayName}
                    onChange={setNewOrgDisplayName}
                  />
                  <UiLabeledInput
                    label={t("orgSlug")}
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    value={newOrgSlug}
                    onChange={(text) => setNewOrgSlug(slugify(text))}
                  />
                </UiFormGrid>
                <UiChipRow>
                  <UiButton
                    variant="primary"
                    disabled={isCreatingOrg || newOrgLegalName.trim().length < 2}
                    onClick={createOrganization}
                  >
                    {t(isCreatingOrg ? "creatingOrganization" : "createOrganization")}
                  </UiButton>
                </UiChipRow>
                {orgCreateError && <UiNotice tone="error">{orgCreateError}</UiNotice>}
              </UiSection>
            )}
            <UiFormGrid>
              <UiLabeledInput
                name="name"
                label={brandT("brand")}
                required
                minLength={2}
                maxLength={160}
                defaultValue={brand.name}
              />
              <UiLabeledInput
                name="display_name"
                label={brandT("displayName")}
                hint={t("displayNameHint")}
                defaultValue={brand.displayName ?? ""}
                maxLength={160}
              />
              {!clientContext && (
                <>
                  <UiLabeledInput label={brandT("slug")} hint={t("slugHint", { path: `/brands/${brand.slug}` })} name="slug" required defaultValue={brand.slug} />
                  <UiSelectField
                    label={t("status")}
                    name="status"
                    value={statusValue}
                    onChange={setStatusValue}
                    options={["active", "paused", "archived"].map((value) => ({ value, label: t(value) }))}
                  />
                </>
              )}
              <UiField label={brandT("timezone")} htmlFor={id + "zone"} hint={brandT("timezoneHelp")}>
                <UiSelectOne
                  id={id + "zone"}
                  words={words}
                  name="timezone"
                  placeholder={brandT("timezoneSearch")}
                  value={timezoneValue}
                  onChange={setTimezoneValue}
                  options={zones}
                  disabled={isSubmitting}
                />
              </UiField>
              <UiField label={brandT("industry")} htmlFor={id + "industry"}>
                <UiSelectOne
                  id={id + "industry"}
                  name="industry"
                  value={industryValue}
                  onChange={setIndustryValue}
                  words={words}
                  options={industryOptions}
                  placeholder={brandT("industryPlaceholder")}
                />
              </UiField>
              <UiFormGridWide>
                <UiField
                  label={brandT("subindustry")}
                  htmlFor={id + "sub"}
                  hint={!industryValue.trim() ? brandT("subindustryDisabled") : undefined}
                >
                  <UiSelectMany
                    id={id + "sub"}
                    compact
                    name="industry_sub"
                    values={subindustryValues}
                    words={words}
                    disabled={!industryValue.trim()}
                    allowCustom
                    options={subindustryOptions}
                    placeholder={brandT("subindustryPlaceholder")}
                    onChange={setSubindustryValues}
                  />
                </UiField>
              </UiFormGridWide>
            </UiFormGrid>
          </UiSection>
          <UiSection title={t("relationsTitle")}>
            <UiFormGrid>
              <BrandMarkets values={countryValues} onChange={setCountryValues} />
              <UiField label={brandT("aliases")} htmlFor={id + "aliases"}>
                <UiSelectMany
                  id={id + "aliases"}
                  name="brand_seed_handles"
                  values={aliasValues}
                  words={words}
                  allowCustom
                  options={[]}
                  placeholder={brandT("aliasesPlaceholder")}
                  onChange={setAliasValues}
                />
              </UiField>
            </UiFormGrid>
            <UiLabeledInput
              label={brandT("description")}
              name="description"
              rows={6}
              defaultValue={brand.description ?? ""}
              maxLength={12000}
            />
            {error && <UiNotice tone="error">{error}</UiNotice>}
            <UiChipRow>
              <UiButton
                onClick={() => router.push(clientContext
            ? `/signal/${encodeURIComponent(clientContext.workspaceSlug)}`
            : `/go/brand/${brand.id}`)}
              >
                {t("cancel")}
              </UiButton>
              <UiButton variant="primary" type="submit" disabled={isSubmitting || !timezoneValue}>
                {isSubmitting ? t("saving") : t("save")}
              </UiButton>
            </UiChipRow>
          </UiSection>
        </UiSheet>
      </UiStack>
    </form>
  );
}

function splitList(value: string) {
  return value
    .split(/\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatApiError(
  json: { message?: string; details?: { fields?: Array<{ path?: string; message?: string }> } },
  fallback: string,
  fieldFallback: string,
  invalidFallback: string
) {
  const fields = json?.details?.fields;
  if (!Array.isArray(fields) || fields.length === 0) return json?.message ?? fallback;
  return fields
    .map((field) => `${field.path || fieldFallback}: ${field.message || invalidFallback}`)
    .join(" · ");
}
