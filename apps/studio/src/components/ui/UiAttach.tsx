"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { UiButton, UiIconButton } from "./UiButton";
import { UiIcon } from "./UiIcon";

/**
 * An optional file beside a conversation's action, as in any chat. A quiet button opens the device's own chooser;
 * once a file is chosen its name takes the button's place with a way to take it out, and the note about the file
 * sits under the name. The action goes inside, so both stay on one row. The ref reaches the file input.
 * A form whose main input is a file uses a labelled file field instead.
 */
export const UiAttach = forwardRef<HTMLInputElement, {
  label: string; inputLabel?: string; remove: string; hint?: string; accept: string; disabled?: boolean; children?: ReactNode;
}>(function UiAttach({ label, inputLabel, remove, hint, accept, disabled = false, children }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  useImperativeHandle(ref, () => input.current as HTMLInputElement, []);
  return <div className="ui-attach">
    <div className="ui-attach__row">
      <input ref={input} hidden type="file" accept={accept} aria-label={inputLabel} disabled={disabled}
        onChange={event => setName(event.target.files?.[0]?.name ?? "")} />
      {name ? <span className="ui-attach__file">
        <UiIcon name="attach" /><span className="ui-attach__name">{name}</span>
        <UiIconButton icon="close" label={`${remove} · ${name}`} disabled={disabled} onClick={() => {
          if (input.current) input.current.value = "";
          setName("");
        }} />
      </span> : <UiButton variant="quiet" icon="attach" disabled={disabled} onClick={() => input.current?.click()}>{label}</UiButton>}
      {children}
    </div>
    {name && hint ? <small className="ui-field__hint">{hint}</small> : null}
  </div>;
});
