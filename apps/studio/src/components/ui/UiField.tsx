import { useId, type ReactNode } from "react";

/**
 * The frame of every control: its label, its help and its error. The control goes inside; `id` ties the label to it.
 * An error replaces the help: one line under a control, never two.
 */
export function UiField({ label, htmlFor, hint, hintId, error, required = false, children }: {
  label: string; htmlFor?: string; hint?: string; hintId?: string; error?: string | null; required?: boolean; children: ReactNode;
}) {
  return <div className="ui-field">
    <label className="ui-field__label" htmlFor={htmlFor}>{label}{required ? <span className="ui-field__required" aria-hidden> *</span> : null}</label>
    {children}
    {error ? <small className="ui-field__error" role="alert">{error}</small> : hint ? <small className="ui-field__hint" id={hintId}>{hint}</small> : null}
  </div>;
}

type Interaction<T extends HTMLElement> = React.AriaAttributes &
  Pick<React.HTMLAttributes<T>, "onFocus" | "onBlur" | "onKeyDown" | "onPaste" | "role" | "spellCheck" | "title" | "onInput"> & {
    ref?: React.Ref<T>;
  };

type Text = {
  id?: string; autoFocus?:boolean; name?: string; minLength?: number; placeholder?: string; maxLength?: number;
  disabled?: boolean; invalid?: boolean; required?: boolean;
} & ({value: string; onChange: (value:string)=>void; defaultValue?:never} | {defaultValue?:string;value?:never;onChange?:never});
// A calendar segment or a file picker can receive keyboard focus inside
// the control without the host matching :focus-visible in WebKit.
export const pickerFocus = "tw:focus-within:outline-2 tw:focus-within:outline-ring";

const frame = (invalid?: boolean, disabled?: boolean, area = false) =>
  `ui-input${area ? " ui-input--area" : ""}${invalid ? " ui-input--invalid" : ""}${disabled ? " ui-input--disabled" : ""}`;

/** A line of text. `prefix` and `suffix` say its unit or its start ("$", "@", "kg"). */
export function UiTextInput({ prefix, suffix, type = "text", invalid, disabled, onChange, ...input }: Text & Interaction<HTMLInputElement> & { autoComplete?:string;pattern?:string;prefix?: string; suffix?: ReactNode; type?: "text" | "email" | "url" | "search" | "date" | "number" | "datetime-local" | "month" | "file";accept?:string; step?:number;min?:number|string;max?:number|string;inputMode?:React.HTMLAttributes<HTMLInputElement>["inputMode"] }) {
  const picker = type === "file" || type === "date" || type === "month" || type === "datetime-local";
  return <span className={frame(invalid, disabled) + (picker ? " " + pickerFocus : "")}>
    {prefix ? <span className="ui-input__affix">{prefix}</span> : null}
    <input data-ui-control="UiTextInput" className="ui-input__control" type={type} disabled={disabled} autoComplete="off" aria-invalid={invalid || undefined} onChange={event => onChange?.(event.target.value)} {...input} />
    {typeof suffix === "string" ? <span className="ui-input__affix">{suffix}</span> : suffix}
  </span>;
}

/** Several lines of text. */
export function UiTextArea({ rows = 4, literal, invalid, disabled, onChange, ...input }: Text & Interaction<HTMLTextAreaElement> & { rows?: number; literal?: boolean }) {
  return <span className={frame(invalid, disabled, true)}>
    <textarea data-ui-control="UiTextArea" className="ui-input__control" data-literal={literal || undefined} spellCheck={literal ? false : undefined} rows={rows} disabled={disabled} aria-invalid={invalid || undefined} onChange={event => onChange?.(event.target.value)} {...input} />
  </span>;
}

/** On or off, with its name as one piece: the whole pill is the target. */
export function UiSwitch({ label, hideLabel, checked, onChange, disabled = false }: { label: string; hideLabel?:boolean; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return <label className="ui-switch" htmlFor={id}>
    {!hideLabel && <span>{label}</span>}
    <input data-ui-control="UiSwitch" aria-label={hideLabel?label:undefined} className="ui-switch__input" id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span className="ui-switch__track" aria-hidden />
  </label>;
}

/** Self-contained field, also safe to repeat in a list without deriving DOM ids from data. */
export function UiLabeledInput({label,hint,error,...props}:{label:string;hint?:string;error?:string} & (
 ({rows:number}&React.ComponentProps<typeof UiTextArea>)|
 ({rows?:never}&React.ComponentProps<typeof UiTextInput>)
)){
 const id=useId();
 return <UiField label={label} htmlFor={id} required={props.required} hint={hint} error={error}>
 {props.rows !== undefined ? <UiTextArea {...props} id={id} invalid={!!error}/> : <UiTextInput {...props} id={id} invalid={!!error}/>}
 </UiField>;
}

export function UiHiddenField({name,value}:{name:string;value:string}) {
  return <input data-ui-control="UiField" type="hidden" name={name} value={value}/>;
}
