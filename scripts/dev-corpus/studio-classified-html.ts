import { build } from "esbuild";
import { resolve } from "node:path";
import { createRequire } from "node:module";

// Run the four actual server pages to the end of the React HTML stream.
// The only synthetic identity lives in this in-memory bundle. The brand,
// workspace, permission and page loaders still use the real Studio pool.
export async function studioHtml() {
  const studio=resolve("apps/studio");
  const out=await build({
    write:false, supported:{"dynamic-import":false}, platform:"node",format:"cjs",bundle:true,jsx:"automatic",
    tsconfig:resolve(studio,"tsconfig.json"),loader:{".css":"empty"},logLevel:"silent",
    plugins:[{name:"scale-session",setup(b){
      // This renderer runs outside Next's request storage. Represent the default team session.
      b.onResolve({filter:/^next\/headers$/},()=>({path:"headers",namespace:"request"}));
      b.onLoad({filter:/.*/,namespace:"request"},()=>({contents:"export async function cookies(){return new Map()}"}));
      b.onResolve({filter:/^(@\/lib\/auth\/guards|next-intl\/server)$/},args=>({path:args.path,namespace:"synthetic"}));
      b.onLoad({filter:/.*/,namespace:"synthetic"},args=>({resolveDir:studio,contents:args.path==="next-intl/server"?
        `import {createTranslator} from "next-intl";import messages from "./messages/en-US.json";
        export async function getLocale(){return "en-US"}
        export async function getTranslations(namespace){return createTranslator({locale:"en-US",messages,namespace})}`:
        `export async function requirePortalUser(){return {appUser:globalThis.scaleActor}}
        export async function hasAppSession(){return Boolean(globalThis.scaleActor)}
        export const requireStudioUser=requirePortalUser;`}));
      b.onResolve({filter:/^next\/dynamic$/},()=>({path:"next/dist/shared/lib/app-dynamic",external:true}));
      b.onResolve({filter:/^next\/image$/},()=>({path:"image",namespace:"next-image"}));
      b.onLoad({filter:/.*/,namespace:"next-image"},()=>({resolveDir:studio,contents:'import * as image from "next/dist/shared/lib/image-external";export default image.default?.default??image.default;'}));
      b.onResolve({filter:/^[^./]/},args=>args.path.startsWith("@/")?undefined:{path:args.path,external:true});
    }}],
    stdin:{loader:"tsx",resolveDir:studio,contents:`
      import {renderToPipeableStream} from 'react-dom/server';
      import {Writable} from 'node:stream';
      import {NextIntlClientProvider} from 'next-intl';
      import {AppRouterContext} from 'next/dist/shared/lib/app-router-context.shared-runtime';
      import {PathnameContext,SearchParamsContext} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
      import messages from './messages/en-US.json';
      import overview from './src/app/(app-brand)/brands/[slug]/page';
      import monitoring from './src/app/(app-workspace)/brands/[slug]/listening/page';
      import mentions from './src/app/(app-workspace)/brands/[slug]/listening/mentions/page';
      import deliverables from './src/app/(app-workspace)/brands/[slug]/studies/page';
      export async function render(name,actor,slug,query={}){
        globalThis.scaleActor=actor;
        const path='/brands/'+slug+({overview:'',monitoring:'/listening',mentions:'/listening/mentions',deliverables:'/studies'})[name];
        const page=await ({overview,monitoring,mentions,deliverables})[name]({params:Promise.resolve({slug}),searchParams:Promise.resolve(query)});
        return new Promise((done,fail)=>{
          let html='';
          const sink=new Writable({write(chunk,_,cb){html+=chunk.toString();cb();}});
          sink.on('error',fail).on('finish',()=>done(html));
          const stream=renderToPipeableStream(<AppRouterContext.Provider value={{}}>
            <PathnameContext.Provider value={path}><SearchParamsContext.Provider value={new URLSearchParams(query)}>
              <NextIntlClientProvider locale="en-US" timeZone="UTC" messages={messages}>{page}</NextIntlClientProvider>
            </SearchParamsContext.Provider></PathnameContext.Provider></AppRouterContext.Provider>,
            {onAllReady(){stream.pipe(sink)},onError(error,info){console.error("SCALE_RENDER",name,info.componentStack?.slice(0,300));fail(error)}});
        });
      }`}
  });
  const exports:Record<string,unknown>={};
  const module={exports};
  const file=resolve(studio,"studio-scale.cjs");
  new Function("require","exports","module","__filename","__dirname",out.outputFiles[0]!.text)(createRequire(file),exports,module,file,studio);
  return module.exports.render as (name:string,actor:unknown,slug:string,query?:Record<string,string>)=>Promise<string>;
}
