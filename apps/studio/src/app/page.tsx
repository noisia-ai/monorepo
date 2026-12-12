import { redirect } from "next/navigation";

import { loginPath } from "@/lib/auth/redirects";
import { defaultAuthenticatedPath } from "@/lib/auth/roles";
import { resolveAuthenticatedAppSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { session } = await resolveAuthenticatedAppSession();

  if (session && session.appUser.status !== "active") redirect("/unauthorized?reason=suspended");
  if (session) {
    redirect(defaultAuthenticatedPath(session.appUser.primaryRole));
  }

  redirect(loginPath("/"));
}
