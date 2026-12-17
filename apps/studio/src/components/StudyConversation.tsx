"use client";
import {uploadLimit} from "@/lib/agent-tools/file-limits";
import { UiQuote } from "./ui/UiQuote";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { StudyReply } from "@/lib/agent-tools/study-chat";
import {
  UiMessage,
  UiStep,
  UiStack,
  UiSheet,
  UiSection,
  UiButton,
  UiField,
  UiDisclosure,
  UiTextInput,
  UiLabeledInput,
  UiNotice,
} from "@/components/ui";

export type AskStudy = (input: unknown) => Promise<StudyReply>;
type Answer = Extract<StudyReply, { text: string }>;
type Exchange = { key: string; question: string; answer: StudyReply };
export function StudyConversation({
  team,
  ask,
  onResult,
}: {
  team: boolean;
  ask: AskStudy;
  onResult: (reply: Answer) => Promise<void>;
}) {
  const t = useTranslations("StudyExample.chat");
  const [messages, set] = useState<Exchange[]>([]);
  const [text, write] = useState("");
  const [busy, sending] = useState(false);
  const locked = useRef(false);
  const [copied, copy] = useState("");
  const attachment = useRef<HTMLInputElement>(null);
  const last = messages.at(-1)?.answer;
  const paused = last && "paused" in last;
  async function submit() {
    const question = paused ? t("resume") : text.trim();
    if (locked.current || !question) return;
    locked.current = true;
    sending(true);
    const key = crypto.randomUUID();
    const fragment = window.location.hash;
    let answer: StudyReply = null;
    try {
      const file = attachment.current?.files?.[0];
      answer = await ask({
        key,
        ...(team && file ? { csv: file.size > uploadLimit ? "invalid" : await file.text() } : {}),
        text: question,
        resume: Boolean(paused),
        ...(paused && last.continuation ? { continuation: last.continuation } : {}),
        ...(paused && last.writing ? {writing:last.writing} : {}),
        ...(team ? {} : { token: fragment.slice(1) }),
      });
      if (window.location.hash !== fragment) return;
      if (answer && "text" in answer) {
        await onResult(answer);
        // A preview is already in the viewer. Never retain HTML in chat history.
        answer = { ...answer, preview: undefined };
      }
      if (answer) write("");
    } catch {
      answer = null;
    } finally {
      locked.current = false;
      sending(false);
    }
    set((previous) => [...previous.slice(-11), { key, question, answer }]);
  }
  const history = messages.map(({ key, question, answer }) => (
    <UiStack key={key}>
      <UiMessage author="person">{question}</UiMessage>
      {!answer ? (
        <UiNotice tone="warning">{t("unavailable")}</UiNotice>
      ) : "paused" in answer ? (
        <UiStep state="paused" title={t("paused")} />
      ) : (
        <>
          {answer.steps.map((step, i) => (
            <UiStep key={i} state="done" title={t("steps." + step)} />
          ))}
          {answer.prose && <UiMessage author="agent">{answer.prose}</UiMessage>}
          {answer.cards?.map((card,index)=>card.estado==="literal" ?
            <UiStack key={index}>{card.texto.split("\n").map((line,i)=>
              <UiQuote key={i} source={t("steps.verbatims")} href={card.referencias?.[i]}>{line}</UiQuote>)}</UiStack>
            : <UiNotice key={index}>{card.texto}</UiNotice>)}
          <UiMessage author="agent">
            {answer.text + (answer.revision ? " · " + t("revision", { n: answer.revision }) : "")}
          </UiMessage>
          {answer.link && (
            <UiButton
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    window.location.origin + window.location.pathname + "#" + answer.link,
                  );
                  copy(key);
                } catch {
                  copy("failed");
                }
              }}
            >
              {t(copied === key ? "copied" : "copy")}
            </UiButton>
          )}
        </>
      )}
    </UiStack>
  ));
  return (
    <UiSheet>
      <UiSection title={t("title")}>
        <UiStack as="section" narrow label={t("title")}>
          <UiMessage author="agent">{t(team ? "team" : "client")}</UiMessage>
          {team && (
            <UiLabeledInput
              label={t("survey")}
              type="file"
              accept=".csv,text/csv"
              disabled={busy || !!paused}
              ref={attachment}
            />
          )}
          {history.length > 1 && <UiDisclosure title={t("earlier")}>{history.slice(0, -1)}</UiDisclosure>}
          {history.at(-1)}
          {copied === "failed" && <UiNotice tone="warning">{t("clipboard")}</UiNotice>}
          {busy && <UiStep state="working" title={t("busy")} />}
          {paused ? (
            <UiButton disabled={busy} onClick={() => void submit()}>
              {t("resume")}
            </UiButton>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <UiStack>
                <UiField label={t("label")} htmlFor="study-message">
                  <UiTextInput
                    id="study-message"
                    value={text}
                    onChange={write}
                    maxLength={1500}
                    disabled={busy}
                  />
                </UiField>
                <UiButton type="submit" variant="primary" busy={busy} disabled={busy || !text.trim()}>
                  {t("send")}
                </UiButton>
              </UiStack>
            </form>
          )}
        </UiStack>
      </UiSection>
    </UiSheet>
  );
}
