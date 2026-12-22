"use client";

import { useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";

import { UiSheet, UiSection, UiStack, UiChipRow, UiTag, UiSwitch, UiNotice, UiButton, UiLinkButton, UiLabeledInput, UiProperties, UiProperty } from "@/components/ui";
import { composerModulesForLenses, labelForLens, normalizeStudyAnalysisPlan } from "@/lib/multimethod/analysis-plan";
import {
  defaultSignalDemoBlurredSections,
  defaultSignalManifest,
  normalizeSignalDemoMode,
  normalizeSignalOutputManifest,
  serializeSignalDemoMode,
  signalModuleMeta,
  type SignalOutputManifest,
  type SignalModuleKey
} from "@/lib/signal/manifest";

type DraftOutput = {
  id: string;
  title: string;
  headline: string | null;
  summary: string | null;
  status: string;
  manifest: unknown;
  publishedAt: Date | string | null;
} | null;

type PublishFailure = {
  methodology_slug: string;
  module_key: string;
  error: string;
  message: string;
  failed_checks: Array<{ id: string; detail: string }>;
};

export function SignalComposer({
  corpusId,
  analysisId,
  brandName,
  analysisPlan,
  draft
}: {
  corpusId: string;
  analysisId: string;
  brandName: string;
  analysisPlan: unknown;
  draft: DraftOutput;
}) {
  const router = useRouter();
  const t = useTranslations("AnalysisReview");
  const [isPending, startTransition] = useTransition();
  const studyPlan = useMemo(() => normalizeStudyAnalysisPlan(analysisPlan), [analysisPlan]);
  const plannedModuleKeys = useMemo(
    () => composerModulesForLenses(studyPlan.selected_lenses).filter(isSignalModuleKey),
    [studyPlan.selected_lenses]
  );
  const initialManifest = useMemo(
    () => normalizeManifest(draft?.manifest, plannedModuleKeys),
    [draft?.manifest, plannedModuleKeys]
  );
  const [title, setTitle] = useState(draft?.title ?? `${brandName} · Triggers & Barriers`);
  const [headline, setHeadline] = useState(draft?.headline ?? t("defaultHeadline",{brand:brandName}));
  const [summary, setSummary] = useState(
    draft?.summary ??
      t("defaultSummary")
  );
  const [manifest, setManifest] = useState(initialManifest);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publishFailures, setPublishFailures] = useState<PublishFailure[]>([]);
  const [outputId, setOutputId] = useState(draft?.id ?? null);
  const [status, setStatus] = useState(draft?.status ?? t("unprepared"));

  const selectedCount = signalModuleMeta.filter((module) => manifest[module.key]).length;
  const demoMode = useMemo(() => normalizeSignalDemoMode(manifest.demo_mode), [manifest.demo_mode]);
  const demoBlurredCount = signalModuleMeta.filter(
    (module) => manifest[module.key] && demoMode.blurredSections.includes(module.key)
  ).length;

  function toggleModule(key: SignalModuleKey) {
    setManifest((current) => ({ ...current, [key]: !current[key] }));
  }

  function toggleDemoMode() {
    setManifest((current) => {
      const currentDemo = normalizeSignalDemoMode(current.demo_mode);
      return {
        ...current,
        demo_mode: serializeSignalDemoMode({
          enabled: !currentDemo.enabled,
          blurredSections: currentDemo.blurredSections.length > 0
            ? currentDemo.blurredSections
            : defaultSignalDemoBlurredSections
        })
      };
    });
  }

  function toggleDemoBlur(key: SignalModuleKey) {
    setManifest((current) => {
      const currentDemo = normalizeSignalDemoMode(current.demo_mode);
      const blurredSections = currentDemo.blurredSections.includes(key)
        ? currentDemo.blurredSections.filter((section) => section !== key)
        : [...currentDemo.blurredSections, key];
      return {
        ...current,
        demo_mode: serializeSignalDemoMode({
          ...currentDemo,
          blurredSections
        })
      };
    });
  }

  function submit(action: "save_draft" | "publish") {
    setError(null);
    setFeedback(null);
    setPublishFailures([]);

    startTransition(async () => {
      const response = await fetch(`/api/corpora/${corpusId}/tb-analysis/${analysisId}/signal-output`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, headline, summary, manifest, action })
      });
      const payload = await response.json() as {
        output?: { id: string; status: string; title: string };
        message?: string;
        failed_lenses?: PublishFailure[];
      };

      if (!response.ok || !payload.output) {
        setError(payload.message ?? t("failure"));
        setPublishFailures(Array.isArray(payload.failed_lenses) ? payload.failed_lenses : []);
        return;
      }

      setOutputId(payload.output.id);
      setStatus(payload.output.status);
      setFeedback(action === "publish" ? t("published") : t("saved"));
      router.refresh();
    });
  }

  return <UiSheet>
    <UiSection title={t("compose")} actions={<UiTag>{status}</UiTag>}>
      <UiStack>
        <UiChipRow>{studyPlan.selected_lenses.map(slug=><UiTag key={slug}>{labelForLens(slug)}</UiTag>)}</UiChipRow>
        <UiLabeledInput label={t("internalTitle")} value={title} onChange={setTitle}/>
        <UiLabeledInput label={t("headline")} value={headline} onChange={setHeadline}/>
        <UiLabeledInput label={t("summary")} rows={4} value={summary} onChange={setSummary}/>
        <UiSwitch label={t("demo")} checked={demoMode.enabled} onChange={toggleDemoMode}/>
        {demoMode.enabled && <UiNotice>{t("blurCount",{count:demoBlurredCount})}</UiNotice>}
      </UiStack>
    </UiSection>
    <UiSection title={t("modules",{count:selectedCount})}>
      <UiProperties>{signalModuleMeta.map(module=><UiProperty key={module.key} label={t(`sections.${module.key}.label`)}
        action={<UiSwitch label={t(`sections.${module.key}.label`)} hideLabel checked={!!manifest[module.key]} onChange={()=>toggleModule(module.key)}/>}>
        <UiStack gap={2}>
          <UiChipRow><UiTag>{t(`moduleState.${module.status}`)}</UiTag></UiChipRow>
          {t(`sections.${module.key}.description`)}
          {demoMode.enabled && <UiSwitch checked={demoMode.blurredSections.includes(module.key)}
            disabled={!manifest[module.key]} onChange={()=>toggleDemoBlur(module.key)} label={t("blur",{module:t(`sections.${module.key}.label`)})}/>}
        </UiStack>
      </UiProperty>)}</UiProperties>
    </UiSection>
    <UiSection>
      <UiStack>
        {feedback && <UiNotice>{feedback}</UiNotice>}
        {error && <UiNotice tone="error">{error}</UiNotice>}
        {publishFailures.map(failure=><UiNotice tone="error" key={failure.methodology_slug + failure.error}>
          {labelForLens(failure.methodology_slug)} · {failure.message} {failure.failed_checks.map(check=>check.detail).join(" · ")}
        </UiNotice>)}
        <UiChipRow>
          {outputId && <UiLinkButton href={`/signal/${outputId}`}>{t("open")}</UiLinkButton>}
          <UiButton disabled={isPending} onClick={()=>submit("save_draft")}>{t("save")}</UiButton>
          <UiButton variant="primary" disabled={isPending} onClick={()=>submit("publish")}>{t("publish")}</UiButton>
        </UiChipRow>
      </UiStack>
    </UiSection>
  </UiSheet>;
}

function normalizeManifest(value: unknown, plannedModuleKeys: SignalModuleKey[]): SignalOutputManifest {
  const recommended = {
    ...defaultSignalManifest,
    ...Object.fromEntries(plannedModuleKeys.map((key) => [key, true]))
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return normalizeSignalOutputManifest(recommended);
  }
  const input = value as Partial<Record<SignalModuleKey, boolean>> & Record<string, unknown>;
  return normalizeSignalOutputManifest({
    ...recommended,
    ...legacyManifestToV2(input),
    ...input
  });
}

function legacyManifestToV2(input: Record<string, unknown>): Partial<Record<SignalModuleKey, boolean>> {
  const hasV2 = signalModuleMeta.some((module) => Object.prototype.hasOwnProperty.call(input, module.key));
  if (hasV2) return {};

  return {
    overview: booleanOrDefault(input.overview, defaultSignalManifest.overview),
    live_composer: booleanOrDefault(input.overview, defaultSignalManifest.live_composer),
    engine_methodology: booleanOrDefault(input.engine_methodology, defaultSignalManifest.engine_methodology),
    tb_decision_field: booleanOrDefault(input.tension_map, defaultSignalManifest.tb_decision_field),
    opportunities: booleanOrDefault(input.overview, defaultSignalManifest.opportunities),
    competitive_intelligence: booleanOrDefault(input.compare, defaultSignalManifest.competitive_intelligence),
    tb_comparative_dashboard: booleanOrDefault(input.compare, defaultSignalManifest.tb_comparative_dashboard),
    competitive_tb_matrix: booleanOrDefault(input.compare, defaultSignalManifest.competitive_tb_matrix),
    action_studio: booleanOrDefault(input.actions, defaultSignalManifest.action_studio),
    evidence: booleanOrDefault(input.verbatims, defaultSignalManifest.evidence),
    quality_boundaries: true,
    emerging_patterns: true,
    corpus_view: booleanOrDefault(input.verbatims, defaultSignalManifest.corpus_view)
  };
}

function booleanOrDefault(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function isSignalModuleKey(value: string): value is SignalModuleKey {
  return signalModuleMeta.some((module) => module.key === value);
}
