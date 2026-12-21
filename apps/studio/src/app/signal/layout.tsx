import type {ReactNode} from "react";
import {StudioMessages} from "@/i18n/StudioMessages";

export default function SignalLayout({children}:{children:ReactNode}) {
  return <StudioMessages scope="workspace">{children}</StudioMessages>;
}
