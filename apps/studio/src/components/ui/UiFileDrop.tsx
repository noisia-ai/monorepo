"use client";

import { FileCsv, UploadSimple } from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { UiField } from "./UiField";

export function UiFileDrop({label, hint, idle, active, onFile, ...props}:{
  label:string; hint?:string; idle:string; active:string; onFile:(file:File|null)=>void;
  name:string; required?:boolean; disabled?:boolean; accept:string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging,setDragging] = useState(false);
  const [name,setName] = useState("");
  const Icon = name && !dragging ? FileCsv : UploadSimple;
  return <UiField label={label} htmlFor={id} hint={hint} required={props.required}>
    <label htmlFor={id} data-dropzone="" className={cn(
      "tw:flex tw:min-w-0 tw:items-center tw:justify-center tw:gap-2 tw:p-4 tw:text-ui-sm tw:rounded-control tw:border tw:border-dashed tw:focus-within:outline-2 tw:focus-within:outline-ring",
      dragging ? "tw:bg-soft tw:border-primary tw:text-primary" : "tw:border-input tw:bg-background",
      props.disabled ? "tw:opacity-50" : "tw:cursor-pointer"
    )}
      onDragOver={event=>{event.preventDefault();setDragging(!props.disabled);}}
      onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setDragging(false);}}
      onDrop={event=>{
        event.preventDefault();
        setDragging(false);
        const node = input.current;
        if (!node || props.disabled || event.dataTransfer.files.length !== 1) return;
        node.files = event.dataTransfer.files;
        node.dispatchEvent(new Event("change",{bubbles:true}));
      }}>
      <input data-ui-control="UiFileDrop" ref={input} id={id} className="tw:sr-only" type="file" {...props} onChange={event=>{
        const file = event.target.files?.[0] ?? null;
        setName(file?.name ?? "");
        onFile(file);
      }}/>
      <Icon aria-hidden size={20} className="tw:shrink-0"/>
      <span aria-live="polite" className="tw:min-w-0 tw:wrap-anywhere">{dragging ? active : name || idle}</span>
    </label>
  </UiField>;
}
