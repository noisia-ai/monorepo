import { readHealth } from "@/lib/runtime/health";
import { assertStudioUatIdentity } from "@/lib/runtime/uat-identity";

export const dynamic = "force-dynamic";

const coreRequiredEnv = [
  "DATABASE_URL",
  "REDIS_URL",
  "KINDE_CLIENT_ID",
  "KINDE_CLIENT_SECRET",
  "KINDE_ISSUER_URL",
  "KINDE_SITE_URL",
  "KINDE_POST_LOGIN_REDIRECT_URL",
  "KINDE_POST_LOGOUT_REDIRECT_URL",
];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const deep = url.searchParams.get("deep") === "1";
  const configured = coreRequiredEnv.every((key) => process.env[key]?.trim());
  let identity = true;
  try {
    assertStudioUatIdentity();
  } catch {
    identity = false;
  }
  const dependencies = await readHealth();
  const ready = configured && identity && Object.values(dependencies).every((value) => value === "ok");
  const readiness = ready ? "ok" : "degraded";
  // Railway's restart probe and the isolated container only ask if HTTP runs.
  // The external dependency monitor uses ?deep=1 and receives HTTP 503 on failure.
  return Response.json(
    {
      status: deep ? readiness : "ok",
      readiness,
      checks: {
        app: "ok",
        env: configured ? "ok" : "missing",
        uat_identity: identity ? "ok" : "error",
        ...dependencies,
      },
    },
    { status: deep && !ready ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
