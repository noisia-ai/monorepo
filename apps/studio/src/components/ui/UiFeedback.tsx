import type { ReactNode } from "react";

import { UiIcon } from "./UiIcon";

/**
 * What the agent or the person said. Plain text: nothing a model writes is ever drawn as markup.
 * The two never look alike: the agent speaks on the page itself, under its `name`; what a person said is a dark
 * bubble on their side.
 */
export function UiMessage({ author, name, children }: { author: "agent" | "person"; name?: string; children: string }) {
  return <p className={`ui-message${author === "person" ? " ui-message--person" : ""}`}>{name ? <span className="ui-message__author">{name}</span> : null}{children}</p>;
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
