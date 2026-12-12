import type { NoisiaCanonicalRole, NoisiaPrimaryRole, NoisiaUserType } from "@noisia/types";

export const canonicalRoles = [
  "noisia_admin",
  "analyst",
  "client_admin",
  "client_viewer"
] as const satisfies NoisiaCanonicalRole[];

const legacyRoleAliases: Record<string, NoisiaCanonicalRole> = {
  founder: "noisia_admin",
  admin: "noisia_admin",
  kam: "noisia_admin",
  insights_manager: "analyst",
  ux_data_specialist: "analyst",
  brand_manager: "client_admin",
  client_owner: "client_admin",
  agency_insights: "client_viewer"
};

export const roleLabels: Record<NoisiaCanonicalRole, string> = {
  noisia_admin: "Noisia admin",
  analyst: "Analista",
  client_admin: "Cliente admin",
  client_viewer: "Cliente lector"
};

export function normalizeRole(role: string | null | undefined): NoisiaCanonicalRole | null {
  if (!role) return null;
  const normalized = role.trim().toLowerCase();
  if ((canonicalRoles as readonly string[]).includes(normalized)) {
    return normalized as NoisiaCanonicalRole;
  }
  return legacyRoleAliases[normalized] ?? null;
}

// A verified sign-in alone grants no organization or administrative capability.
export function bootstrapRoleForEmail(_email: string): NoisiaCanonicalRole {
  return "client_viewer";
}

export function getUserType(role: NoisiaPrimaryRole | string): NoisiaUserType {
  const canonical = normalizeRole(role) ?? "client_viewer";
  return isInternalRole(canonical) ? "noisia_internal" : "client";
}

export function isInternalRole(role: string) {
  const canonical = normalizeRole(role);
  return canonical === "noisia_admin" || canonical === "analyst";
}

export function canAccessStudio(role: string) {
  return isInternalRole(role);
}

export function canAccessPortal(role: string) {
  return Boolean(normalizeRole(role));
}

// Sólo Noisia admin gestiona el equipo (invitar, cambiar rol, suspender).
export function canManageTeam(role: string) {
  return normalizeRole(role) === "noisia_admin";
}

export function canCreateBrandOrTheme(role: string) {
  const canonical = normalizeRole(role);
  return canonical === "noisia_admin" || canonical === "analyst";
}

export function canManageCorpus(role: string) {
  const canonical = normalizeRole(role);
  return canonical === "noisia_admin" || canonical === "analyst";
}

export function canApproveAnalysis(role: string) {
  const canonical = normalizeRole(role);
  return canonical === "noisia_admin" || canonical === "analyst";
}

export function canViewClientOutputs(role: string) {
  return Boolean(normalizeRole(role));
}

// Where a signed-in person lands in the single app: the team on the list of
// clients, a client on the list of its brands.
export function defaultAuthenticatedPath(role: string) {
  return canAccessStudio(role) ? "/clients" : "/brands";
}

export function brandAccessLevelForRole(role: string) {
  const canonical = normalizeRole(role);
  if (canonical === "client_admin") return "comment";
  if (canonical === "client_viewer") return "read";
  if (canonical === "noisia_admin" || canonical === "analyst") return "admin";
  return "read";
}

export function displayRole(role: string) {
  const canonical = normalizeRole(role);
  return canonical ? roleLabels[canonical] : role;
}
