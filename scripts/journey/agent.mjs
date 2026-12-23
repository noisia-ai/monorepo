import assert from "node:assert/strict";
import { studyPeer } from "./study-peer.mjs";
import { randomUUID } from "node:crypto";

// A scripted peer for the real session transport, journal, registry and tools.
// Route handlers and server actions can load separate copies in Next.
// Simulate a single remote account within this disposable server process.
const sessions = (process[Symbol.for("journey.provider.sessions")] ??= new Map());
const memories = (process[Symbol.for("journey.provider.memories")] ??= new Map());
const uploads = new Map();
const outputs = new Map();
const id = () => randomUUID();
export default class Agent {
  // A separate stateless peer cannot see the session's plan, files or tool arguments.
  messages={create: async body=>{
    assert.equal(body.messages.length,1);
    if (body.output_config?.format?.schema?.properties?.issues) {
      assert.equal(body.model, "claude-sonnet-4-6");
      const [prompt, ...images] = body.messages[0].content;
      const { slides } = JSON.parse(prompt.text);
      assert.equal(images.length, slides.length);
      assert.ok(images.every(image => image.type === "image" && image.source.media_type === "image/png"));
      const issues = slides.filter(slide => slide.id === "s01").map(slide => ({
        lamina: slide.id, severidad: "alto", regla: "base",
        detalle: "Falta aclarar la base", arreglo: "Comprueba el total en la lámina de base",
      }));
      return { stop_reason: "end_turn", usage: { input_tokens: 150, output_tokens: 10 },
        content: [{ type: "text", text: JSON.stringify({ issues }) }] };
    }
    assert.equal(body.model,"claude-sonnet-5-5");
    assert.ok(!body.tools && !body.tool_choice && !body.thinking);
    const data=JSON.parse(body.messages[0].content);
    assert.deepEqual(Object.keys(data).sort(),["message","offered","shown"]);
    const {message,shown,offered}=data;
    const cases=new Map([
      ["Remember short titles",["preferencia"]],
      ["dale, arráncalo",["iniciar"]],["Continue",["continuar"]],
      ["Please measure that plan now",["medir"]],
      ["Can you put the whole study into words now, please?",["escribir"]],
      ["Use the brand theme",["tema"]],["Add the survey to chapter 2",["encuesta",2]],
      ["Publish revision 5",["publicar"]],["Withdraw revision 4",["retirar",-1,4]],
      ["Review the brief, survey and evidence",["none"]],
    ]);
    if(message==="dale, arráncalo")assert.equal(offered,"iniciar");
    const [action,section=-1,revision=shown??0,recipient="none"]=cases.get(message)??
      (message.startsWith("Change the title")?["titulo",2]:
      message.startsWith("ok publícalo")?["publicar_compartir",-1,4,"current"]:
      message.startsWith("Share revision")?["compartir",-1,4,"current"]:
      message.startsWith("Revoke revision")?["revocar",-1,4,"current"]:["none"]);
    return {stop_reason:"end_turn",usage:{input_tokens:520,output_tokens:45},
      content:[{type:"text",text:JSON.stringify({action,section,revision,recipient})}]};
  }};
  beta = {
    memoryStores: {
      async create({ name, metadata }) {
        assert.equal(name, "brand-" + metadata.slot);
        assert.ok(!memories.has(name), "duplicate brand memory");
        memories.set(name, { id: name, name, metadata, archived_at: null });
        return { id: name };
      },
      async *list({ include_archived }) {
        assert.equal(include_archived, true);
        yield* memories.values();
      },
      async archive() {},
      memories: {
        async create(store, note) {
          assert.ok(store.startsWith("brand-"));
          assert.equal(note.content, "Short titles");
          return { id: id() };
        },
      },
    },
    files: {
      async upload({ file }) {
        const key = id();
        uploads.set(key, await file.text());
        return { id: key };
      },
      async *list({ scope_id, betas }) {
        assert.deepEqual(betas, ["managed-agents-2026-04-01"]);
        if (outputs.has(scope_id))
          yield { id: scope_id, filename: sessions.get(scope_id).fileName??"summary.json", downloadable: true, size_bytes: 32 };
      },
      async delete(key) {
        outputs.delete(key);
        uploads.delete(key);
      },
      async download(key) {
        return Response.json(outputs.get(key));
      },
    },
    environments: {
      retrieve: async () => ({
        config: {
          type: "cloud",
          networking: {
            type: "limited",
            allowed_hosts: [],
            allow_mcp_servers: false,
            allow_package_managers: false,
          },
        },
      }),
    },
    sessions: {
      create: async (spec) => {
        const store = spec.resources.find((r) => r.type === "memory_store");
        const log = [];
        assert.deepEqual(spec.async_tools, { type: "enabled" });
        const profile = spec.agent.id.slice("fixture-".length);
        assert.deepEqual(spec.agent, { type: "agent", id: "fixture-" + profile, version: 7 });
        assert.ok(["alta", "brief", "estudio", "cliente", "analista", "fuentes"].includes(profile));
        if (profile === "cliente" || profile === "alta" || profile === "brief") assert.deepEqual(spec.resources, []);
        if(profile==="analista" && !store){
          assert.deepEqual(spec.resources,[]);
          log.board=true;
        }else if (profile === "estudio" || profile === "analista" || profile === "fuentes") {
          assert.equal(store.access, "read_only");
          assert.match(store.memory_store_id, /^brand-/);
        }
        const file = spec.resources.find((r) => r.type === "file");
        if (file) {
          assert.ok(["estudio","analista"].includes(profile));
          assert.equal(file.mount_path, "/survey.csv");
          log.csv = uploads.get(file.file_id);
          assert.ok(/^(score|group,count|q1,q2)/u.test(log.csv));
        }
        log.profile = profile;
        log.budget = spec.budget;
        if (profile === "estudio" || profile === "cliente") log.study = studyPeer(profile);
        const key = (store?.memory_store_id ?? (log.board ? "none-board" : "none")) + "-" + id();
        sessions.set(key, log);
        return { id: key };
      },
      update: async (key, { budget }) => {
        const log = sessions.get(key);
        const initial = log.csv ? 18 : 25;
        assert.equal(log.budget.max_list_cost.amount, String(initial));
        assert.equal(budget.max_list_cost.amount, String(initial * 2));
        log.budget = budget;
      },
      retrieve: async (key) => ({
        budget: sessions.get(key).budget,
        usage: { list_cost: { amount: sessions.get(key)?.questions === 2 ? "3" : "1" } },
      }),
      delete: async (key) => sessions.delete(key),
      events: {
        async send(key, { events: [event] }) {
          const log = sessions.get(key);
          if (event.type === "user.custom_tool_result" && event.custom_tool_use_id === log.writing) {
            assert.equal(log.profile,"estudio");
            assert.equal(log.find(e=>e.id===log.writing).session_thread_id,undefined);
            let timer;
            try {
              await Promise.race([
                log.released,
                new Promise((_, reject) => {
                  timer = setTimeout(() => reject(Error("blocked_by_writer")), 5000);
                }),
              ]);
            } finally {
              clearTimeout(timer);
            }
          }
          const message = { ...event, id: id() };
          log.push(message);
          if(log.profile==="cliente" && (log.sharedBrief ||
              (event.type==="user.message" && JSON.parse(event.content[0].text).sharedBrief))){
            if(event.type==="user.message"){
              const request=JSON.parse(event.content[0].text);
              assert.ok(request.sharedBrief.fields.includes("business_question"));
              assert.ok(!JSON.stringify(request).includes("brings people back"));
              log.sharedBrief=true;
              const change=request.message.includes("repeat orders");
              if(change)assert.equal(request.sharedBrief.editable,true);
              log.push({type:"agent.custom_tool_use",evaluated_permission:"allow",id:id(),
                name:change?"brief__proponer_cambio":"brief__leer",
                input:change?{campo:"business_question",valor:"What drives repeat orders?",motivo:"we need a retention plan"}:{campo:"business_question"}});
            }else{
              assert.ok(!event.is_error);
              log.push({type:"agent.message",id:id(),content:[{type:"text",text:"Private prompt, run_id 157"}]},
                {type:"session.status_idle",id:id(),stop_reason:{type:"end_turn"}});
            }
            return {data:[message]};
          }
          if(log.profile==="brief"){
            if(event.type==="user.message"){
              const {skill,base,data}=JSON.parse(event.content[0].text);
              assert.equal(skill,"brief");
              log.turn=(log.turn??0)+1;
              assert.equal(base,log.turn,"each reply follows the last persisted revision");
              const write=respuestas=>["brief__escribir_seccion",{brief:"Brief",base,origen:"agente",respuestas}];
              log.actions=[
                [["brief__contexto",{}],["brief__leer",{encargo:"Brief",modo:"detallado"}],
                 ["web__investigar",{marca:data.brand}],["web__guardar_fuente",{resultado:"fuente-1",campo:"keywords",base}],
                 write({decision:"Improve delivery",keywords:data.brand+"\nGrocery"})],
                [write({markets:"Mexico",history_months:["m3"],networks:process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED==="true"?["tiktok","x","instagram","facebook"]:["facebook","instagram"],comments:["no"]})],
                [write({business_question:"How does delivery affect loyalty?"})]
              ][log.turn-1];
            }else{
              const result=JSON.parse(event.content[0].text);
              assert.ok(!event.is_error,log.last+" "+result.codigo);
              if(log.last==="brief__contexto"){
                assert.ok(result.marca && result.categoria && result.competidores.length);
                assert.equal(result.corpus.total,0);
              }
              if(log.last==="brief__leer"){
                assert.deepEqual(result.respuestas.history_months,["m3"]);
                assert.equal(result.respuestas.networks.length,7);
                assert.deepEqual(result.respuestas.comments,["no"]);
              }
              if(log.last==="brief__escribir_seccion")assert.equal(result.revision,log.turn+1);
            }
            const next=log.actions.shift();
            if(next){
              const [name,input]=next;
              log.last=name;
              log.push({type:"agent.custom_tool_use",evaluated_permission:"allow",id:id(),name,input});
            }else{
              const text=["Which markets should I include?","What question should the study answer?","Your draft is ready to review."][log.turn-1];
              log.push({type:"agent.message",id:id(),content:[{type:"text",text}]},{type:"session.status_idle",id:id(),stop_reason:{type:"end_turn"}});
            }
            return {data:[message]};
          }
          if(log.profile==="alta"){
            const finish=text=>log.push({type:"agent.message",id:id(),content:[{type:"text",text}]},
              {type:"session.status_idle",id:id(),stop_reason:{type:"end_turn"}});
            if(event.type==="user.message"){
              const {message:clue,publicName,base}=JSON.parse(event.content[0].text);
              if(!log.identity){
                log.identity=publicName;
                log.actions=[["marca__buscar",{nombre:publicName}],["marca__pedir_pista",{motivo:"identidad"}]];
              }else{
                assert.equal(publicName,log.identity);
                const pista=clue.includes("La de")?"La de Guadalajara":"Guadalajara";
                assert.ok(clue.includes(pista));
                log.proposing=true;
                const values={countries:["MX"],industry:"Retail",industry_sub:["Grocery"],competitors:["Rival "+publicName.slice(5)],description:"Local grocery store in Guadalajara, Mexico."};
                log.actions=[
                  ["costo__cotizar_paso",{base,paso:"web.investigar",entradaPreparada:publicName,pais:"MX",pista}],
                  ["web__investigar",{marca:publicName,pista}],
                  ...Object.keys(values).map(campo=>["web__guardar_fuente",{base,campo,resultado:"fuente-1"}]),
                  ["marca__proponer_valores",{base,cambios:Object.entries(values).map(([campo,valor])=>({campo,valor}))}]
                ];
              }
            }else{
              const result=JSON.parse(event.content[0].text);
              assert.ok(!event.is_error,result.codigo);
              if(log.last==="web__investigar")assert.equal(result.referencias["fuente-1"].url,"https://shop.example.test/about");
              if(log.last==="marca__proponer_valores")assert.equal(result.propuestos.length,5);
            }
            const next=log.actions.shift();
            if(next){
              const [name,input]=next;
              log.last=name;
              log.push({type:"agent.custom_tool_use",evaluated_permission:"allow",id:id(),name,input});
            } else finish(log.proposing?"Review the brand identity before creating it.":"Which city should I check?");
            return {data:[message]};
          }
          if(log.csv && !log.csv.startsWith("score")){
            const table=log.csv.startsWith("group,count");
            if(event.type==="user.message"){
              if(log.fileName){
                assert.ok(!table && log.wasPaused && outputs.has(key));
                assert.equal(log.budget.max_list_cost.amount, "36");
                assert.equal(log.filter(e=>e.name==="bash").length,1);
                log.push({type:"agent.custom_tool_use",evaluated_permission:"allow",id:id(),name:"archivo__incorporar",
                  input:{archivo:log.fileName}});
                return {data:[message]};
              }
              log.fileName=table?"table.json":"survey.json";
              const script=table?
                "groups=[dict(group=r['group'],count=int(r['count'])) for r in rows];result=dict(groups=groups,rows=sum(r['count'] for r in groups))":
                "result=dict(rows=len(rows),questions=[dict(name=k,total=sum(int(r[k]) for r in rows),high=sum(int(r[k])>=9 for r in rows)) for k in rows[0]])";
              log.push({type:"agent.tool_use",evaluated_permission:"ask",id:id(),name:"bash",input:{
                command:`python3 -I -c "import csv,json; rows=list(csv.DictReader(open('/mnt/session/uploads/survey.csv'))); ${script}; json.dump(result,open('/mnt/session/outputs/${log.fileName}','w'))"`
              }});
            }else if(event.type==="user.tool_confirmation"){
              assert.equal(event.result,"allow");
              // Model the remote file service. Never run generated shell on a runner.
              const rows=log.csv.trim().split("\n").slice(1).map(line=>line.split(","));
              const groups=rows.map(([group,n])=>({group,count:Number(n)}));
              const questions=["q1","q2"].map((name,i)=>({name,total:rows.reduce((n,r)=>n+Number(r[i]),0),
                high:rows.filter(r=>Number(r[i])>=9).length}));
              log.expectedAggregate=table?{groups,rows:groups.reduce((n,g)=>n+g.count,0)}:{rows:rows.length,questions};
              outputs.set(key,log.expectedAggregate);
              if(!table){
                assert.equal(log.profile,"estudio");
                log.wasPaused=true;
                log.push({type:"session.status_idle",id:id(),stop_reason:{type:"budget_reached"}});
                return {data:[message]};
              }
              log.push({type:"agent.custom_tool_use",evaluated_permission:"allow",id:id(),name:"archivo__incorporar",
                input:{archivo:log.fileName}});
            }else{
              assert.equal(event.type,"user.custom_tool_result");
              assert.ok(!event.is_error);
              assert.equal(outputs.has(key),false,"the remote output is gone before sending the tool result");
              assert.deepEqual(JSON.parse(event.content[0].text),log.expectedAggregate);
              log.push({type:"agent.message",id:id(),content:[{type:"text",text:"Unverified stdout sentinel"}]},
                {type:"session.status_idle",id:id(),stop_reason:{type:"end_turn"}});
            }
            return {data:[message]};
          }
          if (event.type === "user.tool_confirmation") {
            if (event.tool_use_id === log.permission) {
              assert.equal(event.result, "deny");
              log.release();
              return { data: [message] };
            }
            assert.equal(event.result, "allow");
            const tool = log.find((e) => e.id === event.tool_use_id);
            assert.equal(tool.name, "bash");
            if (tool.input.command.includes("find_spec")) {
              log.push({ type: "agent.tool_result", id: id(), content: "3 False", tool_use_id: tool.id });
            } else {
              assert.ok(tool.input.command.includes("summary.json"));
              const scores = log.csv.trim().split("\n").slice(1).map(Number);
              outputs.set(key, { rows: scores.length, total: scores.reduce((a, b) => a + b, 0) });
            }
          }
          if (event.type === "user.message") {
            const request = JSON.parse(event.content[0].text);
            if (
              (request.skill === "connectors" ||
                (request.skill === "questions" && log.profile === "cliente")) &&
              log.budget.max_list_cost.amount === "25"
            ) {
              assert.ok(!log.wasPaused);
              log.wasPaused = true;
              log.push({ type: "session.status_idle", id: id(), stop_reason: { type: "budget_reached" } });
              return { data: [message] };
            }
            if (request.skill === "questions") {
              if(log.board || request.board){
                assert.equal(log.profile,"analista");
                assert.ok(log.board);
                // 25 simulated cents less the reserved review tranche.
                assert.deepEqual(log.budget,{type:"limit",max_list_cost:{currency:"USD",amount:"18"}});
                assert.deepEqual(request.board.map(c=>c.title),["Delivery","Service","Conversation"]);
                assert.ok(request.board.every(c=>c.total>0 && c.period));
                assert.doesNotMatch(JSON.stringify(request.board),/secret|definition|examples|coverage|[0-9a-f]{32}/iu);
                log.push(
                  {type:"agent.message",id:id(),content:[{type:"text",text:"Delivery is part of the overall conversation."}]},
                  {type:"session.status_idle",id:id(),stop_reason:{type:"end_turn"}},
                );
                return {data:[message]};
              }
              if (request.message === "Which period did you mean?") {
                assert.equal(log.profile, "analista");
                log.push(
                  { type: "agent.message", id: id(), content: [{ type: "text", text: "Choose a month to compare." }] },
                  { type: "session.status_idle", id: id(), stop_reason: { type: "end_turn" } },
                );
                return { data: [message] };
              }
              if(log.profile==="analista"){
                const {screen}=request;
                assert.match(screen.period.from,/^\d{4}-\d{2}-\d{2}$/);
                assert.ok(screen.period.from<=screen.period.to);
                if(request.message==="How many in this topic?"){
                  assert.equal(screen.page,"topics");
                  assert.match(screen.topic,/^t[a-f0-9]{32}$/);
                } else if(request.message==="Show this filtered total as a KPI"){
                  assert.equal(screen.page,"mentions");
                  assert.deepEqual(screen.networks,["instagram"]);
                  assert.equal(screen.search,"delivery");
                } else if(request.message==="What did we collect for this period?"){
                  assert.equal(screen.page,"studies");
                } else assert.equal(screen.page,"overview");
              }
              log.questions = (log.questions ?? 0) + 1;
              assert.equal(log.profile, request.role === "noisia_admin" ? "analista" : "cliente");
              log.study = undefined;
              log.push({
                type: "agent.custom_tool_use",
                evaluated_permission: "allow",
                id: id(),
                name: "datos__consultar",
                input: { intent: "summary", period: "screen", country: "", term: "", network: "",
                  ...(log.profile==="analista"?{title:"Selected mentions"}:{}),
                  ...(request.message==="Show this filtered total as a KPI"?{chart:"kpi"}:request.message==="What did we collect for this period?"?{chart:"bar"}:{}) },
              });
              return { data: [message] };
            }
            if (request.skill === "connectors") {
              assert.equal(log.profile, "fuentes");
              assert.equal(request.locale,"en-US");
              assert.ok(request.revision > 0);
              log.push({
                type: "agent.custom_tool_use",
                evaluated_permission: "allow",
                id: id(),
                name: "fuentes__lanzar",
                input: {},
              });
              return { data: [message] };
            }
            assert.equal(
              log.profile,
              request.skill === "study" ? (request.role === "noisia_admin" ? "estudio" : "cliente") : "alta",
            );
          }
          if (log.study) {
            try {
              log.study(log, event);
            } catch (error) {
              console.warn("Synthetic study session", error.name, error.message.slice(0, 140));
              throw error;
            }
          } else if (event.type === "user.message") {
            const input = JSON.parse(event.content[0].text);
            log.push({
              id: id(),
              type: "agent.custom_tool_use",
              evaluated_permission: "allow",
              name: "marca__buscar",
              input: { nombre: input.publicName },
            });
          } else {
            if (event.is_error) throw Error("journey_tool_failed");
            log.push(
              {
                type: "agent.message",
                id: id(),
                content: [
                  {
                    type: "text",
                    text: log.questions?"Here is the result for your selected filters.":log.profile==="fuentes"?"I prepared the source plan.":"Review the brand identity before creating it.",
                  },
                ],
              },
              { type: "session.status_idle", id: id(), stop_reason: { type: "end_turn" } },
            );
          }
          return { data: [message] };
        },
        async *list(key) {
          yield* sessions.get(key);
        },
        async *stream() {},
      },
    },
  };
}
