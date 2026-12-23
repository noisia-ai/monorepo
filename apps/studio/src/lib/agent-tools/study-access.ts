import { featureEnabled } from "../business-features";
import { managedSettings } from "./managed-transport";
import { digest } from "./contract";

type Lookup = (profile: "estudio" | "cliente") => ReturnType<typeof managedSettings>;

// A server action revalidates the exact client configuration it observed.
// The page gets capabilities only, never a price or provider identity.
export function studyAccess(team: boolean, lookup: Lookup = managedSettings) {
  const read = (profile: "estudio" | "cliente") => {
    try {
      return digest(lookup(profile));
    } catch {
      return undefined;
    }
  };
  return {
    ask: !!read(team ? "estudio" : "cliente"),
    release: team ? read("cliente") : undefined,
  };
}

export async function briefChatAccess(organization:string|null,enabled=featureEnabled,lookup:Lookup=managedSettings){
  if(!organization || !studyAccess(false,lookup).ask)return false;
  return enabled("questions",organization);
}
