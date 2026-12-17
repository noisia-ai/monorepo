import { cookies } from "next/headers";

// Webpack aliases the identity SDK only in the disposable copy of Studio.
// No roles come from the browser. Studio resolves them from the migrated DB.
export function getKindeServerSession() {
  const identity = async () => {
    const name = (await cookies()).get("journey")?.value;
    if (!/^(team|admin|reader)-[a-z0-9]+$/.test(name ?? "")) return null;
    return { id: name, email: name + "@example.invalid", given_name: "Demo", family_name: "Journey" };
  };
  return {
    getAccessTokenRaw: async () =>
      (await identity())
        ? "test." +
          Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url") +
          ".test"
        : null,
    isAuthenticated: async () => !!(await identity()),
    getUser: identity,
    getOrganization: async () => null,
    getRoles: async () => [],
    getIdToken: async () => {
      const who = await identity();
      return { iss: process.env.KINDE_ISSUER_URL, sub: who?.id, email: who?.email, email_verified: true };
    },
  };
}
export const handleAuth = () => () => new Response(null, { status: 404 });
