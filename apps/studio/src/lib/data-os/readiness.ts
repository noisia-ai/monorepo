import { readCorpusReadiness } from "@noisia/db/studio-corpus-readiness";
import { pool } from "@/lib/db";
import { resolveReadinessOverall, type DataOsReadinessStatus } from "@/lib/data-os/readiness-state";

export { resolveReadinessOverall } from "@/lib/data-os/readiness-state";
export type { DataOsReadinessStatus } from "@/lib/data-os/readiness-state";

export type DataOsReadinessStageKey =
  | "brand_os"
  | "sources"
  | "observations"
  | "analysis"
  | "signal";

export type DataOsReadinessStage = {
  key: DataOsReadinessStageKey;
  label: string;
  status: DataOsReadinessStatus;
  summary: string;
  detail: string;
};

export type DataOsMetricFamilySummary = {
  family: string;
  observations: number;
  accepted: number;
  metrics: number;
  assets: number;
  temporalObservations: number;
  snapshotObservations: number;
  periodStart: string | null;
  periodEnd: string | null;
  snapshotStart: string | null;
  snapshotEnd: string | null;
  grains: string[];
};

export type DataOsMonthlySeriesPoint = {
  month: string;
  metricFamily: string;
  metricKey: string;
  unit: string | null;
  value: number;
  observations: number;
  source: "data_observations" | "listening_mentions";
};

export type DataOsCorpusReadiness = {
  corpusId: string;
  generatedAt: string;
  overall: DataOsReadinessStatus;
  stages: DataOsReadinessStage[];
  counts: {
    brandOsProfiles: number;
    objectives: number;
    briefs: number;
    audiences: number;
    knowledgeSources: number;
    processedKnowledgeSources: number;
    failedKnowledgeSources: number;
    dataSources: number;
    dataAssets: number;
    dataFields: number;
    activeContracts: number;
    qualityChecks: number;
    observations: number;
    acceptedObservations: number;
    observationsNeedingReview: number;
    temporalObservations: number;
    snapshotObservations: number;
    canonicalRecords: number;
    acceptedRecords: number;
    recordsNeedingReview: number;
    rejectedRecords: number;
    includedMentions: number;
    analyses: number;
    analysisArtifacts: number;
    reviewedAnalysisArtifacts: number;
    unresolvedAnalysisArtifacts: number;
    structuredEvidenceRefs: number;
    claimSpecificStructuredEvidenceRefs: number;
    outputs: number;
    publishedOutputs: number;
    dashboardRefs: number;
  };
  coverage: {
    periodStart: string | null;
    periodEnd: string | null;
    snapshotStart: string | null;
    snapshotEnd: string | null;
    metricFamilies: number;
    metricKeys: number;
    observationMonths: number;
    listeningMonths: number;
    overlappingMonths: number;
    analysisConsumedStructuredData: boolean;
    latestConsumptionAt: string | null;
    structuredFindings: number;
    structuredFindingsWithEvidence: number;
    structuredEvidenceCoverageRatio: number;
  };
  metricFamilies: DataOsMetricFamilySummary[];
  monthlySeries: DataOsMonthlySeriesPoint[];
  blockers: string[];
  warnings: string[];
  nextAction: string;
};

const EMPTY_COUNTS: DataOsCorpusReadiness["counts"] = {
  brandOsProfiles: 0,
  objectives: 0,
  briefs: 0,
  audiences: 0,
  knowledgeSources: 0,
  processedKnowledgeSources: 0,
  failedKnowledgeSources: 0,
  dataSources: 0,
  dataAssets: 0,
  dataFields: 0,
  activeContracts: 0,
  qualityChecks: 0,
  observations: 0,
  acceptedObservations: 0,
  observationsNeedingReview: 0,
  temporalObservations: 0,
  snapshotObservations: 0,
  canonicalRecords: 0,
  acceptedRecords: 0,
  recordsNeedingReview: 0,
  rejectedRecords: 0,
  includedMentions: 0,
  analyses: 0,
  analysisArtifacts: 0,
  reviewedAnalysisArtifacts: 0,
  unresolvedAnalysisArtifacts: 0,
  structuredEvidenceRefs: 0,
  claimSpecificStructuredEvidenceRefs: 0,
  outputs: 0,
  publishedOutputs: 0,
  dashboardRefs: 0
};

export async function getDataOsCorpusReadiness(corpusId: string): Promise<DataOsCorpusReadiness> {
  try {
    const [summaryResult, metricResult, observationSeriesResult, mentionSeriesResult] = await readCorpusReadiness(pool, corpusId);

    const row = summaryResult.rows[0];
    if (!row) return unavailableReadiness(corpusId, "No se encontró el corpus.");

    const counts: DataOsCorpusReadiness["counts"] = {
      brandOsProfiles: asNumber(row.brand_os_profiles),
      objectives: asNumber(row.objectives),
      briefs: asNumber(row.briefs),
      audiences: asNumber(row.audiences),
      knowledgeSources: asNumber(row.knowledge_sources),
      processedKnowledgeSources: asNumber(row.processed_knowledge_sources),
      failedKnowledgeSources: asNumber(row.failed_knowledge_sources),
      dataSources: asNumber(row.data_sources),
      dataAssets: asNumber(row.data_assets),
      dataFields: asNumber(row.data_fields),
      activeContracts: asNumber(row.active_contracts),
      qualityChecks: asNumber(row.quality_checks),
      observations: asNumber(row.observations),
      acceptedObservations: asNumber(row.accepted_observations),
      observationsNeedingReview: asNumber(row.observations_needing_review),
      temporalObservations: asNumber(row.temporal_observations),
      snapshotObservations: asNumber(row.snapshot_observations),
      canonicalRecords: asNumber(row.canonical_records),
      acceptedRecords: asNumber(row.accepted_records),
      recordsNeedingReview: asNumber(row.records_needing_review),
      rejectedRecords: asNumber(row.rejected_records),
      includedMentions: asNumber(row.included_mentions),
      analyses: asNumber(row.analyses),
      analysisArtifacts: asNumber(row.analysis_artifacts),
      reviewedAnalysisArtifacts: asNumber(row.reviewed_analysis_artifacts),
      unresolvedAnalysisArtifacts: asNumber(row.unresolved_analysis_artifacts),
      structuredEvidenceRefs: asNumber(row.structured_evidence_refs),
      claimSpecificStructuredEvidenceRefs: asNumber(row.claim_specific_structured_evidence_refs),
      outputs: asNumber(row.outputs),
      publishedOutputs: asNumber(row.published_outputs),
      dashboardRefs: asNumber(row.dashboard_refs)
    };
    const coverage: DataOsCorpusReadiness["coverage"] = {
      periodStart: row.period_start,
      periodEnd: row.period_end,
      snapshotStart: row.snapshot_start,
      snapshotEnd: row.snapshot_end,
      metricFamilies: asNumber(row.metric_families),
      metricKeys: asNumber(row.metric_keys),
      observationMonths: asNumber(row.observation_months),
      listeningMonths: asNumber(row.listening_months),
      overlappingMonths: asNumber(row.overlapping_months),
      analysisConsumedStructuredData: row.analysis_consumed_structured_data === true,
      latestConsumptionAt: row.latest_consumption_at,
      structuredFindings: asNumber(row.structured_findings),
      structuredFindingsWithEvidence: asNumber(row.structured_findings_with_evidence),
      structuredEvidenceCoverageRatio: ratio(
        asNumber(row.structured_findings_with_evidence),
        asNumber(row.structured_findings)
      )
    };
    const metricFamilies = metricResult.rows.map((metric) => ({
      family: metric.metric_family,
      observations: asNumber(metric.observations),
      accepted: asNumber(metric.accepted),
      metrics: asNumber(metric.metrics),
      assets: asNumber(metric.assets),
      temporalObservations: asNumber(metric.temporal_observations),
      snapshotObservations: asNumber(metric.snapshot_observations),
      periodStart: metric.period_start,
      periodEnd: metric.period_end,
      snapshotStart: metric.snapshot_start,
      snapshotEnd: metric.snapshot_end,
      grains: metric.grains ?? []
    }));
    const monthlySeries = [...observationSeriesResult.rows, ...mentionSeriesResult.rows]
      .map((point) => ({
        month: point.month,
        metricFamily: point.metric_family,
        metricKey: point.metric_key,
        unit: point.metric_unit,
        value: asNumber(point.metric_value),
        observations: asNumber(point.observations),
        source: point.metric_family === "mentions" && point.metric_key === "mentions_monthly"
          ? "listening_mentions" as const
          : "data_observations" as const
      }))
      .sort((a, b) => a.month.localeCompare(b.month) || a.metricKey.localeCompare(b.metricKey));

    return buildReadiness({ corpusId, counts, coverage, metricFamilies, monthlySeries });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[data-os-readiness] readiness unavailable", { corpusId, message });
    return unavailableReadiness(corpusId, "Data OS no está disponible en esta base o la migración no terminó.");
  }
}

function buildReadiness(args: {
  corpusId: string;
  counts: DataOsCorpusReadiness["counts"];
  coverage: DataOsCorpusReadiness["coverage"];
  metricFamilies: DataOsMetricFamilySummary[];
  monthlySeries: DataOsMonthlySeriesPoint[];
}): DataOsCorpusReadiness {
  const { counts, coverage } = args;
  const blockers: string[] = [];
  const warnings: string[] = [];

  const brandOsStatus: DataOsReadinessStatus = counts.brandOsProfiles === 0
    ? "attention"
    : counts.objectives === 0 || counts.briefs === 0
      ? "building"
      : "ready";
  if (counts.brandOsProfiles === 0) blockers.push("El corpus no está vinculado a un Brand OS gobernado.");
  if (counts.objectives === 0 || counts.briefs === 0) warnings.push("Falta persistir el objetivo o brief estructurado del estudio.");

  const sourceStatus: DataOsReadinessStatus = counts.dataSources === 0 && counts.knowledgeSources === 0
    ? "empty"
    : counts.failedKnowledgeSources > 0
      ? "attention"
      : counts.dataAssets === 0 || counts.activeContracts < counts.dataAssets
        ? "building"
        : "ready";
  if (counts.failedKnowledgeSources > 0) blockers.push(`${counts.failedKnowledgeSources} fuente(s) fallaron durante el perfilado.`);
  if (counts.dataAssets > counts.activeContracts) warnings.push("Hay assets sin contrato activo; Signal no debe tratarlos como series listas.");

  const acceptedDataEvidence = counts.acceptedRecords + counts.acceptedObservations;
  const reviewDataEvidence = counts.recordsNeedingReview + counts.observationsNeedingReview;
  const observationStatus: DataOsReadinessStatus = counts.dataAssets === 0
    ? "empty"
    : acceptedDataEvidence === 0
      ? "attention"
      : reviewDataEvidence > 0
          ? "building"
          : "ready";
  if (counts.dataAssets > 0 && acceptedDataEvidence === 0) {
    blockers.push("Los archivos están catalogados, pero todavía no tienen filas u observaciones aceptadas por su contrato.");
  }
  if (counts.acceptedObservations > 0 && counts.temporalObservations === 0 && counts.snapshotObservations > 0) {
    warnings.push("Las métricas disponibles son capturas puntuales; sirven como contexto gobernado, no como serie mensual.");
  }
  if (counts.acceptedObservations > 0 && counts.temporalObservations === 0 && counts.snapshotObservations === 0) {
    warnings.push("Hay observaciones aceptadas sin semántica temporal gobernada; revisa el contrato antes de compararlas.");
  }
  if (counts.recordsNeedingReview > 0) warnings.push(`${counts.recordsNeedingReview} fila(s) canónicas requieren revisión de mapeo.`);
  if (counts.observationsNeedingReview > 0) warnings.push(`${counts.observationsNeedingReview} observaciones requieren revisión de mapeo.`);

  const analysisStatus: DataOsReadinessStatus = counts.includedMentions === 0
    ? "empty"
    : counts.analyses === 0
      ? "building"
      : counts.unresolvedAnalysisArtifacts > 0
        ? "building"
      : acceptedDataEvidence > 0 && !coverage.analysisConsumedStructuredData
        ? "attention"
        : "ready";
  if (counts.analyses > 0 && acceptedDataEvidence > 0 && !coverage.analysisConsumedStructuredData) {
    blockers.push("El análisis existe, pero no registró consumo del contexto gobernado de Data OS.");
  }
  if (counts.includedMentions === 0) {
    warnings.push("Aún no hay menciones incluidas; el Engine no puede contrastar listening con las fuentes estructuradas.");
  }
  if (coverage.observationMonths > 0 && coverage.listeningMonths > 0 && coverage.overlappingMonths === 0) {
    warnings.push("Listening y fuentes estructuradas no comparten meses; el cruce temporal no es válido todavía.");
  }
  if (counts.unresolvedAnalysisArtifacts > 0) {
    warnings.push(`${counts.unresolvedAnalysisArtifacts} artefacto(s) de análisis requieren revisión editorial.`);
  }
  if (
    coverage.analysisConsumedStructuredData
    && coverage.structuredFindings > 0
    && coverage.structuredFindingsWithEvidence < coverage.structuredFindings
  ) {
    warnings.push(
      `${coverage.structuredFindingsWithEvidence}/${coverage.structuredFindings} finding(s) tienen evidencia estructurada claim-specific.`
    );
  }

  const signalStatus: DataOsReadinessStatus = counts.outputs === 0
    ? "empty"
    : counts.dashboardRefs === 0
      ? "attention"
      : counts.publishedOutputs === 0
        ? "building"
        : "ready";
  if (counts.outputs > 0 && counts.dashboardRefs === 0) blockers.push("El output no tiene dashboard_data_refs; Signal depende todavía del snapshot JSON.");

  const stages: DataOsReadinessStage[] = [
    {
      key: "brand_os",
      label: "Brand OS",
      status: brandOsStatus,
      summary: counts.brandOsProfiles > 0 ? `${fmt(counts.objectives)} objetivo(s) · ${fmt(counts.briefs)} brief(s)` : "Sin perfil gobernado",
      detail: `${fmt(counts.audiences)} audiencia(s) · ${fmt(counts.knowledgeSources)} fuente(s) de conocimiento`
    },
    {
      key: "sources",
      label: "Sources",
      status: sourceStatus,
      summary: `${fmt(counts.dataAssets)} asset(s) · ${fmt(counts.dataFields)} campo(s)`,
      detail: `${fmt(counts.activeContracts)}/${fmt(counts.dataAssets)} contratos activos · ${fmt(counts.qualityChecks)} controles`
    },
    {
      key: "observations",
      label: "Observations",
      status: observationStatus,
      summary: `${fmt(counts.acceptedObservations)} observaciones · ${fmt(counts.acceptedRecords)} filas`,
      detail: coverage.periodStart && coverage.periodEnd
        ? `${coverage.periodStart} a ${coverage.periodEnd} · ${fmt(coverage.overlappingMonths)} meses cruzables`
        : coverage.snapshotStart && coverage.snapshotEnd
          ? `Capturas ${coverage.snapshotStart} a ${coverage.snapshotEnd} · sin tendencia implícita`
          : counts.acceptedRecords > 0
            ? `${fmt(counts.acceptedRecords)} filas estáticas gobernadas · ${fmt(coverage.metricFamilies)} familias`
            : "Sin evidencia gobernada"
    },
    {
      key: "analysis",
      label: "Engine",
      status: analysisStatus,
      summary: `${fmt(counts.includedMentions)} menciones · ${fmt(counts.analyses)} análisis`,
      detail: counts.analysisArtifacts > 0
        ? `${fmt(counts.reviewedAnalysisArtifacts)}/${fmt(counts.analysisArtifacts)} artefactos revisados · ${Math.round(coverage.structuredEvidenceCoverageRatio * 100)}% findings con evidencia estructurada`
        : coverage.analysisConsumedStructuredData
          ? "T&B consumió observaciones estructuradas"
        : acceptedDataEvidence > 0
          ? "Observaciones listas; falta consumo registrado"
          : "Opera con listening + Knowledge Base"
    },
    {
      key: "signal",
      label: "Signal",
      status: signalStatus,
      summary: `${fmt(counts.publishedOutputs)}/${fmt(counts.outputs)} outputs publicados`,
      detail: `${fmt(counts.dashboardRefs)} referencias gobernadas al Data OS`
    }
  ];
  const overall = resolveReadinessOverall(stages, blockers);

  return {
    corpusId: args.corpusId,
    generatedAt: new Date().toISOString(),
    overall,
    stages,
    counts,
    coverage,
    metricFamilies: args.metricFamilies,
    monthlySeries: args.monthlySeries,
    blockers,
    warnings,
    nextAction: nextActionForStages(stages)
  };
}

function nextActionForStages(stages: DataOsReadinessStage[]) {
  const first = stages.find((stage) => stage.status !== "ready");
  if (!first) return "Data OS listo para análisis y serving gobernado.";
  if (first.key === "brand_os") return "Completa y guarda el objetivo estructurado del estudio.";
  if (first.key === "sources") return "Termina el perfilado y activa los contratos de las fuentes.";
  if (first.key === "observations") return "Materializa o revisa los mapeos antes de comparar series.";
  if (first.key === "analysis") {
    return first.status === "empty"
      ? "Ingiere y aprueba las menciones para cruzar listening con las observaciones estructuradas."
      : "Ejecuta T&B para registrar el consumo de observaciones estructuradas.";
  }
  return "Guarda Signal para crear sus referencias gobernadas y después publícalo.";
}

function unavailableReadiness(corpusId: string, reason: string): DataOsCorpusReadiness {
  return {
    corpusId,
    generatedAt: new Date().toISOString(),
    overall: "unavailable",
    stages: (["brand_os", "sources", "observations", "analysis", "signal"] as DataOsReadinessStageKey[]).map((key) => ({
      key,
      label: key === "brand_os" ? "Brand OS" : key === "observations" ? "Observations" : key === "analysis" ? "Engine" : key[0]!.toUpperCase() + key.slice(1),
      status: "unavailable",
      summary: "Sin verificación",
      detail: reason
    })),
    counts: { ...EMPTY_COUNTS },
    coverage: {
      periodStart: null,
      periodEnd: null,
      snapshotStart: null,
      snapshotEnd: null,
      metricFamilies: 0,
      metricKeys: 0,
      observationMonths: 0,
      listeningMonths: 0,
      overlappingMonths: 0,
      analysisConsumedStructuredData: false,
      latestConsumptionAt: null,
      structuredFindings: 0,
      structuredFindingsWithEvidence: 0,
      structuredEvidenceCoverageRatio: 0
    },
    metricFamilies: [],
    monthlySeries: [],
    blockers: [reason],
    warnings: [],
    nextAction: "Aplica las migraciones Data OS y vuelve a verificar."
  };
}

function asNumber(value: number | string | null | undefined) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function fmt(value: number) {
  return new Intl.NumberFormat("es-MX").format(value);
}

function ratio(numerator: number, denominator: number) {
  if (denominator <= 0) return 0;
  return Math.min(1, Math.max(0, numerator / denominator));
}
