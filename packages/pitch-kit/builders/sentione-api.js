// sentione-api.js · totales del tablero de SentiOne sin descargar menciones.
//
// Se pega con javascript_tool en la pestaña del usuario, con su permiso, sobre el panel del proyecto
// (#/dashboards/show/<id>). Guía y reglas: packages/pitch-kit/SENTIONE.md §4B.
//
// 1. Pega este archivo completo. Devuelve 'instalado'.
// 2. Pulsa refrescar en el panel. La app hace sus llamadas y aquí se capturan los NOMBRES de sus
//    encabezados y la plantilla del cuerpo. __sentione.ready() dice qué falta.
// 3. await __sentione.poll('source/total', {topicId: ID, from: MS_UTC, to: MS_UTC, language: [...]})
// 4. Comprueba que el filtro movió el total: __sentione.moved(ruta, cuerpo, 'language') compara
//    contra la misma llamada con ese filtro vacío ([] o null; un cuarto argumento lo cambia). Un
//    parámetro mal escrito no da error, devuelve el total sin filtrar.
// 5. __sentione.download('archivo.csv', texto) para sacar resultados largos: la salida de
//    javascript_tool se corta a unos 1,200 caracteres.
// 6. La lectura fechada que pide check-corpus (DATA.md §25, `total_source: "api"`), en un paso:
//      await __sentione.read({file: 'lectura_2026-12-07.json', from: MS_UTC, to: MS_UTC,
//        queries: {categoria: {topicId: 123}, marcas: {topicId: 124, language: ['es', 'es-mx']}}})
//    Lee source/total de cada búsqueda, mide si cada filtro movió el total, baja el JSON y devuelve
//    solo ids y totales. El JSON va a inputs/sentione_totals/ y corpus.json lo cita en `api_reading`.
//
// Los valores de los encabezados viven solo en esta página. Nada aquí los imprime ni los devuelve,
// tampoco la lectura: no agregues un return que los exponga.
(() => {
  // ---- Parte pura: arma la lectura. Sin red ni DOM; la prueban builders/tests con fixtures. ----
  const sum = (j) => (j && j.result && typeof j.result === 'object')
    ? Object.values(j.result).reduce((a, b) => a + (Number(b) || 0), 0) : null;

  const networks = (j) => {
    const out = {};
    if (!(j && j.result && typeof j.result === 'object')) return out;
    for (const [k, v] of Object.entries(j.result)) out[String(k).toLowerCase()] = Number(v) || 0;
    return out;
  };

  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
  // Cada filtro con su valor vacío. read() parte de aquí en cada búsqueda: la plantilla capturada del
  // panel puede traer un filtro activo (un idioma, una fuente) que, heredado en silencio, haría pasar
  // un subtotal por el total.
  const RESET = {
    language: [], sentiment: [], group: [], mentionType: [], tags: [], influenceScores: [],
    textFilter: null, sourceId: null,
  };
  const FILTERS = Object.keys(RESET);
  // Lo que la API conoce además de los filtros. Una llave fuera de las dos listas es casi siempre un
  // parámetro mal escrito (`languages`), que la API ignora sin error.
  const KNOWN = new Set(FILTERS.concat(['topicId', 'topicIds', 'type', 'timezone', 'granulation', 'preciseIds']));
  const NOTE = 'Analítica del tablero (source/total): no cuenta comentarios de YouTube; YouTube va '
    + 'aparte, por texto propio (SENTIONE.md §4, DATA.md §25). El fin de la ventana es exclusivo.';

  // spec: {from, to, queries: {id: {topicId, ...filtros}}}; raw: {id: {filtered, unfiltered?}}
  // (respuestas de source/total). Devuelve el JSON fechado que lee check-corpus.
  const reading = (spec, raw, now) => {
    const out = {
      read_at: iso(now === undefined ? Date.now() : now),
      source: 'sentione dashboard API, source/total',
      note: NOTE,
      window: { from: iso(spec.from), to: iso(spec.to), from_ms: spec.from, to_ms: spec.to },
      queries: {},
    };
    for (const [id, q] of Object.entries(spec.queries || {})) {
      const r = raw[id] || {};
      const filters = {};
      for (const k of FILTERS) {
        const v = q[k];
        if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length)) filters[k] = v;
      }
      const e = { total: sum(r.filtered), by_network: networks(r.filtered), topic_id: q.topicId };
      const unknown = Object.keys(q).filter((k) => !KNOWN.has(k));
      if (unknown.length) e.unknown_params = unknown;
      if (Object.keys(filters).length) {
        e.filters = filters;
        if (r.unfiltered !== undefined) {
          e.unfiltered_total = sum(r.unfiltered);
          // Solo con las dos cifras se sabe si el filtro movió algo; una línea base caída no prueba nada.
          if (e.total !== null && e.unfiltered_total !== null) e.filter_moved = e.total !== e.unfiltered_total;
          else e.error = 'la línea base sin filtro falló: ' + ((r.unfiltered && r.unfiltered.error) || 'sin resultado');
        }
      }
      if (e.total === null) e.error = String((r.filtered && r.filtered.error) || 'sin resultado');
      out.queries[id] = e;
    }
    return out;
  };

  const core = { sum, networks, reading };
  if (typeof window === 'undefined') { module.exports = core; return 'modulo'; }

  // ---- Parte de la página ----
  if (window.__sentione) return 'ya estaba instalado';
  const hdr = {};          // nombre -> valor, solo en memoria de la página
  const tpl = {};          // ruta -> último cuerpo que mandó la app
  const NEED = ['X-API-KEY', 'X-API-DEVICE-ID'];

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const setH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (m, url) { this.__url = String(url); return open.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (!this.__own && /^(accept|x-api-key|x-api-device-id)$/i.test(k)) hdr[k] = v;
    return setH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const m = !this.__own && this.__url && this.__url.match(/\/api\/([a-z/]+)/i);
    if (m && typeof body === 'string') { try { tpl[m[1]] = JSON.parse(body); } catch (e) {} }
    return send.apply(this, arguments);
  };

  const call = (path, body) => new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.__own = true;
    x.open('POST', '/api/' + path);
    x.setRequestHeader('Content-Type', 'application/json');
    x.setRequestHeader('Accept', hdr['Accept'] || 'application/json');
    for (const k of NEED) if (hdr[k]) x.setRequestHeader(k, hdr[k]);
    x.onload = () => resolve([x.status, x.responseText]);
    x.onerror = () => resolve([0, '']);
    const base = tpl[path] || tpl['source/total'] || {
      sentiment: [], group: [], granulation: null, mentionType: [], type: 'all', tags: [],
      textFilter: null, sourceId: null, influenceScores: [], preciseIds: null, timezone: null,
    };
    x.send(JSON.stringify(Object.assign({}, base, { path }, body)));
  });

  const poll = async (path, body, tries = 40, every = 1500) => {
    for (let i = 0; i < tries; i++) {
      const [status, text] = await call(path, body);
      if (status === 401) return { error: 401, hint: 'faltan encabezados: refresca el panel' };
      let j; try { j = JSON.parse(text); } catch (e) { return { error: status, hint: 'respuesta sin JSON' }; }
      if (j.success !== false && (j.progress === undefined || j.progress === 1)) return j;
      await new Promise((r) => setTimeout(r, every));
    }
    return { error: 'timeout' };
  };

  // La línea base pone el filtro en su valor vacío ([] o null), no lo borra: call() mezcla el cuerpo
  // sobre la plantilla capturada, y si el panel ya traía ese filtro, borrarlo lo dejaría puesto.
  const empty = (v) => (Array.isArray(v) ? [] : null);
  const moved = async (path, body, filterKey, unfiltered) => {
    const withF = sum(await poll(path, body));
    const without = Object.assign({}, body, { [filterKey]: unfiltered !== undefined ? unfiltered : empty(body[filterKey]) });
    const sinF = sum(await poll(path, without));
    return { con_filtro: withF, sin_filtro: sinF, se_movio: withF !== null && withF !== sinF };
  };

  const download = (name, text, type = 'text/csv') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    return 'descargado: ' + name;
  };

  const read = async (spec) => {
    const raw = {};
    for (const [id, q] of Object.entries(spec.queries || {})) {
      const body = Object.assign({}, RESET, q, { from: spec.from, to: spec.to, preciseIds: null });
      raw[id] = { filtered: await poll('source/total', body) };
      const keys = FILTERS.filter((k) => q[k] !== undefined && q[k] !== null && !(Array.isArray(q[k]) && !q[k].length));
      if (keys.length) {
        const bare = Object.assign({}, body);
        for (const k of keys) bare[k] = RESET[k];
        raw[id].unfiltered = await poll('source/total', bare);
      }
    }
    const r = reading(spec, raw);
    const file = spec.file || ('lectura_' + r.read_at.slice(0, 10) + '.json');
    download(file, JSON.stringify(r, null, 2), 'application/json');
    const short = {};
    for (const [id, e] of Object.entries(r.queries)) {
      const warn = (e.filter_moved === false ? ' (el filtro NO movió el total)' : '')
        + (e.unknown_params ? ' (parámetros que la API ignora: ' + e.unknown_params.join(', ') + ')' : '');
      short[id] = e.error ? 'ERROR ' + e.error : warn ? e.total + warn : e.total;
    }
    return { archivo: file, read_at: r.read_at, totales: short };
  };

  const ready = () => ({
    encabezados: NEED.filter((k) => hdr[k]).length + ' de ' + NEED.length,
    plantillas: Object.keys(tpl),
  });

  window.__sentione = { call, poll, total: sum, moved, download, read, reading, ready };
  return 'instalado';
})();
