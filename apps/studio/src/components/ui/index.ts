/**
 * Noisia's interface components. A screen imports its pieces from here and brings only its layout.
 * Every piece exported here is drawn on the system's page (/ui): a test fails otherwise.
 */
// study pieces (P2a)
export { UiStudyPage } from "./UiStudyPage";
export { UiStudySlide } from "./UiStudySlide";
export { UiStudyBlocks } from "./UiStudyBlocks";
export { UiStudyEvidence } from "./UiStudyEvidence";
export { UiStudyCompare } from "./UiStudyCompare";
export { UiStudyFree } from "./UiStudyFree";
export { UiStudyChart } from "./UiStudyChart";
export { UiMetric, UiMetrics } from "./UiMetric";
export { UiChart } from "./UiChart";
export { UiChartFrame, UiNetworkBars, type ChartState } from "./UiChartFrame";
export { UiButton, UiIconButton, UiLinkButton } from "./UiButton";
export { UiAttach } from "./UiAttach";
export { UiChip, UiSelectMany, UiSelectOne, type UiChoiceWords, type UiOption } from "./UiChoice";
export { UiAnswers, UiMessage, UiNotice, UiStep, type UiStepState } from "./UiFeedback";
export {UiSelectField} from "./primitives/inputs";
export { UiLabeledInput, UiField, UiSwitch, UiTextArea, UiTextInput } from "./UiField";
export { UI_ICON_NAMES, UiIcon, type UiIconName } from "./UiIcon";
export {UiFieldset, UiDisclosure, UiFormGrid, UiFormGridWide, UiProperties, UiProperty, UiSection, UiSheet, UiSplit, UiStack } from "./UiSheet";
export { UiTabs } from "./UiTabs";
// style pieces (P4)
export { UiAddChip, UiChipRow, UiTag, type UiTone } from "./UiTag";
export { UiEmpty, UiSkeleton } from "./UiEmpty";
export { UiList } from "./UiList";
export { UiQuote } from "./UiQuote";
export { UiTable, UiTableText, UiReadingList } from "./UiTable";
export { useUiIndexSelection } from "./useUiIndexSelection";
export { UiReview, UiProgress } from "./UiReview";
export { UiIndex, UiPanel } from "./UiIndex";
export { UiPageHeader, UiSectionTabs, UiStepCard, UiTeamOnly } from "./UiProcess";
export { UiFilterBar, UiGroup } from "./UiFilterBar";

export {UiScrollArea} from "./UiScrollArea";
export {UiCardHeader,UiHelp,UiPage,UiRefresh} from "./primitives/surfaces";

export { UiNavigation, UiTopbar } from "./UiNavigation";
export { UiDashboardGrid } from "./UiMetric";
// story pieces (P2b)
export { UiStoryChart } from "./UiStoryChart";
export { UiStoryScenes } from "./UiStoryScenes";
export { UiStoryPlayer } from "./UiStoryPlayer";
