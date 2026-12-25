import {cache,type ReactNode} from "react";
import {StudioMessages} from "@/i18n/StudioMessages";
import {requireBrandAccess} from "@/lib/auth/app-guards";

// The nested dictionary and the shell share the same request-local guard.
export const brandFrame=cache(requireBrandAccess);

export function sectionDictionary(scope:"settings"|"sources"|"studies"){
  return async function SectionLayout({children,params}:{children:ReactNode;params:Promise<{slug:string}>}){
    const frame=await brandFrame((await params).slug);
    if (!frame) return children;
    const {session}=frame;
    return <StudioMessages scope={scope} user={session.appUser}>{children}</StudioMessages>;
  };
}
