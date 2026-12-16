// Real team home, with data and identity supplied by the browser test bundle.
import {createRoot} from "react-dom/client";
import {NextIntlClientProvider} from "next-intl";
import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {PathnameContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import {AppShell} from "../apps/studio/src/components/workspace/AppShell";
import {buildAppNavigation} from "../apps/studio/src/lib/navigation/app-navigation";
import {BrandOverview} from "../apps/studio/src/components/brands/BrandOverview";
import es from "../apps/studio/messages/es-MX.json";

const nav=buildAppNavigation({role:"noisia_admin",brand:{name:"Tienda de prueba",slug:"demo"}});
void BrandOverview({id:"brand",slug:"demo",organizationId:"org",organizationName:"Organización de prueba",organizationSlug:"example",name:"Tienda de prueba",workspace:{id:"workspace",slug:"demo",status:"active"}}).then(content=>{
  createRoot(document.getElementById("root")!).render(<AppRouterContext.Provider value={{}}>
    <PathnameContext.Provider value={location.pathname}>
      <NextIntlClientProvider locale="es-MX" messages={es} timeZone="UTC">
        <AppShell navigation={nav} user={{email:"actor@example.invalid",fullName:"Demo"}}>{content}</AppShell>
      </NextIntlClientProvider>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>);
});
