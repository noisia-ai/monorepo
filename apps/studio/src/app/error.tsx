"use client";

import { useLocale } from "next-intl";
import { StudioRecovery } from "@/components/StudioRecovery";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <StudioRecovery locale={useLocale()} state="failed" retry={reset} />;
}
