import type { ReactNode } from "react";
import { UiStack } from "./UiSheet";

export function UiEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <UiStack gap={2}><p className="ui-section__description" role="status">{children}</p>{action}</UiStack>;
}

export function UiSkeleton({ label, lines = 3 }: { label?: string; lines?: number }) {
  return <div className="ui-scope ui-skeleton" role={label ? "status" : undefined} aria-hidden={label ? undefined : true} aria-busy="true">
    {label && <span className="ui-section__description">{label}</span>}
    {Array.from({ length: lines }, (_, index) => <span key={index} aria-hidden="true" />)}
  </div>;
}
