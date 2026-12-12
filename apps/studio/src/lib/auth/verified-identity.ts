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
