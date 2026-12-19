import {catalog} from "@/i18n/catalog";
import {isAppLocale} from "@/i18n/locales";
import {readerMessages} from "@/i18n/reader-messages";

export async function GET(_request:Request,{params}:{params:Promise<{locale:string}>}){
  const {locale}=await params;
  if(!isAppLocale(locale))return new Response(null,{status:404});
  return Response.json(readerMessages(await catalog(locale)),{headers:{"Cache-Control":"public, max-age=0, must-revalidate"}});
}
