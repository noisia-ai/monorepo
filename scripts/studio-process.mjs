import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {build} from "esbuild";

function geometry(){
  const main=document.querySelector(".workspace-shell__main");
  const issues=[];
  if(document.documentElement.scrollWidth!==innerWidth||main.scrollWidth>main.clientWidth+1) issues.push("page width");
  const cards="article,section,.ui-sheet,.ui-section";
  for(const node of main.querySelectorAll("*")){
    const r=node.getBoundingClientRect();
    if(!r.width||!r.height||node.closest("svg,[hidden]")||getComputedStyle(node).visibility==="hidden")continue;
    const key=node.tagName+"."+node.className;
    if(node.matches(cards)){
      if(r.width<160)issues.push("width "+key+" "+r.width);
      for(let next=node.nextElementSibling;next;next=next.nextElementSibling){
        if(!next.matches(cards))continue;
        const b=next.getBoundingClientRect();
        if(Math.min(b.right,r.right)-Math.max(b.left,r.left)>1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>1)
          issues.push("overlap "+key+" "+next.className);
      }
    }
    if(r.right>innerWidth+1){
      let parent=node.parentElement;
      while(parent&&parent!==main&&!["auto","scroll"].includes(getComputedStyle(parent).overflowX))parent=parent.parentElement;
      if(!parent||parent===main)issues.push("overflow "+key);
    }
  }
  return issues;
}

export function processChecks({browser,origin,studio,css,output}, {name,entry,fixture,mocks={},verify,widths=[375,390,1440],roles=["client","team"]}){
  let bundle;
  const compile=()=>build({
    bundle:true,write:false,platform:"browser",jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
    define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
    plugins:[{name:"offline-process",setup(builder){
      const replacements={"@/app/actions/locale":"export async function setUserLocaleAction(){}",...mocks};
      builder.onResolve({filter:/./},({path})=>Object.hasOwn(replacements,path)?{path,namespace:"process"}:undefined);
      builder.onLoad({filter:/.*/,namespace:"process"},({path})=>({contents:replacements[path],resolveDir:studio}));
    }}],
    stdin:{loader:"tsx",resolveDir:studio,contents:`
      import {createRoot} from "react-dom/client";
      import {NextIntlClientProvider} from "next-intl";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {PathnameContext,SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
      import {AppShell} from "@/components/workspace/AppShell";
      import {buildAppNavigation} from "@/lib/navigation/app-navigation";
      import es from "./messages/es-MX.json";
      const audience=location.search.includes("team")?"team":"client";
      const nav=buildAppNavigation({role:audience==="team"?"noisia_admin":"client_admin",brand:{name:"Tienda de prueba",slug:"demo"}});
      const render=content=>createRoot(document.getElementById("root")).render(
        <AppRouterContext.Provider value={{push:href=>{window.lastPush=href;if(!window.capturePush)location.assign(href);},refresh:()=>{}}}>
        <PathnameContext.Provider value={location.pathname}><SearchParamsContext.Provider value={new URLSearchParams(location.search)}>
          <NextIntlClientProvider locale="es-MX" messages={es} timeZone="UTC">
            <AppShell navigation={nav} user={{email:"actor@example.invalid",fullName:"Demo"}}>{content}</AppShell>
          </NextIntlClientProvider>
        </SearchParamsContext.Provider></PathnameContext.Provider></AppRouterContext.Provider>);
      ${fixture}
    `}
  });
  for(const role of roles)for(const width of widths)test(`Process ${name} ${role} ${width}`,{timeout:45000},async t=>{
    const mobile=width<768;
    const context=await browser.newContext({viewport:{width,height:mobile?812:900},hasTouch:mobile,isMobile:mobile,serviceWorkers:"block"});
    t.after(()=>context.close());
    const page=await context.newPage();
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(5500);
    bundle??=compile();
    const js=(await bundle).outputFiles[0].text.replaceAll("__toESM(require_image(), 1)","require_image()");
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      if(u.pathname===entry)return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/process.js"></script></body></html>`});
      if(u.pathname==="/process.js")return route.fulfill({contentType:"text/javascript",body:js});
      if(/^\/(fonts\/[\w-]+\.(ttf|woff2)|assets\/logos\/logo_black\.svg)$/.test(u.pathname))return route.fulfill({path:join(studio,"public",u.pathname)});
      return route.abort();
    });
    const main=page.locator(".workspace-shell__main");
    const capture=async state=>{
      await page.waitForTimeout(420);
      await main.locator(".ui-skeleton:visible,[aria-busy=true]:visible").first().waitFor({state:"hidden"});
      for(let i=0;i<50;i++){
        await main.evaluate((el,i)=>el.scrollTo({top:i*(el.clientHeight-80),behavior:"instant"}),i);
        await page.waitForTimeout(80);
        await page.screenshot({path:join(output,`${name}-${role}-${width}-${state}-${i}.png`)});
        assert.deepEqual(await page.evaluate(geometry),[]);
        // WebKit can report the previous offset in the same task as scrollTo.
        if(await main.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<2))break;
        assert.ok(i<49);
      }
      await main.evaluate(el=>el.scrollTop=0);
    };
    await page.goto(origin+entry+"?"+role);
    await main.waitFor().catch(e=>{throw errors.length?new Error(errors.join(" ")):e;});
    await page.evaluate(()=>document.fonts.ready);
    await capture("start");
    await verify({page,main,capture,role,width,press:el=>mobile?el.tap():el.click()});
    assert.deepEqual(errors,[]);
  });
}
