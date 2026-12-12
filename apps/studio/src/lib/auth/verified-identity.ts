type Identity = { issuer: string; subject: string; email: string };
export type Binding = { issuer: string; subject: string; user_id: string };

// Claims come from the authenticated SDK session, never the request body or a decoded browser token.
export function verifiedIdentity(
  user: { id: string; email: string | null } | null,
  claims: { iss?: unknown; sub?: unknown; email?: unknown; email_verified?: unknown } | null,
  configuredIssuer: string | undefined
): Identity | null {
  const issuer = configuredIssuer?.trim().replace(/\/$/u, "");
  if (!issuer || !user?.id || typeof claims?.iss !== "string" || claims.iss.replace(/\/$/u, "") !== issuer
    || claims.sub !== user.id || claims.email_verified !== true || typeof claims.email !== "string") return null;
  const email = claims.email.trim().toLowerCase();
  if (!email || email !== user.email?.trim().toLowerCase()) return null;
  return { subject: user.id, issuer, email };
}

export function matchesBinding(identity: Identity, userId: string | undefined, links: Binding[]) {
  const [link] = links;
  return links.length === 1 && !!link && link.user_id === userId
    && link.subject === identity.subject && link.issuer === identity.issuer;
}

// A stored subject is independent of the current mailbox. Reject ambiguous subjects
// and contradictory claims. Missing optional claims do not unbind an existing user.
export function boundAccount(subject: string, claims: { iss?: unknown; sub?: unknown; email_verified?: unknown } | null,
  configuredIssuer: string | undefined, links: Binding[]) {
  const [link] = links;
  if (!subject || links.length !== 1 || !link || link.subject !== subject) return null;
  if (claims?.sub !== undefined && claims.sub !== subject) return null;
  if (claims?.iss !== undefined && (typeof claims.iss !== "string" || claims.iss.replace(/\/$/u, "") !== link.issuer)) return null;
  const configured = configuredIssuer?.trim().replace(/\/$/u, "");
  return configured && configured !== link.issuer ? null : link.user_id;
}

export async function initialRole(identity: Identity | null, emails: string | undefined, isOpen: () => Promise<boolean>) {
  const eligible = identity?.email && emails?.split(",").some(value => value.trim().toLowerCase() === identity.email);
  return eligible && await isOpen() ? "noisia_admin" as const : "client_viewer" as const;
}
