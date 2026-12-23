import assert from "node:assert/strict";
import {readFileSync,cpSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {build} from "esbuild";
import {require as tsRequire} from "tsx/cjs/api";

export function checkStudyPreview({browser,studio,output,css,origin}){
  const {renderExample,fillFragment,resolveStudyTheme,renderTriggersAndBarriers}=tsRequire(join(studio,"src/lib/study-preview/render.ts"),import.meta.url);
  test("Studio renders without the authoring workspace and rejects a modified snapshot",t=>{
    const scratch=mkdtempSync(join(tmpdir(),"studio-deck-"));
    t.after(()=>rmSync(scratch,{recursive:true,force:true}));
    const standalone=join(scratch,"apps/studio");
    for(const dir of ["study-kit","public/fonts"])
      cpSync(join(studio,dir),join(standalone,dir),{recursive:true});
    assert.deepEqual(renderExample("es-MX","kit",standalone).manifest,renderExample("es-MX","kit",studio).manifest);
    writeFileSync(join(standalone,"study-kit/engine/deck.css"),"");
    assert.throws(()=>renderExample("es-MX","kit",standalone),/study_kit_version_mismatch/u);
  });
  test("Study builder locks content and resources independently of the theme",()=>{
    const standard=renderExample("en-US","kit",studio);
    const themed=renderExample("en-US","faro",studio);
    assert.equal(standard.manifest.document,themed.manifest.document);
    assert.notEqual(standard.manifest.html,themed.manifest.html);
    assert.deepEqual(themed.manifest,renderExample("en-US","faro",studio).manifest);
    assert.throws(()=>resolveStudyTheme({revision:1,values:{logo:"https://example.test/image"}}));
    assert.throws(()=>resolveStudyTheme({revision:2,values:{css:"body{}"}}));
    assert.equal(resolveStudyTheme({revision:1,values:{icons:"delivery"}},{revision:2,values:{logo:"faro"}}).icons,"delivery");
    assert.equal(fillFragment("{{TITLE}}",{TITLE:"<script>"}),"&lt;script&gt;");
    assert.throws(()=>fillFragment("{{TITLE}}",{}));
    const {example}=tsRequire(join(studio,"src/lib/study-preview/example.ts"),import.meta.url);
    const input={language:"es-MX",revision:2,pages:example("es-MX")};
    assert.equal(renderTriggersAndBarriers(input,[],studio).manifest.revision,2);
    input.pages[0].fields.PRIVATE_NOTE="blocked";
    assert.throws(()=>renderTriggersAndBarriers(input,[],studio),/unexpected_study_field/u);
    assert.doesNotMatch(themed.html,/una marca lo mueve|\{\{[A-Z_]+\}\}/u);
  });
  test("The frame itself checks the team session before rendering any asset",async()=>{
    const fixture=await build({bundle:true,write:false,platform:"node",format:"esm",tsconfig:join(studio,"tsconfig.json"),
      define:{"process.cwd":'testRoot'},
      banner:{js:"const testRoot=()=>"+JSON.stringify(studio)+";"},
      stdin:{resolveDir:studio,contents:`export {GET} from "./src/app/(app)/ui/study/render/route";
        export {asUser} from "@/lib/auth/session";`},
      plugins:[{name:"fixture",setup(b){
        b.onResolve({filter:/^@\/lib\/auth\/session$/},()=>({path:"viewer",namespace:"fixture"}));
        b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:`let user=null;
          export const asUser=data=>{user=data;};
          export const getAuthenticatedAppUser=async()=>user?{appUser:user}:null;`}));
      }}]});
    const api=await import("data:text/javascript;base64,"+Buffer.from(fixture.outputFiles[0].contents).toString("base64"));
    const request=()=>api.GET(new Request(origin+"/ui/study/render?theme=kit&lang=es-MX"));
    assert.equal((await request()).status,404);
    api.asUser({userType:"client",primaryRole:"client_admin"});
    assert.equal((await request()).status,404);
    api.asUser({userType:"noisia_internal",primaryRole:"analyst"});
    const result=await request();
    assert.equal(result.status,200);
    assert.equal(result.headers.get("Cache-Control"),"private, no-store");
    assert.match(result.headers.get("Content-Security-Policy"),/sandbox allow-scripts;/u);
    assert.equal((await api.GET(new Request(origin+"/ui/study/render?theme=kit&lang=en-US&brand=1"))).status,400);
    api.asUser(null);
    assert.equal((await request()).status,404);
  });

  test("Online study keeps the sealed edition and removes private metadata",()=>{
    const {freezeExample,present,command}=tsRequire(join(studio,"src/lib/study-preview/publication.ts"),import.meta.url);
    const edition=freezeExample("en-US","kit",studio);
    const view=present({kind:"reader",edition});
    assert.deepEqual(Object.keys(view).sort(),["html","kind","pages"]);
    assert.deepEqual(Object.keys(view.pages[0]).sort(),["text","title"]);
    assert.deepEqual(view,present({kind:"reader",edition:freezeExample("en-US","kit",studio)}));
    assert.equal(present({kind:"reader",edition:{...edition,snapshot:Buffer.from("changed")}}),null);
    assert.equal(command.safeParse({op:"publish",team:true,theme:"kit"}).success,false);
    assert.equal(command.safeParse({op:"read",recipient:"other"}).success,false);
    assert.doesNotMatch(JSON.stringify(view),/sample_size|kappa|micro_usd|run_id|workspace_id|analysis_id|coverage_internal|processed_count|prompt_text/u);
  });

  test("Online study reads the four pages and handles a withdrawn grant",{timeout:90000},async()=>{
    const {freezeExample,present}=tsRequire(join(studio,"src/lib/study-preview/publication.ts"),import.meta.url);
    const bundle=await build({bundle:true,write:false,jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
      define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
      stdin:{resolveDir:studio,loader:"tsx",contents:`
        import {createRoot} from "react-dom/client";
        import {NextIntlClientProvider} from "next-intl";
        import en from "./messages/en-US.json";
        import es from "./messages/es-MX.json";
        import {OnlineStudy} from "./src/components/OnlineStudy";
        const lang=document.documentElement.lang;
        createRoot(document.getElementById("root")).render(
          <NextIntlClientProvider messages={lang==="es-MX"?es:en} locale={lang} timeZone="UTC">
            <OnlineStudy team={location.pathname==="/team"} act={window.action}/>
          </NextIntlClientProvider>);
      `}});
    for(const width of [1440,390]){
      const touch=width===390,lang=touch?"es-MX":"en-US";
      const page=await browser.newPage({viewport:{width,height:touch?844:980},isMobile:touch,hasTouch:touch});
      page.setDefaultTimeout(8000);
      const token="x".repeat(43);
      const errors=[];
      const example=process.env.STUDIO_CLIP_EXAMPLE;
      let edition=null,granted=false,include=false,justPublished=false;
      await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{
        writeText:async value=>{window.copied=value;}
      }}));
      const catalog={kind:"catalog",studies:[{id:"example",name:"Gallery edition"}]};
      await page.exposeFunction("action",cmd=>{
        if(cmd.op==="catalog"){
          assert.equal(edition,null);
          return catalog;
        }
        if(cmd.op==="publication" || cmd.op==="read"){
          const team=cmd.op==="publication";
          if(team){
            assert.equal(cmd.token,undefined);
            if(justPublished)assert.equal(cmd.publicationStudy,"example");
            justPublished=false;
          }else if(!granted||cmd.token!==token)return null;
          if(!edition)return team?catalog:null;
          const {readingCopy}=tsRequire(join(studio,"src/lib/study-preview/continuous.ts"),import.meta.url);
          const reader=present({kind:"reader",edition,...(team?{legacyStudy:"example"}:{})});
          if(example){
            reader.pages[0].links=[];
            if(!cmd.token||include)reader.clip={source:"a".repeat(64),state:"ready"};
          }
          return {...reader,html:readingCopy(reader.html)};
        }
        if(cmd.op==="select")return {kind:"preview",number:1,revision:"gallery",study:"example",changes:{},reader:present({kind:"reader",edition:freezeExample(lang,"kit",studio)})};
        if(cmd.op==="publish"){
          assert.equal(cmd.study,"example");
          edition=freezeExample(lang,"kit",studio);
          justPublished=true;
        }
        if(cmd.op==="share" || cmd.op==="revoke" || cmd.op==="withdraw")assert.equal(cmd.publicationStudy,"example");
        if(example && cmd.op==="download" && cmd.format==="clip" && (!cmd.token||granted&&include&&cmd.token===token))
          return {kind:"download",format:"clip",file:readFileSync(example).toString("base64")};
        if(cmd.op==="share"){include=!!cmd.clip;granted=true;return {kind:"link",token};}
        if(cmd.op==="revoke")granted=false;
        if(cmd.op==="withdraw")edition=null;
        return {kind:"done"};
      });
      page.on("pageerror",e=>errors.push(e.message));
      page.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,160));});
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        if(url.protocol==="blob:" && url.origin===origin)return route.continue();
        if(url.origin!==origin || url.href.includes(token)){errors.push("Unexpected request");return route.abort();}
        if(url.pathname==="/preview.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
        if(/^\/fonts\/[\w-]+\.(woff2|ttf)$/u.test(url.pathname))return route.fulfill({path:join(studio,"public",url.pathname)});
        return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/preview.js"></script></body></html>`});
      });
      const click=locator=>touch?locator.tap():locator.click();
      const button=name=>page.getByRole("button",{name,exact:true});
      const shot=async name=>{
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        await page.screenshot({fullPage:true,path:join(output,`online-${width}-${name}.png`)});
      };
      try{
        await page.goto(origin+"/team");
        await click(button("Gallery edition"));
        await click(button(touch?"Publicar revisión":"Publish revision"));
        await page.getByRole("textbox").fill("reader@example.test");
        if(example)await click(page.getByText(touch?"Incluir el clip en este enlace":"Include the clip in this link"));
        await click(button(touch?"Crear enlace":"Create link"));
        await click(button(touch?"Copiar enlace":"Copy link"));
        assert.equal(await page.evaluate(()=>window.copied),origin+"/team#"+token);
        await shot("share");
        await page.goto(origin+"/viewer#"+token);
        if(example){
          await click(button("Clip"));
          const player=page.locator("video");
          await player.waitFor();
          await player.scrollIntoViewIfNeeded();
          await player.evaluate(async el=>{
            await el.play();
            await new Promise((resolve,reject)=>{
              el.onseeked=resolve;
              el.onerror=reject;
              el.currentTime=12;
            });
            el.pause();
          });
          assert.deepEqual(await player.evaluate(el=>[el.videoWidth,el.videoHeight,Math.round(el.duration)]),[1080,1920,30]);
          await player.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          await page.waitForTimeout(450);
          await page.screenshot({path:join(output,"clip-"+width+".png")});
          await click(button(touch?"Cerrar clip":"Close clip"));
          assert.equal(await player.count(),0);
        }
        const next=button(touch?"Siguiente":"Next");
        for(let pageNo=1;pageNo<=4;pageNo++){
          await page.getByText(pageNo+(touch?" de 4":" of 4"),{exact:true}).waitFor();
          await page.waitForTimeout(550);
          if(pageNo===2){
            const deck=page.frameLocator("iframe").locator("deck-stage");
            await click(button(touch?"Miniaturas":"Thumbnails"));
            await page.frameLocator("iframe").locator("deck-stage[data-grid]").waitFor();
            // The embedded reader can acknowledge the first command before
            // WebKit has delivered the frame load event.
            await page.locator("iframe").dispatchEvent("load");
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            assert.equal(await deck.getAttribute("data-grid"),"");
            await page.getByText(touch?"2 de 4":"2 of 4",{exact:true}).waitFor();
            await shot("late-load-grid");
            await click(button(touch?"Leer láminas":"Read slides"));
          }
          await shot("page-"+pageNo);
          await page.getByText(pageNo+(touch?" de 4":" of 4"),{exact:true}).waitFor();
          assert.equal(await page.getByRole("textbox").count(),0);
          if(pageNo<4)await click(next);
        }
        await click(button(touch?"Anterior":"Previous"));
        await page.goto(origin+"/team");
        await page.getByRole("textbox").fill("reader@example.test");
        await click(button(touch?"Revocar enlace":"Revoke link"));
        await page.getByText(touch?"Enlace revocado.":"Link revoked.").waitFor();
        await page.goto(origin+"/viewer#"+token);
        await page.getByText(touch?"No se pudo abrir el estudio.":"The study could not be opened.",{exact:true}).waitFor();
        assert.equal(await page.locator("iframe").count(),0);
        await shot("denied");
        await page.goto(origin+"/team");
        await click(button(touch?"Retirar estudio y enlaces":"Withdraw study and links"));
        await button("Gallery edition").waitFor();
        await shot("withdrawn");
        assert.deepEqual(errors,[]);
      }finally{await page.close();}
    }
  });

  test("Study reader fits, navigates and switches themes offline",{timeout:90000},async()=>{
    const bundle=await build({bundle:true,write:false,jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
      define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
      stdin:{resolveDir:studio,loader:"tsx",contents:`
        import {createRoot} from "react-dom/client";
        import {NextIntlClientProvider} from "next-intl";
        import en from "./messages/en-US.json";
        import es from "./messages/es-MX.json";
        import {StudyExample} from "./src/components/ui/StudyExample";
        const lang=document.documentElement.lang;
        createRoot(document.getElementById("root")).render(
          <NextIntlClientProvider messages={lang==="es-MX"?es:en} locale={lang} timeZone="UTC"><StudyExample/></NextIntlClientProvider>);
      `}});
    for(const width of [1440,390,1920]){
      const touch=width===390;
      const lang=width===1440?"en-US":"es-MX";
      const page=await browser.newPage({viewport:{width,height:touch?844:1080},isMobile:touch,hasTouch:touch});
      page.setDefaultTimeout(7000);
      const errors=[];
      const mode="study-"+width;
      page.on("pageerror",e=>errors.push(e.message));
      page.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,180));});
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin){errors.push("External asset");return route.abort();}
        if(url.pathname==="/ui/study")return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/preview.js"></script></body></html>`});
        if(url.pathname==="/preview.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
        if(/^\/fonts\/[\w-]+\.(woff2|ttf)$/u.test(url.pathname))return route.fulfill({path:join(studio,"public",url.pathname)});
        if(url.pathname==="/ui/study/render"){
          const {html,policy}=renderExample(lang,url.searchParams.get("theme"),studio);
          return route.fulfill({contentType:"text/html; charset=utf-8",headers:{"Content-Security-Policy":policy},body:html});
        }
        return route.abort();
      });
      const click=locator=>touch?locator.tap():locator.click();
      try{
        if(width===1920){
          await page.goto(origin+"/ui/study/render?theme=faro");
          await page.evaluate(()=>document.fonts.ready);
          for(let i=0;i<4;i++){
            await page.evaluate(value=>document.querySelector("deck-stage").goTo(value),i);
            await page.waitForTimeout(650);
            const result=await page.locator("section[data-deck-active]").evaluate(section=>{
              const bounds=section.getBoundingClientRect();
              const footer=section.querySelector(".slide-footer").getBoundingClientRect();
              const overflow=Array.from(section.querySelectorAll("h1,h2,h3,h4,p,.lperm")).some(el=>{
                const rect=el.getBoundingClientRect();
                return rect.left<bounds.left-1 || rect.right>bounds.right+1 || rect.bottom>footer.top+1;
              });
              return {overflow,footer:footer.bottom<=bounds.bottom,assets:[...section.querySelectorAll("img")].every(img=>img.naturalWidth>0),
                font:document.fonts.check('700 32px "Google Sans"'),number:section.querySelector(".slide-footer span:last-child").textContent};
            });
            await page.screenshot({path:join(output,mode+"-"+i+".png")});
            assert.equal(await page.evaluate(()=>document.querySelector("deck-stage").shadowRoot
              ?.querySelector(".overlay")?.hasAttribute("data-visible")),false);
            assert.deepEqual(result,{overflow:false,footer:true,assets:true,font:true,number:"0"+(i+1)+" / 04"});
          }
        }else{
          await page.goto(origin+"/ui/study");
          const next=page.getByRole("button",{name:touch?"Siguiente":"Next",exact:true});
          const back=page.getByRole("button",{name:touch?"Anterior":"Previous",exact:true});
          for(let i=0;i<4;i++){
            if(i>0)await click(next);
            await page.getByText((i+1)+(touch?" de 4":" of 4"),{exact:true}).waitFor();
            await page.waitForTimeout(650);
            await page.screenshot({path:join(output,mode+"-"+i+".png"),fullPage:true});
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
            assert.equal(await back.isDisabled(),i===0);
          }
          assert.ok(await next.isDisabled());
          await click(back);
          await page.getByText(touch?"3 de 4":"3 of 4",{exact:true}).waitFor();
          await click(page.getByRole("tab",{name:"Faro Nueve"}));
          await page.frameLocator("iframe").locator('img[alt="Faro Nueve"]').first().waitFor({state:"attached"});
          await page.waitForTimeout(650);
          await page.screenshot({path:join(output,mode+"-theme.png"),fullPage:true});
          await page.getByText(touch?"3 de 4":"3 of 4",{exact:true}).waitFor();
          await click(page.getByRole("tab",{name:"Noisia"}));
          await page.frameLocator("iframe").locator('img[alt="Noisia"]').first().waitFor({state:"attached"});
        }
        assert.deepEqual(errors,[]);
      }catch(err){
        console.error(mode,errors.slice(0,3));
        await page.screenshot({path:join(output,mode+"-error.png")});
        throw err;
      }finally{await page.close();}
    }
  });
}
