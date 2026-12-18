import { UiButton, UiLinkButton } from "@/components/ui/UiButton";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiStack, UiSheet, UiSection } from "@/components/ui/UiSheet";

const copy = {
  "en-US": {
    missing: "404 · Page not found",
    unavailable: "This link is unavailable",
    denied: "You don’t have access to this page",
    failed: "This page couldn’t load",
    exit: "Sign out",
    home: "Back to Studio",
    retry: "Try again",
  },
  "es-MX": {
    missing: "404 · Página no encontrada",
    unavailable: "Este enlace no está disponible",
    denied: "No tienes acceso a esta página",
    failed: "No se pudo cargar la página",
    exit: "Cerrar sesión",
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
            <UiPage title={t[state]} subtitle="Noisia Studio">
              <div>
                {retry ? (
                  <UiButton variant="primary" onClick={retry}>
                    {t.retry}
                  </UiButton>
                ) : (
                  <UiLinkButton variant="primary" href={state === "denied" ? "/api/auth/logout" : "/"}>
                    {state === "denied" ? t.exit : t.home}
                  </UiLinkButton>
                )}
              </div>
            </UiPage>
          </UiSection>
        </UiSheet>
      </UiStack>
    </main>
  );
}
