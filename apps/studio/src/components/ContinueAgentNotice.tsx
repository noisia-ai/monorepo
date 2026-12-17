"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./ui/UiButton";
import { UiNotice } from "./ui/UiFeedback";

export function ContinueAgentNotice({
  retry,
  feature,
  cents,
  resume,
}: {
  retry?: boolean;
  resume: () => Promise<boolean>;
  cents: number;
  feature: "connectors" | "questions";
}) {
  const [done, setDone] = useState(false);
  const working = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function send() {
    if (working.current) return;
    working.current = true;
    setPending(true);
    try {
      if (await resume()) {
        setDone(true);
        // A route refresh can race the user's next navigation in WebKit.
        // The account's connector panel owns its own read-only refresh.
        if (feature === "connectors") window.dispatchEvent(new Event("noisia:sources-prepared"));
      } else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
      working.current = false;
    }
  }
  const t = useTranslations("BrandQuestions");
  if (done) return null;
  return (
    <UiNotice tone="warning">
      {t(feature === "questions" ? "clientPause" : retry ? "sourceEmpty" : "sourcePause")}{" "}
      {t("stepEstimate", { amount: (cents / 100).toFixed(2) })} {failed ? t("resumeError") : null}{" "}
      <UiButton onClick={() => void send()} busy={pending}>
        {t(retry ? "sourceRetry" : "continue")}
      </UiButton>
    </UiNotice>
  );
}
