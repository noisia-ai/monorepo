import Link from "next/link";
import { notFound } from "next/navigation";

import {
  AdminStatus,
  AdminSummaryStrip,
  AdminWorkspaceHeader
} from "@/components/admin/AdminWorkspacePrimitives";
import { ApproveAnalysisButton } from "@/components/analysis/ApproveAnalysisButton";
import { SignalComposer } from "@/components/analysis/SignalComposer";
import { Icon, type IconName } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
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

export default async function TbAnalysisReviewPage({id,analysisId,brandId,back,strategic}: {
  id:string;analysisId:string;brandId:string;back:string;strategic:boolean;
}) {
  const session = await requireStudioUser(back);
  const corpus = await getCorpusForUser(session.appUser, id);
  if (!corpus || corpus.methodologySlug==="signal-pulse" || (!strategic && corpus.brandId!==brandId)) notFound();

  const state = await getTbAnalysisForCorpus(corpus.id, analysisId, { includeAggregates: true });
  if (!state) notFound();
  const workspaceReview = await resolveWorkspaceReviewContext(analysisId,corpus.id);

  if ((strategic && !workspaceReview) || (workspaceReview && workspaceReview.brandId!==brandId)) notFound();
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
          error: "Review no pudo resolver el contrato relacional del snapshot."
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
          message: "El análisis no tiene un snapshot inmutable que pueda gobernar Review y Signal."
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
  const reviewStatus = isApproved
    ? <AdminStatus state="good"><Icon name="check" size={12} /> Aprobado</AdminStatus>
    : analysis.status === "needs_review"
      ? <AdminStatus state="warning"><Icon name="info" size={12} /> Requiere revisión</AdminStatus>
      : analysis.status === "failed"
        ? <AdminStatus state="danger"><Icon name="alert" size={12} /> Falló</AdminStatus>
        : <AdminStatus><Icon name="spinner" size={12} /> {analysis.status}</AdminStatus>;

  return (
    <div className="admin-workspace-page admin-study-surface analysis-review-page">
      <AdminWorkspaceHeader
        actions={(
          <>
            <Link prefetch={false} className="admin-button" href={back}>
              Volver al engine
            </Link>
            {analysis.status === "needs_review" ? (
              <ApproveAnalysisButton
                corpusId={corpus.id}
                analysisId={analysis.id}
                disabled={!canApprove}
                failedGates={failedPostGates}
                workspaceId={workspaceReview?.workspaceId}
              />
            ) : null}
          </>
        )}
        eyebrow="Revisión del análisis"
        status={reviewStatus}
        subtitle="Lee lo que encontró el motor, valida si las acciones hacen sentido y aprueba sólo cuando el entregable ya esté listo para convertirse en reporte."
        title="Síntesis estratégica"
      />

      <AdminSummaryStrip
        items={[
          { label: "Hallazgos", value: reviewMetrics.findings_total, hint: "Síntesis estratégica" },
          { label: "Barreras", value: reviewMetrics.barriers_total, hint: "Barreras que la marca sí puede mover" },
          { label: "Señales positivas", value: reviewMetrics.triggers_total, hint: "Señales positivas para aprovechar" },
          { label: "Accionables", value: reviewMetrics.movable_total, hint: "Plan de acción" }
        ]}
      />

      <section className="analysis-review-card analysis-review-brief">
        <div className="analysis-section-head">
          <SectionTitle icon="info" eyebrow="Brief + Knowledge Base" title="Lo que debe gobernar el reporte" />
          <span>{knowledgeSources.length} fuentes KB</span>
        </div>
        <div className="analysis-brief-grid">
          <div className="analysis-brief-block analysis-brief-block--wide">
            <span>Pregunta de negocio</span>
            <p>{analysis.businessQuestion || corpus.businessQuestion || "No hay pregunta de negocio guardada para este estudio."}</p>
          </div>
          <div className="analysis-brief-block">
            <span>Decisión interna</span>
            <p>{analysis.decisionToInform || corpus.decisionToInform || "No hay decisión interna guardada para este estudio."}</p>
          </div>
          <div className="analysis-brief-block">
            <span>Respuesta preliminar del Signal</span>
            <p>{stringValue(knowledgeImpact.business_question_answer) || "El payload todavía no trae una respuesta explícita cruzando brief, KB y corpus."}</p>
          </div>
        </div>
        <div className="analysis-kb-strip">
          {knowledgeSources.length > 0 ? (
            knowledgeSources.slice(0, 8).map((source) => (
              <article className="analysis-kb-source" key={stringValue(source.source_id) || stringValue(source.title)}>
                <strong>{stringValue(source.original_file_name) || stringValue(source.title) || "Fuente KB"}</strong>
                <p>{stringValue(source.summary) || "Fuente disponible sin resumen client-safe."}</p>
                <span>{stringValue(source.source_kind) || "knowledge_source"}</span>
              </article>
            ))
          ) : (
            <EmptyCard text="El review no encontró fuentes KB procesadas en el payload. Si el cliente subió archivos, esto debe revisarse antes de publicar." />
          )}
        </div>
      </section>

      <details className="analysis-review-card analysis-operator-disclosure">
        <summary className="analysis-section-head">
          <SectionTitle icon="layers" eyebrow="Data OS · fuente de verdad" title="Readiness relacional del Signal" />
          <span className="analysis-operator-disclosure__meta">
            <span>{signalServingReadiness?.contractVersion ?? "sin snapshot"}</span>
            <Icon name="chevron-down" size={15} />
          </span>
        </summary>
        <div className="analysis-operator-disclosure__body">
          <EmptyCard text="Estos conteos salen del snapshot y de las tablas relacionales del análisis. Snapshot, evidencia y dimensiones gobernadas son un gate de Review. Las refs del dashboard pertenecen al output y se vuelven obligatorias al publicar." />
          {signalServingReadiness ? (
            <>
            <div className="analysis-readiness-grid">
              <ReadinessTile label="Menciones del snapshot" value={signalServingReadiness.counts.mentions} detail="Población inmutable en corpus_snapshot_mentions" />
              <ReadinessTile label="Hallazgos" value={signalServingReadiness.counts.findings} detail={`${signalServingReadiness.counts.findingsWithEvidence}/${signalServingReadiness.counts.findings} con evidencia del snapshot`} />
              <ReadinessTile label="Oportunidades" value={signalServingReadiness.counts.opportunities} detail={`${signalServingReadiness.counts.opportunitiesWithEvidence}/${signalServingReadiness.counts.opportunities} con evidencia del snapshot`} />
              <ReadinessTile label="Action Studio" value={signalServingReadiness.counts.actions} detail={`${signalServingReadiness.counts.actionsWithEvidence}/${signalServingReadiness.counts.actions} con evidencia del snapshot`} />
              <ReadinessTile label="Citas" value={signalServingReadiness.counts.citationLinks} detail={`${signalServingReadiness.counts.citations} menciones únicas citadas`} />
              <ReadinessTile label="Tags" value={signalServingReadiness.counts.tags} detail={`${signalServingReadiness.counts.tagTerms} términos taxonómicos`} />
              <ReadinessTile label="Features" value={signalServingReadiness.counts.features} detail={`${signalServingReadiness.counts.featureKeys} feature keys`} />
              <ReadinessTile
                label="Refs requeridas"
                value={`${signalServingReadiness.dataRefs.required.length - signalServingReadiness.dataRefs.missing.length}/${signalServingReadiness.dataRefs.required.length}`}
                detail={signalServingReadiness.dataRefs.complete
                  ? "Contrato de serving completo para el output"
                  : draftOutput?.status === "published"
                    ? "Output publicado con refs incompletas"
                    : "Pendientes permitidas antes de publicar"}
              />
            </div>
            <div className="quality-gate-list">
              {signalServingAssessment.hardBlocks.map((issue) => (
                <div className="quality-gate-row" key={issue.code}>
                  <span className="quality-gate-icon quality-gate-icon--warn">
                    <Icon name="alert" size={15} />
                  </span>
                  <strong>{issue.code}</strong>
                  <span>{issue.message}{issue.detail ? ` ${issue.detail}` : ""}</span>
                </div>
              ))}
              {signalServingAssessment.warnings.map((issue) => (
                <div className="quality-gate-row" key={issue.code}>
                  <span className="quality-gate-icon quality-gate-icon--warn">
                    <Icon name="info" size={15} />
                  </span>
                  <strong>{issue.code}</strong>
                  <span>{issue.message}{issue.detail ? ` ${issue.detail}` : ""}</span>
                </div>
              ))}
              {signalServingReadiness.dataRefs.required.map((refKey) => {
                const present = signalServingReadiness.dataRefs.present.includes(refKey);
                const publishedMissing = !present && draftOutput?.status === "published";
                return (
                  <div className="quality-gate-row" key={refKey}>
                    <span className={`quality-gate-icon${present ? " quality-gate-icon--ok" : publishedMissing ? " quality-gate-icon--warn" : ""}`}>
                      <Icon name={present ? "check" : publishedMissing ? "alert" : "info"} size={15} />
                    </span>
                    <strong>{refKey}</strong>
                    <span>{dataRefReadinessDetail(present, draftOutput?.status)}</span>
                  </div>
                );
              })}
            </div>
            </>
          ) : (
            <EmptyCard text="El análisis todavía no tiene snapshot inmutable. Review queda bloqueado porque Signal no tendría una población reproducible ni evidencia verificable que publicar." />
          )}
        </div>
      </details>

      <details className="analysis-review-card analysis-operator-disclosure">
        <summary className="analysis-section-head">
          <SectionTitle icon="check" eyebrow="Proyección narrativa / JSON" title="Bloques derivados para presentación" />
          <span className="analysis-operator-disclosure__meta">
            <span>{signalPreview.schema_version}</span>
            <Icon name="chevron-down" size={15} />
          </span>
        </summary>
        <div className="analysis-operator-disclosure__body">
          <EmptyCard text="Esta narrativa y su payload JSON son una proyección de compatibilidad y presentación, no la fuente de verdad. El dashboard debe resolver métricas y evidencia desde el contrato relacional mostrado arriba." />
          <div className="analysis-readiness-grid">
            <ReadinessTile label="Findings públicos" value={publicFindings.length} detail="Decision Field + Evidence" />
            <ReadinessTile label="Opportunities" value={opportunities.length} detail="Prioridades accionables" />
            <ReadinessTile label="Action Studio" value={actionCards.length} detail={`${countClientReadyActions(actionCards)} con texto útil`} />
            <ReadinessTile label="Competitive" value={competitiveEntities.length} detail={competitiveEntities.length > 0 ? "Benchmark conectado" : "Sin entidades competitivas"} />
            <ReadinessTile label="Emerging Patterns" value={emergingPatterns.length} detail="Fuera del método T&B" />
            <ReadinessTile label="Boundaries" value={arrayValue(boundaries.limitations).length} detail="Límites client-safe" />
          </div>
        </div>
      </details>

      {arrayValue(activation.top_triggers_movibles).length === 0 ? (
        <section className="analysis-empty-signal">
          <Icon name="info" size={18} />
          <div>
            <h2>Sin señales positivas suficientes</h2>
            <p>
              El modelo no inventó señales positivas: este corpus está dominado por barreras.
              La siguiente iteración debería capturar menciones positivas o casos de satisfacción.
            </p>
          </div>
        </section>
      ) : null}

      <div className="analysis-review-sections">
        <article className="analysis-review-card">
          <div className="analysis-section-head">
            <SectionTitle icon="arrow-up" eyebrow="Opportunities" title="Decisiones que cambian la estrategia" />
            <span>{opportunities.length}</span>
          </div>
          <div className="analysis-preview-list">
            {opportunities.length > 0 ? (
              opportunities.slice(0, 6).map((opportunity, index) => (
                <PreviewItem
                  key={stringValue(opportunity.opportunity_id) || index}
                  code={stringValue(opportunity.opportunity_id) || `OP-${index + 1}`}
                  title={stringValue(opportunity.title) || "Oportunidad estratégica"}
                  body={stringValue(opportunity.decision) || stringValue(opportunity.what_to_do) || stringValue(opportunity.evidence_summary)}
                  meta={stringValue(opportunity.level) || stringValue(opportunity.confidence)}
                />
              ))
            ) : (
              <EmptyCard text="El payload todavía no trae oportunidades estratégicas. Antes de publicar, Step 6 debe producir conclusiones que no sean sólo triggers o barriers." />
            )}
          </div>
        </article>

        <article className="analysis-review-card">
          <div className="analysis-section-head">
            <SectionTitle icon="wave" eyebrow="Emerging Patterns" title="Señales fuera del método" />
            <span>{emergingPatterns.length}</span>
          </div>
          <div className="analysis-preview-list analysis-preview-list--two">
            {emergingPatterns.length > 0 ? (
              emergingPatterns.slice(0, 6).map((pattern, index) => (
                <PreviewItem
                  key={stringValue(pattern.pattern_id) || index}
                  code={stringValue(pattern.pattern_id) || `EP-${index + 1}`}
                  title={stringValue(pattern.title) || "Pattern emergente"}
                  body={stringValue(pattern.why_it_matters)}
                  meta={`${numberValue(pattern.evidence_count)} evidencias`}
                />
              ))
            ) : (
              <EmptyCard text="No hay patrones emergentes listos. Si la pregunta del cliente no se responde sólo con T&B, este bloque debe regenerarse." />
            )}
          </div>
        </article>

        <article className="analysis-review-card">
          <div className="analysis-section-head">
            <SectionTitle icon="arrow-up" eyebrow="Plan de acción" title="Barreras que la marca sí puede mover" />
            <span>{frictionRecs.length} acciones</span>
          </div>
          <div className="recommendation-list">
            {frictionRecs.length > 0 ? (
              frictionRecs.map((rec) => (
                <RecommendationCard key={rec.id} rec={rec} />
              ))
            ) : (
              <EmptyCard text="Todavía no hay recomendaciones de reducción de fricción." />
            )}
          </div>
        </article>

        <article className="analysis-review-card">
          <div className="analysis-section-head">
            <SectionTitle icon="wave" eyebrow="Activación" title="Señales positivas para aprovechar" />
            <span>{triggerRecs.length}</span>
          </div>
          {triggerRecs.length > 0 ? (
            <div className="recommendation-list">
              {triggerRecs.map((rec) => <RecommendationCard key={rec.id} rec={rec} compact />)}
            </div>
          ) : (
            <EmptyCard text={stringValue(activation.nota_sobre_ausencia_de_triggers) || "Sin señales positivas movibles en este corpus."} />
          )}
        </article>

        <article className="analysis-review-card">
          <div className="analysis-section-head">
            <SectionTitle icon="layers" eyebrow="Contexto estructural" title="Barreras para alinear, no prometer" />
            <span>{structuralNotes.length}</span>
          </div>
          <div className="recommendation-list recommendation-list--compact-grid">
            {structuralNotes.map((rec) => (
              <RecommendationCard key={rec.id} rec={rec} compact />
            ))}
          </div>
        </article>
      </div>

      <section className="analysis-review-card">
        <div className="analysis-section-head">
          <SectionTitle icon="check" eyebrow="Control de calidad" title="Chequeos automáticos" />
          <span>{gates.length || "pendiente"}</span>
        </div>
        {gates.length > 0 ? (
          <div className="quality-gate-list">
            {gates.map((gate) => (
              <div className="quality-gate-row" key={gate.id}>
                <span className={`quality-gate-icon ${gate.passed ? "quality-gate-icon--ok" : "quality-gate-icon--warn"}`}>
                  {gate.passed ? <Icon name="check" size={15} /> : <Icon name="alert" size={15} />}
                </span>
                <strong>{friendlyGateName(gate.gateName)}</strong>
                <span>
                  {friendlyGateNotes(gate.notes)}
                  {!gate.passed ? (
                    <em>{gateResolutionHint(gate.gateName)}</em>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyCard text="Los chequeos automáticos todavía no están activos. Por ahora, la revisión del analista es la fuente de verdad." />
        )}
      </section>

      {analysis.status === "approved_by_im" || analysis.status === "approved_by_kam" ? (
        <SignalComposer
          analysisId={analysis.id}
          analysisPlan={corpus.analysisPlan}
          brandName={corpus.brandName ?? corpus.themeName ?? "la marca"}
          corpusId={corpus.id}
          draft={signalDraft}
        />
      ) : null}
    </div>
  );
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

function SectionTitle({ icon, eyebrow, title }: { icon: IconName; eyebrow: string; title: string }) {
  return (
    <div className="analysis-section-title">
      <span className="analysis-section-icon">
        <Icon name={icon} size={17} />
      </span>
      <div>
        <p className="vitals-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
      </div>
    </div>
  );
}

function ReadinessTile({ label, value, detail }: { label: string; value: number | string; detail: string }) {
  return (
    <div className="analysis-readiness-tile">
      <span>{label}</span>
      <strong>{typeof value === "number" ? new Intl.NumberFormat("es-MX").format(value) : value}</strong>
      <p>{detail}</p>
    </div>
  );
}

function PreviewItem({
  code,
  title,
  body,
  meta
}: {
  code: string;
  title: string;
  body: string;
  meta?: string;
}) {
  return (
    <article className="analysis-preview-item">
      <header>
        <span>{code}</span>
        {meta ? <em>{meta}</em> : null}
      </header>
      <h3>{title}</h3>
      <p>{body || "Falta redacción client-safe para este bloque; debe regenerarse antes de publicar."}</p>
    </article>
  );
}

function RecommendationCard({
  rec,
  compact = false
}: {
  rec: {
    findingHumanId: string | null;
    findingName: string | null;
    kind: string;
    intervencionSugerida: string | null;
    recomendacion: string | null;
    razonEstructural: string | null;
    indicadorExito: string | null;
    responsableSugerido: string | null;
    tipoIntervencion: string | null;
    inversionEstimada: string | null;
    confidence: string | null;
    layer: string | null;
  };
  compact?: boolean;
}) {
  const mainText = rec.intervencionSugerida ?? rec.recomendacion ?? rec.razonEstructural ?? recommendationFallback(rec);

  return (
    <article className={`recommendation-card${compact ? " recommendation-card--compact" : ""}`}>
      <header>
        <div className="recommendation-title">
          <div>
            <span>{rec.findingHumanId ?? rec.kind}</span>
            <h3>{rec.findingName ?? "Hallazgo sin nombre"}</h3>
          </div>
        </div>
        <StatusPill tone={rec.confidence === "alta" ? "success" : rec.confidence === "baja_direccional" ? "warn" : "info"}>
          {rec.confidence ?? "media"}
        </StatusPill>
      </header>
      <p>{mainText}</p>
      {!compact ? (
        <dl>
          {rec.tipoIntervencion ? (
            <>
              <dt>Tipo</dt>
              <dd>{rec.tipoIntervencion}</dd>
            </>
          ) : null}
          {rec.inversionEstimada ? (
            <>
              <dt>Esfuerzo</dt>
              <dd>{rec.inversionEstimada}</dd>
            </>
          ) : null}
          {rec.indicadorExito ? (
            <>
              <dt>Señal de éxito</dt>
              <dd>{rec.indicadorExito}</dd>
            </>
          ) : null}
          {rec.responsableSugerido ? (
            <>
              <dt>Responsable</dt>
              <dd>{rec.responsableSugerido}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </article>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <div className="analysis-empty-card">
      <Icon name="info" size={16} />
      <p>{text}</p>
    </div>
  );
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

function numberValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatDateLabel(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-MX", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function formatImpact(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : "0.0";
}

function countClientReadyActions(actions: JsonRecord[]) {
  return actions.filter((action) => stringValue(action.action_text).trim().length > 20).length;
}

function dataRefReadinessDetail(present: boolean, outputStatus: string | null | undefined) {
  if (present) return "Disponible en dashboard_data_refs para este output.";
  if (outputStatus === "published") return "Falta en un output publicado; debe corregirse antes de servir el dashboard.";
  if (outputStatus) return "Pendiente en el draft; se valida al publicar y no bloquea la aprobación del análisis.";
  return "Se crea con el draft/output y no bloquea la aprobación del análisis.";
}

const RAW_SIGNAL_REVIEW_TERMS = new Set([
  "accidente", "accidentes", "aclarar", "actuan", "alcanzo", "antojo", "aseguradora",
  "aseguradoras", "auto", "autos", "choque", "choques", "danos", "danos", "directo",
  "excelente", "gobernador", "groseras", "manicomio", "padrino", "particulares",
  "potosi", "qualitas", "responsable", "saber", "sabritas", "seguro", "seguros",
  "situacion", "vehiculo", "vehiculos", "vieja"
]);

function isPublishCandidate(dimensions: JsonRecord) {
  return stringValue(dimensions.review_status) === "publish_candidate";
}

function isPublishableSignal(title: string, description: string | null, dimensions: JsonRecord, currentVolume: number) {
  return isPublishCandidate(dimensions)
    && currentVolume > 0
    && !looksNonActionableSignal(title, description, dimensions)
    && !looksRawKeywordSignal(title);
}

function looksNonActionableSignal(title: string, description: string | null, dimensions: JsonRecord) {
  const source = `${title} ${description ?? ""} ${stringValue(dimensions.marketing_read)} ${stringValue(dimensions.action_hint)}`.toLowerCase();
  const normalizedTitle = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (
    /^cluster pendiente de sintesis:/.test(normalizedTitle)
    || /^(barrera|trigger):/.test(normalizedTitle)
    || /^(friccion|oportunidad|territorio|riesgo creativo|claim a testear|senal emergente|gap de pauta|contencion|monitoreo): (hasta|siempre|manejar|pinche|velocidad|mejor|nada|seguro|aseguradora|aseguradoras|choque|accidente|vehiculo|qualitas|sabritas|gobernador|padrino|antojo|groseras|vieja)$/.test(normalizedTitle)
  ) {
    return true;
  }
  return [
    "pendiente de síntesis",
    "pendiente de sintesis",
    "señal débil",
    "sin relevancia",
    "sin valor",
    "sin conexión",
    "sin conexion",
    "sin ancla",
    "no accionable",
    "ruido",
    "conversación política",
    "conversacion politica",
    "menciones religiosas",
    "fútbol",
    "futbol",
    "links sin contexto"
  ].some((pattern) => source.includes(pattern));
}

function looksRawKeywordSignal(title: string) {
  const titleTerm = normalizeReviewSignalPhrase(title.replace(/^(fricción|friccion|oportunidad|territorio|prioridad|riesgo creativo|claim a testear|señal emergente|senal emergente|gap de pauta|contención|contencion|monitoreo|cluster pendiente de síntesis|cluster pendiente de sintesis):\s*/i, ""));
  return isRawReviewPhrase(titleTerm);
}

function normalizeReviewSignalPhrase(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isRawReviewPhrase(value: string) {
  if (!value) return false;
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length === 1) return true;
  const rawCount = words.filter((word) => RAW_SIGNAL_REVIEW_TERMS.has(word)).length;
  return words.length <= 3 && rawCount >= Math.max(1, words.length - 1);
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
