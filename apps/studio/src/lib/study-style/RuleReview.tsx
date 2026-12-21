"use client";
import { useState } from "react";
import { UiButton } from "../../components/ui/UiButton";
import { UiField, UiTextArea, UiTextInput } from "../../components/ui/UiField";
import { UiSelectOne } from "../../components/ui/UiChoice";
import { UiSection, UiStack, UiDisclosure, UiFormGrid } from "../../components/ui/UiSheet";
import { UiChipRow, UiTag } from "../../components/ui/UiTag";
import { UiList } from "../../components/ui/UiList";
import { UiNotice } from "../../components/ui/UiFeedback";
import type { Rule } from "../study-spec/theme";
import type { Screen, StyleAction } from "./settings";

type Translate = (k: string) => string;
type Props = {
  item: Screen["review"][number];
  t: Translate;
  global: boolean;
  pending: boolean;
  send: (input: Parameters<StyleAction>[0]) => void;
};
const limits = ["max_laminas", "min_laminas", "fuentes_minimas"];
const methods = ["prompt", ...limits, "palabras_vetadas", "logo_noisia_ausente", "cierre_con_recomendaciones"];

export function RuleReview({ item, t, global, pending, send }: Props) {
  const { id, brand, study, rule, studyOnly } = item;
  const [text, setText] = useState(rule.text);
  const [example, setExample] = useState(rule.example ?? "");
  const [layer, setLayer] = useState(rule.layer);
  const original = rule.check.kind === "prompt" ? "prompt" : (rule.check.gate ?? rule.id);
  const [method, setMethod] = useState(original);
  const params = rule.check.params;
  const [amount, setAmount] = useState(String(params?.max ?? params?.min ?? ""));
  const [words, setWords] = useState((params?.words as string[] | undefined)?.join(", ") ?? "");
  const choice = { remove: () => t("cancel"), custom: (v: string) => v, empty: t("none") };
  const options = (keys: string[]) => keys.map((value) => ({ value, label: t(value) }));
  const check = (): Rule["check"] => {
    if (limits.includes(method))
      return { kind: "limit", gate: method, params: { [method === "max_laminas" ? "max" : "min"]: Number(amount) } };
    if (method === "palabras_vetadas")
      return {
        kind: "gate",
        gate: method,
        params: {
          words: words
            .split(",")
            .map((w) => w.trim())
            .filter(Boolean),
        },
      };
    if (method === original) return rule.check;
    return method === "prompt" ? { kind: "prompt" } : { kind: "gate", gate: method };
  };
  return (
    <UiDisclosure title={rule.text}>
      <UiStack>
        <UiChipRow>
          <UiTag>{brand}</UiTag>
          {study}
          {item.count > 0 && (
            <UiTag>
              {t("corrections")} · {item.count}
            </UiTag>
          )}
        </UiChipRow>
        <UiField label={t("phrase")} htmlFor={id + "-phrase"}>
          <UiTextArea id={id + "-phrase"} value={text} onChange={setText} maxLength={600} rows={2} />
        </UiField>
        <UiField label={t("example")} htmlFor={id + "-example"}>
          <UiTextArea id={id + "-example"} value={example} onChange={setExample} maxLength={600} rows={2} />
        </UiField>
        <UiFormGrid>
          <UiField label={t("target")} htmlFor={id + "-layer"}>
            <UiSelectOne
              id={id + "-layer"}
              replaceOnly
              value={layer}
              disabled={studyOnly || original === "aprobacion"}
              options={options([...(global ? ["noisia"] : []), "organizacion", "marca", "estudio"])}
              words={choice}
              onChange={(v) => setLayer(v as Rule["layer"])}
            />
          </UiField>
          <UiField label={t("method")} htmlFor={id + "-method"}>
            <UiSelectOne
              id={id + "-method"}
              replaceOnly
              value={method}
              disabled={original === "aprobacion"}
              options={options(original === "aprobacion" ? [original] : methods)}
              words={choice}
              onChange={setMethod}
            />
          </UiField>
          {limits.includes(method) && (
            <UiField label={t("quantity")} htmlFor={id + "-amount"}>
              <UiTextInput
                id={id + "-amount"}
                type="number"
                min={1}
                max={method === "fuentes_minimas" ? 12 : 120}
                value={amount}
                onChange={setAmount}
              />
            </UiField>
          )}
          {method === "palabras_vetadas" && (
            <UiField label={t("banned")} htmlFor={id + "-words"}>
              <UiTextInput id={id + "-words"} value={words} onChange={setWords} />
            </UiField>
          )}
        </UiFormGrid>
        {layer === "noisia" && <UiNotice tone="warning">{t("noisiaHint")}</UiNotice>}
        {layer === "organizacion" && <UiNotice>{t("organizacionHint")}</UiNotice>}
        <UiChipRow>
          <UiButton
            variant="primary"
            disabled={pending || !text.trim() || (!global && layer === "noisia")}
            onClick={() => send({ action: "review", id, approve: { text, example, layer, check: check() } })}
          >
            {t("approveRule")}
          </UiButton>
          <UiButton variant="quiet" disabled={pending} onClick={() => send({ action: "review", id, approve: null })}>
            {t("discardRule")}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </UiDisclosure>
  );
}
export function QuarterlyReview({ data, t }: { data: NonNullable<Screen["quarter"]>; t: Translate }) {
  const label = ({ name, rule }: (typeof data.inactive)[number]) =>
    [t(rule.layer), name, rule.text].filter(Boolean).join(" · ");
  return (
    <UiSection title={t("quarter")}>
      <UiStack>
        <UiSection title={t("inactive")}>
          {data.inactive.length ? (
            <UiList
              label={t("inactive")}
              items={data.inactive.map((entry, i) => ({
                id: String(i),
                title: label(entry),
                tag: <UiTag>{t(entry.rule.check.kind)}</UiTag>,
              }))}
            />
          ) : (
            t("none")
          )}
        </UiSection>
        <UiSection title={t("conflicts")}>
          {data.conflicts.length ? (
            <UiList
              label={t("conflicts")}
              items={data.conflicts.map(({ parent, child }, i) => ({
                id: String(i),
                title: label(parent),
                description: label(child),
              }))}
            />
          ) : (
            t("none")
          )}
        </UiSection>
      </UiStack>
    </UiSection>
  );
}
