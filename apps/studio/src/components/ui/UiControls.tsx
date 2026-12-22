"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Toast } from "@base-ui/react/toast";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import Link from "next/link";
import { CaretRight, ArrowDown, ArrowUp } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  Actions,
  Card,
  Divider,
  Hint,
  item,
  layer,
  Overlay,
  Scroll,
  surface,
  type Action,
} from "./primitives/surfaces";
import { Picker, Radios, Segments, TextControl, Toggle } from "./primitives/inputs";
import { Button } from "./primitives/button";
import { UiPeriod, type Comparison, type Period } from "./UiPeriod";
import { UiTag } from "./UiTag";

export function DataTable<T>({
  data,
  columns,
  label,
}: {
  data: T[];
  columns: ColumnDef<T>[];
  label: string;
}) {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  return (
    <table aria-label={label} className="tw:w-full tw:border-collapse tw:text-left tw:tabular-nums">
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((h) => {
              const sort = h.column.getIsSorted();
              return (
                <th key={h.id} aria-sort={sort === "desc" ? "descending" : sort ? "ascending" : "none"}>
                  {h.column.getCanSort() ? <button data-ui-control="UiControls"
                    type="button"
                    className={cn(item, "tw:text-muted-foreground tw:text-ui-xs")}
                    onClick={h.column.getToggleSortingHandler()}
                  >
                    {flexRender(h.column.columnDef.header, h.getContext())}
                    {sort && (sort === "desc" ? <ArrowDown /> : <ArrowUp />)}
                  </button> : <span className="tw:px-3 tw:text-muted-foreground tw:text-ui-xs">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </span>}
                </th>
              );
            })}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr className="tw:even:bg-soft" key={row.id}>
            {row.getVisibleCells().map((cell) => (
              <td className="tw:py-2 tw:px-3" key={cell.id}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
type Destination = { label: string; href: string };
export function Navigation({ items, trail = false }: { items: Destination[]; trail?: boolean }) {
  const t = useTranslations("Controls");
  return (
    <nav
      aria-label={t("navigation")}
      className={cn(
        "tw:flex",
        trail ? "tw:items-center tw:flex-wrap" : "tw:flex-col tw:bg-secondary tw:p-2 tw:rounded-control",
      )}
    >
      {items.map(({ label, href }, i) => (
        <div key={href} className="tw:flex tw:items-center">
          {trail && i > 0 && <CaretRight />}
          <Link
            className={cn(item, "tw:no-underline", !trail && "tw:flex-1 tw:aria-[current=page]:bg-card")}
            href={href}
            aria-current={i === items.length - 1 ? "page" : undefined}
            prefetch={false}
          >
            {label}
          </Link>
        </div>
      ))}
    </nav>
  );
}

export function Command({
  actions,
  open,
  setOpen,
}: {
  actions: Action[];
  open: boolean;
  setOpen: (v: boolean) => void;
}) {
  const t = useTranslations("Controls");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [open, setOpen]);
  const results = actions.filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));
  return (
    <Overlay kind="dialog" title={t("command")} open={open} onOpenChange={setOpen}>
      <TextControl clearLabel={t("close")} label={t("search")} value={query} change={setQuery} />
      <Divider />
      {results.length
        ? results.map((a) => (
            <button data-ui-control="UiControls"
              key={a.label}
              type="button"
              className={item}
              onClick={() => {
                setOpen(false);
                a.run();
              }}
            >
              {a.label}
            </button>
          ))
        : t("empty")}
    </Overlay>
  );
}
function ToastStack() {
  const { toasts } = Toast.useToastManager();
  return (
    <Toast.Portal>
      <Toast.Viewport className={cn(layer, "tw:fixed tw:bottom-4 tw:right-4 tw:grid tw:gap-2")}>
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} className={cn(surface, "tw:px-4 tw:py-3 tw:shadow-float")}>
            <Toast.Title />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}
export function ControlsGallery({ children }: { children?: ReactNode }) {
  return (
    <Toast.Provider>
      <GalleryExamples />
      {children}
      <ToastStack />
    </Toast.Provider>
  );
}
function GalleryExamples() {
  const t = useTranslations("Controls");
  const [text, setText] = useState(""),
    [on, setOn] = useState(true),
    [open, setOpen] = useState(""),
    [cmd, setCmd] = useState(false);
  const [period, setPeriod] = useState({ from: "2026-11-14", to: "2026-12-13" });
  const [compare, setCompare] = useState<Comparison>("previous"),
    [custom, setCustom] = useState<Period>(period);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 980px)");
    const sync = () => setPhone(!mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const items = [t("desktop"), t("mobile")],
    [value, change] = useState(items[0]!);
  const options = { label: t("source"), items, value, change };
  const { add } = Toast.useToastManager(),
    save = () => {
      add({ title: t("saved") });
      setOpen("");
    };
  const actions = [
    { label: t("edit"), run: () => setOpen("dialog") },
    { label: t("remove"), danger: true, run: () => setText("") },
  ];
  const links = [
    { label: t("home"), href: "/brands" },
    { label: t("components"), href: "/ui" },
  ];
  const calendar = { phone, earliest: "2025-01-01", today: "2026-12-13", timezone: "UTC" };
  return (
    <section data-library="" className="tw:grid tw:gap-4 tw:min-w-0">
      <Navigation items={links} trail />
      <Card title={t("library")} action={<UiTag tone="positive">{t("on")}</UiTag>}>
        <div className="tw:flex tw:flex-wrap tw:gap-2">
          <UiPeriod {...calendar} value={period} onApply={setPeriod} />
          <UiPeriod
            {...calendar}
            compare={compare}
            value={custom}
            onApply={(r, c) => {
              setCustom(r);
              setCompare(c ?? "previous");
            }}
          />
        </div>
      </Card>
      <div className="tw:grid tw:wide:grid-cols-3 tw:gap-4">
        <Card title={t("settings")}>
          <div className="tw:grid tw:gap-3">
            <TextControl label={t("name")} value={text} change={setText} />
            <TextControl area label={t("notes")} value={text} change={setText} />
            <Picker {...options} />
            <Picker {...options} search />
            <Toggle label={t("show")} checked={on} onChange={setOn} />
            <Toggle slider label={t("on")} checked={on} onChange={setOn} />
            <Radios {...options} />
          </div>
        </Card>
        <Card title={t("actions")} action={<Actions items={actions} />}>
          <Segments {...options} />
          <Divider />
          <div className="tw:flex tw:gap-2 tw:flex-wrap">
            {(["dialog", "sheet", "drawer"] as const).map((k) => (
              <Button key={k} onClick={() => setOpen(k)}>
                {t(k === "sheet" ? "panel" : k)}
              </Button>
            ))}
            <Button onClick={() => setCmd(true)}>⌘K</Button>
            <Button variant="primary" onClick={save}>
              {t("save")}
            </Button>
            <Hint label={t("help")}>{t("period")}</Hint>
          </div>
          <Divider />
          <Navigation items={links} />
          <Command open={cmd} setOpen={setCmd} actions={actions} />
          {open && (
            <Overlay
              kind={open as "dialog" | "sheet" | "drawer"}
              title={t("edit")}
              open
              onOpenChange={() => setOpen("")}
              footer={
                <Button variant="primary" onClick={save}>
                  {t("save")}
                </Button>
              }
            >
              <TextControl label={t("name")} value={text} change={setText} />
            </Overlay>
          )}
        </Card>
        <Card title={t("example")}>
          <Scroll height="var(--ui-layout-chart)">
            <DataTable
              label={t("example")}
              columns={[
                { accessorKey: "name", header: t("name") },
                { accessorKey: "count", header: t("count") },
              ]}
              data={Array.from({ length: 12 }, (_, i) => ({ name: items[i % 2], count: 144 - i * 7 }))}
            />
          </Scroll>
        </Card>
      </div>
    </section>
  );
}
