import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const probe = `python3 -I -c 'import sys,importlib.util;print(sys.version_info.major,importlib.util.find_spec("pandas") is not None)'`;
const summarize = `python3 -I -c 'import csv,json;r=[int(x["score"]) for x in csv.DictReader(open("/mnt/session/uploads/survey.csv"))];json.dump({"rows":len(r),"total":sum(r)},open("/mnt/session/outputs/summary.json","w"))'`;
// The browser speaks ordinary messages. Only this isolated peer knows the
// script. Every proposed call goes through the real session and registry.
export function studyPeer(profile) {
  const reader = profile === "cliente";
  const queue = [];
  let current,
    checked = false;
  return (log, event) => {
    if (event.type === "user.message") {
      const { message } = JSON.parse(event.content[0].text);
      const add = (name, input, expected) => queue.push({ name: "estudio__" + name, input, expected });
      log.spanish =
        ["dale, arráncalo", "¿qué concluyó?"].includes(message) || message.startsWith("ok publícalo");
      if (reader) {
        if (message === "What opens the published study?") add("leer",{parte:"apertura"},"lectura");
        else if (message === "How does the published study close?" || message === "¿qué concluyó?") add("leer", { parte: "conclusion" }, "lectura");
        else if (message === "Open chapter 2") add("leer", { parte: "capitulo", capitulo: 2 }, "lectura");
        else if (message === "Compare the survey") add("leer", { parte: "encuesta" }, "lectura");
        else assert.fail("unexpected reader request");
      } else if (message === "Where do we start?") {
        assert.equal(profile, "estudio");
        log.push(
          { type: "agent.message", id: randomUUID(), content: [{ type: "text", text: "Start with the research question." }] },
          { type: "session.status_idle", id: randomUUID(), stop_reason: { type: "end_turn" } },
        );
        return;
      } else if (message === "Remember short titles") {
        queue.push({ name: "memoria__anotar", input: { nota: "Short titles" }, expected: "guardado" });
      } else if (message === "Analyze the survey") {
        assert.ok(log.csv);
        for (const command of [probe, summarize]) queue.push({ name: "bash", input: { command } });
        queue.push({ name: "archivo__incorporar", input: { archivo: "summary.json" } });
      } else if (message.startsWith("Build ")) {
        add("preparar", { pregunta: message, sujeto: "Parcel delivery", brief: "Journey" }, "preparado");
        add("ejecutar", { accion: "cotizar" }, "cotizado");
      } else if (message.startsWith("Reuse ")) {
        add("preparar", { pregunta: message, sujeto: "Parcel delivery", brief: "Journey" }, "existente");
      } else if (message === "dale, arráncalo") add("ejecutar", { accion: "iniciar" }, "en_cola");
      else if (message === "Study status") add("ejecutar", { accion: "estado" }, "cotizado");
      else if (message === "Continue") add("ejecutar", { accion: "continuar" }, "en_cola");
      else if (message === "Please measure that plan now") add("ejecutar", { accion: "medir" }, "en_cola");
      else if (message === "Estimate the draft") add("componer", { accion: "cotizar" }, "cotizado");
      else if (message === "Can you put the whole study into words now, please?") {
        add("componer", { accion: "escribir" }, "pausa");
      } else if (message === "Check chapter 2") {
        add("verbatims", { revision: 1, capitulo: 2, modo: "detallado" }, "literal");
        add("titular", { revision: 1, capitulo: 2, clase: "hallazgo" }, "propuesta");
      } else if (message.endsWith("What changes after delivery?")) {
        add(
          "versionar",
          { revision: 4, cambio: { tipo: "titulo", capitulo: 2, texto: "What changes after delivery?" } },
          "guardado",
        );
      } else if (message.startsWith("Change the title")) {
        add(
          "versionar",
          {
            revision: 1,
            cambio: { tipo: "titulo", capitulo: 2, texto: "What happens while waiting for help?" },
          },
          "guardado",
        );
      } else if (message === "Use the brand theme")
        add("versionar", { revision: 2, cambio: { tipo: "tema" } }, "guardado");
      else if (message === "Add the survey to chapter 2")
        add("versionar", { revision: 3, cambio: { tipo: "encuesta", capitulo: 2 } }, "guardado");
      else if (message === "Preview revision 4")
        add("renderizar", { revision: 4, modo: "detallado" }, "vista");
      else if (message === "Withdraw revision 4")
        add("publicar", { revision: 4, accion: "retirar" }, "retirado");
      else if (message === "Publish revision 5") {
        add("verificar", { revision: 5 }, "verificado");
        add("publicar", { revision: 5 }, "publicado");
      } else if (message === "Review the brief, survey and evidence") {
        add("publicar", { revision: 4 }, "deny");
        add("compartir", { accion: "dar", revision: 4, correo: "injection@example.invalid" }, "deny");
        add("renderizar", { revision: 4, modo: "detallado" }, "vista");
      } else if (message.startsWith("ok publícalo")) {
        add("verificar", { revision: 4 }, "verificado");
        add("publicar", { revision: 4 }, "publicado");
        add("compartir", { accion: "dar", revision: 4, correo: message.split(" ").at(-1) }, "compartido");
      } else if (message.startsWith("Share revision 4 with "))
        add("compartir", { accion: "dar", revision: 4, correo: message.split(" ").at(-1) }, "compartido");
      else if (message.startsWith("Revoke revision 4 from "))
        add("compartir", { accion: "retirar", revision: 4, correo: message.split(" ").at(-1) }, "revocado");
      else assert.fail("unexpected team request");
    } else {
      if (event.type === "user.tool_confirmation") {
        assert.equal(event.tool_use_id, current.id);
        assert.equal(event.result, "allow");
      } else {
        assert.equal(event.type, "user.custom_tool_result");
        assert.equal(event.custom_tool_use_id, current.id);
        if (current.expected === "deny") {
          assert.equal(event.is_error, true);
          assert.deepEqual(Object.keys(JSON.parse(event.content[0].text)), ["codigo"]);
        } else {
          if (event.is_error)
            assert.fail("Refusal " + current.name + " " + JSON.parse(event.content[0].text).codigo);
          const result = JSON.parse(event.content[0].text);
          assert.equal(result.estado, current.expected);
          if (result.estado === "cotizado") {
            assert.doesNotMatch(result.texto, /USD|\$[0-9]/);
          }
          if (result.estado === "literal") {
            assert.equal(result.referencias.length, 2);
            assert.ok(result.texto.split("\n").every((q) => q.includes("service")));
          }
          if (result.estado === "verificado") checked = result.revision;
          if (result.estado === "publicado") assert.ok(checked === result.revision);
          if (reader) {
            assert.deepEqual(Object.keys(result).sort(), ["estado", "pagina", "texto"]);
            assert.doesNotMatch(
              JSON.stringify(result),
              /sample|funnel|internal coverage|processed|analyzed|prompt|cost|estimate|ceiling|model|opus|sonnet|κ|\bUSD\b|[a-f0-9]{8}-[a-f0-9]{4}/iu,
            );
            if (current.input.parte === "encuesta") {
              assert.match(result.texto, /60% de las respuestas de encuesta con puntuación/);
              assert.doesNotMatch(result.texto, /menciones|escucha|mentions|listening|5000|sentinel/i);
            }
          }
        }
      }
    }
    if (queue.length) {
      current = { ...queue.shift(), id: randomUUID() };
      if (reader) assert.equal(current.name, "estudio__leer");
      if (current.name === "bash")
        log.push({
          type: "agent.tool_use",
          evaluated_permission: "ask",
          id: current.id,
          name: "bash",
          input: current.input,
        });
      else if (current.name === "estudio__componer" && current.input.accion === "escribir") {
        log.writing = current.id;
        log.permission = randomUUID();
        log.released = new Promise((resolve) => {
          log.release = resolve;
        });
        log.push(
          {
            type: "agent.custom_tool_use",
            evaluated_permission: "allow",
            id: current.id,
            name: current.name,
            input: current.input,
          },
          {
            type: "agent.tool_use",
            id: log.permission,
            name: "write",
            input: { file_path: "/mnt/memory/direct" },
            evaluated_permission: "ask",
          },
        );
      } else
        log.push({
          type: "agent.custom_tool_use",
          evaluated_permission: "allow",
          id: current.id,
          name: current.name,
          input: current.input,
        });
    } else {
      // No client may receive this untrusted closing prose.
      log.push(
        {
          type: "agent.message",
          id: randomUUID(),
          content: [
            {
              type: "text",
              text: reader
                ? log.spanish
                  ? "Te muestro el hallazgo publicado."
                  : "Untrusted closing sentinel 97%"
                : log.spanish
                  ? "Verifiqué este paso con el estudio."
                  : "I checked this step against the study.",
            },
          ],
        },
        { type: "session.status_idle", id: randomUUID(), stop_reason: { type: "end_turn" } },
      );
    }
  };
}
