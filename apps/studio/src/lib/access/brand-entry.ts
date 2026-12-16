import { authContinuePath } from "@/lib/auth/redirects";
import { appBrandPath, isAppBrandSlug } from "@/lib/navigation/app-navigation";

/** The hint only pre-fills Kinde. Verified identity, grants and the page guard
 * still decide access. A registration link never contains a grant or a role. */
export function brandEntryPath(slug: string, email: string, account: "invited" | "granted") {
  if (!isAppBrandSlug(slug)) throw new Error("Invalid brand address");
  const query = new URLSearchParams({
    login_hint: email,
    post_login_redirect_url: authContinuePath(appBrandPath(slug, "knowledge")),
  });
  return `/api/auth/${account === "invited" ? "register" : "login"}?${query}`;
}
