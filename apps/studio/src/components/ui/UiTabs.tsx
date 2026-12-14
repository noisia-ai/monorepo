import {UiScrollArea} from "./UiScrollArea";
/**
 * Panels a person switches between. Each tab names the panel it shows (`panelId`); a count beside its name says how
 * much is in it. `dock` floats the tabs at the bottom of a phone, where a thumb reaches; on a wide screen they stay
 * in place.
 */
export function UiTabs<Id extends string>({ label, items, value, onChange, dock = false }: {
  label: string; items: ReadonlyArray<{ id: Id; label: string; panelId: string; count?: number }>; value: Id; onChange: (id: Id) => void; dock?: boolean;
}) {
  return <UiScrollArea axis="x" className={`ui-tabs${dock ? " ui-tabs--dock" : ""}`} role="tablist" aria-label={label}>
    {items.map(item => <button key={item.id} className="ui-tabs__tab" type="button" role="tab" aria-selected={item.id === value} aria-controls={item.panelId} onClick={() => onChange(item.id)}>
      {item.label}{item.count ? <span className="ui-tabs__count">{item.count}</span> : null}
    </button>)}
  </UiScrollArea>;
}
