import { documentResponse } from "@/lib/navigation/document";
import {getAuthenticatedAppUser} from "@/lib/auth/session";
import {appSessionAudience} from "@/lib/navigation/app-navigation";
import {framePolicy,readingCopy} from "@/lib/study-preview/continuous";
import {renderExample} from "@/lib/study-preview/render";

export const dynamic = "force-dynamic";
export async function GET(request:Request){
  return documentResponse(request, async () => {
    const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
    const session=await getAuthenticatedAppUser();
    if(!session || appSessionAudience(session.appUser)!=="team")return new Response(null,{status:404,headers});
    const params=new URL(request.url).searchParams;
    const theme=params.get("theme"),lang=params.get("lang");
    if(params.size!==2 || (theme!=="kit" && theme!=="faro") || (lang!=="es-MX" && lang!=="en-US"))
      return new Response(null,{status:400,headers});
    try{
      const {html,policy}=renderExample(lang,theme);
      return new Response(readingCopy(html,true),{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":framePolicy(policy)}});
    }catch{
      return new Response(null,{status:503,headers});
    }
  }, true);
}
