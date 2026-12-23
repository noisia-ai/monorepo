"use client";

import { CalendarBlank, ClockCounterClockwise, CaretLeft, CaretRight, Check } from "@phosphor-icons/react";
import { DayPicker, type DateRange } from "react-day-picker";
import { es, enUS } from "react-day-picker/locale";
import {
  addDays,
  addMonths,
  format,
  parseISO,
  startOfMonth,
  startOfQuarter,
  subYears,
  differenceInCalendarDays,
} from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { UiPeriodChange } from "./UiMotion";
import { Button } from "./primitives/button";
import { FilterPill, item, Divider, Overlay, pill } from "./primitives/surfaces";

export type Period = { from: string; to: string };
export type Comparison = "none" | "previous" | "year" | "custom";
export const civil = (date: Date) => format(date, "yyyy-MM-dd");
const presets = [
  "today",
  "yesterday",
  "week",
  "month",
  "quarter",
  "thisMonth",
  "lastMonth",
  "thisQuarter",
  "all",
  "custom",
] as const;
export function shortcut(key: (typeof presets)[number], today: string, earliest: string): Period {
  const end = parseISO(today);
  if (key === "yesterday") return { from: civil(addDays(end, -1)), to: civil(addDays(end, -1)) };
  if (key === "lastMonth")
    return { from: civil(startOfMonth(addMonths(end, -1))), to: civil(addDays(startOfMonth(end), -1)) };
  const start =
    key === "thisQuarter"
      ? startOfQuarter(end)
      : key === "thisMonth"
        ? startOfMonth(end)
        : addDays(end, key === "week" ? -6 : key === "month" ? -29 : key === "quarter" ? -89 : 0);
  return { from: key === "all" ? earliest : civil(start), to: today };
}
export function referencePeriod(period: Period, mode: Comparison, custom?: Period): Period | null {
  if (mode === "none") return null;
  if (mode === "custom") return custom ?? null;
  const a = parseISO(period.from),
    b = parseISO(period.to);
  if (mode === "year") return { from: civil(subYears(a, 1)), to: civil(subYears(b, 1)) };
  return { from: civil(addDays(a, -1 - differenceInCalendarDays(b, a))), to: civil(addDays(a, -1)) };
}
export function listeningLabel(range: Period, locale:string, label:string) {
  const dates = formatPeriod(range,locale);
  return differenceInCalendarDays(parseISO(range.to),parseISO(range.from))===29
    ? label+" · "+dates : dates;
}
export function formatPeriod(range: Period, locale: string) {
  // Browser CLDR also differs on abbreviated months and words between dates.
  // Use the same date-fns vocabulary on the server and during hydration.
  const spanish=locale.startsWith("es"),options={locale:spanish?es:enUS};
  const a=parseISO(range.from),b=parseISO(range.to);
  const full=spanish?"d MMM yyyy":"MMM d, yyyy";
  const sameMonth=range.from.slice(0,7)===range.to.slice(0,7);
  if(range.from===range.to)return format(a,full,options);
  if(sameMonth)return spanish?format(a,"d",options)+"–"+format(b,full,options):format(a,"MMM d",options)+"–"+format(b,"d, yyyy",options);
  const sameYear=range.from.slice(0,4)===range.to.slice(0,4);
  return format(a,sameYear?(spanish?"d MMM":"MMM d"):full,options)+" – "+format(b,full,options);
}

/** Shared calendar for the period editor and the date fields in advanced filters. */
export function UiPeriodCalendar({
  range, phone, month, setMonth, today, earliest, latest, label, previous, next, onSelect
}: {
  range: DateRange; phone?: boolean; month: Date; setMonth: (month: Date) => void;
  today?: string; earliest?: string; latest?: string; label?: string; previous?: string; next?: string;
  onSelect: (range: DateRange | undefined) => void;
}) {
  const locale = useLocale();
  return <UiPeriodChange period={civil(month)}>
    <DayPicker data-ui-control="UiPeriod"
      mode="range"
      aria-label={label}
      labels={previous && next ? {labelPrevious: () => previous, labelNext: () => next} : undefined}
      resetOnSelect
      selected={range}
      locale={locale.startsWith("es") ? es : enUS}
      disabled={[...(earliest ? [{before: parseISO(earliest)}] : []), ...(latest ? [{after: parseISO(latest)}] : [])]}
      today={today ? parseISO(today) : undefined}
      numberOfMonths={phone ? 1 : 2}
      month={month}
      onMonthChange={setMonth}
      onSelect={onSelect}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? <CaretLeft size={16} /> : <CaretRight size={16} />,
      }}
      classNames={{
        root: "tw:relative",
        months: "tw:flex tw:gap-4",
        month: "tw:flex-1 tw:min-w-0",
        month_caption:
          "tw:flex tw:h-touch tw:items-center tw:justify-center tw:font-bold tw:text-ui-xs",
        nav: "tw:absolute tw:inset-x-0 tw:flex tw:justify-between tw:pointer-events-none",
        button_next: cn(item, "tw:pointer-events-auto tw:min-w-touch tw:justify-center tw:bg-card tw:p-2"),
        button_previous: cn(item, "tw:pointer-events-auto tw:min-w-touch tw:justify-center tw:bg-card tw:p-2"),
        month_grid: "tw:w-full tw:border-collapse tw:table-fixed tw:text-center tw:text-ui-xs",
        weekday: "tw:text-muted-foreground tw:font-normal tw:h-8",
        day: "tw:p-0 tw:text-center",
        hidden: "tw:invisible",
        day_button: cn(item, "tw:justify-center tw:px-0 tw:w-full tw:rounded-none tw:font-normal"),
        range_start:
          "tw:bg-primary tw:text-primary-foreground tw:rounded-l-control tw:overflow-hidden",
        range_end: "tw:bg-primary tw:text-primary-foreground tw:rounded-r-control tw:overflow-hidden",
        range_middle: "tw:bg-accent tw:text-accent-foreground",
        disabled: "tw:opacity-40",
        today: "tw:underline",
      }}
    />
  </UiPeriodChange>;
}

/** Keep both date actions in view while the calendar and presets scroll. */
export function UiPeriodActions({children, inset=false}: {children:React.ReactNode; inset?:boolean}) {
  return <div className={cn(
    "tw:sticky tw:bottom-0 tw:z-10 tw:col-span-full tw:flex tw:items-center tw:justify-end tw:gap-2 tw:flex-wrap tw:bg-background",
    inset && "tw:px-4 tw:py-2 tw:border-t tw:border-solid tw:border-border"
  )}>{children}</div>;
}

export function UiPeriodPresets({ children, phone, calendar = true }: {
  children: React.ReactNode; phone?: boolean; calendar?: boolean;
}) {
  return <div className={cn(
    "tw:flex tw:gap-0.5 tw:p-2 tw:flex-col tw:min-w-0",
    calendar && "tw:bg-soft",
    phone === undefined ? "tw:max-md:grid tw:max-md:grid-cols-2" :
      phone ? "tw:grid tw:grid-cols-2 tw:rounded-control" : "tw:min-w-40",
  )}>{children}</div>;
}

type Editor = {
  value: Period;
  earliest: string;
  today: string;
  timezone: string;
  phone?: boolean;
  exactDates?: boolean;
  compare?: Comparison;
  onApply: (value: Period, mode?: Comparison) => void;
  onCancel: () => void;
};
export function UiPeriodEditor({
  value,
  earliest,
  today,
  timezone,
  phone,
  compare,
  onApply,
  onCancel,
}: Editor) {
  const t = useTranslations("Controls"),
    locale = useLocale();
  const [choice, setChoice] = useState<string>(compare ?? "custom");
  const [range, setRange] = useState<DateRange>({ from: value.from ? parseISO(value.from) : undefined, to: value.to ? parseISO(value.to) : undefined });
  const [month, setMonth] = useState(() => addMonths(parseISO(value.to || today), phone ? 0 : -1));
  const options = compare ? (["none", "previous", "year", "custom"] as const) : presets.filter(key => key !== "all" || earliest);
  const valid = range.from && range.to && range.from <= range.to && civil(range.to) <= today;
  const fmt = (d?: Date) =>
    d?.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) ?? "—";
  const calendar = !compare || choice === "custom";
  return (
    <div className={cn("tw:flex tw:min-w-0", calendar && !phone && "tw:w-[45rem]", phone && "tw:flex-col")}>
      <UiPeriodPresets phone={!!phone} calendar={calendar}>
        {options.map((key) => (
          <button data-ui-control="UiPeriod"
            type="button"
            key={key}
            aria-pressed={choice === key}
            className={cn(item, "tw:justify-between tw:aria-pressed:bg-selected tw:aria-pressed:font-medium")}
            onClick={() => {
              setChoice(key);
              if (compare) {
                if (key !== "custom") onApply(value, key as Comparison);
              } else if (key !== "custom") {
                const next = shortcut(key as (typeof presets)[number], today, earliest);
                setRange({ from: parseISO(next.from), to: parseISO(next.to) });
                setMonth(addMonths(parseISO(next.to), phone ? 0 : -1));
              }
            }}
          >
            {t(key==="all"?"allPeriod":key)}
            {choice === key && <Check size={14} />}
          </button>
        ))}
      </UiPeriodPresets>
      {calendar && (
        <div className="tw:min-w-0 tw:flex-1 tw:p-3">
          <div className="tw:flex tw:items-center tw:gap-2 tw:mb-2">
            {[range.from, range.to].map((day, i) => (
              <span
                className="tw:flex-1 tw:rounded-control tw:border tw:border-solid tw:border-input tw:px-3 tw:py-2 tw:text-ui-xs"
                key={i}
              >
                {t(i ? "end" : "start")} · {fmt(day)}
              </span>
            ))}
          </div>
          <UiPeriodCalendar range={range} today={today} latest={today} phone={phone}
            month={month} setMonth={setMonth} onSelect={r => {
              setChoice("custom");
              setRange(r ?? { from: undefined });
            }} />
          <Divider />
          <UiPeriodActions>
            <span className="tw:text-ui-xs tw:text-muted-foreground tw:mr-auto">{timezone}</span>
            <Button onClick={onCancel} variant="quiet">
              {t("cancel")}
            </Button>
            <Button
              disabled={!valid}
              variant="primary"
              onClick={() => {
                if (range.from && range.to && valid)
                  onApply({ from: civil(range.from), to: civil(range.to) }, compare ? "custom" : undefined);
              }}
            >
              {t("apply")}
            </Button>
          </UiPeriodActions>
        </div>
      )}
    </div>
  );
}

export function UiPeriod(props: Omit<Editor, "onCancel">) {
  const t = useTranslations("Controls"),
    locale = useLocale();
  const [open, setOpen] = useState(false);
  const title = props.compare ? t("compare") : t("period");
  if (props.phone && props.exactDates) {
    const label = props.value.from ? formatPeriod(props.value,locale) : title;
    return <>
      <Button type="button" className={pill} aria-label={props.value.from ? title+" · "+label : title} onClick={()=>setOpen(true)}>
        <CalendarBlank size={16}/>{label}<CaretRight size={13}/>
      </Button>
      <Overlay kind="drawer" title={title} open={open} onOpenChange={setOpen}>
        <UiPeriodEditor {...props} onCancel={()=>setOpen(false)}
          onApply={value=>{props.onApply(value);setOpen(false);}}/>
      </Overlay>
    </>;
  }
  return (
    <FilterPill
      icon={props.compare ? <ClockCounterClockwise size={16} /> : <CalendarBlank size={16} />}
      label={title}
      value={
        !props.value.from || props.compare === "none" ? title : props.compare && props.compare !== "custom" ? t(props.compare) : props.compare || props.exactDates ? formatPeriod(props.value,locale) : differenceInCalendarDays(parseISO(props.value.to),parseISO(props.value.from))===29 ? t("month") : formatPeriod(props.value,locale)
      }
      open={open}
      onOpenChange={setOpen}
    >
      <>
        <UiPeriodEditor
          {...props}
          onCancel={() => setOpen(false)}
          onApply={(r, mode) => {
            props.onApply(r, mode);
            setOpen(false);
          }}
        />
      </>
    </FilterPill>
  );
}
