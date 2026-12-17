"use client";

import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./ui/UiButton";
import { UiNotice } from "./ui/UiFeedback";

export function ContinueAgentNotice({
  feature,
  resume,
}: {
  resume: () => Promise<boolean>;
  feature: "connectors" | "questions";
}) {
  const router = useRouter();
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
        router.refresh();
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
      {t(feature === "questions" ? "clientPause" : "sourcePause")} {failed ? t("resumeError") : null}{" "}
      <UiButton onClick={() => void send()} busy={pending}>
        {t("continue")}
      </UiButton>
    </UiNotice>
  );
}
