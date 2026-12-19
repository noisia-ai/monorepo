import check from "node:assert/strict";
import { readFileSync } from "node:fs";
import { studioHtml } from "./studio-classified-html";
import { ADMIN_WORKSPACE_CORPUS_SUMMARIES_SQL, loadAdminWorkspaceCorpusSummariesV1 } from "../../infrastructure/db/admin-workspace-corpus-summary";
import { readSignalListeningQuestionMetricsV1 } from "../../infrastructure/db/signal-listening-configuration";
type Sample = {sql:string;args:unknown[];ms:number;label:string};
function identify(sql:string){
  if (sql.includes("FROM public.signal_studio_roots") || sql.includes("FROM public.signal_import_root_facts"))
    return sql.includes("filtered_mentions AS")?"1-list":sql.includes("monitoring_data AS")?"1-monitoring":"1-overview";
  if (/^WITH source_generation AS MATERIALIZED/i.test(sql)) return sql.includes("filtered_mentions AS")?"1-list":sql.includes("monitoring_window")||sql.includes("monitoring_")?"1-monitoring":"1-overview";
  if (/^WITH header AS MATERIALIZED/i.test(sql))return "2-page";
  if (/^SELECT brand.id::text AS brand_id/i.test(sql)) return "2-header";
  if (/^WITH workspaces AS MATERIALIZED/i.test(sql)) return "3-receipt";
  if (/^WITH current AS MATERIALIZED/i.test(sql)) return "4-question";
  if (/^SELECT interest_key,definition_digest,count/i.test(sql)) return "5-interests";
  return sql.match(/\bFROM\s+(?:public\.)?(\w+)/i)?.[1]??sql.split(" ")[0]!;
}

// Reproduce 0319's marginal cost without disabling any installed trigger.
// Two scratch copies keep identical column types and indexes. The classifier
// writes results, not source rows, so also measure the sensitive ingestion path.
async function writeCost(pool:any, workspace:string) {
  const sql=pool.query.bind(pool);
  await sql("CREATE SCHEMA studio_probe; REVOKE ALL ON SCHEMA studio_probe FROM PUBLIC");
  const workers=await Promise.all(Array.from({length:8},()=>pool.connect()));
  try{
    for (const [table,fields,values] of [
      ["signal_mass_labeling_results","workspace_id,map_id,root_id,run_id,call_id,status,probabilities",
        "$1::uuid,$2::uuid,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'labeled','{}'::jsonb"],
      ["signal_mention_import_memberships","workspace_id,mention_id,import_batch_id,data_source_id",
        "$1::uuid,gen_random_uuid(),$2::uuid,gen_random_uuid()"],
    ] as const){
      const installed=(await sql(`SELECT tgname FROM pg_trigger WHERE tgrelid=$1::regclass
        AND tgname='registry_facets_insert' AND tgenabled='O'`,[table])).rowCount===1;
      const map=(await sql("SELECT id FROM signal_mass_labeling_maps WHERE workspace_id=$1",[workspace])).rows[0].id;
      for(const phase of ["before","after","0320"]){
        const copy="studio_probe."+table+"_"+phase;
        await sql("CREATE UNLOGGED TABLE "+copy+" (LIKE public."+table+" INCLUDING DEFAULTS INCLUDING INDEXES)");
        if(phase!=="before"&&installed)await sql("CREATE TRIGGER registry_facets_insert AFTER INSERT ON "+copy+
          " REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()");
        if(phase==="0320"&&!installed)await sql("CREATE TRIGGER studio_projection_insert AFTER INSERT ON "+copy+
          " REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_studio_projection_v1()");
        for(const hold of [0,0,20]){
          await Promise.all(workers.map(c=>c.query("BEGIN")));
          const start=performance.now();
          const times=await Promise.all(workers.map(async c=>{
            await c.query("INSERT INTO "+copy+"("+fields+") SELECT "+values+" FROM generate_series(1,128)",[workspace,map]);
            const inserted=Math.round(performance.now()-start);
            if(hold)await c.query("SELECT pg_sleep(0.020)");
            await c.query("COMMIT");
            return inserted;
          }));
          console.log("SCALE_WRITE",table,phase,JSON.stringify({hold,elapsed:Math.round(performance.now()-start),times:times.sort((a,b)=>a-b)}));
        }
      }
    }
  }finally{workers.forEach(c=>c.release(true))}
}

async function benchmark(db:any, f:Awaited<ReturnType<typeof populate>>){
  delete globalThis.noisiaStudioPgPool;
  const {pool}=await import("../../apps/studio/src/lib/db");
  const settings=await import("../../infrastructure/db/noisia-features");

  const searchSwitch={organization:f.organization,feature:"search" as const};
  check.equal(await settings.businessFeature(pool,"search",f.organization),true);
  await settings.changeBusinessFeature(pool,f.actor,{...searchSwitch,enabled:false});
  check.equal(await settings.businessFeature(pool,"search",f.organization),false);
  check.equal(await settings.businessFeature(pool,"search",null),true);
  await settings.changeBusinessFeature(pool,f.actor,{...searchSwitch,enabled:null});
  check.equal(await settings.businessFeature(pool,"search",f.organization),true);
  const scope={organization:f.organization,feature:"questions" as const};
  const setting=()=>settings.businessFeature(pool,"questions",f.organization);
  check.equal(await setting(),true);
  for(const [status,type,role] of [["suspended","noisia_internal","noisia_admin"],["active","client","client_admin"],["active","noisia_internal","analyst"]]){
    const id=crypto.randomUUID();
    await pool.query(`INSERT INTO users(id,email,user_type,primary_role,organization_id,status)
      VALUES($1,$2,$3,$4,$5,$6)`,[id,id+"@example.invalid",type,role,f.organization,status]);
    await check.rejects(settings.changeBusinessFeature(pool,id,{...scope,enabled:false}),/feature_forbidden/);
    check.equal(await setting(),true);
  }
  await settings.changeBusinessFeature(pool,f.actor,{...scope,enabled:false});
  check.equal(await setting(),false);
  check.equal(await settings.businessFeature(pool,"questions",null),true);
  await settings.changeBusinessFeature(pool,f.actor,{...scope,enabled:null});
  check.equal(await setting(),true);
  check.equal((await pool.query("SELECT count(*)::int n FROM noisia_feature_changes WHERE actor_id=$1 AND organization_id=$2 AND feature='questions'",[f.actor,f.organization])).rows[0].n,2);
  check.ok((await settings.readBusinessSettings(pool)).organizations.some(org=>org.id===f.organization));
  const account=await pool.connect();
  try{
    await account.query("BEGIN");
    await account.query("SET LOCAL search_path=pg_temp,public,extensions");
    await account.query(`CREATE TEMP TABLE signal_studies AS SELECT w.id workspace_id,'completed'::text status,
      2::bigint spent_micro_usd,stamp completed_at,stamp updated_at FROM
      (SELECT id FROM signal_workspaces WHERE organization_id=$1 LIMIT 1) w CROSS JOIN (
        SELECT timestamptz '2090-01-01 00:00:00+00'+make_interval(days=>i) stamp FROM generate_series(0,25)i
        UNION ALL SELECT timestamptz '2090-01-01 00:00:00+00'-make_interval(months=>i) FROM generate_series(1,20)i
      ) times`,[f.organization]);
    if((await account.query("SELECT to_regclass('public.mention_query_receipts') IS NOT NULL AS ready")).rows[0].ready){
      await account.query(`INSERT INTO public.mention_query_receipts(workspace_id,actor_id,model,state,micro_usd,created_at)
        SELECT $1,$2,'synthetic',state,4,timestamptz '2090-02-01 00:00:00+00'
        FROM unnest(ARRAY['done','pending','unknown']) AS events(state)`,[f.workspace,f.actor]);
      const search=await settings.readSpending(account,{page:0,detail:{month:"2090-02",organization:f.organization}});
      check.deepEqual(search.receipts.map(r=>[r.feature,r.amount]),[["search","4"]]);
    }
    const totals=await settings.readSpending(account,{page:0});
    check.equal(totals.more,true);
    check.equal(totals.receipts.find(x=>x.at==="2090-01" && x.feature==="studies")?.amount,"52");
    const detail={month:"2090-01",organization:f.organization};
    const first=await settings.readSpending(account,{page:0,detail});
    check.equal(first.receipts.length,25);
    check.equal(first.more,true);
    const last=await settings.readSpending(account,{page:1,detail});
    check.equal(last.receipts.length,1);
    check.equal(last.more,false);
    check.equal((await settings.readSpending(account,{page:0,detail:{...detail,organization:null}})).receipts.length,0);
  }finally{
    await account.query("ROLLBACK");
    account.release();
  }
  const render=await studioHtml();
  const actor={id:f.actor,organizationId:f.organization,userType:"noisia_internal",primaryRole:"noisia_admin",status:"active",fullName:"Synthetic"};
  const slug="brand-"+f.brand.slice(0,8);
  const captured=new Map<string,Sample>();
  const failures:unknown[]=[];
  let recording: Sample[]|null=null;
  pool.on("connect",client=>{
    const run=client.query;
    client.query=function(...args: any[]){
      if(!recording) return Reflect.apply(run,client,args);
      const sql=(typeof args[0]==="string"?args[0]:args[0].text).trim();
      const rec={sql,args:Array.isArray(args[1])?args[1]:args[0]?.values??[],label:identify(sql.replace(/\s+/g," ")),ms:0};
      recording.push(rec);
      const start=performance.now();
      const finish=()=>{rec.ms=performance.now()-start;};
      const cb=args.at(-1);
      if(typeof cb==="function")args[args.length-1]=(...v:any[])=>{finish();return cb(...v)};
      const result=Reflect.apply(run,client,args);
      return typeof cb==="function"?result:result.finally(finish);
    } as typeof run;
  });
  async function blocks(){
    const connections=await Promise.all(Array.from({length:pool.totalCount},()=>pool.connect()));
    try{await Promise.all(connections.map(c=>c.query("SELECT pg_stat_force_next_flush()")))}
    finally{connections.forEach(c=>c.release())}
    return Number((await db.query("SELECT blks_read FROM pg_stat_database WHERE datname=current_database()")).rows[0].blks_read);
  }
  async function measure(screen:string,phase:string,job:()=>Promise<unknown>){
    const initial=await blocks();
    const samples:Sample[]=recording=[];
    const start=performance.now();
    const result=await job().catch(error=>{failures.push(error);console.error("SCALE_FAILURE",screen,phase,error.message);return null});
    const ms=Math.round(performance.now()-start);
    recording=null;
    const read=await blocks()-initial;
    if (screen==="overview") {
      if (samples.some(s=>s.sql.includes("signal_workspace_chunk_embeddings"))) failures.push(new Error("overview_read_vectors"));
      if (ms>=2000) failures.push(new Error("overview_over_budget_"+ms));
    }
    const slow=samples.sort((a,b)=>b.ms-a.ms);
    if(screen==="monitoring"&&["first","warm"].includes(phase) && slow.some(x=>x.label==="1-monitoring"))
      failures.push(new Error("missing_opening_projection"));
    for(const entry of slow) if(/^[1-5]-/.test(entry.label)&&!captured.has(entry.label)) captured.set(entry.label,entry);
    if (screen!=="question" && samples.some(s=>s.sql.includes("FROM signal_mass_labeling_topic_probabilities") ||
        s.sql.includes("FROM signal_mass_labeling_study_interest_results") || s.sql.includes("mass_memberships AS MATERIALIZED")))
      failures.push(new Error("studio_live_classification_"+screen+"_"+phase));
    console.log("SCALE_READ",screen,phase,JSON.stringify({ms,queries:samples.length,read,
      max:Math.round(slow[0]?.ms??0),over1s:slow.filter(x=>x.ms>=1000).length,
      top:slow.slice(0,5).map(x=>x.label+"="+Math.round(x.ms)),bytes:typeof result==="string"?result.length:undefined}));
    if(typeof result==="string")assert.ok(result.length>300,"empty HTML");
    return result;
  }
  const access={database:pool,workspace_id:f.workspace,actor_user_id:f.actor,timezone:"UTC",imported_fallback:true,team:true};
  const {loadNativeSignalTopicsPageV1}=await import("../../apps/studio/src/lib/data-os/signal-workspace-topics-native");
  const {loadNativeSignalMentionsV1}=await import("../../apps/studio/src/lib/data-os/signal-workspace-mentions-native");
  try{
    const {refreshQueuedTopicFacts,seedTopicRefresh,nextTopicRefresh}=await import("../../infrastructure/db/signal-topic-refresh");
    const elapsed=performance.now();
    if(f.workspaces.length===5){
      await seedTopicRefresh(pool);
      // 0317, 0319, operational coverage and classified facts commit independently.
      const exclude=(await pool.query("SELECT id FROM signal_workspaces WHERE id<>$1",[f.workspace])).rows.map(r=>({workspace_id:r.id,step:"queue" as const,cooling:true}));
      const seen=new Set<string>();
      for(;;){
        const task=await nextTopicRefresh(pool,exclude);
        if(!task)break;
        assert.equal(task.workspace_id,f.workspace);
        assert.ok(!seen.has(task.step),"Repeated task "+task.step);
        seen.add(task.step);
        const result=await refreshQueuedTopicFacts(pool,task.workspace_id,undefined,task.step);
        assert.ok(result!=="idle" && result!=="busy",task.step);
      }
      assert.equal(seen.size,4);
    }
    const stats=(await pool.query(`SELECT
      (SELECT count(*)::int FROM public.signal_studio_roots WHERE workspace_id=$1) classified,
      (SELECT governed IS NOT NULL FROM signal_registry_facets WHERE workspace_id=$1) governed,
      count(*)::int facts, count(*) FILTER(WHERE cardinality(topic_keys)>0)::int assigned,
      (SELECT revision=built_revision FROM signal_registry_facets WHERE workspace_id=$1) registry
      FROM signal_topic_facts WHERE workspace_id=$1`,[f.workspace])).rows[0];
    console.log("SCALE_REFRESH",Math.round(performance.now()-elapsed),stats);
    assert.ok(stats.governed && stats.classified===stats.facts && stats.facts>0&&stats.assigned>0&&stats.registry);
    // Recreate the handoff from a pre-0320 worker, without changing
    // anything for the timed reads. A restart must not warm healthy maps.
    const check=await pool.connect();
    try {
      await check.query("BEGIN");
      const tx={query:check.query.bind(check),connect:pool.connect.bind(pool)};
      const exclude=(await check.query(`SELECT id FROM signal_workspaces WHERE id<>$1`,[f.workspace])).rows.map(r=>({workspace_id:r.id,step:"queue" as const,cooling:true}));
      assert.equal(await nextTopicRefresh(tx,exclude),undefined);
      // Every page a run writes leaves a marker. With no run under way, the map is rebuilt for them.
      for(let page=0;page<3;page++)await check.query("INSERT INTO public.signal_studio_pending(workspace_id) VALUES($1)",[f.workspace]);
      assert.deepEqual(await nextTopicRefresh(tx,exclude),{workspace_id:f.workspace,step:"refreshStudioMap"});
      // While a run goes on they wait: no rebuild for any of its pages.
      await check.query("SAVEPOINT run_under_way");
      await check.query(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd) VALUES(gen_random_uuid(),$1,'topics_round','{"planner":"topics_round_v1"}'::jsonb,1)`,[f.workspace]);
      for(let page=0;page<3;page++){
        await check.query("INSERT INTO public.signal_studio_pending(workspace_id) VALUES($1)",[f.workspace]);
        assert.equal(await nextTopicRefresh(tx,exclude),undefined,"a page of a run under way rebuilds nothing");
      }
      // A marker that has waited long enough is served even so, and a coverage marker never waits.
      await check.query("SAVEPOINT waited");
      await check.query("UPDATE public.signal_studio_pending SET changed_at=now()-interval '16 minutes' WHERE workspace_id=$1",[f.workspace]);
      assert.equal((await nextTopicRefresh(tx,exclude))?.step,"refreshStudioMap");
      await check.query("ROLLBACK TO SAVEPOINT waited");
      assert.equal(await nextTopicRefresh(tx,exclude),undefined);
      await check.query("INSERT INTO public.signal_studio_pending(workspace_id,coverage) VALUES($1,true)",[f.workspace]);
      assert.equal((await nextTopicRefresh(tx,exclude))?.step,"refreshGovernedCoverage");
      // The run is over: the map is rebuilt, once, for all of them.
      await check.query("ROLLBACK TO SAVEPOINT run_under_way");
      assert.deepEqual(await nextTopicRefresh(tx,exclude),{workspace_id:f.workspace,step:"refreshStudioMap"});
      await check.query("DELETE FROM public.signal_studio_pending WHERE workspace_id=$1",[f.workspace]);
      assert.equal(await nextTopicRefresh(tx,exclude),undefined);
      await check.query("UPDATE signal_registry_facets SET governed=NULL,rights_digest=NULL WHERE workspace_id=$1",[f.workspace]);
      await seedTopicRefresh(tx);
      await seedTopicRefresh(tx);
      const record=(await check.query("SELECT revision=built_revision+1 dirty FROM signal_registry_facets WHERE workspace_id=$1",[f.workspace])).rows[0];
      assert.equal(record.dirty,true);
      assert.equal((await nextTopicRefresh(tx,exclude))?.workspace_id,f.workspace);
    } finally {await check.query("ROLLBACK");check.release()}
    for(const screen of ["overview","deliverables","monitoring","mentions"]){
      for(const phase of ["first","warm"])await measure(screen,phase,()=>render(screen,actor,slug));
      if(screen!=="overview"){
        const params=new URLSearchParams("date_from=2026-10-01&date_to=2026-10-31&conversation_segment=conversation");
        const result=await measure(screen,"filter",()=>screen==="mentions"?loadNativeSignalMentionsV1(access,params):loadNativeSignalTopicsPageV1(access,params,screen==="monitoring"?{surface:"monitoring"}:{defer_mass_inspection:true}));
        assert.ok(result);
      }
    }
    const {getAdminBrandRegistryHeader}=await import("../../apps/studio/src/lib/data/admin-workspace");
    const header=()=>getAdminBrandRegistryHeader(actor as Parameters<typeof getAdminBrandRegistryHeader>[0],f.brand);
    const receipt=async()=> (await loadAdminWorkspaceCorpusSummariesV1({
      queryable:pool,workspace_ids:[f.workspace],actor_user_id:f.actor
    })).get(f.workspace);
    const timezone=(await pool.query("SELECT timezone FROM signal_workspaces WHERE id=$1",[f.workspace])).rows[0].timezone;
    assert.notEqual(timezone,access.timezone);
    const {listeningBounds} = await import("../../infrastructure/db/signal-workspace-topics-serving");
    const {lastMonthThrough} = await import("../../apps/studio/src/lib/navigation/listening-period");
    const bounds = await listeningBounds({...access,timezone});
    assert.ok(bounds?.date_to);
    const month = lastMonthThrough(bounds.date_to);
    const monthly = new URLSearchParams({...month,conversation_segment:"conversation"});
    const countRequest = (extra:Record<string,string>) => loadNativeSignalMentionsV1({...access,timezone},
      new URLSearchParams({...month,conversation_segment:"conversation",limit:"10",...extra}));
    type ListRead = Awaited<ReturnType<typeof countRequest>>;
    const firstList = await countRequest({});
    assert.ok(firstList?.native.collected_version && firstList.page.next_cursor);
    const known_collected = firstList.native.collected_version;
    for (const [kind,extra] of [["sort",{direction:"asc"}],["page",{cursor:firstList.page.next_cursor}]] as const) {
      const full = await measure("mentions",kind+"-count",()=>countRequest(extra)) as ListRead;
      const reused = await measure("mentions",kind+"-reuse",()=>countRequest({...extra,known_collected})) as ListRead;
      assert.ok(full && reused);
      assert.equal(full.native.collected_total,firstList.native.collected_total);
      assert.equal(reused.native.collected_version,known_collected);
      assert.equal(reused.native.collected_total,undefined);
      assert.deepEqual(reused.records,full.records);
    }
    const opening:any = await measure("monitoring","first",()=>loadNativeSignalTopicsPageV1({...access,timezone},monthly,{surface:"monitoring"}));
    assert.deepEqual(opening.overview.available_languages,["en","es"]);
    assert.equal(opening.overview.filters.date_from,month.start);
    assert.equal(opening.overview.filters.date_to,month.end);
    assert.ok(!("kept_state" in opening.overview));
    const {listeningCut}=await import("../../apps/studio/src/components/signal-v2/signal-mention-attribute-choice");
    const {nativeTopicsQueryV1}=await import("../../apps/studio/src/lib/data-os/signal-workspace-topics-native");
    const dashboard=await import("../../infrastructure/db/signal-topics-dashboard");
    for (const country of ["", "US"]) {
      const filters=new URLSearchParams(monthly);
      if (country) filters.set("country",country);
      const overview=country ? (await loadNativeSignalTopicsPageV1({...access,timezone},filters,{surface:"monitoring"}))!.overview : opening.overview;
      const coverage=listeningCut(overview.denominator,month,overview.filters);
      const lens=nativeTopicsQueryV1(new URLSearchParams(coverage.query),true);
      const answers=await readSignalListeningQuestionMetricsV1({...access,question_key:"use",lens:{...lens,timezone}});
      const visiblePage=await loadNativeSignalMentionsV1({...access,timezone,team:false},filters);
      const topics=await dashboard.readTopicsDashboard({...access,timezone,range:{from:month.start,to:month.end},
        countries:lens.countries,compare:null});
      assert.equal(coverage.start,overview.filters.date_from);
      assert.equal(coverage.end,overview.filters.date_to);
      assert.ok(coverage.count>0);
      assert.equal(answers.answered,coverage.count);
      assert.equal(visiblePage?.total_count,coverage.count);
      assert.equal(topics.current.mentions,coverage.count);
      console.log("LISTENING_PARITY",country||"all",coverage.count,answers.answered,visiblePage?.total_count,topics.current.mentions);
    }
    assert.ok(opening.overview.denominator > 0);
    const absentAuthor = new URLSearchParams(monthly);
    absentAuthor.set("author", "synthetic-author-outside-corpus");
    absentAuthor.set("language", "es");
    absentAuthor.append("network", "Web");
    const absentReading = await loadNativeSignalTopicsPageV1({...access,timezone},absentAuthor,{surface:"monitoring"});
    assert.equal(absentReading?.overview.denominator, 0);
    async function snapshot(){
      const params=new URLSearchParams("date_from=2026-10-01&date_to=2026-10-31&conversation_segment=conversation");
      return JSON.parse(JSON.stringify({
        header:await header(),receipt:await receipt(),
        month:await loadNativeSignalTopicsPageV1({...access,timezone},monthly,{surface:"monitoring"}),
        recentMentions:await loadNativeSignalMentionsV1({...access,timezone},new URLSearchParams(month)),
        alternateClock:await loadNativeSignalTopicsPageV1(access,new URLSearchParams("conversation_segment=conversation"),{surface:"monitoring"}),
        opening:await loadNativeSignalTopicsPageV1({...access,timezone},new URLSearchParams("conversation_segment=conversation"),{surface:"monitoring"}),
        overview:await loadNativeSignalTopicsPageV1(access,new URLSearchParams(),{defer_mass_inspection:true}),
        monitoring:await loadNativeSignalTopicsPageV1(access,params,{surface:"monitoring"}),
        mentions:await loadNativeSignalMentionsV1(access,params),
        global:await loadNativeSignalMentionsV1(access,new URLSearchParams())
      },(key,value)=>key==="observed_at"?undefined:value));
    }
    const projected=await snapshot();
    // Cross the real Studio page readers and the assistant adapter, independently
    // resolving each cut. Do not infer the population from topic memberships.
    const {readCut}=await import("../../apps/studio/src/lib/agent-tools/insights/read");
    const {request,localPlan,interval}=await import("../../apps/studio/src/lib/agent-tools/insights/plan");
    const {readTopicsDashboard}=await import("../../infrastructure/db/signal-topics-dashboard");
    const input=request.parse({...month,slug:"demo",key:crypto.randomUUID(),language:"es",country:"",
      focus:"default",segment:"conversation",action:"ask",question:"Total"});
    const source:Parameters<typeof readCut>[0]={
      timezone,
      overview:async p=>(await loadNativeSignalTopicsPageV1({...access,timezone},p,{surface:"monitoring"}))?.overview??null,
      mentions:p=>loadNativeSignalMentionsV1({...access,timezone,team:false},p),
      topics:q=>readTopicsDashboard({...access,timezone,...q,readOnly:true}),
      published:async()=>[]
    };
    const summary=await readCut(source,input,localPlan("total"),month.end);
    assert.equal(summary.kind,"summary");
    assert.equal(summary.total,opening.overview.denominator);
    const listing=await readCut(source,input,localPlan("ejemplos"),month.end);
    const visible=await loadNativeSignalMentionsV1({...access,timezone,team:false},monthly);
    assert.ok(visible);
    assert.equal(listing.kind,"mentions");
    assert.equal(listing.total,visible.total_count);
    const growth=localPlan("tópicos");
    const screen=await readTopicsDashboard({...access,timezone,...interval(growth,input,month.end),readOnly:true});
    const mapped=await readCut(source,input,growth,month.end);
    assert.equal(mapped.kind,"topics");
    assert.equal(mapped.total,screen.current.mentions);
    assert.equal(mapped.previous,screen.previous?.mentions);
    console.log("INSIGHT_PARITY",summary.total,listing.total,mapped.total);

    // The fixture splits roots across two countries. Compare separately to each
    // screen, including a stance whose four labels exclude the first map topic.
    const narrowed={...input,country:"MX"};
    const filtered=new URLSearchParams(monthly);
    filtered.set("country",narrowed.country);
    const overviewMX=await loadNativeSignalTopicsPageV1({...access,timezone},filtered,{surface:"monitoring"});
    const mentionsMX=await loadNativeSignalMentionsV1({...access,timezone,team:false},filtered);
    const topicsMX=await readTopicsDashboard({...access,timezone,...interval(growth,narrowed,month.end),
      countries:[narrowed.country],readOnly:true});
    assert.ok(overviewMX?.overview && mentionsMX);
    const countMX=await readCut(source,narrowed,localPlan("total"),month.end);
    const listingMX=await readCut(source,narrowed,localPlan("ejemplos"),month.end);
    const mappedMX=await readCut(source,narrowed,growth,month.end);
    assert.equal(countMX.total,overviewMX.overview.denominator);
    assert.equal(listingMX.total,mentionsMX.total_count);
    assert.equal(mappedMX.total,topicsMX.current.mentions);
    assert.equal(mappedMX.previous,topicsMX.previous?.mentions);
    assert.ok(topicsMX.current.mentions>0 && topicsMX.current.mentions<screen.current.mentions);
    const labels=topicsMX.groups.flatMap(g=>g.topics).slice(1).filter(t=>t.current.mentions>0).slice(0,4);
    assert.equal(labels.length,4);
    const position=[0,2].map(i=>({label:"Synthetic "+i,support:labels[i]!.key,opposition:labels[i+1]!.key}));
    const stance=await readCut({...source,position},narrowed,localPlan("postura"),month.end);
    assert.equal(stance.kind,"position");
    assert.deepEqual(stance.rows.map(row=>row.value),labels.map(t=>t.current.mentions));
    const linked=new URL(stance.href,"https://studio.invalid").searchParams;
    assert.equal(linked.get("pais"),narrowed.country);
    assert.ok(labels.some(t=>t.key===linked.get("topico")));
    assert.ok(stance.examples.length>0);
    const detail=await readTopicsDashboard({...access,timezone,...interval(growth,narrowed,month.end),
      countries:[narrowed.country],detail:linked.get("topico")!,sort:"engagement",readOnly:true});
    assert.deepEqual(stance.examples.map(x=>x.text),
      detail.mentions.slice(0,3).map(x=>x.text.replace(/\s+/gu," ").trim().slice(0,320)));
    console.log("INSIGHT_PARITY_FILTERED",countMX.total,listingMX.total,mappedMX.total,stance.examples.length);
    const {changeQuestionAccount}=await import("../../infrastructure/db/brand-question-ledger");
    const {randomUUID}=await import("node:crypto");
    const scope={hash:randomUUID(),key:randomUUID(),model:"synthetic",actor:f.actor,workspace:f.workspace};
    const reserve=()=>changeQuestionAccount(pool,scope,100_000,a=>{
      if(a.calls[scope.key])return false;
      a.lastActivity=Date.now();
      a.calls[scope.key]={fingerprint:"synthetic",state:"held",cost:2048};
      a.spent+=2048;
      return true;
    });
    assert.equal((await Promise.all([reserve(),reserve()])).filter(Boolean).length,1);
    await changeQuestionAccount(pool,scope,100_000,a=>{
      assert.equal(a.spent,2048);
      a.spent=720;
      a.calls[scope.key]={fingerprint:"synthetic",state:"done",provider:"synthetic",input:110,output:50,cost:720};
    });
    assert.equal(await reserve(),false);
    const questionReceipt=await pool.query("SELECT state,amount_micro_usd,input_tokens,output_tokens FROM brand_question_receipts WHERE scope_hash=$1",[scope.hash]);
    assert.deepEqual(questionReceipt.rows.map(r=>[r.state,Number(r.amount_micro_usd),r.input_tokens,r.output_tokens]),[["done",720,110,50]]);
    await assert.rejects(changeQuestionAccount(pool,{...scope,workspace:randomUUID()},100_000,()=>true),/question_scope_invalid/);
    assert.equal(projected.opening.overview.filters.timezone,timezone);
    assert.equal(projected.alternateClock.overview.filters.timezone,access.timezone);
    assert.ok(projected.header && projected.receipt && projected.opening?.overview?.monitoring && projected.overview?.overview && projected.monitoring?.overview?.monitoring && projected.mentions && projected.global);
    const guard=await pool.connect();
    try {
      await guard.query("BEGIN");
      await guard.query("UPDATE signal_mass_labeling_root_attributes SET country=country WHERE workspace_id=$1 AND root_id=(SELECT root_id FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 LIMIT 1)",[f.workspace]);
      assert.ok((await guard.query("SELECT 1 FROM public.signal_studio_pending WHERE workspace_id=$1 AND NOT coverage",[f.workspace])).rowCount);
    } finally {await guard.query("ROLLBACK");guard.release()}
    const {refreshSignalWorkspaceMonitoringAggregateV1}=await import("../../infrastructure/db/signal-workspace-topics-serving");
    await refreshSignalWorkspaceMonitoringAggregateV1({...access,timezone,conversation_segment:"conversation"});
    await measure("monitoring","kept",()=>render("monitoring",actor,slug));
    await measure("brand","separate",header);
    await measure("receipt","separate",receipt);
    const metrics:any=await measure("question","separate",()=>readSignalListeningQuestionMetricsV1({...access,question_key:"use"}));
    assert.ok(metrics.answered>0);
    captured.set("3-receipt",{sql:ADMIN_WORKSPACE_CORPUS_SUMMARIES_SQL,args:[[f.workspace]],ms:0,label:"3-receipt"});
    for(const [label,{sql,args}] of captured){
      const client=await pool.connect();
      try{
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL jit=off");
        if(label.startsWith("1-")||label.startsWith("5-"))await client.query("SET LOCAL enable_nestloop=off");
        if(label.startsWith("1-")&&label!=="1-list")await client.query("SET LOCAL enable_indexscan=off");
        const plan=(await client.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+sql,args)).rows[0]["QUERY PLAN"][0];
        const scans:any[]=[];
        function visit(node:any){
          if(node["Relation Name"])scans.push([node["Relation Name"],node["Node Type"],node["Actual Rows"],node["Actual Loops"],node["Shared Read Blocks"],node["Shared Hit Blocks"]]);
          node.Plans?.forEach(visit);
        }
        visit(plan.Plan);
        console.log("SCALE_PLAN",label,JSON.stringify({ms:plan["Execution Time"],read:plan.Plan["Shared Read Blocks"],hit:plan.Plan["Shared Hit Blocks"],temp:plan.Plan["Temp Read Blocks"],scans:scans.sort((a,b)=>b[4]-a[4]||b[5]-a[5]).slice(0,10)}));
      }finally{await client.query("ROLLBACK");client.release()}
    }
    // A real same-workspace import invalidation forces both paths back
    // to the canonical readers. Compare the complete response, including
    // metadata digests and cursors, without dumping any evidence into logs.
    await pool.query("UPDATE public.signal_registry_facets SET revision=revision+1 WHERE workspace_id=$1",[f.workspace]);
    await pool.query("DELETE FROM signal_workspace_monitoring_aggregates WHERE workspace_id=$1",[f.workspace]);
    const live=await snapshot();
    function compare(a:any,b:any,path:string){
      if(Object.is(a,b))return;
      if(!a||!b||typeof a!=="object"||typeof b!=="object")throw new Error("projection_mismatch "+path);
      for(const key of new Set([...Object.keys(a),...Object.keys(b)]))compare(a[key],b[key],path+"."+key);
    }
    compare(projected,live,"reader");
    console.log("SCALE_PARITY",Object.keys(live));
    await writeCost(pool,f.workspace);
    if(failures.length)throw failures[0];
  }finally{await pool.end()}
}
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import { populate } from "./studio-classified-fixture";
import assert from "node:assert/strict";
async function main(){
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  const {openDatabase}=await import("./guard.mjs");
  const db=await openDatabase();
  const client = await db.connect();
  try {
    // Push checks can be superseded. Request a blocking cold run on the PR
    // itself with a standalone [cold-test] line in its description.
    const pr=process.env.GITHUB_EVENT_NAME==="pull_request";
    const body=pr && process.env.GITHUB_EVENT_PATH
      ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8")).pull_request?.body : null;
    const cold=!pr || /^\[cold-test\]\s*$/m.test(body??"");
    const full=cold || process.env.GITHUB_HEAD_REF?.startsWith("codex/velocidad-escala-");
    console.log("SCALE_MODE",full?"full":"sample");
    if(process.env.GITHUB_HEAD_REF==="codex/busqueda-menciones" || full) {
      const {searchScale}=await import("./mention-search-scale");
      await searchScale(client);
    }
    const fixture=await populate(client,full?1:0.002,cold);
    await client.query("ANALYZE");
    for(const name of ["mentions","signal_listening_answers","signal_mass_labeling_topic_probabilities",
      "signal_mass_labeling_study_interest_results","signal_study_lexicon_matches","signal_mention_import_memberships",
      "signal_provider_mention_observations","signal_mention_attributions","signal_corpus_preparation_items",
      "signal_population_memberships","signal_semantic_review_projection_items","signal_workspace_chunk_embeddings",
      "signal_corpus_text_assets","signal_mass_labeling_items","signal_mass_labeling_results","signal_labeling_calls"]){
      const stat=(await client.query("SELECT reltuples::bigint n,pg_total_relation_size(oid) bytes FROM pg_class WHERE oid=$1::regclass",[name])).rows[0];
      console.log("SCALE_VOLUME",name,stat.n,stat.bytes);
    }
    if(cold){
      const { coldStart }=await import("./studio-cold-start");
      const restarted=await coldStart(client,fixture.workspaces);
      try { await benchmark(restarted,fixture); } finally { await restarted.end(); }
    } else await benchmark(db,fixture);
  } finally {client.release(true);await db.end();}
}
if (!process.argv.includes("--classified")) {
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  execFileSync(process.execPath,["--import","tsx",resolve(process.argv[1]!),"--classified"],{stdio:"inherit",env:{...process.env,NOISIA_STUDIO_DB_POOL_MAX:"10",TSX_TSCONFIG_PATH:resolve("apps/studio/tsconfig.json")}});
} else main().catch(error=>{console.error("SCALE_ERROR",error.message,error.constraint,error.stack?.split("\n").slice(-5));process.exitCode=1});
