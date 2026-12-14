import type { ReactNode } from "react";

import { UiIcon } from "./UiIcon";

/**
 * A plain text preview may omit the author. Plain text: nothing a model writes is ever drawn as markup.
 * The two never look alike: the agent speaks on the page itself, under its `name`; what a person said is a dark
 * bubble on their side.
 */
export function UiMessage({ author, name, children }: { author?: "agent" | "person"; name?: string; children: string }) {
  return <p className={`ui-message${author === "person" ? " ui-message--person" : ""}`}>{name ? <span className="ui-message__author">{name}</span> : null}{children}</p>;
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
