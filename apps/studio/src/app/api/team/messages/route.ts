import {catalog} from "@/i18n/catalog";
import {isAppLocale} from "@/i18n/locales";
import {getAuthenticatedAppUser} from "@/lib/auth/session";
import {isInternalRole} from "@/lib/auth/roles";
import {unauthorized,forbidden} from "@/lib/api/responses";

export async function GET(request:Request){
  const session=await getAuthenticatedAppUser();
  if(!session)return unauthorized();
  if(session.appUser.userType!=="noisia_internal" || !isInternalRole(session.appUser.primaryRole))return forbidden();
  const locale=new URL(request.url).searchParams.get("locale");
  if(!isAppLocale(locale))return new Response(null,{status:404});
  return Response.json(await catalog(locale),{headers:{"Cache-Control":"private, no-store",Vary:"Cookie"}});
}
