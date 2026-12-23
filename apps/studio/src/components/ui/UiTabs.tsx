import {UiSelectField} from "./primitives/inputs";
import {UiScrollArea} from "./UiScrollArea";
/**
 * Panels a person switches between. Each tab names the panel it shows (`panelId`); a localized count or availability label beside its name says how
 * much is in it. `dock` floats the tabs at the bottom of a phone, where a thumb reaches; on a wide screen they stay
 * in place.
 */
export function UiTabs<Id extends string>({ label, items, value, onChange, compact = false, dock = false }: {
  label: string; items: ReadonlyArray<{ id: Id; label: string; panelId: string; tabId?: string; count?: number | string }>; value: Id; onChange: (id: Id) => void; dock?: boolean; compact?: boolean;
}) {
  const tabs = <UiScrollArea axis="x" className={`ui-tabs${dock ? " ui-tabs--dock" : ""}`} role="tablist" aria-label={label}>
    {items.map((item,index) => <button data-ui-control="UiTabs" id={item.tabId} key={item.id} className="ui-tabs__tab" type="button" role="tab" aria-selected={item.id === value} aria-controls={item.panelId} tabIndex={item.id === value ? 0 : -1}
      onKeyDown={event => {
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
          : event.key === "ArrowRight" ? (index + 1) % items.length
          : event.key === "ArrowLeft" ? (index + items.length - 1) % items.length : null;
        if (next === null) return;
        event.preventDefault();
        event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        onChange(items[next]!.id);
      }} onClick={() => onChange(item.id)}>
      {item.label}{item.count ? <span className="ui-tabs__count">{item.count}</span> : null}
    </button>)}
  </UiScrollArea>;
  if (!compact) return tabs;
  return <>
    <div className="tw:md:hidden">
      <UiSelectField hideLabel label={label} value={value}
        options={items.map(item => ({value:item.id, label:item.count ? item.label + " (" + item.count + ")" : item.label}))}
        onChange={id => {const tab = items.find(item => item.id === id); if(tab) onChange(tab.id);}} />
    </div>
    <div className="tw:hidden tw:md:block">{tabs}</div>
  </>;
}
