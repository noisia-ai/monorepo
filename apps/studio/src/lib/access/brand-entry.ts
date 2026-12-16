import { authContinuePath } from "@/lib/auth/redirects";
import { appBrandPath, isAppBrandSlug } from "@/lib/navigation/app-navigation";

/** The link selects the destination. Only the verified identity and grants authorize it. */
export function brandEntryPath(slug: string, account: "invited" | "granted") {
  if (!isAppBrandSlug(slug)) throw new Error("Invalid brand address");
  const query = new URLSearchParams({
    post_login_redirect_url: authContinuePath(appBrandPath(slug, "knowledge")),
  });
  return `/api/auth/${account === "invited" ? "register" : "login"}?${query}`;
}
