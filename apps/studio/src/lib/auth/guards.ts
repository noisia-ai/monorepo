import { cache } from "react";
import { redirect } from "next/navigation";

import { canAccessPortal, canAccessStudio } from "@/lib/auth/roles";
import { loginPath, sessionRefreshPath } from "@/lib/auth/redirects";
import { hasActiveAppAccess, resolveAuthenticatedAppSession as resolveSession } from "@/lib/auth/session";

const resolveAuthenticatedAppSession = cache(resolveSession);

// Layouts have no search parameters. Without a session only the page knows where to return.
export async function hasAppSession() {
  return Boolean((await resolveAuthenticatedAppSession()).session);
}

export async function requireStudioUser(next: string) {
  const { lifecycle, session } = await resolveAuthenticatedAppSession();

  if (!session) {
    if (lifecycle === "refresh_required") {
      redirect(sessionRefreshPath(next));
    }
    redirect(loginPath(next));
  }

  if (session.appUser.status === "suspended") {
    redirect(`/unauthorized?reason=suspended`);
  }

  if (!hasActiveAppAccess(session.appUser) || !canAccessStudio(session.appUser.primaryRole)) {
    redirect(`/unauthorized?next=${encodeURIComponent(next)}`);
  }

  return session;
}

export async function requirePortalUser(next = "/portal") {
  const { lifecycle, session } = await resolveAuthenticatedAppSession();

  if (!session) {
    if (lifecycle === "refresh_required") {
      redirect(sessionRefreshPath(next));
    }
    redirect(loginPath(next));
  }

  if (session.appUser.status === "suspended") {
    redirect(`/unauthorized?reason=suspended`);
  }

  if (!hasActiveAppAccess(session.appUser) || !canAccessPortal(session.appUser.primaryRole)) {
    redirect(`/unauthorized?next=${encodeURIComponent(next)}`);
  }

  return session;
}
