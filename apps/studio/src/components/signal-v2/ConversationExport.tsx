"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiButton, UiChipRow, UiStack, UiNotice } from "../ui";
import { Overlay } from "../ui/primitives/surfaces";

export function ConversationExport({
  workspace,
  phone,
  source,
  selection,
  order,
  disabled,
}: {
  workspace: string;
  phone: boolean;
  source: "mentions" | "topics";
  selection: string;
  order?: string;
  disabled: boolean;
}) {
  const endpoint = "/api/data-os/signal/" + encodeURIComponent(workspace) + "/conversation-exports";

  const [open, toggle] = useState(false);
  const [state, set] = useState<"idle" | "busy" | "failed">("idle");
  const [job, track] = useState<string>();
  const t = useTranslations("ConversationExport");
  const locale = useLocale() === "es-MX" ? "es" : "en";
  useEffect(() => {
    toggle(false);
    track(undefined);
    set("idle");
  }, [endpoint]);
  useEffect(() => {
    if (!job) return;
    let timer: ReturnType<typeof setTimeout>;
    const c = new AbortController();
    async function poll() {
      try {
        const r = await fetch(endpoint + "?ticket=" + job, { cache: "no-store", signal: c.signal });
        if (!r.ok) throw Error();
        const value = await r.json();
        if (c.signal.aborted) return;
        if (value.status === "queued" || value.status === "working") {
          timer = setTimeout(poll, 3000);
          return;
        }
        if (
          value.status !== "ready" ||
          !/^[0-9a-f]{64}$/u.test(value.signature) ||
          !Number.isSafeInteger(value.until)
        )
          throw Error();
        const params = new URLSearchParams({
          ticket: job!,
          until: String(value.until),
          signature: value.signature,
        });
        const response = await fetch(endpoint + "?" + params, { cache: "no-store", signal: c.signal });
        const filename = response.headers
          .get("content-disposition")
          ?.match(/filename="(conversation\.(?:csv|xlsx))"/u)?.[1];
        if (!response.ok || !filename) throw Error();
        const data = await response.blob();
        if (c.signal.aborted) return;
        const link = document.createElement("a");
        const href = URL.createObjectURL(data);
        link.href = href;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(href), 60000);
        set("idle");
        toggle(false);
        track(undefined);
      } catch {
        if (!c.signal.aborted) {
          set("failed");
          track(undefined);
        }
      }
    }
    timer = setTimeout(poll, 1000);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [job, endpoint]);

  async function start(format: "csv" | "xlsx") {
    set("busy");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Studio-Export": "1" },
        body: JSON.stringify({ source, format, locale, selection, order }),
      });
      if (!r.ok) throw Error();
      const value = await r.json();
      if (!/^[a-f0-9]{48}$/u.test(value.ticket)) throw Error();
      track(value.ticket);
    } catch {
      set("failed");
    }
  }
  return (
    <>
      <UiButton variant="secondary" disabled={disabled && state !== "busy"} onClick={() => toggle(true)}>
        {t(state === "busy" ? "preparing" : "title")}
      </UiButton>
      <Overlay kind={phone ? "drawer" : "dialog"} title={t("title")} open={open} onOpenChange={toggle}>
        <UiStack>
          {state === "busy" ? (
            <UiNotice>{t("wait")}</UiNotice>
          ) : (
            <>
              <p>{t("contents")}</p>
              {state === "failed" && <UiNotice tone="warning">{t("failed")}</UiNotice>}
              <UiChipRow>
                {(["csv", "xlsx"] as const).map((format) => (
                  <UiButton key={format} disabled={disabled} onClick={() => void start(format)}>
                    {format.toUpperCase()}
                  </UiButton>
                ))}
              </UiChipRow>
            </>
          )}
        </UiStack>
      </Overlay>
    </>
  );
}
