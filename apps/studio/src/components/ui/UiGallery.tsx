"use client";

import { UiStudyPage, UiStudySlide, UiStudyBlocks, UiStudyEvidence, UiStudyCompare, UiStudyFree } from "./index";
import { blockExample } from "../../lib/study-page/samples";
import { UiStudyChart } from "./UiStudyChart";
import { syntheticResolvedPage } from "../../lib/study-spec/fixtures";
import {UiFileDrop} from "./UiFileDrop";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiMention } from "./UiMention";
import { syntheticResolvedStories } from "../../lib/study-spec/fixtures";
import { UiStoryScenes, UiStoryPlayer, UiStoryChart } from "./index";
import { UiQuestionPicker, UiShareBar, UiSeriesKey } from "./UiQuestion";
import { UiDashboardGrid } from "./UiMetric";
import { UiNavigation, UiTopbar } from "./UiNavigation";
import { MotionGallery } from "./UiMotion";
import { AnalyticsGallery } from "./AnalyticsGallery";
import { ChartGallery } from "./ChartGallery";
import { ControlsGallery } from "./UiControls";
import {MatrixTable,UiPendingTable} from "./UiTable";
import { UiAudienceChecks } from "./UiAudienceFilters";
import {ChoiceFilter, UiFilterWithHelp} from "./UiFilterBar";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import {
  UiReview, UiProgress, UiSectionTabs, UiTeamOnly, UiStepCard, UiPage, UiHelp, UiCardHeader, UiRefresh, UiScrollArea, UiEmpty, UiSkeleton, UiList, UiQuote, UiTable, UiReadingList, useUiIndexSelection, UiIndex, UiPageHeader, UiPanel, UiFilterBar, UiGroup, UI_ICON_NAMES, UiAddChip, UiAnswers, UiButton, UiChip, UiChipRow, UiField, UiFormGrid, UiFormGridWide, UiIcon, UiIconButton, UiLinkButton, UiMessage, UiNotice, UiProperties, UiProperty,
  UiMetric, UiMetrics, UiChartFrame, UiChart, UiNetworkBars,
  UiAttach, UiSelectField, UiLabeledInput, UiFieldset, UiDisclosure, UiSection, UiSelectMany, UiSelectOne, UiSheet, UiSplit, UiStack, UiStep, UiSwitch, UiTabs, UiTag, UiTextArea, UiTextInput
} from "./index";

/**
 * The system's own page: every piece, in every variant and state, with when to use it. It is the documentation and
 * the way to look at a change of style at once: change a value and every use of it is here. At the top, what is
 * still to be chosen, each option drawn beside the other with the recommended one marked.
 */

/** A small sample of the system, drawn under a set of overridden values so two options can be compared by eye. */
function Sample({ t }: { t: ReturnType<typeof useTranslations> }) {
  const [name, setName] = useState("Synthetic Fryers");
  return <UiSheet>
    <UiSection title={t("sample.title")} description={t("sample.description")}>
      <UiField label={t("sample.field")} htmlFor={undefined}><UiTextInput value={name} onChange={setName} /></UiField>
      <UiChipRow><UiAddChip label={t("sample.optional")} onOpen={() => undefined} /><UiTag tone="finding">{t("sample.tag")}</UiTag></UiChipRow>
      <UiChipRow><UiButton variant="primary">{t("sample.primary")}</UiButton><UiButton>{t("sample.secondary")}</UiButton></UiChipRow>
    </UiSection>
  </UiSheet>;
}

/** What is still to be chosen. Each option is the same sample under other values; the first is the recommended one. */
const CHOICES: ReadonlyArray<{ key: string; options: ReadonlyArray<{ key: string; values: Record<string, string> }> }> = [
  { key: "radius", options: [{ key: "site", values: {} }, { key: "shopify", values: { "--ui-radius-control": "8px", "--ui-radius-surface": "12px", "--ui-radius-float": "16px" } }] },
  { key: "button", options: [{ key: "pill", values: {} }, { key: "rounded", values: { "--ui-radius-pill": "var(--ui-radius-control)" } }] },
  { key: "background", options: [{ key: "soft", values: {} }, { key: "white", values: { "--ui-color-work": "var(--ui-color-canvas)" } }] },
];

const DEMO_OPTIONS = ["Retail", "Fashion", "Technology", "Toys & Games"].map(item => ({ value: item, label: item }));

function Piece({ name, use, children }: { name: string; use: string; children: ReactNode }) {
  return <section className="ui-doc__piece" aria-label={name}>
    <header><h2 className="ui-doc__name">{name}</h2><p className="ui-doc__use">{use}</p></header>
    <div className="ui-doc__stage">{children}</div>
  </section>;
}

export function UiGallery() {
  const t = useTranslations("UiSystem");
  const [showStudy, setShowStudy] = useState(false);
  const exampleChart = syntheticResolvedPage.slides[2]!.blocks[0]!.chart!;
  const fileWords = useTranslations("SearchSpaces");
  const nav = useTranslations("App.nav");
  const source = useTranslations("AdminWorkspace.data.acquisition.fields");
  const [retry, setRetry] = useState(false);
  const trend = [12, 20, 16, 26, 18].map((value, i) => ({ value, tick: String(i + 1), date: t("charts.date", { day: i + 1 }) }));
  const [countries,setCountries]=useState<string[]>([]);
  const [filtered, setFiltered] = useState(false);
  const [chosen, choose] = useUiIndexSelection("example", ["one", "two", "group"]);
  const [sample, setSample] = useState(false);
  const [study, setStudy] = useState(t("panel.group"));
  const [draftName, setDraftName] = useState(study);
  const [selectedRow, setSelectedRow] = useState(1);
  const [ascending, setAscending] = useState(true);
  const [openRow, setOpenRow] = useState("second");
  const [one, setOne] = useState("Retail"), [many, setMany] = useState<string[]>(["Fashion"]);
  const choiceWords = useMemo(() => ({ remove: (item: string) => t("choice.remove", { name: item }), custom: (typed: string) => t("choice.custom", { text: typed }), empty: t("choice.empty") }), [t]);
  const [question,setQuestion] = useState("mentions");
  const [example,setExample]=useState("one");
  const [text, setText] = useState(""), [notes, setNotes] = useState(""), [on, setOn] = useState(true), [opened, setOpened] = useState(false);
  const [panel, setPanel] = useState<"conversation" | "sheet">("conversation"), [editing, setEditing] = useState(false), [brand, setBrand] = useState("Synthetic Fryers");
  const piece = (key: string, children: ReactNode) => <Piece name={t(`pieces.${key}.name`)} use={t(`pieces.${key}.use`)}>{children}</Piece>;

  return <div className="ui-scope ui-doc">
    <header className="ui-doc__intro"><h1 className="ui-doc__title">{t("title")}</h1><p>{t("intro")}</p></header>

    <section className="ui-doc__choices" aria-label={t("choices.title")}>
      <header><h2 className="ui-doc__name">{t("choices.title")}</h2><p className="ui-doc__use">{t("choices.intro")}</p></header>
      {CHOICES.map(choice => <div key={choice.key} className="ui-doc__choice">
        <h3 className="ui-doc__question">{t(`choices.${choice.key}.question`)}</h3>
        <div className="ui-doc__options">
          {choice.options.map((option, index) => <div key={option.key} className="ui-scope ui-doc__option" style={option.values as CSSProperties}>
            <p className="ui-doc__option-name">{t(`choices.${choice.key}.${option.key}`)} {index === 0 ? <UiTag tone="finding">{t("choices.recommended")}</UiTag> : null}</p>
            <div className="ui-doc__canvas"><Sample t={t} /></div>
          </div>)}
        </div>
      </div>)}
    </section>

    {/* study pieces (P2a) */}
    <section aria-label={t("pieces.studyPage.name")}><UiStack>
      <h2 className="ui-doc__name">{t("pieces.studyPage.name")}</h2>
      <p className="ui-doc__use">{t("pieces.studyPage.use")}</p>
      <UiLinkButton href="/ui/study-page">{t("pieces.studyPage.name")}</UiLinkButton>
      <UiButton expanded={showStudy} onClick={() => setShowStudy(!showStudy)}>{t("pieces.studyPage.name")}</UiButton>
      {showStudy && <>
      <UiStudyPage mode="read" page={{...syntheticResolvedPage,slides:syntheticResolvedPage.slides.slice(0,1)}}/>
      <UiStudySlide mode="read" slide={syntheticResolvedPage.slides[11]!} theme={syntheticResolvedPage.theme} index={11} total={12}/>
      <UiStudyBlocks mode="read" block={blockExample("recommendations")} theme={syntheticResolvedPage.theme}/>
      <UiStudyEvidence mode="read" block={blockExample("quote_bubble")} theme={syntheticResolvedPage.theme}/>
      <UiStudyCompare mode="read" block={blockExample("brand_cards")} theme={syntheticResolvedPage.theme}/>
      <UiStudyFree block={blockExample("free")}/>
      </>}
    </UiStack></section>
    <section aria-label={t("pieces.studyChart.name")}><UiStack>
      <h2 className="ui-doc__name">{t("pieces.studyChart.name")}</h2>
      <p className="ui-doc__use">{t("pieces.studyChart.use")}</p>
      <div className="tw:h-80"><UiStudyChart chart={exampleChart}/></div>
      <div className="tw:h-96"><UiStudyChart surface="story" chart={{ ...exampleChart, table: {
        ...exampleChart.table, flags: ["base_chica"], rows: exampleChart.table.rows.map((row, i) =>
          i ? row : { ...row, motivo: { k: "cliente", l: exampleChart.title } }) } }}/></div>
      <UiStudyChart chart={{ ...exampleChart, table: { ...exampleChart.table, rows: [] } }}/>
    </UiStack></section>
    {piece("button", <>
      <UiChipRow><UiButton variant="primary">{t("demo.save")}</UiButton><UiButton>{t("demo.cancel")}</UiButton><UiButton variant="quiet">{t("demo.skip")}</UiButton><UiButton variant="danger">{t("demo.remove")}</UiButton></UiChipRow>
      <UiChipRow><UiButton variant="primary" busy>{t("demo.saving")}</UiButton><UiButton disabled>{t("demo.cancel")}</UiButton><UiButton icon="add">{t("demo.add")}</UiButton>
        <UiLinkButton href="/ui" iconAfter="arrow-right">{t("demo.open")}</UiLinkButton></UiChipRow>
      <UiButton variant="primary" block>{t("demo.send")}</UiButton>
    </>)}
    {piece("iconButton", <UiChipRow><UiIconButton icon="edit" label={t("demo.edit")} /><UiIconButton icon="close" label={t("demo.close")} /><UiIconButton icon="attach" label={t("demo.attach")} /></UiChipRow>)}
    {piece("attach", <UiAttach label={t("demo.attach")} remove={t("demo.remove")} hint={t("demo.attachHint")} accept=".csv,text/csv"><UiButton variant="primary">{t("demo.send")}</UiButton></UiAttach>)}
    {piece("field", <div className="ui-doc__grid">
      <UiFileDrop label="CSV" name="sample" accept=".csv,.csv.gz" idle={fileWords("drop")} active={fileWords("releaseFile")} onFile={()=>undefined} />
      <UiField label={t("demo.brand")} htmlFor="ui-doc-brand" required><UiTextInput id="ui-doc-brand" value={text} onChange={setText} placeholder={t("demo.brandPlaceholder")} /></UiField>
      <UiFieldset title={t("sample.title")}>
        <UiLabeledInput label={t("demo.notes")} rows={2} defaultValue=""/>
        <UiLabeledInput label={source("file")} type="file" accept=".csv,text/csv"/>
        <UiLabeledInput label={source("captureStart")} type="datetime-local"/>
        <UiSelectField label={t("demo.organization")} value={example} onChange={setExample} options={[{value:"one",label:t("demo.handle")},{value:"two",label:t("demo.brand")}]}/>
      </UiFieldset>
      <UiField label={t("demo.handle")} htmlFor="ui-doc-handle" hint={t("demo.handleHint")}><UiTextInput id="ui-doc-handle" value="noisia" onChange={() => undefined} prefix="@" /></UiField>
      <UiField label={t("demo.slug")} htmlFor="ui-doc-slug" error={t("demo.slugError")}><UiTextInput id="ui-doc-slug" value="synthetic fryers" onChange={() => undefined} invalid /></UiField>
      <UiField label={t("demo.organization")} htmlFor="ui-doc-organization"><UiTextInput id="ui-doc-organization" value="Synthetic Org" onChange={() => undefined} disabled /></UiField>
    </div>)}
    {piece("choice", <div className="ui-doc__grid">
      <UiField label={t("demo.industry")} htmlFor="ui-doc-choice-one"><UiSelectOne id="ui-doc-choice-one" options={DEMO_OPTIONS} value={one} onChange={setOne} words={choiceWords} placeholder={t("demo.brandPlaceholder")} /></UiField>
      <UiField label={t("demo.markets")} htmlFor="ui-doc-choice-many"><UiSelectMany id="ui-doc-choice-many" allowCustom options={DEMO_OPTIONS} values={many} onChange={setMany} words={choiceWords} /></UiField>
    </div>)}
    {piece("chip", <UiChipRow><UiChip>Retail</UiChip><UiChip onRemove={() => undefined} removeLabel={`${t("demo.remove")} Fashion`}>Fashion</UiChip></UiChipRow>)}
    {piece("textArea", <UiField label={t("demo.notes")} htmlFor="ui-doc-notes"><UiTextArea id="ui-doc-notes" value={notes} onChange={setNotes} placeholder={t("demo.notesPlaceholder")} /></UiField>)}
    {piece("switch", <UiChipRow><UiSwitch label={t("demo.share")} checked={on} onChange={setOn} /><UiSwitch label={t("demo.paused")} checked={false} onChange={() => undefined} disabled /></UiChipRow>)}
    {piece("addChip", opened
      ? <UiField label={t("demo.competitors")} htmlFor="ui-doc-competitors"><UiTextInput id="ui-doc-competitors" value="" onChange={() => undefined} placeholder={t("demo.competitorsPlaceholder")} /></UiField>
      : <UiChipRow><UiAddChip label={t("demo.competitors")} onOpen={() => setOpened(true)} /><UiAddChip label={t("demo.aliases")} onOpen={() => setOpened(true)} /><UiAddChip label={t("demo.notes")} onOpen={() => setOpened(true)} /></UiChipRow>)}
    {piece("tag", <UiChipRow><UiTag>{t("demo.you")}</UiTag><UiTag tone="finding" evidence={t("demo.quote")}>{t("demo.call")}</UiTag><UiTag tone="barrier">{t("demo.barrier")}</UiTag>
      <UiTag tone="positive">{t("demo.positive")}</UiTag><UiTag tone="warning">{t("demo.pending")}</UiTag></UiChipRow>)}
    {piece("sheet", <UiSheet label={t("demo.sheet")}>
      <UiSection title={t("demo.identity")} description={t("demo.identityDescription")} actions={<UiButton variant="quiet" icon="edit">{t("demo.edit")}</UiButton>}>
        <UiProperties>
          {editing
            ? <UiProperty label={t("demo.brand")} editing>
                <UiField label={t("demo.brand")} htmlFor="ui-doc-edit"><UiTextInput id="ui-doc-edit" value={brand} onChange={setBrand} /></UiField>
                <UiChipRow><UiButton variant="primary" onClick={() => setEditing(false)}>{t("demo.save")}</UiButton><UiButton onClick={() => setEditing(false)}>{t("demo.cancel")}</UiButton></UiChipRow>
              </UiProperty>
            : <UiProperty label={t("demo.brand")} action={<UiIconButton icon="edit" label={t("demo.edit")} onClick={() => setEditing(true)} />}>{brand} <UiTag>{t("demo.you")}</UiTag></UiProperty>}
          <UiProperty label={t("demo.markets")}>Mexico, Colombia <UiTag tone="finding" evidence={t("demo.quote")}>{t("demo.call")}</UiTag></UiProperty>
          <UiProperty label={t("demo.industry")} empty>{t("demo.empty")}</UiProperty>
        </UiProperties>
      </UiSection>
      <UiSection title={t("demo.context")}><UiChipRow><UiAddChip label={t("demo.competitors")} onOpen={() => undefined} /><UiAddChip label={t("demo.aliases")} onOpen={() => undefined} /></UiChipRow></UiSection>
    </UiSheet>)}
    {piece("tabs", <UiTabs label={t("demo.panels")} value={panel} onChange={setPanel}
      items={[{ id: "conversation", label: t("demo.conversation"), panelId: "ui-doc-panel" }, { id: "sheet", label: t("demo.sheet"), panelId: "ui-doc-panel", count: 6 }]} />)}
    {piece("message", <div className="ui-doc__stack" id="ui-doc-panel"><UiMessage author="agent">{t("demo.agentSays")}</UiMessage><UiMessage author="person">{t("demo.personSays")}</UiMessage>
      <UiAnswers items={[{ label: t("demo.brand"), value: "Synthetic Fryers" }, { label: t("demo.markets"), value: ["Mexico", "Colombia"] }, { label: t("demo.industry"), value: "Retail" }]} /></div>)}
    {piece("step", <div className="ui-doc__stack">
      <UiStep state="working" title={t("demo.reading")} detail={t("demo.estimate")} notes={[t("demo.note1"), t("demo.note2")]} />
      <UiStep state="done" title={t("demo.created")} detail={t("demo.cost")} />
      <UiStep state="failed" title={t("demo.failed")} action={<UiButton>{t("demo.retry")}</UiButton>} />
      <UiStep state="paused" title={t("demo.pausedStep")} action={<UiButton variant="primary">{t("demo.continue")}</UiButton>} />
    </div>)}
    {piece("notice", <div className="ui-doc__stack"><UiNotice>{t("demo.info")}</UiNotice><UiNotice tone="success">{t("demo.success")}</UiNotice><UiNotice tone="warning">{t("demo.warning")}</UiNotice><UiNotice tone="error">{t("demo.error")}</UiNotice></div>)}
    {piece("layout", <UiStack gap={4}>
      <UiSplit shown="form" aside={<p>{t("demo.identityDescription")}</p>} main={<form onSubmit={(event) => event.preventDefault()}><UiFormGrid>
        <UiField label={t("demo.brand")} htmlFor="ui-doc-grid-1"><UiTextInput id="ui-doc-grid-1" value="" onChange={() => undefined} /></UiField>
        <UiField label={t("demo.organization")} htmlFor="ui-doc-grid-2"><UiTextInput id="ui-doc-grid-2" value="" onChange={() => undefined} /></UiField>
        <UiFormGridWide><UiField label={t("demo.notes")} htmlFor="ui-doc-grid-3"><UiTextInput id="ui-doc-grid-3" value="" onChange={() => undefined} /></UiField></UiFormGridWide>
      </UiFormGrid></form>} />
      <UiSplit shown="main" main={<UiSheet><UiSection title={t("demo.conversation")} description={t("demo.agentSays")} /></UiSheet>}
        aside={<UiSheet><UiSection title={t("demo.sheet")} description={t("demo.identityDescription")} /></UiSheet>} />
    </UiStack>)}
    {piece("contentStates", <UiStack>
      <UiEmpty>{t("pieces.contentStates.empty")}</UiEmpty>
      <UiEmpty action={<UiButton variant="quiet">{t("pieces.contentStates.label")}</UiButton>}>{t("pieces.contentStates.empty")}</UiEmpty>
      <UiSkeleton label={t("pieces.contentStates.loading")} />
    </UiStack>)}
    {piece("list", <UiStack>
      <UiList preview label={t("pieces.list.name")} items={[
        { id:"summary", title:t("pieces.list.label"), description:t("pieces.list.detail"), href:"/ui" },
        { id:"detail", title:t("pieces.list.other"), description:t("demo.identityDescription"), href:"/ui" }
      ]} />
      <UiList loading label={t("pieces.list.loading")} items={[]} />
      <UiList label={t("pieces.list.name")} items={[
      { id: "first", title: t("pieces.list.label"), description: t("pieces.list.detail"), expanded: openRow === "first", onToggle: () => setOpenRow("first") },
      { id: "second", title: t("pieces.list.other"), expanded: openRow === "second", trailing: <UiTag>{t("pieces.list.loading")}</UiTag>, onToggle: () => setOpenRow("second") },
      { id: "third", title: t("pieces.list.empty"), disabled: true, onToggle: () => {} }
    ]} /></UiStack>)}
    {/* style pieces (P4) */}
    {piece("metric", <UiMetrics>
      <UiMetric label={t("charts.mentions")} value="92" base={t("charts.base")}
        change={{ direction: "up", text: t("charts.change"), meaning: "better" }} />
      <UiMetric label={t("charts.share")} value="23" unit="%" base={t("charts.base")} />
      <UiMetric label={t("charts.networks")} base={t("charts.empty")} />
      <UiMetric label={t("charts.mentions")} base={t("charts.loading")} loading />
    </UiMetrics>)}
    {piece("chart", <UiStack>
      {(["ready", "loading", "empty", "sparse", "error"] as const).map(state =>
        <UiChartFrame key={state} state={state === "error" && retry ? "ready" : state}
          title={t("charts.byDay")} legend={t("charts.mentions")} source={t("charts.source")}
          summary={t("charts.summary")} onRetry={() => setRetry(true)}>
          <UiChart label={t("charts.mentions")} plot={{kind:"line",labels:trend.map(p=>p.date),ticks:trend.map(p=>p.tick),tracks:[{name:t("charts.mentions"),data:trend.map(p=>p.value)}]}}/>
        </UiChartFrame>)}
      <UiQuestionPicker label={t("charts.source")} selected={question} onSelect={setQuestion}
        questions={[{key:"mentions",text:t("charts.mentions")},{key:"networks",text:t("charts.networks")}]}/>
      <UiShareBar name={question==="mentions"?"Web":t("charts.blogs")} count={question==="mentions"?62:30} total={92}/>
      <UiSeriesKey names={["Web",t("charts.blogs")]}/>
      <UiChartFrame title={t("charts.networks")} legend={t("charts.mentions")}
        source={t("charts.source")} summary={t("charts.leading")}>
        <UiNetworkBars rows={[{ label: t("charts.blogs"), value: 30 }, { label: "Web", value: 62 }]} total={92} />
      </UiChartFrame>
    </UiStack>)}
    {piece("quote", <UiStack>
      <UiMention platform="Web" date="2026-12-16" text={t("pieces.quote.loading")} href={null} interactions={3}/>
      <UiQuote source={t("pieces.quote.empty")} href="https://example.invalid/" platform={t("pieces.quote.label")}
        actions={<UiChipRow><UiButton variant="quiet">{t("demo.edit")}</UiButton>
          <UiButton variant="danger">{t("demo.remove")}</UiButton></UiChipRow>}>{t("pieces.quote.loading")}</UiQuote>
      <UiQuote source={t("pieces.quote.empty")}>{t("pieces.quote.loading")}</UiQuote>
    </UiStack>)}
    {piece("dataTable", <UiStack>
      <UiReadingList preview={<UiSheet><UiSection title={t("pieces.dataTable.detail")}>
        {t(selectedRow === 2 ? "pieces.dataTable.second" : "pieces.dataTable.first")}
      </UiSection></UiSheet>}>
      <UiTable caption={t("pieces.dataTable.caption")} columns={[{ label: t("pieces.dataTable.label") },
        { label: t("pieces.dataTable.detail"), numeric: true, order: ascending ? "ascending" : "descending", sort: () => setAscending(!ascending) }]}
        rows={(ascending ? [1, 2] : [2, 1]).map(n => ({ key: String(n), selected: n === selectedRow,
          tags: n === selectedRow ? <UiTag>{t("pieces.list.loading")}</UiTag> : null,
          cells: [t(n === 1 ? "pieces.dataTable.first" : "pieces.dataTable.second"), n * 12], onOpen: () => setSelectedRow(n) }))} />
      </UiReadingList>
      {[false, true].map(matrix => <UiPendingTable key={String(matrix)} matrix={matrix}
        label={t("pieces.dataTable.loading")} labels={[t("pieces.dataTable.label"), t("pieces.dataTable.detail")]} />)}
      {[<UiEmpty key="empty">{t("pieces.dataTable.empty")}</UiEmpty>,
        <UiNotice key="error" tone="error">{t("pieces.dataTable.other")} <UiButton variant="quiet">{t("pieces.dataTable.retry")}</UiButton></UiNotice>]
        .map(state => <UiTable key={state.key} caption={t("pieces.dataTable.caption")}
          columns={[{ label: t("pieces.dataTable.label") }]} rows={[]} state={state} />)}
    </UiStack>)}
    {piece("process", <UiStack>
      <UiPageHeader title={t("pieces.process.title")} context={t("pieces.process.context")}
        status={<UiTag tone="positive">{t("pieces.process.done")}</UiTag>}
        action={<UiLinkButton variant="primary" href="#next">{t("pieces.process.action")}</UiLinkButton>}
        secondary={<UiLinkButton href="#brief">{t("pieces.process.title")}</UiLinkButton>}/>
      <UiSectionTabs label={t("pieces.process.name")} current="#brief" items={[
        {href:"#brief",label:t("pieces.process.title")},{href:"#next",label:t("panel.topics")}]}/>
      <UiStepCard title={t("pieces.process.title")} status={<UiTag>{t("pieces.process.done")}</UiTag>}
        metric={t("pieces.process.version")} description={t("pieces.process.context")}
        action={<UiLinkButton href="#next">{t("pieces.process.action")}</UiLinkButton>}/>
      <UiReview summary={<UiProgress filled={2} total={4} label={t("pieces.process.version")}/>}
        related={<UiProgress filled={0} total={4} label={t("pieces.process.context")}/>}>
        <UiProgress filled={4} total={4} label={t("pieces.process.done")}/>
      </UiReview>
      <UiTeamOnly audience="team" label={t("pieces.process.team")}>{()=>t("demo.estimate")}</UiTeamOnly>
    </UiStack>)}
    {piece("index", <UiStack>
      <UiIndex header={<UiPageHeader title={t("panel.topics")} context={t("panel.summary")} />}
        panel={chosen ? <UiPanel key={chosen} title={chosen === "group" ? study : t(`panel.${chosen}`)} onBack={() => choose(null)}>
          {t(chosen === "group" ? "panel.summary" : "panel.copy")}</UiPanel> : null}>
        <UiSheet><UiGroup title={study} onSelect={() => choose("group")} selected={chosen === "group"}>
          <UiList label={t("panel.topics")} items={["one", "two"].map((id, i) => ({
            id, title: t(`panel.${id}`), expanded: chosen === id, trailing: (i + 1) * 12, onToggle: () => choose(id)
          }))} />
        </UiGroup><UiGroup title={t("panel.outside")} collapsed>{t("panel.two")}</UiGroup></UiSheet>
      </UiIndex>
      <UiButton onClick={() => { setDraftName(study); setSample(true); }}>{t("panel.edit")}</UiButton>
      {sample ? <UiPanel title={t("panel.edit")} dirty={draftName !== study} onClose={() => setSample(false)}
        actions={<UiButton variant="primary" disabled={!draftName.trim()} onClick={() => { setStudy(draftName.trim()); setSample(false); }}>{t("demo.save")}</UiButton>}>
        <UiField label={t("panel.group")} htmlFor="ui-study-name"><UiTextInput id="ui-study-name" value={draftName} onChange={setDraftName} /></UiField>
      </UiPanel> : null}
    </UiStack>)}
    {piece("filters", <UiStack>
      <UiFilterBar filters={[{ label: t("pieces.filters.empty"), active: filtered, onChange: setFiltered }]}
        count={t(filtered ? "pieces.filters.other" : "pieces.filters.detail")} onClear={() => setFiltered(false)} />
      <UiFilterBar compact><UiFilterWithHelp>
        <ChoiceFilter label={t("charts.source")} value={countries[0]??""} change={value=>setCountries(value?[value]:[])}
          options={["MX","CO","CL"].map(value=>({value,name:value}))}/>
        <UiHelp content={{title:t("charts.source"),body:t("charts.summary")}}/>
      </UiFilterWithHelp></UiFilterBar>
      <UiAudienceChecks values={["MX","CO","CL"]} network={false} chosen={countries} onChange={setCountries}/>
      <UiFilterBar filters={[]} applying count={t("pieces.filters.loading")} />
      <UiGroup title={t("pieces.filters.label")} counts={t(filtered ? "pieces.filters.other" : "pieces.filters.detail")}
        actions={<UiButton variant="danger">{t("demo.remove")}</UiButton>}>{filtered ? t("pieces.filters.second") : [t("pieces.filters.first"), t("pieces.filters.second")].join(" · ")}</UiGroup>
    </UiStack>)}
    <ControlsGallery/>
    <ChartGallery/>
    <MotionGallery/>
    <UiLinkButton href="/ui/study" iconAfter="arrow-right">{t("studyExample")}</UiLinkButton>
    <UiDashboardGrid label={nav("brand.knowledge")}>
      <UiSheet><UiSection title={nav("brand.knowledge")} /></UiSheet>
      <div data-span="wide"><UiSheet><UiSection title={nav("brand.knowledge-topics")} /></UiSheet></div>
      <div data-span="full"><UiSheet><UiSection title={nav("brand.knowledge-mentions")} /></UiSheet></div>
    </UiDashboardGrid>
    <UiTopbar home="/ui" person={nav("brandLabel")} navigation={{
      audience:"client", global:[], brand:{ name:nav("brandLabel"), slug:"demo",
        items:[{key:"knowledge",href:"/ui"}] }
    }} />
    <div className="ui-nav-demo">
      <UiNavigation preference="gallery" brand={nav("brandLabel")} label={nav("label")} shortcuts={[]} client={false} entries={[
        { id: "overview", href: "/ui", label: nav("brand.overview"), active: true },
        ...["knowledge", "knowledge-topics", "knowledge-mentions"].map(id => ({
          id, href: "/ui", label: nav(`brand.${id}`), parent: { id: "listening", label: nav("groups.listening") },
        })),
        { id: "deliverables", href: "/ui", label: nav("brand.deliverables") },
        { id: "briefs", href: "/ui", label: nav("brand.briefs") },
      ]}/>
    </div>
    <UiPage title={t("sample.title")} filters={<UiFilterBar><ChoiceFilter label={t("charts.source")} value="" change={()=>{}} options={[{value:"",name:t("charts.source")}]}/></UiFilterBar>} actions={<UiHelp content={{title:t("charts.source"),body:t("charts.summary")}}/>}>
      <MatrixTable><caption>{t("charts.mentions")}</caption><tbody><tr><th scope="row">{t("charts.source")}</th><td>30</td></tr></tbody></MatrixTable>
      <UiSheet><UiCardHeader title={t("charts.mentions")} subtitle={t("charts.source")} help={{title:t("charts.mentions"),body:t("charts.summary"),reading:t("charts.source")}}/>
      <UiDisclosure title={t("sample.title")}><UiTag>{t("sample.tag")}</UiTag></UiDisclosure>
      <UiRefresh busy><UiScrollArea axis="x"><UiTag>{t("charts.loading")}</UiTag></UiScrollArea></UiRefresh></UiSheet>
    </UiPage>
    <AnalyticsGallery/>
    <div data-platforms="" className="tw:flex tw:items-center tw:gap-4 tw:flex-wrap">
      {["Instagram", "Facebook", "X", "YouTube", "TikTok", "Reddit", "Web"].map(platform =>
        <SignalSourceIcon key={platform} platform={platform} size={20}/>)}
    </div>
    {/* story pieces (P2b) */}
    <UiSheet>
      <UiSection title={t("pieces.storyScenes.name")} description={t("pieces.storyScenes.use")}>
        <div className="tw:max-w-xs">
          <UiStoryScenes scene={{ type: "hook", from_slide: "s01", text: t("pieces.storyScenes.long") }} active={false} />
        </div>
      </UiSection>
      <UiSection title={t("pieces.storyChart.name")} description={t("pieces.storyChart.use")}>
        <div className="tw:max-w-xs">
          <UiStoryChart active={false} scene={{ type: "chart", variant: "story", spec: exampleChart, from_slide: "s03",
            focus: t("pieces.storyChart.long"), note: exampleChart.table.base }} />
        </div>
      </UiSection>
      <UiSection title={t("pieces.storyPlayer.name")} description={t("pieces.storyPlayer.use")}>
        <UiStoryPlayer resolved={syntheticResolvedStories} role="client" shared preview studyHref="/ui/study" storiesHref="/ui/study-stories" />
        <UiLinkButton href="/ui/study-stories/1" iconAfter="arrow-right">{t("pieces.storyPlayer.open")}</UiLinkButton>
      </UiSection>
    </UiSheet>
    {piece("icon", <UiChipRow>{UI_ICON_NAMES.map(name => <span key={name} className="ui-doc__icon"><UiIcon name={name} size={20} />{name}</span>)}</UiChipRow>)}
  </div>;
}
