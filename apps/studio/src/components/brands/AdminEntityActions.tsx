"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Icon } from "@/components/ui/Icon";
import { UiButton, UiStack, UiNotice, UiChipRow } from "@/components/ui";
import { Overlay } from "@/components/ui/primitives/surfaces";
import { WorkspaceConfirmDialog } from "@/components/workspace/WorkspaceShell";

export function DeleteBrandButton({
  brandId,
  brandName,
  compact = false,
}: {
  brandId: string;
  brandName: string;
  compact?: boolean;
}) {
  const t = useTranslations("AdminActions");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);

  async function remove() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/brands/${brandId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("deleteBrandError"));
      if (json?.mode === "deleted") {
        router.push("/brands");
        router.refresh();
        return;
      }
      setMessage({ tone: "warn", text: json?.message ?? t("brandArchived") });
      router.refresh();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("deleteBrandError") });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  return (
    <UiStack gap={2}>
      <UiButton
        variant="danger"
        disabled={busy}
        icon={compact ? "close" : undefined}
        onClick={() => setConfirmOpen(true)}
      >
        {busy ? t("deleting") : t("deleteBrand")}
      </UiButton>
      <Overlay
        kind="dialog"
        title={t("deleteBrandTitle")}
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!busy) setConfirmOpen(next);
        }}
        footer={
          <UiChipRow>
            <UiButton disabled={busy} onClick={() => setConfirmOpen(false)}>
              {t("confirmCancel")}
            </UiButton>
            <UiButton variant="danger" disabled={busy} onClick={() => void remove()}>
              {t("confirmDelete")}
            </UiButton>
          </UiChipRow>
        }
      >
        {t("deleteBrandConfirm", { name: brandName })}
      </Overlay>
      {message ? (
        <UiNotice tone={message.tone === "error" ? "error" : "warning"}>{message.text}</UiNotice>
      ) : null}
    </UiStack>
  );
}
