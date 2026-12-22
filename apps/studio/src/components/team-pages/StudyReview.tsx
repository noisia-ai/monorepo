import { getTranslations, getLocale } from "next-intl/server";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiSheet, UiSection, UiProperty, UiProperties, UiStack, UiDisclosure } from "@/components/ui/UiSheet";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiTag, UiChipRow } from "@/components/ui/UiTag";
import { UiMetric, UiMetrics } from "@/components/ui/UiMetric";
import { UiNotice } from "@/components/ui/UiFeedback";
import { notFound } from "next/navigation";
import { ApproveAnalysisButton } from "@/components/analysis/ApproveAnalysisButton";
import { SignalComposer } from "@/components/analysis/SignalComposer";
import { requireStudioUser } from "@/lib/auth/guards";
import { getCorpusForUser, getTbAnalysisForCorpus } from "@/lib/data/corpora";
import { getDraftSignalOutput } from "@/lib/data/signal";
import {
  assessSignalServingReadiness,
  getSignalServingReadiness
} from "@/lib/data-os/signal-serving";
import { loadPublishedSignalOverview } from "@/lib/data-os/published-signal-overview";
import { pool } from "@/lib/db";
import { buildSignalPayload } from "@/lib/signal/build";

type JsonRecord = Record<string, unknown>;

export default async function TbAnalysisReviewPage({id,analysisId,brandId,back,studiesHref,strategic}: {
  id:string;analysisId:string;brandId:string;back:string;studiesHref:string;strategic:boolean;
}) {
  const session = await requireStudioUser(back);
  const corpus = await getCorpusForUser(session.appUser, id);
  if (!corpus || corpus.methodologySlug==="signal-pulse" || (!strategic && corpus.brandId!==brandId)) notFound();

  const state = await getTbAnalysisForCorpus(corpus.id, analysisId, { includeAggregates: true });
  if (!state) notFound();
  const workspaceReview = await resolveWorkspaceReviewContext(analysisId,corpus.id);

  if ((strategic && !workspaceReview) || (workspaceReview && workspaceReview.brandId!==brandId)) notFound();
  const t = await getTranslations("AnalysisReview");
  const spanish = (await getLocale()).startsWith("es");
  const { analysis, recommendations, gates, findingSummary } = state;
  const draftOutput = await getDraftSignalOutput(analysis.id);
  const [relationalResult, signalServingReadiness] = await Promise.all([
    (async () => {
      if (!analysis.snapshotId) return { overview: null, error: null };
      try {
        const overview = await loadPublishedSignalOverview({
          snapshotId: analysis.snapshotId,
          analysisId: analysis.id,
          corpusId: corpus.id,
          outputId: draftOutput?.id ?? undefined,
          requireGovernedRef: draftOutput?.status === "published"
        });
        return { overview, error: null };
      } catch (error) {
        console.error("[analysis-review] Failed to load the relational Signal contract", error);
        return {
          overview: null,
          error: t("unavailable")
        };
      }
    })(),
    analysis.snapshotId
      ? getSignalServingReadiness({
        analysisId: analysis.id,
        snapshotId: analysis.snapshotId,
        outputId: draftOutput?.id ?? null,
        requireDataRefs: draftOutput?.status === "published"
      })
      : Promise.resolve(null)
  ]);
  const relationalOverview = relationalResult.overview;
  const relationalOverviewError = relationalResult.error;
  const signalServingAssessment = signalServingReadiness
    ? assessSignalServingReadiness(signalServingReadiness)
    : {
        ready: false,
        hardBlocks: [{
          code: "snapshot_missing",
          message: t("snapshotMissing")
        }],
        warnings: []
      };
  const signalDraft = draftOutput
    ? {
        id: draftOutput.id,
        title: draftOutput.title,
        headline: draftOutput.headline,
        summary: draftOutput.summary,
        status: draftOutput.status,
        manifest: draftOutput.manifest,
        publishedAt: draftOutput.publishedAt?.toISOString() ?? null
      }
    : null;
  const signalPreview = buildSignalPayload({
    state,
    corpus: {
      id: corpus.id,
      brandName: corpus.brandName,
      themeName: corpus.themeName,
      methodologyName: corpus.methodologyName,
      methodologySlug: corpus.methodologySlug,
      businessQuestion: corpus.businessQuestion,
      decisionToInform: corpus.decisionToInform
    }
  });
  const knowledgeImpact = asRecord(signalPreview.knowledge_impact);
  const knowledgeSources = arrayRecords(knowledgeImpact.sources_used);
  const opportunities = relationalOverview
    ? relationalOverview.opportunities.map((row) => row as unknown as JsonRecord)
    : [];
  const emergingPatterns = arrayRecords(signalPreview.emerging_patterns);
  const actionCards = relationalOverview
    ? relationalOverview.action_studio.map((row) => row as unknown as JsonRecord)
    : arrayRecords(signalPreview.action_cards);
  const competitive = asRecord(signalPreview.competitive);
  const competitiveEntities = arrayRecords(competitive.entities);
  const boundaries = asRecord(signalPreview.client_boundaries);
  const publicFindings = relationalOverview?.findings
    .map((row) => row as unknown as JsonRecord) ?? [];
  const activation = asRecord(analysis.activationPlaybook);
  const triggerRecs = recommendations.filter((rec) => rec.kind === "activation");
  const frictionRecs = recommendations.filter((rec) => rec.kind === "friction_removal");
  const structuralNotes = recommendations.filter((rec) => rec.kind === "structural_note");
  const canApprove = analysis.status === "needs_review"
    && signalServingAssessment.ready
    && Boolean(relationalOverview)
    && !relationalOverviewError;
  const failedPostGates = [
    ...gates
    .filter((gate) => gate.gateName.startsWith("post_") && !gate.passed)
    .map((gate) => ({ gateName: gate.gateName, notes: gate.notes })),
    ...signalServingAssessment.hardBlocks.map((issue) => ({
      gateName: `data_os_${issue.code}`,
      notes: issue.detail ? `${issue.message} ${issue.detail}` : issue.message
    })),
    ...signalServingAssessment.warnings.map((warning) => ({
      gateName: `data_os_${warning.code}`,
      notes: warning.detail ? `${warning.message} ${warning.detail}` : warning.message
    })),
    ...(relationalOverviewError
      ? [{ gateName: "data_os_relational_contract", notes: relationalOverviewError }]
      : [])
  ];

  const reviewMetrics = relationalOverview?.metrics ?? {
    findings_total: findingSummary.total,
    barriers_total: findingSummary.barriers,
    triggers_total: findingSummary.triggers,
    movable_total: findingSummary.movable
  };
  const isApproved = analysis.status === "approved_by_im" || analysis.status === "approved_by_kam";
  const status = isApproved ? t("approved") : analysis.status === "needs_review" ? t("review") : analysis.status;
  const rows = [
    [t("findings"), reviewMetrics.findings_total], [t("barriers"), reviewMetrics.barriers_total],
    [t("triggers"), reviewMetrics.triggers_total], [t("movable"), reviewMetrics.movable_total],
  ] as const;
  const counts = signalServingReadiness?.counts;
  const refs = signalServingReadiness?.dataRefs;
  const issues = [...signalServingAssessment.hardBlocks, ...signalServingAssessment.warnings];
  const sections = [
    {title:t("reduce"),items:frictionRecs},
    {title:t("activate"),items:triggerRecs},
    {title:t("structural"),items:structuralNotes},
  ];
  return <UiPage title={t("title")} subtitle={status} measure="settings"
    actions={<UiLinkButton href={back}>{t("back")}</UiLinkButton>}>
    <UiSheet>
      <UiSection title={t("results")}>
        <UiMetrics>{rows.map(([label,value])=><UiMetric key={label} label={label} headline={value} footer={null} compact/>)}</UiMetrics>
      </UiSection>
      <UiSection title={t("brief")}>
        <UiProperties>
          <UiProperty label={t("question")}>{analysis.businessQuestion || corpus.businessQuestion || t("missing")}</UiProperty>
          <UiProperty label={t("decision")}>{analysis.decisionToInform || corpus.decisionToInform || t("missing")}</UiProperty>
          <UiProperty label={t("answer")}>{stringValue(knowledgeImpact.business_question_answer) || t("missing")}</UiProperty>
        </UiProperties>
        <UiDisclosure title={t("sources",{count:knowledgeSources.length})}>
          {knowledgeSources.length ? <UiProperties>{knowledgeSources.slice(0,8).map((source,index)=>
            <UiProperty key={index} label={stringValue(source.original_file_name) || stringValue(source.title) || t("source")}>
              {stringValue(source.summary) || t("missing")} {stringValue(source.source_kind)}
            </UiProperty>)}</UiProperties> : <UiEmpty>{t("noSources")}</UiEmpty>}
        </UiDisclosure>
      </UiSection>
    </UiSheet>
    <UiSheet>
      <UiSection title={t("checks")}>
        <UiStack>
          {analysis.status === "needs_review" && <ApproveAnalysisButton corpusId={corpus.id} analysisId={analysis.id}
            disabled={!canApprove} failedGates={failedPostGates} workspaceId={workspaceReview?.workspaceId}/>}
          {relationalOverviewError && <UiNotice tone="error">{relationalOverviewError}</UiNotice>}
          {issues.map((issue,index)=><UiNotice key={index} tone={index<signalServingAssessment.hardBlocks.length?"error":"warning"}>
            {issue.message} {issue.detail}
          </UiNotice>)}
          {gates.length ? <UiProperties>{gates.map(gate=><UiProperty key={gate.id}
            label={spanish ? friendlyGateName(gate.gateName) : gate.gateName.replaceAll("_"," ")}
            action={<UiTag tone={gate.passed?"positive":"warning"}>{gate.passed?t("passed"):t("review")}</UiTag>}>
            {spanish ? friendlyGateNotes(gate.notes) : gate.notes || t("missing")}
            {!gate.passed && <p>{spanish ? gateResolutionHint(gate.gateName) : t("checkHint")}</p>}
          </UiProperty>)}</UiProperties> : <UiEmpty>{t("noChecks")}</UiEmpty>}
          <UiDisclosure title={t("evidence")}>
            {counts && refs ? <UiProperties>
              <UiProperty label={t("contract")}>{signalServingReadiness?.contractVersion}</UiProperty>
              <UiProperty label={t("mentions")}>{counts.mentions}</UiProperty>
              <UiProperty label={t("backed")}>{counts.findingsWithEvidence} / {counts.findings}</UiProperty>
              <UiProperty label={t("opportunities")}>{counts.opportunitiesWithEvidence} / {counts.opportunities}</UiProperty>
              <UiProperty label={t("actions")}>{counts.actionsWithEvidence} / {counts.actions}</UiProperty>
              <UiProperty label={t("quotes")}>{counts.citationLinks} · {counts.citations}</UiProperty>
              <UiProperty label={t("tags")}>{counts.tags} · {counts.tagTerms}</UiProperty>
              <UiProperty label={t("features")}>{counts.features} · {counts.featureKeys}</UiProperty>
              <UiProperty label={t("refs")}>{refs.required.length - refs.missing.length} / {refs.required.length}</UiProperty>
              {refs.required.map(key=><UiProperty key={key} label={key}>
                {refs.present.includes(key)?t("available"):draftOutput?.status==="published"?t("missing"):t("pending")}
              </UiProperty>)}
            </UiProperties> : <UiEmpty>{t("snapshotMissing")}</UiEmpty>}
          </UiDisclosure>
          <UiDisclosure title={t("presentation")}>
            <UiProperties>
              <UiProperty label={t("version")}>{signalPreview.schema_version}</UiProperty>
              <UiProperty label={t("findings")}>{publicFindings.length}</UiProperty>
              <UiProperty label={t("opportunities")}>{opportunities.length}</UiProperty>
              <UiProperty label={t("actions")}>{countClientReadyActions(actionCards)} / {actionCards.length}</UiProperty>
              <UiProperty label={t("competitors")}>{competitiveEntities.length}</UiProperty>
              <UiProperty label={t("patterns")}>{emergingPatterns.length}</UiProperty>
              <UiProperty label={t("limits")}>{arrayValue(boundaries.limitations).length}</UiProperty>
            </UiProperties>
          </UiDisclosure>
        </UiStack>
      </UiSection>
    </UiSheet>
    <UiSheet>
      {[{title:t("opportunities"),items:opportunities},{title:t("patterns"),items:emergingPatterns}].map(group=>
        <UiSection key={group.title} title={group.title}>
          {group.items.length ? <UiProperties>{group.items.slice(0,8).map((item,index)=>
            <UiProperty key={index} label={stringValue(item.title) || group.title}>
              <UiStack gap={2}>
                {stringValue(item.decision) || stringValue(item.what_to_do) || stringValue(item.evidence_summary) || stringValue(item.why_it_matters) || t("missing")}
                <UiChipRow>{[item.opportunity_id,item.pattern_id,item.level,item.confidence,item.evidence_count].map((v,i)=>
                  v!=null && <UiTag key={i}>{String(v)}</UiTag>)}</UiChipRow>
              </UiStack>
            </UiProperty>)}</UiProperties> : <UiEmpty>{t("empty")}</UiEmpty>}
        </UiSection>)}
      {sections.map(group=><UiSection key={group.title} title={group.title}>
        {group.items.length ? <UiStack>{group.items.map(rec=><UiStack key={rec.id}>
          <UiChipRow><strong>{rec.findingName || rec.findingHumanId || group.title}</strong>
            {rec.confidence && <UiTag>{rec.confidence}</UiTag>}
          </UiChipRow>
          {rec.intervencionSugerida || rec.recomendacion || rec.razonEstructural || (spanish?recommendationFallback(rec):t("missing"))}
          <UiProperties>
            {rec.tipoIntervencion && <UiProperty label={t("type")}>{rec.tipoIntervencion}</UiProperty>}
            {rec.indicadorExito && <UiProperty label={t("success")}>{rec.indicadorExito}</UiProperty>}
            {rec.responsableSugerido && <UiProperty label={t("owner")}>{rec.responsableSugerido}</UiProperty>}
          </UiProperties>
        </UiStack>)}</UiStack> : <UiEmpty>{group.items===triggerRecs && stringValue(activation.nota_sobre_ausencia_de_triggers) || t("empty")}</UiEmpty>}
      </UiSection>)}
    </UiSheet>
    {isApproved && <SignalComposer studiesHref={studiesHref} analysisId={analysis.id} analysisPlan={corpus.analysisPlan}
      brandName={corpus.brandName ?? corpus.themeName ?? t("brand")} corpusId={corpus.id} draft={signalDraft}/>}
  </UiPage>;
}

async function resolveWorkspaceReviewContext(analysisId: string,corpusId: string) {
  return (await pool.query<{ workspaceId: string; brandId: string }>(
    `SELECT analysis.workspace_id::text AS "workspaceId",
       workspace.brand_id::text AS "brandId"
     FROM tb_analyses analysis
     JOIN signal_strategic_run_controls control
       ON control.workspace_id=analysis.workspace_id
      AND control.tb_analysis_id=analysis.id
      AND control.snapshot_id=analysis.snapshot_id
     JOIN signal_workspaces workspace ON workspace.id=analysis.workspace_id
     WHERE analysis.id=$1::uuid
       AND analysis.study_corpus_id=$2::uuid
       AND analysis.report_key='triggers-barriers'
       AND analysis.strategic_contract_version='signal-tb-strategic-v2'`,
    [analysisId,corpusId]
  )).rows[0];
}

function friendlyGateName(name: string) {
  const names: Record<string, string> = {
    post_actionability_complete: "Acciones completas",
    post_confidence_calibrated: "Confianza calibrada",
    post_hierarchy_complete: "Métricas completas",
    post_human_voice_and_no_projection: "Lenguaje humano",
    post_layer_coverage: "Cobertura de niveles",
    post_mobility_marked: "Accionabilidad marcada",
    post_synthesis_complete: "Síntesis completa",
    post_traceability_complete: "Trazabilidad de evidencia",
    preflight_business_question: "Pregunta de negocio clara",
    preflight_language_uniformity: "Idioma consistente",
    preflight_polarity_balance: "Mezcla de experiencias",
    preflight_source_balance: "Diversidad de fuentes",
    preflight_window_temporal: "Ventana temporal suficiente",
  };
  return names[name] ?? name.replace(/^preflight_/, "").replaceAll("_", " ");
}

function friendlyGateNotes(notes: string | null) {
  if (!notes) return "Sin observaciones.";
  return notes
    .replace(/^PASS:\s*/i, "")
    .replace(/^FAIL:\s*/i, "Observación: ")
    .replace(/^WARN:\s*/i, "Atención: ")
    .replace(/\bCorpus\b/g, "El corpus")
    .replace(/\bthreshold\b/gi, "umbral");
}

function gateResolutionHint(name: string) {
  const hints: Record<string, string> = {
    post_actionability_complete: "Cómo atenderlo: vuelve a correr síntesis pidiendo acción, esfuerzo, responsable y señal de éxito por recomendación.",
    post_confidence_calibrated: "Cómo atenderlo: revisa si los hallazgos con poca evidencia deben quedar como direccionales o moverse a limitaciones.",
    post_hierarchy_complete: "Cómo atenderlo: re-corre jerarquía/síntesis para completar frecuencia, intensidad, score y prioridad estratégica.",
    post_human_voice_and_no_projection: "Cómo atenderlo: re-genera la síntesis con instrucción editorial: sin guiones largos, sin claims inventados y con lenguaje natural MX.",
    post_layer_coverage: "Cómo atenderlo: si el corpus no trae cierto nivel, déjalo como limitación; si sí lo trae, re-corre el análisis pidiendo cobertura explícita.",
    post_mobility_marked: "Cómo atenderlo: re-corre movilidad para separar lo movible por marca, lo parcialmente movible y lo estructural.",
    post_synthesis_complete: "Cómo atenderlo: re-corre síntesis para completar playbook, plan de fricción y notas estructurales antes de publicar.",
    post_traceability_complete: "Cómo atenderlo: amplía corpus o re-corre síntesis pidiendo cita protagonista y al menos 3 verbatims por hallazgo; si el insight es útil pero direccional, aprueba con advertencia."
  };
  return hints[name] ?? "Cómo atenderlo: revisa el chequeo, ajusta el corpus o re-corre la síntesis. Si es una limitación aceptable, aprueba con advertencia.";
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function arrayRecords(value: unknown): JsonRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function countClientReadyActions(actions: JsonRecord[]) {
  return actions.filter((action) => stringValue(action.action_text).trim().length > 20).length;
}

function recommendationFallback(rec: {
  findingHumanId: string | null;
  findingName: string | null;
  kind: string;
}) {
  const subject = rec.findingName || rec.findingHumanId || "este hallazgo";
  if (rec.kind === "activation") {
    return `Este trigger fue detectado como señal positiva, pero Step 6 no dejó una intervención redactada. Antes de publicar, conviértelo en una oportunidad concreta para ${subject}.`;
  }
  if (rec.kind === "structural_note") {
    return `Este hallazgo está marcado como contexto estructural. Úsalo como límite de decisión y evita prometer una acción directa sobre ${subject}.`;
  }
  return `Falta redacción de acción para ${subject}. Antes de publicar, Step 6 debe convertir el hallazgo en qué hacer, responsable, esfuerzo y señal de éxito.`;
}
