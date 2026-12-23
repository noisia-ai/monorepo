"use client";
import { Button } from "./button";

import { Checkbox } from "@base-ui/react/checkbox";
import { Switch } from "@base-ui/react/switch";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Tabs } from "@base-ui/react/tabs";
import { Combobox } from "@base-ui/react/combobox";
import { Select } from "@base-ui/react/select";
import { Field } from "@base-ui/react/field";
import { Check, CaretDown, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useId,type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { item, popup, layer } from "./surfaces";

export const control =
  "tw:font-sans tw:text-ui-sm tw:min-h-touch tw:min-w-0 tw:w-full tw:rounded-control tw:px-3 tw:py-1 tw:bg-background tw:text-foreground tw:border tw:border-solid tw:border-input tw:focus-visible:outline-ring tw:focus-visible:outline-2 tw:focus-visible:-outline-offset-2 tw:disabled:opacity-50";
const pair = "tw:flex tw:items-center tw:min-h-touch tw:gap-2 tw:cursor-pointer";
const check =
  "tw:flex tw:size-4 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-sm tw:border tw:border-solid tw:border-input tw:bg-background tw:data-checked:bg-primary tw:data-checked:text-background tw:data-checked:border-primary";
export function TextControl({
  clearLabel,
  label,
  area,
  value,
  change,
  disabled,
  placeholder,
}: {
  label: string;
  area?: boolean;
  value: string;
  change: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  clearLabel?:string;
}) {
  return (
    <Field.Root disabled={disabled} className="tw:grid tw:gap-1 tw:min-w-0">
      <Field.Label className="tw:text-ui-xs tw:text-muted-foreground">{label}</Field.Label>
      <div className="tw:flex tw:items-center tw:gap-1 tw:min-w-0">
      <Field.Control
        className={control}
        render={area ? <textarea data-ui-control="UiInputs" rows={3} /> : <input data-ui-control="UiInputs" type="text" />}
        placeholder={placeholder}
        value={value}
        onValueChange={change}
      />
      {clearLabel&&<Button type="button" aria-label={clearLabel} disabled={!value||disabled} variant="quiet" onClick={()=>change("")}><X aria-hidden/></Button>}
      </div>
    </Field.Root>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
  slider,
  name,value,defaultChecked,required,
  disabled,
}: {
  label: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean; required?:boolean;
  onChange?: (v: boolean) => void;
  slider?: boolean;
  name?:string; value?:string;
  disabled?: boolean;
}) {
  return (
    <label className={pair}>
      {slider ? (
        <Switch.Root data-ui-control="UiInputs" required={required} defaultChecked={defaultChecked} name={name} value={value}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
          className="tw:w-9 tw:p-0.5 tw:border-none tw:flex tw:rounded-full tw:bg-input tw:data-checked:bg-ring"
        >
          <Switch.Thumb className="tw:block tw:size-4 tw:rounded-full tw:bg-background tw:data-checked:translate-x-4" />
        </Switch.Root>
      ) : (
        <Checkbox.Root data-ui-control="UiInputs" required={required} defaultChecked={defaultChecked} name={name} value={value} disabled={disabled} checked={checked} onCheckedChange={onChange} className={check}>
          <Checkbox.Indicator>
            <Check size={12} weight="bold" />
          </Checkbox.Indicator>
        </Checkbox.Root>
      )}
      {label}
    </label>
  );
}
type Options = { label: string; items: string[]; value: string; change: (v: string) => void };
export function Radios({ label, items, value, change,disabled,values,name,disabledItems }: Options & {disabled?:boolean;values?:string[];name?:string;disabledItems?:string[]}) {
  return (
    <RadioGroup name={name} disabled={disabled}
      aria-label={label}
      value={value}
      onValueChange={change}
      className="tw:flex tw:gap-4 tw:flex-wrap"
    >
      {items.map((text,index) => (
        <label className={pair} key={values?.[index]??text}>
          <Radio.Root data-ui-control="UiInputs" disabled={disabledItems?.includes(values?.[index]??text)} className={cn(check, "tw:rounded-full")} value={values?.[index]??text}>
            <Radio.Indicator className="tw:size-1.5 tw:rounded-full tw:bg-background" />
          </Radio.Root>
          {text}
        </label>
      ))}
    </RadioGroup>
  );
}
export function Segments({ label, items, value, change,disabledItems }: Options & {disabledItems?:string[]}) {
  return (
    <Tabs.Root value={value} onValueChange={(v) => change(String(v))}>
      <Tabs.List aria-label={label} className="tw:flex tw:flex-wrap tw:rounded-control tw:bg-secondary tw:p-0.5">
        {items.map((text) => (
          <Tabs.Tab data-ui-control="UiInputs"
            key={text}
            value={text} disabled={disabledItems?.includes(text)}
            className={cn(
              item,
              "tw:text-muted-foreground tw:data-active:text-foreground tw:text-ui-xs tw:px-2 tw:min-h-8 tw:justify-center tw:font-normal tw:max-w-full tw:whitespace-normal tw:wrap-anywhere tw:text-center tw:data-active:bg-background tw:data-active:shadow-rest",
            )}
          >
            {text}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs.Root>
  );
}
export function Picker({ label, items, value, change, search }: Options & { search?: boolean }) {
  const t = useTranslations("Controls");
  if (search)
    return (
      <Combobox.Root items={items} value={value} onValueChange={(v) => change(v ?? "")}>
        <Combobox.Input data-ui-control="UiInputs" className={control} aria-label={label} placeholder={t("search")} />
        <Combobox.Portal>
          <Combobox.Positioner className={layer} sideOffset={5}>
            <Combobox.Popup className={cn(popup, "tw:p-1 tw:min-w-(--anchor-width)")}>
              <Combobox.Empty>{t("empty")}</Combobox.Empty>
              <Combobox.List>
                {(text: string) => (
                  <Combobox.Item key={text} value={text} className={item}>
                    {text}
                    <Combobox.ItemIndicator>
                      <Check />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    );
  return <UiSelectField label={label} options={items.map(value=>({value,label:value}))} value={value} onChange={change} hideLabel/>;
}

export function UiSelectField({segmented,label,options,value,onChange,disabled,hideLabel,name,required,defaultValue,hint,autoFocus}:{
 segmented?:boolean;label:string;options:readonly {value:string;label:string;disabled?:boolean}[];value?:string;onChange?:(value:string)=>void;required?:boolean;defaultValue?:string;hint?:string;autoFocus?:boolean;disabled?:boolean;hideLabel?:boolean;name?:string;
}){
 const id=useId();
  if (segmented && options.length >= 2 && options.length <= 3) {
    return <div className="ui-field">
      {!hideLabel && <span className="ui-field__label">{label}</span>}
      <RadioGroup aria-label={label} aria-describedby={hint ? id : undefined} name={name} disabled={disabled}
        required={required} value={value} defaultValue={defaultValue} onValueChange={onChange}
        className="tw:flex tw:flex-wrap tw:min-w-0 tw:gap-0.5 tw:p-0.5 tw:rounded-control tw:bg-secondary">
        {options.map(option => <Radio.Root key={option.value} value={option.value} disabled={option.disabled}
          data-ui-control="UiInputs" className={cn(item,
            "tw:flex-1 tw:justify-center tw:text-center tw:whitespace-normal tw:wrap-anywhere tw:data-checked:bg-background tw:data-checked:shadow-rest")}>
          {option.label}
        </Radio.Root>)}
      </RadioGroup>
      {hint && <small className="ui-field__hint" id={id}>{hint}</small>}
    </div>;
  }
  return (
    <div className="ui-field">
      {!hideLabel && <label className="ui-field__label" htmlFor={id}>{label}</label>}
      <Select.Root required={required} defaultValue={value===undefined?(defaultValue??options[0]?.value):undefined} name={name} items={options} disabled={disabled} value={value} onValueChange={(v) => v!==null && onChange?.(v)}>
      <Select.Trigger data-ui-control="UiInputs" id={id} autoFocus={autoFocus}
        aria-label={label}
        className={cn(control, "tw:flex tw:items-center tw:justify-between")}
      >
        <Select.Value />
        <CaretDown />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className={layer} sideOffset={5} alignItemWithTrigger={false}>
          <Select.Popup className={cn(popup, "tw:p-1 tw:min-w-(--anchor-width)")}>
            <Select.List className="tw:max-h-[min(50dvh,calc(var(--available-height)-1rem))] tw:overflow-y-auto tw:overscroll-contain">
              {options.map(({value:text,label:caption,disabled:inactive}) => (
                <Select.Item key={text} value={text} disabled={inactive} className={item}>
                  <Select.ItemText>{caption}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>{hint&&<small className="ui-field__hint">{hint}</small>}</div>
  );
}
