"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "@/components/ui/UiButton";
import { UiSkeleton } from "@/components/ui/UiEmpty";
import { UiSection, UiSheet } from "@/components/ui/UiSheet";

/** The chrome belongs to the layout. Only the content is waiting for data. */
export function RouteLoadingStatus({ section }: {
  section?: "mentions" | "monitoring" | "topics" | "study";
}) {
  const path = usePathname();
  const router = useRouter();
  const t = useTranslations("App");
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    const timer = setTimeout(() => setLate(true), 60_000);
    return () => clearTimeout(timer);
  }, [path, section]);
  const target = section ?? (path?.endsWith("/listening/topics") ? "topics"
    : path?.endsWith("/listening/mentions") ? "mentions"
    : path?.endsWith("/listening") ? "monitoring" : path?.endsWith("/studies") ? "study" : null);
  return <UiSheet>
    <UiSection><UiSkeleton label={target ? t(`pending.${target}`) : t("loading")} lines={2} /></UiSection>
    {late && <UiSection><UiButton onClick={() => router.refresh()}>{t("loadingRetry")}</UiButton></UiSection>}
    {Array.from({ length: target === "mentions" ? 4 : 2 }, (_, index) =>
      <UiSection key={index}><UiSkeleton lines={target === "mentions" ? 3 : 5} /></UiSection>)}
  </UiSheet>;
}
