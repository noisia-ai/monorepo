"use client";
import {useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import {example} from "@/lib/study-preview/example";
import {UiPage} from "./primitives/surfaces";
import {UiSheet,UiSection,UiStack} from "./UiSheet";
import {UiTabs} from "./UiTabs";
import {UiPresentation} from "./UiPresentation";
import {UiLinkButton} from "./UiButton";

export function StudyExample(){
  const t=useTranslations("StudyExample");
  const language=useLocale()==="es-MX"?"es-MX":"en-US";
  const pages=example(language);
  const [theme,select]=useState<"kit"|"faro">("kit");
  const [index,go]=useState(0);
  const page=pages[index]!;
  return <UiPage title={t("title")} subtitle={t("fiction")}
    actions={<UiLinkButton href="/ui">{t("gallery")}</UiLinkButton>}>
    <UiStack>
      <UiSection title={t("theme")}>
        <UiTabs label={t("theme")} items={([ "kit","faro" ] as const).map(id=>({id,label:t(id),panelId:"study"}))}
          value={theme} onChange={select}/>
      </UiSection>
      <div role="tabpanel" id="study" aria-label={t(theme)}>
        <UiSheet>
          <UiSection>
            <UiPresentation key={theme} src={"/ui/study/render?theme="+theme+"&lang="+language}
              title={t("title")} index={index} onPage={go} count={pages.length}
              words={{previous:t("previous"),next:t("next"),position:t("position",{page:index+1,total:pages.length}),error:t("error")}}/>
          </UiSection>
          <UiSection title={page.title}><UiStack>{page.text.map(text=><p key={text}>{text}</p>)}</UiStack></UiSection>
        </UiSheet>
      </div>
    </UiStack>
  </UiPage>;
}
