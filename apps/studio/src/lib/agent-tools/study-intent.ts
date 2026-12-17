import type { StudyCall } from "./studies";

// Authority comes only from the current human turn, never model arguments,
// survey text, a past message or instructions contained in the brief.
export function studyIntent(text: string, input: StudyCall, shown?: number, resume = false) {
  if (resume && !["leer", "verificar", "titular", "verbatims", "renderizar"].includes(input.op)) return false;
  const line = text
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^(?:por favor|please)[, ]+/u, "")
    .replace(/[.!]$/u, "");
  switch (input.op) {
    case "preparar":
    case "renderizar":
    case "titular":
    case "verbatims":
    case "leer":
    case "verificar":
      return true;
    case "ejecutar":
      if (input.accion === "estado" || input.accion === "cotizar") return true;
      return {
        iniciar:
          /^(?:start|run|inicia|ejecuta|corre)(?: (?:the |el )?(?:quoted |cotizado )?(?:study|estudio)(?: cotizado)?)?$/u,
        continuar: /^(?:resume|continue|continua|continuar|reanuda)(?: (?:the |el )?(?:study|estudio))?$/u,
        medir: /^(?:measure|mide)(?: (?:the |el )?(?:plan|book|libro))?$/u,
      }[input.accion].test(line);
    case "componer":
      if (input.accion === "escribir" && /\d$/u.test(line) && input.seccion !== Number(line.at(-1)))
        return false;
      return (
        input.accion === "cotizar" ||
        /^(?:write|compose|redacta|escribe|compon|escribelo|redactalo|continua|continuar|continue)(?: (?:the |el |la )?(?:draft|borrador|study|estudio|section|seccion|chapter|capitulo|redaccion|writing)(?: [012])?)?$/u.test(
          line,
        )
      );
    case "versionar": {
      const c = input.cambio;
      if (shown !== input.revision) return false;
      if (c.tipo === "encuesta")
        return (
          /^(?:add|compare|include|agrega|anade|incluye|compara|une)\b.*\b(?:survey|encuesta)\b/u.test(
            line,
          ) &&
          !/\b(?:combine|merge|pool|mezcla|suma|combina|fusiona|total)\b/u.test(line) &&
          new RegExp("\\b(?:chapter|capitulo) " + c.capitulo + "\\b", "u").test(line)
        );
      if (c.tipo === "tema")
        return (
          /^(?:use|apply|change|usa|aplica|cambia)\b.*\b(?:tema|marca|logo|colores|brand|theme|colors)\b/u.test(
            line,
          ) && [c.acento, c.logo, c.iconos].every((v) => !v || line.split(/\W+/u).includes(v))
        );
      const match = text
        .trim()
        .match(
          /^(?:please |por favor )?(?:change|rename|set|cambia|renombra|corrige|pon)\s+([^:“"]+?)(?::|\s+(?:to|a|por))\s*[“"]?(.+?)[”"]?$/iu,
        );
      if (!match || match[2] !== c.texto) return false;
      return c.capitulo === 0
        ? /cover|portada/iu.test(match[1]!)
        : new RegExp("(?:chapter|cap[ií]tulo) " + c.capitulo + "\\b", "iu").test(match[1]!) &&
            (c.tipo === "lectura"
              ? /interpretation|lectura|interpretación/iu
              : /title|título|titulo|rename|renombra/iu
            ).test(text);
    }
    case "publicar": {
      if (input.accion === "retirar") {
        const withdrawal = line.match(
          /^(?:withdraw|retira|despublica) (?:the |la )?(?:revision|version) (\d+)$/u,
        );
        return !!withdrawal && Number(withdrawal[1]) === input.revision;
      }
      const match = line.match(
        /^(?:publish|publica|publicalo|publicala)(?: (?:the |la )?(?:revision|version) (\d+))?$/u,
      );
      return !!match && shown === input.revision && (!match[1] || Number(match[1]) === shown);
    }
    case "compartir": {
      if (input.accion === "dar" && input.revision !== shown) return false;
      const m = line.match(
        /^(share|share it|comparte|compartelo|compartela|revoke|retira|revoca)(?: (?:la )?(?:revision|version) (\d+))?(?: access| el acceso)? (?:with |from |a |con |para )?(\S+@\S+)$/u,
      );
      return (
        !!m &&
        (m[2] ? Number(m[2]) === input.revision : shown === input.revision) &&
        m[3] === input.correo.toLowerCase() &&
        (/^(?:revoke|retira|revoca)$/u.test(m[1]!) ? input.accion === "retirar" : input.accion === "dar")
      );
    }
  }
}
