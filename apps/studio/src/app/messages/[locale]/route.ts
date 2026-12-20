import {catalog} from "@/i18n/catalog";
import {isAppLocale} from "@/i18n/locales";
import {readerMessages} from "@/i18n/reader-messages";
import {documentResponse} from "@/lib/navigation/document";

export async function GET(request:Request,{params}:{params:Promise<{locale:string}>}){
  return documentResponse(request,async()=>{
    const {locale}=await params;
    if(!isAppLocale(locale))return new Response(null,{status:404});
    return Response.json(readerMessages(await catalog(locale),locale),{headers:{
      "Cache-Control":"public, max-age=0, must-revalidate",
      Vary:"Sec-Fetch-Mode, Sec-Fetch-Dest, Accept"
    }});
  });
}
