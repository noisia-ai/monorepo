import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { appSessionAudience } from "@/lib/navigation/app-navigation";
import { documentResponse } from "@/lib/navigation/document";
import { galleryDocument } from "@/lib/study-page/gallery";
import { documentPolicy, galleryRenderEnabled } from "@/lib/study-page/policy";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
  const unavailable = (status:number) => documentResponse(request,async()=>new Response(null,{status,headers}));
  if (!galleryRenderEnabled()) return unavailable(404);
  try {
    const session=await getAuthenticatedAppUser();
    if (!session || appSessionAudience(session.appUser)!=="team") return unavailable(404);
    const params=new URL(request.url).searchParams;
    const lang=params.get("lang"), mode=params.get("mode"), example=params.get("example");
    if (params.size!==3 || (lang!=="en-US" && lang!=="es-MX") || (mode!=="print" && mode!=="read") ||
      (example!=="study" && example!=="library")) return unavailable(400);
    const html=await galleryDocument(lang,mode,example==="library");
    return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8",
      "Content-Security-Policy":documentPolicy+"; frame-ancestors 'self'; sandbox"}});
  } catch { return unavailable(503); }
}
