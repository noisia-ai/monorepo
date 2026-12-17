"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./ui/UiButton";
import { UiNotice, UiMessage } from "./ui/UiFeedback";

export function ContinueAgentNotice({
  retry,
  feature,
  resume,
}: {
  retry?: boolean;
  resume: () => Promise<boolean | {prose:string} | {refresh:true}>;
  feature: "connectors" | "questions";
}) {
  const [done, setDone] = useState<false | true | string>(false);
  const router = useRouter();
  const working = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function send() {
    if (working.current) return;
    working.current = true;
    setPending(true);
    try {
      const result = await resume();
      if (result) {
        if (typeof result === "object" && "refresh" in result) {
          router.refresh();
          return;
        }
        setDone(typeof result === "object" ? result.prose : true);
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
  if (done) return typeof done === "string" ? <UiMessage author="agent">{done}</UiMessage> : null;
  return (
    <UiNotice tone="warning">
      {t(feature === "questions" ? "clientPause" : retry ? "sourceEmpty" : "sourcePause")}{" "}
      {failed ? t("resumeError") : null}{" "}
      <UiButton onClick={() => void send()} busy={pending}>
        {t(retry ? "sourceRetry" : "continue")}
      </UiButton>
    </UiNotice>
  );
}

export function SourceProgress({ changed }: { changed: () => Promise<boolean> }) {
  const t = useTranslations("BrandQuestions");
  const router = useRouter();
  const [pending, setPending] = useState(true);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    async function poll() {
      const ready = await changed().catch(() => false);
      if (stopped) return;
      if (ready) {
        window.dispatchEvent(new Event("noisia:sources-prepared"));
        router.refresh();
      } else if (++tries < 15) timer = setTimeout(poll, 2000);
      else setPending(false);
    }
    timer = setTimeout(poll, 750);
    return () => { stopped = true; clearTimeout(timer); };
  }, [changed, router]);
  return <UiNotice>{t(pending ? "sourceChecking" : "sourceWaiting")}</UiNotice>;
}
export { UiMessage };
