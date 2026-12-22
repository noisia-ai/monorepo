"use client";

import { formatStudioDate, formatStudioRange } from "../../lib/studio-date";
import { useOfferCommands } from "../ui/UiCommandEntries";
import {UiDisclosure,UiTeamOnly,UiHelp} from "@/components/ui";
import {lazy,Suspense} from "react";
import type {SignalWorkspaceTopicsOverviewV1} from "@noisia/query-engine";
import {studyCard} from "@/lib/data-os/signal-study-api";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { UiLinkButton, UiPageHeader, UiChipRow, UiTag, UiEmpty, UiGroup, useUiIndexSelection, UiIndex, UiPanel, UiList, UiNotice, UiQuote, UiSection, UiSheet, UiSkeleton, UiStack } from "@/components/ui";
import { Books } from "@phosphor-icons/react";
import { signalDisplayTextV1, signalPlatformNameV1, signalPublishedDayV1 } from "./signal-display-text";

type Wording = { name: string; definition: string };
type Motive = { motive_key: string; wording: { original?: Wording; en: Wording; es: Wording }; layer: string; permission: string; mentions: number;
  mentions_with_trigger_signal: number; mentions_with_barrier_signal: number;
  verbatims: Array<{ quote: string; url: string; platform: string | null; published_at: string | null }> };
type ReaderMotive = Omit<Motive, "mentions" | "mentions_with_trigger_signal" | "mentions_with_barrier_signal"> & { lean: "trigger" | "barrier" | null };
type Study = { step?:string; edition?:"published"|"ready";period?: {start_at:string;end_at:string}; id: string; name: string; status: string; completed_at: string | null; output?: { motives: (Motive | ReaderMotive)[] } | null };

export function groupStudyVersions(studies: readonly Study[], locale: string) {
  const latest = new Map<string, Study>();
  const previous: Study[] = [];
  for (const study of studies) {
    const card = studyCard(study);
    const period = study.period ?? card.period;
    const key = JSON.stringify([card.name.toLocaleLowerCase(locale),
      period && Date.parse(period.start_at), period && Date.parse(period.end_at)]);
    const current = latest.get(key);
    if (!current) latest.set(key, study);
    else if (study.edition === "published" && current.edition !== "published") {
      previous.push(current);
      latest.set(key, study);
    } else previous.push(study);
  }
  return { current: [...latest.values()], previous };
}

/** The studies a reader of the deliverables can open: the finished ones, in the order they came (newest first). */
export function signalFinishedStudiesV1<T extends { status: string }>(studies: readonly T[]): T[] {
  return studies.filter(study => study.status === "completed");
}
/** Which way a motive leans, from the two signals the study counted for it. A tie, or no signal, leans neither way. */
export function signalStudyMotiveLeanV1(motive: { mentions_with_trigger_signal: number; mentions_with_barrier_signal: number }): "trigger" | "barrier" | null {
  return motive.mentions_with_trigger_signal > motive.mentions_with_barrier_signal ? "trigger"
    : motive.mentions_with_barrier_signal > motive.mentions_with_trigger_signal ? "barrier" : null;
}

/**
 * Deliverables: the finished studies of the brand, one detail next to the list. It shows what a study found — its motives, in
 * the order of their weight, with their definition and the quotes that hold them — and none of the counts of the cut it
 * was read from: those are the team's.
 */
export function SignalFinishedStudies({ workspaceId, base, startLabel, team=false, readerId, timezone="UTC" }: {
  workspaceId:string;base?:string;
  /** The name of the button on this page that starts a study. With it, the empty list points to that one way in. */
  startLabel?:string;team?:boolean;readerId?:string;timezone?:string
}) {
  const words=useTranslations("StudyPages");
  const [drafts,setDrafts]=useState<Study[]>([]);
  const t = useTranslations("SignalV2.finishedStudies"), labels = useTranslations("Studies");
  const locale = useLocale(), language = locale.toLowerCase().startsWith("es") ? "es" : "en";
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/studies`;
  const [studies, setStudies] = useState<Study[] | null>(null);
  useOfferCommands((studies??[]).map(study=>({section:"deliverables",label:study.name,suffix:"?"+new URLSearchParams({study:study.id})})));
  const [failed, setFailed] = useState(false);
  const [preview, setOpen] = useUiIndexSelection("study", studies?.map(study => study.id) ?? []);
  const open=readerId??preview;
  const [detail, setDetail] = useState<{ id: string; study: Study | null; failed: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    if(readerId)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const refresh=()=>void fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      // Without the listening feature there are no studies to list, and that is not a failure.
      if (controller.signal.aborted) return;
      if (!response.ok) { setFailed(response.status !== 404); setStudies([]); return; }
      const result = await response.json() as { studies: Study[] };
      if (!controller.signal.aborted) {
        setStudies(signalFinishedStudiesV1(result.studies));
        if(team){
          setDrafts(result.studies.filter(row=>row.status!=="completed"));
          if(result.studies.some(row=>row.status==="queued" || (row.status==="running" && row.step!=="plan_ready")))
            timer=setTimeout(refresh,10000);
        }
      }
    }).catch(() => { if (!controller.signal.aborted) { setFailed(true); setStudies([]); } });
    refresh();
    return () => {clearTimeout(timer);controller.abort();};
  }, [endpoint,readerId,team]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`${endpoint}/${encodeURIComponent(open)}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const study = response.ok ? (await response.json() as { studies: Study[] }).studies.find(s=>s.id===open && s.status==="completed") ?? null : null;
      if (!controller.signal.aborted) setDetail({ id: open, study, failed: !study?.output });
    }).catch(() => { if (!controller.signal.aborted) setDetail({ id: open, study: null, failed: true }); });
    return () => controller.abort();
  }, [endpoint, open]);

  const shown = detail && detail.id === open ? detail : null;
  const content = !shown ? <UiSkeleton label={t("loadingStudy")} />
    : shown.failed || !shown.study?.output ? <UiNotice tone="error">{t("unavailable")}</UiNotice>
    : <UiStack>
      <span className="ui-secondary">{t("directional")}</span>
      {[...shown.study.output.motives]
        .sort((a, b) => "mentions" in a && "mentions" in b ? b.mentions - a.mentions : 0)
        .map(motive => {
          const lean = "lean" in motive ? motive.lean : signalStudyMotiveLeanV1(motive);
          return <UiGroup key={motive.motive_key} title={motive.wording[language].name} counts={lean ? t(`lean.${lean}`) : undefined} collapsed>
            <UiStack gap={3}>
              <UiChipRow>
                <UiTag>{labels(`layer.${motive.layer}`)}</UiTag>
                <UiTag>{labels(`permission.${motive.permission}`)}</UiTag>
                <UiHelp content={{title:labels(`permission.${motive.permission}`),body:labels("permissionHelp")}}/>
              </UiChipRow>
              <span>{motive.wording[language].definition}</span>
              {motive.verbatims.map(item => <UiQuote key={item.url + item.quote} href={item.url} source={labels("source")}
                platform={item.platform ? signalPlatformNameV1(item.platform) : null}
                date={item.published_at ? signalPublishedDayV1(item.published_at, locale) : null}>
                {signalDisplayTextV1(item.quote)}
              </UiQuote>)}
            </UiStack>
          </UiGroup>;
        })}
    </UiStack>;

  if(readerId)return <UiStack reading>
    {shown?.study?<UiPageHeader level={1} title={studyCard(shown.study).name}/>:null}<UiSheet><UiSection>{content}</UiSection></UiSheet>
    {shown?.study?.output && team ? <CurrentClassification workspaceId={workspaceId}/> : null}
  </UiStack>;
  const date = (value: string | number) => formatStudioDate(value, {locale, timeZone: timezone});
  const describe=(study:Study)=>{
    const period=study.period??studyCard(study).period;
    const when=period&&Date.parse(period.start_at)<Date.parse(period.end_at)?
      formatStudioRange(period.start_at, Date.parse(period.end_at)-1, {locale, timeZone: timezone}):words("allDates");
    return [words("method"),when,study.completed_at?date(study.completed_at):null].filter(Boolean).join(" · ");
  };
  const { current, previous } = groupStudyVersions(studies ?? [], locale);
  const selected = studies?.find(study => study.id === open);
  const renderRows = (rows: Study[]) => <UiList preview label={t("title")} items={rows.map(study => ({
            id: study.id, title: studyCard(study).name,
            ...(base?{href:base+"/"+encodeURIComponent(study.id),trailing:team && study.edition?
              <UiTag tone={study.edition==="published"?"positive":undefined}>{words(study.edition)}</UiTag>:undefined}:{}),
            description: describe(study),
            expanded: open === study.id, onToggle: () => setOpen(study.id)
          }))} />;
  return <UiIndex header={null}
    panel={selected ? <UiPanel parentTitle={t("title")} key={selected.id} title={studyCard(selected).name} onBack={() => setOpen(null)}>{content}</UiPanel> : null}>
    <UiSheet label={t("title")}>
      {team && base && drafts.some(row=>row.status==="running" && row.step==="plan_ready") &&
        <UiNotice>{words("reviewPlan")} <UiLinkButton href={base+"/runs"}>{words("review")}</UiLinkButton></UiNotice>}
      <UiSection>
        {!failed && studies?.length === 0 && <Books aria-hidden size={22}/>}
        {studies === null ? <UiList loading items={[]} label={t("loading")} />
          : failed ? <UiNotice tone="error">{t("unavailable")}</UiNotice>
          : !studies.length ? <UiEmpty>{team && startLabel ? t("emptyTeam", { action: startLabel }) : t("empty")}</UiEmpty>
          : <><span className="ui-secondary">{t("help")}</span>{renderRows(current)}
            {previous.length > 0 && <UiDisclosure title={words("previousVersions", { count: previous.length })}>
              {renderRows(previous)}
            </UiDisclosure>}</>}
      </UiSection>
      {team&&base?<UiSection title={words("drafts")} actions={<UiLinkButton href={base+"/runs"}>{words("runs")}</UiLinkButton>}>
        {drafts.length===0?words("noDrafts"):
        <UiList label={words("drafts")} items={drafts.map(study=>({id:study.id,title:studyCard(study).name,
          description:describe(study),href:base+"/runs",trailing:<UiTag>{words(study.status==="running" && study.step==="plan_ready"?"reviewPlan":"draft")}</UiTag>}))}/>}
      </UiSection>:null}
    </UiSheet>
  </UiIndex>;
}

const Indicators=lazy(async()=>({default:(await import("./SignalV2WorkspaceTopics")).SignalWorkspaceConsumerIndicators}));

/** This describes the current brand, independently of the published study's period. */
function CurrentClassification({workspaceId}:{workspaceId:string}) {
  const words=useTranslations("StudyPages"),t=useTranslations("SignalV2.workspaceTopics");
  const [open,show]=useState(false);
  const [data,set]=useState<SignalWorkspaceTopicsOverviewV1|null>();
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    set(undefined);
    const path=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics-narratives/page?view=all_conversations&conversation_segment=conversation&initial_inspection=deferred`;
    void fetch(path,{cache:"no-store",signal:controller.signal}).then(async response=>{
      const overview=response.ok?(await response.json()).overview:null;
      if(!controller.signal.aborted)set(overview?.workspace_id===workspaceId&&overview.consumer_indicators?overview:null);
    }).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[open,workspaceId]);
  const loading=<UiSkeleton label={words("classification")}/>;
  return <UiTeamOnly audience="team" label={words("team")}>{()=>
    <UiDisclosure title={words("classification")} onToggle={e=>{show(e.currentTarget.open);set(undefined);}}>
      {open?<Suspense fallback={loading}>{data===undefined?loading:data?
        <Indicators data={data} loading={false} workspaceTimezone={data.filters.timezone??"UTC"}/>:
        <UiNotice>{t("consumers.pending")}</UiNotice>}</Suspense>:null}
    </UiDisclosure>}</UiTeamOnly>;
}
