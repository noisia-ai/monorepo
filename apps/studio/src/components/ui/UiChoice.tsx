"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type FocusEvent, type KeyboardEvent } from "react";

import { UiScrollArea } from "./UiScrollArea";
import { UiIcon } from "./UiIcon";

/** One thing that can be chosen. `keywords` are other words it is found by. */
export type UiOption = { value: string; label: string; keywords?: readonly string[] };
/** What a choice says. The screen gives the words, in its language. */
export type UiChoiceWords = { remove: (label: string) => string; custom: (text: string) => string; empty: string };

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
/** A list is searched, not read: it never draws more than this. */
const LIMIT = 60;
/** How to close the one list that is open. Opening another closes it: two lists are never open at once. */
let closeTheOpenOne: (() => void) | null = null;

/** A chosen value, with the way to take it away. It is one whole thing: nobody edits it a letter at a time. */
export function UiChip({ children, onRemove, removeLabel, removeId, disabled = false }: { children: ReactNode; onRemove?: () => void; removeLabel?: string; removeId?: string; disabled?: boolean }) {
  return <span className="ui-chip">
    <span className="ui-chip__label">{children}</span>
    {onRemove ? <button data-ui-control="UiChoice" className="ui-chip__remove" type="button" id={removeId} aria-label={removeLabel} disabled={disabled} onClick={onRemove}><UiIcon name="close" size={12} /></button> : null}
  </span>;
}

type Choice = {
  id?: string; name?: string; options: readonly UiOption[]; chosen: readonly string[]; many: boolean; onChange: (values: string[]) => void;
  words: UiChoiceWords; compact?: boolean; replaceOnly?: boolean; placeholder?: string; allowCustom?: boolean; disabled?: boolean; invalid?: boolean;
};

/**
 * Choosing from a list. What is chosen is a chip; what is typed only searches. Opening a list closes the one that was
 * open, and so does a touch anywhere else. On a phone the list is part of the page, under its field, and pushes the
 * rest down instead of covering it; on a wide screen it floats.
 */
function Choice({ id, name, options, chosen, many, onChange, words, compact = false, replaceOnly = false, placeholder, allowCustom = false, disabled = false, invalid = false }: Choice) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const labelOf = (value: string) => options.find(option => option.value === value)?.label ?? value;
  const known = (text: string) => options.find(option => plain(option.label) === plain(text) || plain(option.value) === plain(text));
  const full = !many && !replaceOnly && chosen.length > 0;
  const matches = useMemo(() => {
    const wanted = plain(query), typed = query.trim();
    const found = options.filter(option => !chosen.includes(option.value)
      && (!wanted || plain(option.label).includes(wanted) || (option.keywords ?? []).some(word => plain(word).includes(wanted)))).slice(0, LIMIT);
    const exact = options.some(option => plain(option.label) === wanted || plain(option.value) === wanted) || chosen.some(value => plain(value) === wanted);
    // What was typed comes first: it is what Enter takes, and what the catalog offers is one touch below it.
    return [...(allowCustom && typed && !exact ? [{ value: typed, label: words.custom(typed) }] : []), ...found];
  }, [allowCustom, chosen, options, query, words]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    closeTheOpenOne?.();
    closeTheOpenOne = close;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("pointerdown", away); if (closeTheOpenOne === close) closeTheOpenOne = null; };
  }, [open]);

  const show = () => {
    if (disabled || full) return;
    setOpen(true); setActive(0);
    // A phone's keyboard takes half the screen. Once it is up, the field goes to the top so its list is in view.
    if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 979px)").matches)
      setTimeout(() => root.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }), 300);
  };
  const take = (value: string) => {
    if (!chosen.includes(value)) onChange(many ? [...chosen, value] : [value]);
    setQuery(""); setActive(0);
    if (!many) { setOpen(false); input.current?.blur(); }
  };
  const typed = () => { const text = query.trim(); return text ? known(text)?.value ?? (allowCustom ? text : null) : null; };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive(current => Math.min(current + 1, Math.max(matches.length - 1, 0))); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(current => Math.max(current - 1, 0)); }
    else if (event.key === "Enter") { event.preventDefault(); if (open && matches[active]) take(matches[active]!.value); }
    else if (event.key === "," && many && allowCustom) { event.preventDefault(); const value = typed(); if (value) take(value); }
    else if (event.key === "Escape") setOpen(false);
    else if (event.key === "Backspace" && !query && !replaceOnly && chosen.length) onChange(chosen.slice(0, -1));
  };
  // Leaving a field keeps what was written in it where anything may be written; otherwise the search is forgotten.
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (root.current?.contains(event.relatedTarget as Node | null)) return;
    setOpen(false);
    const value = allowCustom ? typed() : null;
    if (value && !chosen.includes(value)) onChange(many ? [...chosen, value] : [value]);
    setQuery("");
  };
  const listed = open && !full && (matches.length > 0 || query.trim() !== "");
  // The mark says there is a list to choose from: a field where anything is written has none.
  const collapsed = compact && many && !open && chosen.length > 1 && !disabled;
  const visible = collapsed ? chosen.slice(0, 1) : chosen;
  const marked = options.length > 0 && !full && !disabled;

  return <div className="ui-choice" ref={root} onBlur={leave}>
    <div className={`ui-input ui-choice__frame${collapsed ? " tw:flex-nowrap! tw:[&>.ui-chip]:min-w-0" : ""}${marked ? " ui-choice__frame--listed" : ""}${invalid ? " ui-input--invalid" : ""}${disabled ? " ui-input--disabled" : ""}`} onClick={() => input.current?.focus()}>
      {/* Its label always leads somewhere: to the search, or, once the one value is chosen, to the way to take it away. */}
      {visible.map(value => <UiChip key={value} disabled={disabled} removeId={full ? id : undefined} removeLabel={words.remove(labelOf(value))} onRemove={replaceOnly ? undefined : () => onChange(chosen.filter(item => item !== value))}>{labelOf(value)}</UiChip>)}
      {collapsed && <span className="tw:shrink-0" title={chosen.slice(1).map(labelOf).join(", ")}>
        <UiChip>+{chosen.length - 1}</UiChip>
      </span>}
      {full ? null : <input data-ui-control="UiChoice" ref={input} id={id} className="ui-input__control ui-choice__search" role="combobox" aria-expanded={listed} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={listed && matches[active] ? `${listId}-${active}` : undefined} aria-invalid={invalid || undefined} value={query} placeholder={chosen.length ? undefined : placeholder}
        disabled={disabled} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
        onChange={event => { setQuery(event.target.value); setOpen(true); setActive(0); }} onFocus={show} onClick={() => { if (collapsed) setOpen(true); }} onKeyDown={key} />}
      {marked ? <span className="ui-choice__mark" aria-hidden><UiIcon name="chevron-down" size={14} /></span> : null}
      {name ? <input data-ui-control="UiChoice" type="hidden" name={name} value={chosen.join(",")} /> : null}
    </div>
    {listed ? <UiScrollArea className="ui-choice__list" data-replace={replaceOnly || undefined} id={listId} role="listbox">
      {matches.length ? matches.map((option, index) => <div key={`${index}:${option.value}`} id={`${listId}-${index}`} role="option" aria-selected={index === active}
          className={`ui-choice__option${index === active ? " ui-choice__option--active" : ""}`} onMouseDown={event => event.preventDefault()} onClick={() => take(option.value)}>{option.label}</div>)
        : <div className="ui-choice__empty" role="presentation">{words.empty}</div>}
    </UiScrollArea> : null}
  </div>;
}

type Shared = Omit<Choice, "chosen" | "many" | "onChange">;

/** One value from a list. Once chosen it is a chip: it is taken away whole, and then another can be chosen. */
export function UiSelectOne({ value, onChange, ...rest }: Shared & { value: string; onChange: (value: string) => void }) {
  return <Choice {...rest} many={false} chosen={value ? [value] : []} onChange={values => onChange(values[0] ?? "")} />;
}

/** Several values, each a chip. With `allowCustom` and no options it is a list of anything a person writes. */
export function UiSelectMany({ values, onChange, ...rest }: Shared & { values: readonly string[]; onChange: (values: string[]) => void }) {
  return <Choice {...rest} many chosen={values} onChange={onChange} />;
}
