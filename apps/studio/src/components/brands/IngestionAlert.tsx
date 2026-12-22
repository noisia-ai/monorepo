"use client";

import { usePathname } from "next/navigation";
import { UiNotice } from "../ui/UiFeedback";

export function IngestionAlert({ message }: { message: string }) {
  // Operations shows the same warning beside its switch.
  const pathname = usePathname();
  if (pathname?.endsWith("/settings/operations")) return null;
  return <UiNotice tone="warning">{message}</UiNotice>;
}
