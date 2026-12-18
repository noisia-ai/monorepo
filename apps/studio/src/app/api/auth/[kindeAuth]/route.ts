import { handleAuth } from "@kinde-oss/kinde-auth-nextjs/server";

import { documentResponse } from "@/lib/navigation/document";

const handle = handleAuth();
export function GET(request: Request, context: { params: Promise<{ kindeAuth: string }> }) {
  return documentResponse(request, () => handle(request, context));
}
