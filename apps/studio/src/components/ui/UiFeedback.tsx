"use client";

import type { ReactNode } from "react";

import { UiIcon } from "./UiIcon";

/** Inside a line, bold between two pairs of asterisks is the one mark that is read. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*)/u).map((part, index) => /^\*\*[^*\n]+\*\*$/u.test(part) ? <strong key={index}>{part.slice(2, -2)}</strong> : part);
}

/**
 * What an agent wrote, read as the three things a model orders an answer with: paragraphs, lists and bold. Nothing
 * else is read: a link, an image, a heading or a tag in its text stays text, exactly as written.
 */
function prose(text: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let list: string[] = [], lines: string[] = [];
  const close = () => {
    if (list.length) blocks.push(<ul className="ui-message__list" key={blocks.length}>{list.map((item, index) => <li key={index}>{inline(item)}</li>)}</ul>);
    if (lines.length) blocks.push(<span className="ui-message__paragraph" key={blocks.length}>{inline(lines.join("\n"))}</span>);
    list = []; lines = [];
  };
  for (const line of text.split("\n")) {
    const item = /^\s*[-•*]\s+(.+)$/u.exec(line);
    if (item) { if (lines.length) close(); list.push(item[1]!); }
    else if (!line.trim()) close();
    else { if (list.length) close(); lines.push(line); }
  }
  close();
  return blocks;
}

/**
 * A plain text preview may omit the author. Nothing a model writes is ever drawn as markup of its own: an agent's
 * message is read for paragraphs, lists and bold only, and what a person said is shown exactly as they wrote it.
 * The two never look alike: the agent speaks on the page itself, under its `name`; what a person said is a dark
 * bubble on their side.
 */
export function UiMessage({ author, name, children, literal }: { literal?:boolean; author?: "agent" | "person"; name?: string; children: string }) {
  return <div data-literal={literal||undefined} className={`ui-message${author === "person" ? " ui-message--person" : ""}${author === "agent" ? " ui-message--prose" : ""}`}>
    {name ? <span className="ui-message__author">{name}</span> : null}{author === "agent" && !literal ? prose(children) : children}
  </div>;
}

/**
 * What a person answered in a card, on their side of the conversation: each answer under its question, and a list as
 * its items. Answers are never strung together into a sentence nobody wrote.
 */
export function UiAnswers({ label, items }: { label?: string; items: ReadonlyArray<{ label: string; value: string | readonly string[] }> }) {
  return <dl className="ui-message ui-message--person ui-answers" aria-label={label}>
    {items.map(item => <div className="ui-answers__row" key={item.label}>
      <dt className="ui-answers__label">{item.label}</dt>
      <dd className="ui-answers__value">{typeof item.value === "string" ? item.value : item.value.map(entry => <span className="ui-answers__item" key={entry}>{entry}</span>)}</dd>
    </div>)}
  </dl>;
}

export type UiStepState = "working" | "done" | "failed" | "paused";

/** Something being done, and how it ended. `detail` is one quiet line (what it cost, how long it took); `notes` is what it said as it went. */
export function UiStep({ state, title, detail, notes = [], action }: { state: UiStepState; title: string; detail?: string; notes?: readonly string[]; action?: ReactNode }) {
  return <div className={`ui-step ui-step--${state}`} role="status">
    <span className="ui-step__mark">{state === "working" ? <span className="ui-spinner" aria-hidden /> : <UiIcon name={state === "done" ? "done" : state === "paused" ? "paused" : "warning"} filled />}</span>
    <span className="ui-step__title">{title}</span>
    {detail ? <span className="ui-step__detail">{detail}</span> : null}
    {notes.length ? <ul className="ui-step__notes">{notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
    {action ? <span className="ui-step__detail">{action}</span> : null}
  </div>;
}

/** Something a person should know. An error is announced; the rest is said politely. */
export function UiNotice({ tone = "info", children }: { tone?: "info" | "success" | "warning" | "error"; children: ReactNode }) {
  return <p className={`ui-notice${tone === "info" ? "" : ` ui-notice--${tone}`}`} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}
