"use client";
import { UiSkeleton } from "../ui/UiEmpty";
import { UiChipRow } from "../ui/UiTag";
import { UiSheet, UiSection, UiStack, UiFieldset, UiDisclosure } from "../ui/UiSheet";
import { UiSelectMany } from "../ui/UiChoice";
import { UiField, UiLabeledInput } from "../ui/UiField";
import { UiSelectField, Toggle } from "../ui/primitives/inputs";
import { UiCardHeader } from "../ui/primitives/surfaces";
import { UiButton } from "../ui/UiButton";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { labelingStudySettingsInputV1, setLabelingTopicDisplayNameV1, type LabelingStudySettingsV1 } from "@/lib/data-os/signal-labeling-settings";
import { LabelingLexiconSuggestions } from "./LabelingLexiconSuggestions";
import { useMfpMutation, useMfpResource } from "./useMfpResource";
import { StudyStance } from "./StudyStance";

export function LabelingStudySettings({
  inactive=false,
  workspaceId,
  onAccessDenied,
  onSaved,
  onReadyChange,
}: {
  inactive?:boolean;
  workspaceId: string;
  onAccessDenied?: () => void;
  onSaved?: () => void;
  onReadyChange?: (ready: boolean) => void;
}) {
  const t = useTranslations("LabelingStudySettings");
  const termsId = useId();
  const words = useTranslations("UiSystem.choice");
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/labeling/settings`;
  const resource = useMfpResource<LabelingStudySettingsV1>(endpoint, "mass-labeling-study-policy-v1", onAccessDenied);
  const mutation = useMfpMutation(endpoint, onAccessDenied);
  const [draft, setDraft] = useState({ category: "", terms: "", threshold: "0.85", interests: [] as LabelingStudySettingsV1["interests"],
    names: {} as NonNullable<LabelingStudySettingsV1["display_names"]> });
  const [topicKey, setTopicKey] = useState("");
  const [saved, setSaved] = useState(false);
  const state = resource.data?.workspace_id === workspaceId ? resource.data : null;
  useEffect(() => {
    if (!state) return;
    setDraft({ category: state.category, terms: state.lexicon_terms.join("\n"),
      threshold: String(state.interest_threshold), interests: state.interests, names: state.display_names ?? {} });
  }, [state]);
  const parsed = state ? labelingStudySettingsInputV1(state, draft) : null;
  const stored = state ? labelingStudySettingsInputV1(state, { category: state.category, terms: state.lexicon_terms.join("\n"),
    threshold: String(state.interest_threshold), interests: state.interests, names: state.display_names ?? {} }) : null;
  const ready = Boolean(parsed?.success && stored?.success && !resource.error && !resource.loading && !mutation.pending
    && JSON.stringify(parsed.data) === JSON.stringify(stored.data));
  useEffect(() => { onReadyChange?.(ready); }, [onReadyChange, ready]);
  const topic = state?.topics?.find(item => item.topic_key === topicKey);
  const disabled = !state?.can_edit || resource.loading || mutation.busy || mutation.pending || Boolean(resource.error);
  const edit = (values: Partial<typeof draft>) => { setSaved(false); setDraft(current => ({ ...current, ...values })); };
  const save = async () => {
    const result = await mutation.send(mutation.pending ? undefined : parsed?.success ? parsed.data : undefined, "PUT");
    if (!result) return;
    setSaved(true); await resource.read(); onSaved?.();
  };
  if(inactive)return null;
  return (
    <div aria-busy={resource.loading || mutation.busy}>
      <UiSheet label={t("title")}>
        <UiSection
          title={t("title")}
          description={t("body")}
          actions={
            <UiButton
              type="button"
              disabled={resource.loading || mutation.busy}
              onClick={() => void resource.read()}
            >
              {t("refresh")}
            </UiButton>
          }
        >
          <UiStack>
            {!state && !resource.error ? (
              <UiStack>
                <UiSkeleton label={t("category")} lines={2} />
                <UiSkeleton label={t("lexicon")} lines={9} />
                <UiSkeleton label={t("threshold")} lines={4} />
                <UiSkeleton label={t("interests")} lines={13} />
              </UiStack>
            ) : null}
            {state ? (
              <>
                <UiLabeledInput
                  label={t("category")}
                  value={draft.category}
                  disabled={disabled}
                  maxLength={160}
                  onChange={(next) => edit({ category: next })}
                />
                <StudyStance workspaceId={workspaceId} disabled={!state.can_edit} onAccessDenied={onAccessDenied} />
                <UiField label={t("lexicon")} htmlFor={termsId} hint={t("lexiconHelp")}>
                  <UiSelectMany id={termsId} allowCustom options={[]} disabled={disabled}
                    values={draft.terms.split(/\r?\n/u).filter(Boolean)}
                    onChange={terms => edit({terms: terms.join("\n")})}
                    words={{remove:name=>words("remove",{name}),custom:text=>words("custom",{text}),empty:words("empty")}}/>
                </UiField>
                <LabelingLexiconSuggestions workspaceId={workspaceId} revision={state.revision} disabled={disabled || draft.category.trim() !== state.category}
          terms={draft.terms.split(/\r?\n/u).map(term => term.trim()).filter(Boolean)} onAccessDenied={onAccessDenied}
          onAccept={term => edit({ terms: [draft.terms.trim(), term].filter(Boolean).join("\n") })} />
                <UiSelectField label={t("threshold")} value={draft.threshold} disabled={disabled}
                  options={[
                    {value:"0.95",label:t("strict")},
                    {value:"0.85",label:t("normal")},
                    {value:"0.75",label:t("broad")},
                    ...(["0.95","0.85","0.75"].includes(draft.threshold) ? [] :
                      [{value:draft.threshold,label:t("customThreshold",{value:draft.threshold})}])
                  ]} onChange={threshold => edit({threshold})}/>
                <UiDisclosure title={t("thresholdHelp")}>
                  <UiLabeledInput label={t("thresholdHelp")} hint={t("thresholdLevels")} type="number" min={0} max={1} step={0.01}
                    value={draft.threshold} disabled={disabled} onChange={threshold=>edit({threshold})}/>
                </UiDisclosure>
                <UiCardHeader title={t("interests")} />
                {draft.interests.length === 0 ? <p>{t("noInterests")}</p> : null}
                {draft.interests.map((interest, index) => (
                  <UiFieldset
                    key={interest.key}
                    disabled={disabled}
                    title={t("interestNumber", { number: index + 1 })}
                  >
                    <Toggle
                      disabled={disabled}
                      label={t("active")}
                      checked={interest.active}
                      onChange={(next) =>
                        edit({
                          interests: draft.interests.map((item) =>
                            item.key === interest.key ? { ...item, active: next } : item,
                          ),
                        })
                      }
                    />
                    <UiLabeledInput
                      label={t("interestName")}
                      maxLength={160}
                      value={interest.name}
                      onChange={(next) =>
                        edit({
                          interests: draft.interests.map((item) =>
                            item.key === interest.key ? { ...item, name: next } : item,
                          ),
                        })
                      }
                    />
                    <UiLabeledInput
                      label={t("interestDefinition")}
                      rows={3}
                      maxLength={1200}
                      value={interest.definition}
                      onChange={(next) =>
                        edit({
                          interests: draft.interests.map((item) =>
                            item.key === interest.key ? { ...item, definition: next } : item,
                          ),
                        })
                      }
                    />
                    {!state.interests.some(item => item.key === interest.key) ? (
                      <UiButton
                        type="button"
                        onClick={() => edit({ interests: draft.interests.filter(item => item.key !== interest.key) })}
                      >
                        {t("cancelInterest")}
                      </UiButton>
                    ) : null}
                  </UiFieldset>
                ))}
                <UiButton
                  type="button"
                  disabled={disabled || draft.interests.length >= 32}
                  onClick={() => edit({ interests: [...draft.interests, { key: `interest_${crypto.randomUUID().replaceAll("-", "")}`,
            name: "", definition: "", active: true }] })}
                >
                  {t("addInterest")}
                </UiButton>
                <p>{t("interestHelp")}</p>
                {state.topics?.length ? (
                  <UiDisclosure title={t("topicNames")}>
                    <UiSelectField
                      label={t("selectTopic")}
                      value={topicKey}
                      disabled={disabled}
                      onChange={setTopicKey}
                      options={[
                        { value: "", label: t("chooseTopic") },
                        ...state.topics.map((item) => ({
                          value: item.topic_key,
                          label: draft.names[item.topic_key]?.en ?? item.en,
                        })),
                      ]}
                    />
                    {topic ? (
                      <>
                        <p>{t("originalName")} <strong>{topic.name}</strong></p>
                        {(["en", "es"] as const).map((language) => (
                          <UiLabeledInput
                            key={language}
                            label={t(language === "en" ? "englishName" : "spanishName")}
                            maxLength={160}
                            disabled={disabled}
                            value={draft.names[topicKey]?.[language] ?? topic[language]}
                            onChange={(next) =>
                              edit({
                                names: setLabelingTopicDisplayNameV1(draft.names, topic, language, next),
                              })
                            }
                          />
                        ))}
                      </>
                    ) : null}
                  </UiDisclosure>
                ) : null}
                <UiChipRow>
                  <UiButton
                    variant="primary"
                    type="button"
                    disabled={
                      mutation.busy || resource.loading || !state.can_edit || Boolean(resource.error) ||
                      (!mutation.pending && !parsed?.success)
                    }
                    onClick={() => void save()}
                  >
                    {t(mutation.busy ? "saving" : mutation.pending ? "retry" : "save")}
                  </UiButton>
                </UiChipRow>
                {!state.can_edit ? <p>{t("readOnly")}</p> : null}
              </>
            ) : null}
            {saved ? <p role="status">{t("saved")}</p> : null}
            {mutation.pending ? <p role="status">{t("pending")}</p> : null}
            {resource.error || mutation.error ? (
              <p role="alert">
                {t(
        resource.error === "forbidden" ? "forbidden" : mutation.error?.includes("conflict") ? "conflict" : "error")}
              </p>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>
    </div>
  );
}
