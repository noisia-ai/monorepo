import Image from "next/image";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiButton, UiLinkButton } from "@/components/ui/UiButton";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiStack, UiSheet, UiSection } from "@/components/ui/UiSheet";

const ProductImage = (Image as typeof Image & {default?: typeof Image}).default ?? Image;

const copy = {
  "en-US": {
    missing: "404 · Page not found",
    unavailable: "This link is unavailable",
    denied: "You don’t have access to this page",
    failed: "This page couldn’t load",
    exit: "Switch accounts",
    help: "Use an account with access or return to your brands.",
    link: "Check the address or return to Studio to find the page.",
    home: "Back to Studio",
    retry: "Try again",
  },
  "es-MX": {
    missing: "404 · Página no encontrada",
    unavailable: "Este enlace no está disponible",
    denied: "No tienes acceso a esta página",
    failed: "No se pudo cargar la página",
    exit: "Cambiar de cuenta",
    help: "Usa una cuenta con acceso o vuelve a tus marcas.",
    link: "Revisa la dirección o busca la página desde Studio.",
    home: "Volver a Studio",
    retry: "Reintentar",
  },
};

export function StudioRecovery({
  locale,
  state,
  retry,
}: {
  locale: string;
  state: "missing" | "unavailable" | "denied" | "failed";
  retry?: () => void;
}) {
  const t = copy[locale === "es-MX" ? "es-MX" : "en-US"];
  return (
    <main className="auth-shell">
      <UiStack narrow>
        <UiSheet>
          <UiSection>
            <ProductImage src="/assets/logos/logo_black.svg" alt="Noisia" width={84} height={29} unoptimized />
            <UiPage title={t[state]} subtitle={state === "denied" ? t.help : state === "failed" ? undefined : t.link}>
              <UiChipRow>
                {retry ? (
                  <UiButton variant="primary" onClick={retry}>
                    {t.retry}
                  </UiButton>
                ) : (
                  <UiLinkButton variant="primary" href="/">
                    {t.home}
                  </UiLinkButton>
                )}
                {state === "denied" && <UiLinkButton href="/api/auth/logout">{t.exit}</UiLinkButton>}
              </UiChipRow>
            </UiPage>
          </UiSection>
        </UiSheet>
      </UiStack>
    </main>
  );
}
