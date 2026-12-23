"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { BriefMessage } from "@noisia/db/brief-chat";
import {
  UiStack,
  UiSplit,
  UiTabs,
  UiMessage,
  UiField,
  UiTextArea,
  UiStep,
  UiNotice,
  UiButton,
  UiSheet,
  UiSection,
  UiProperties,
  UiProperty,
  UiChipRow,
  UiTag,
} from "@/components/ui";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { BriefEditor, type ApprovedDocument, type BriefEditorProps } from "./BriefEditor";

export function recoverBriefRefresh(here: string, location: Pick<Location, "href" | "reload">, text: string) {
  if (!text && location.href === here) location.reload();
}

export function BriefConversation({ initial, subtitle, actions, ...server }: BriefEditorProps & {
  initial: BriefMessage[];
  subtitle: string;
  actions: React.ReactNode;
}) {
  const t = useTranslations("Engagements.chat");
  const words = useTranslations("Engagements");
  const brief = useTranslations("Briefs");
  const locale = useLocale();
  const router = useRouter();
  // The POST has committed even if the refreshed server tree is still in flight.
  // A newer server revision or an archive always supersedes this acknowledgement.
  const [confirmed,confirm]=useState<ApprovedDocument|null>(null);
  const props=confirmed && server.status!=="archived" && confirmed.revision>=server.revision &&
    server.approvedRevision!==confirmed.revision
    ? {...server,...confirmed,approvedRevision:confirmed.revision,status:"approved" as const}
    : server;
  const [manual, setManual] = useState(false);
  const [panel, setPanel] = useState<"chat" | "document">("chat");
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [failure, setFailure] = useState<"send" | "approve" | "invalidCollection" | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, transition] = useTransition();
  const busy = sending || refreshing;
  const last = messages.at(-1);
  const interrupted = last?.author === "person" ? last : undefined;
  const paused = !!last?.paused;
  const approved = props.approvedRevision === props.revision;
  const comments = props.answers.comments?.[0] === "yes";
  const ready = !(comments && props.client) && props.template.sections.every(section =>
    section.internal || section.fields.every(field =>
      (!comments && ["top_posts", "comments_per_post"].includes(field.key)) || !!props.answers[field.key]?.length));
  const base = `/api/brands/${props.brandId}/engagements/${props.engagementId}`;
  const end = useRef<HTMLDivElement>(null);
  // WebKit can lay out the reply again after the React commit (fonts,
  // refresh). The dock stays fixed while the composer moves underneath it.
  useLayoutEffect(() => {
    const composer = end.current;
    const thread = composer?.parentElement;
    if (!composer || !thread || manual || approved || panel !== "chat" || !messages.length) return;
    const reveal = () => composer.scrollIntoView({ block: "center", behavior: "instant" });
    reveal();
    if (busy || !window.matchMedia("(max-width: 979px)").matches) return;
    const observer = new ResizeObserver(reveal);
    observer.observe(thread);
    // Never pull a reader back down after they start navigating the transcript.
    const stop = () => observer.disconnect();
    const events = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
    for (const event of events) window.addEventListener(event, stop, { passive: true });
    return () => {
      stop();
      for (const event of events) window.removeEventListener(event, stop);
    };
  }, [messages, manual, approved, panel, busy]);
  // WebKit sometimes leaves a completed refresh pending after restoring a page.
  // Recover the saved draft with a GET. Never replay a chat or approval.
  useEffect(() => {
    if (!refreshing || sending || text) return;
    const here = window.location.href;
    const timer = window.setTimeout(() => {
      recoverBriefRefresh(here, window.location, text);
    }, 6000);
    const cancel = () => window.clearTimeout(timer);
    window.addEventListener("pagehide", cancel);
    return () => {
      cancel();
      window.removeEventListener("pagehide", cancel);
    };
  }, [refreshing, sending, text]);
  async function post(action: "send" | "approve") {
    if (busy || approved) return;
    setFailure(null);
    setSending(true);
    const message = interrupted ?? {
      key: crypto.randomUUID(),
      text: paused ? t("resume") : text.trim(),
      author: "person" as const,
    };
    if (action === "send" && !interrupted) {
      setMessages([...messages, message]);
      setText("");
    }
    try {
      const response = await fetch(base + (action === "send" ? "/chat" : "/approve"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "send"
            ? {
                message: message.text,
                key: message.key,
                locale,
                resume: paused || (!!interrupted && !!messages.at(-2)?.paused),
              }
            : { revision: props.revision },
        ),
      });
      if (action === "approve" && response.status === 422) { setFailure("invalidCollection"); return; }
      if (!response.ok) throw Error();
      if (action === "send") {
        const { data } = await response.json();
        setMessages(data.messages);
      }
      transition(() => router.refresh());
    } catch {
      setFailure(action);
    } finally {
      setSending(false);
    }
  }
  const editing = manual || props.status === "archived";
  const frame = (content: React.ReactNode) => (
    <UiPage title={props.title} subtitle={subtitle} actions={actions} measure={editing ? "review" : "conversation"}>
      {content}
    </UiPage>
  );
  if (editing)
    return frame(
      <BriefEditor
        {...props}
        onApproved={confirm}
        backToChat={
          props.status === "archived"
            ? undefined
            : () => {
                setManual(false);
                router.refresh();
              }
        }
      />
    );
  const chat = (
    <UiStack as="section" label={t("chat")}>
      <UiMessage author="agent" name={t("agent")}>
        {t("intro")}
      </UiMessage>
      {messages.map((m) => (
        <UiMessage
          key={m.key + m.author}
          author={m.author}
          name={m.author === "agent" ? t("agent") : undefined}
        >
          {m.paused ? t("pause") : m.text || t("updated")}
        </UiMessage>
      ))}
      <div ref={end} aria-live="polite">
        {sending ? <UiStep state="working" title={t("busy")} /> : null}
        {failure === "send" ? <UiNotice tone="error">{t("error")}</UiNotice> : null}
        {approved ? (
          <UiNotice>{words("editor.approvedAt", { revision: props.revision })}</UiNotice>
        ) : interrupted || paused ? (
          !sending ? (
            <UiButton variant="primary" disabled={busy} onClick={() => void post("send")}>
              {t(paused ? "resume" : "retry")}
            </UiButton>
          ) : null
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void post("send");
            }}
          >
            <UiStack>
              <UiField label={t("reply")} htmlFor="brief-reply">
                <UiTextArea
                  id="brief-reply"
                  name="message"
                  value={text}
                  onChange={setText}
                  rows={3}
                  maxLength={4000}
                  disabled={busy}
                />
              </UiField>
              <UiButton type="submit" variant={ready ? "secondary" : "primary"} disabled={busy || !text.trim()}>
                {t("send")}
              </UiButton>
            </UiStack>
          </form>
        )}
      </div>
    </UiStack>
  );
  const document = (
    <UiSheet label={t("document")}>
      <UiSection title={t("document")}>
        <UiStack>
          <UiChipRow>
            <UiTag tone={approved ? "positive" : "neutral"}>
              {words(approved ? "status.approved" : "status.draft")} ·{" "}
              {words("revision", { revision: props.revision })}
            </UiTag>
            <UiButton disabled={busy} onClick={() => setManual(true)}>
              {t("manual")}
            </UiButton>
          </UiChipRow>
          {comments ? <UiNotice>{t("warning")}</UiNotice> : null}
          {failure === "invalidCollection" ? <UiNotice tone="error">{words("editor.invalidCollection")}</UiNotice> : null}
          {failure === "approve" ? <UiNotice tone="error">{words("editor.conflict")}</UiNotice> : null}
        </UiStack>
      </UiSection>
      {props.template.sections.map((section) => {
        const fields = section.fields.filter(
          (f) =>
            props.answers[f.key]?.length && (comments || !["top_posts", "comments_per_post"].includes(f.key)),
        );
        if (!fields.length) return null;
        return (
          <UiSection key={section.key} title={brief(`sections.${section.key}.title`)}>
            <UiProperties>
              {fields.map((f) => {
                const v = props.answers[f.key];
                return (
                  <UiProperty key={f.key} label={brief(`fields.${f.key}.label`)}>
                    {Array.isArray(v)
                      ? v.map((o) => (f.options?.includes(o) ? brief(`options.${f.key}.${o}`) : o)).join(", ")
                      : v}
                  </UiProperty>
                );
              })}
            </UiProperties>
          </UiSection>
        );
      })}
      {!approved ? (
        <UiSection>
          <UiButton
            disabled={busy || (comments && props.client)}
            variant={ready && !interrupted && !paused ? "primary" : "secondary"}
            onClick={() => void post("approve")}
          >
            {t("approve")}
          </UiButton>
        </UiSection>
      ) : null}
    </UiSheet>
  );
  if (approved) return frame(messages.length ?
    <UiSplit shown="both" main={document}
      aside={<UiSheet><UiSection title={t("chat")}>{chat}</UiSection></UiSheet>} /> : document
  );
  return frame(
    <UiSplit
      shown={panel === "chat" ? "main" : "aside"}
      mainId="brief-chat"
      asideId="brief-document"
      main={chat}
      aside={document}
      tabs={
        <UiTabs
          dock
          label={t("panels")}
          value={panel}
          onChange={setPanel}
          items={[
            { id: "chat", label: t("chat"), panelId: "brief-chat" },
            { id: "document", label: t("document"), panelId: "brief-document" },
          ]}
        />
      }
    />
  );
}
