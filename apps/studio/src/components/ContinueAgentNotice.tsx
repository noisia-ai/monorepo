"use client";

import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { UiButton } from "./ui/UiButton";
import { UiNotice } from "./ui/UiFeedback";

export function ContinueAgentNotice({ feature }: { feature: "connectors" | "questions" }) {
  const { pending } = useFormStatus();
  const t = useTranslations("BrandQuestions");
  return (
    <UiNotice tone="warning">
      {t(feature === "questions" ? "clientPause" : "sourcePause")}{" "}
      <UiButton type="submit" busy={pending}>{t("continue")}</UiButton>
    </UiNotice>
  );
}
