import { getLocale } from "next-intl/server";
import { StudioRecovery } from "@/components/StudioRecovery";

export default async function RecoveryPage() {
  return <StudioRecovery locale={await getLocale()} state="unavailable" />;
}
