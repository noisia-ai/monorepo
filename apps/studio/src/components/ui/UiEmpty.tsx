import type { ReactNode } from "react";
import { UiStack } from "./UiSheet";

export function UiEmpty({ children, action, icon }: { children: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return <UiStack gap={2}>{icon}<p className="ui-section__description" role="status">{children}</p>{action}</UiStack>;
}

export function UiSkeleton({ label, ariaLabel, lines = 3 }: { label?: string; ariaLabel?: string; lines?: number }) {
  return <div className="ui-scope ui-skeleton" role={label || ariaLabel ? "status" : undefined} aria-label={ariaLabel} aria-hidden={label || ariaLabel ? undefined : true} aria-busy="true">
    {label && <span className="ui-section__description">{label}</span>}
    {Array.from({ length: lines }, (_, index) => <span key={index} aria-hidden="true" />)}
  </div>;
}
