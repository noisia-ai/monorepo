"use client";
import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { IngestionState } from "@noisia/db";
import { UiSwitch } from "../ui/UiField";
import { UiSheet, UiSection, UiProperties, UiProperty } from "../ui/UiSheet";
import { UiTag } from "../ui/UiTag";
import { UiNotice } from "../ui/UiFeedback";
import { SignalSourceIcon } from "../ui/SignalSourceIcon";

export function ContinuousIngestion({
  initial,
  save,
}: {
  initial: IngestionState;
  save: (enabled: boolean) => Promise<IngestionState>;
}) {
  const t = useTranslations("ContinuousIngestion"),
    format = useFormatter();
  const [state, setState] = useState(initial);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  function change(enabled: boolean) {
    start(async () => {
      setFailed(false);
      try {
        setState(await save(enabled));
      } catch {
        setFailed(true);
      }
    });
  }
  return (
    <UiSheet label={t("title")}>
      <UiSection title={t("title")} description={t("detail")}>
        <UiProperties>
          <UiProperty
            label={t("toggle")}
            action={
              <UiSwitch
                hideLabel
                label={t("toggle")}
                checked={state.enabled}
                disabled={pending || (!state.enabled && !state.available)}
                onChange={change}
              />
            }
          >
            <UiTag tone={state.status === "daily" ? "positive" : state.status === "off" ? "neutral" : "warning"}>
              {pending ? t("saving") : t(state.status)}
            </UiTag>
          </UiProperty>
          <UiProperty label={t("last")}>
            {state.last ? (
              <>
                {format.dateTime(new Date(state.last.at), { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                {t("run." + state.last.status)}
              </>
            ) : (
              t("never")
            )}
          </UiProperty>
        </UiProperties>
        {state.status === "failing" && <UiNotice tone="warning">{t("alert")}</UiNotice>}
        {state.status === "expired" && <UiNotice tone="warning">{t("renew")}</UiNotice>}
        {!state.available && <UiNotice tone="warning">{t("unavailable")}</UiNotice>}
        {failed && <UiNotice tone="error">{t("error")}</UiNotice>}
      </UiSection>
      <UiSection title={t("week")}>
        {state.networks.length ? (
          <UiProperties>
            {state.networks.map(({ network, count }) => (
              <UiProperty key={network} label={network}>
                <SignalSourceIcon platform={network} /> {format.number(count)}
              </UiProperty>
            ))}
          </UiProperties>
        ) : (
          t("empty")
        )}
      </UiSection>
    </UiSheet>
  );
}
