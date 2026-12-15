// Mensajes (chat directo de SGM, `99 §266`) · DOBLES para las pruebas de datos y pantalla (no es una prueba).
// · crearFirestoreChat: un Firestore en memoria con la MISMA forma de llamadas que usa data/mensajes.js:
//   doc, collection, query, where, orderBy, limit, startAfter, getDoc[FromServer], getDocs[FromServer],
//   getCountFromServer, setDoc, updateDoc, writeBatch, serverTimestamp (también ANIDADO en mapas y en rutas
//   «leido.<uid>»; dentro de una lista lanza, como el SDK) y onSnapshot (consulta o documento; con o sin
//   {includeMetadataChanges}; metadata {fromCache, hasPendingWrites}; data({serverTimestamps:'estimate'})).
//   Todas las marcas de un mismo lote llevan la MISMA hora (como request.time). NO evalúa reglas (eso lo hace
//   tests-rules/mensajes.rules.test.js en el emulador): registra cada lote TAL COMO se envió. Solo imita, si
//   se pide ({frenoMs: 1000}), el FRENO de 1 s de chatConvEnvio, con el reloj del doble.
// · crearStorageChat: un Storage en memoria: ref, uploadBytesResumable (progreso por pasos, fallo forzable,
//   cancel, colgada «sin señal»), uploadBytes, getBlob (devuelve el tipo GUARDADO, como el real), getBytes,
//   getMetadata (con timeCreated; colgable). Como la regla (`resource == null`), no deja sobrescribir.
// · crearRelojVirtual: un reloj de mentira para esperar(ms) (los reintentos del freno corren sin esperar de verdad)
//   y su `temporizador` (los topes y el vigía de data/mensajes.js con el MISMO reloj).
// · MUESTRAS: bytes inventados de JPEG (con y sin Exif), PNG, GIF, WEBP, MP4, MOV, WEBM, HEIC, PDF, HTML y SVG.
// Sin imports de Node: también sirve en el navegador (vista previa _dev/zz-preview-mensajes.html).
// Repo público: uids, nombres y correos inventados.

// ── Marcas de tiempo ───────────────────────────────────────────────────────────
/** Lo que devuelve serverTimestamp() (centinela). */
export const MARCA_TS = Object.freeze({ __marca: 'serverTimestamp' });

/** Timestamp de mentira (toMillis, toDate, seconds, nanoseconds, isEqual). */
export class TsFalso {
  constructor(ms) { this._ms = ms; }
  toMillis() { return this._ms; }
  toDate() { return new Date(this._ms); }
  get seconds() { return Math.floor(this._ms / 1000); }
  get nanoseconds() { return (this._ms % 1000) * 1e6; }
  isEqual(o) { return !!o && typeof o.toMillis === 'function' && o.toMillis() === this._ms; }
}
/** Una marca del servidor que todavía no confirma (escritura pendiente): `estimado` es la hora local. */
class TsPendiente { constructor(estimado) { this.estimado = estimado; } }

const esMapa = (v) => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof TsFalso) && !(v instanceof TsPendiente)
  && !(v instanceof Uint8Array) && !(typeof Blob !== 'undefined' && v instanceof Blob);

/** Copia profunda que resuelve los centinelas con `resolver()`. En una lista, como el SDK: error. */
function resolverMarcas(v, resolver, enLista = false) {
  if (v === MARCA_TS) {
    if (enLista) throw new Error('serverTimestamp() is not currently supported inside arrays');
    return resolver();
  }
  if (Array.isArray(v)) return v.map((x) => resolverMarcas(x, resolver, true));
  if (esMapa(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolverMarcas(x, resolver, enLista)]));
  return v;
}
/** Lo que entrega data(): una marca pendiente es null, o su estimado con serverTimestamps:'estimate'. */
function materializar(v, modo) {
  if (v instanceof TsPendiente) return modo === 'estimate' ? new TsFalso(v.estimado) : null;
  if (Array.isArray(v)) return v.map((x) => materializar(x, modo));
  if (esMapa(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, materializar(x, modo)]));
  return v;
}
/** Confirma las marcas pendientes con la hora del servidor. */
function confirmarMarcas(v, ms) {
  if (v instanceof TsPendiente) return new TsFalso(ms);
  if (Array.isArray(v)) return v.map((x) => confirmarMarcas(x, ms));
  if (esMapa(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, confirmarMarcas(x, ms)]));
  return v;
}
const hayPendientes = (v) => (v instanceof TsPendiente) || (Array.isArray(v) ? v.some(hayPendientes)
  : esMapa(v) ? Object.values(v).some(hayPendientes) : false);

/** Un update como el del SDK: una clave con puntos («leido.uid») es una RUTA y cambia solo ese campo. */
function conRuta(obj, ruta, valor) {
  const [k, ...resto] = ruta;
  const base = esMapa(obj) ? obj : {};
  return { ...base, [k]: resto.length ? conRuta(base[k], resto, valor) : valor };
}
function aplicarUpdate(previo, cambios) {
  let out = { ...(previo || {}) };
  for (const [k, v] of Object.entries(cambios)) out = k.includes('.') ? conRuta(out, k.split('.'), v) : { ...out, [k]: v };
  return out;
}

// ── Firestore en memoria ───────────────────────────────────────────────────────
const errorCon = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };
const campo = (x, f) => String(f).split('.').reduce((o, k) => (o == null ? undefined : o[k]), x);
const valorOrden = (v) => (v instanceof TsFalso ? v.toMillis() : v instanceof TsPendiente ? v.estimado : v);
function comparar(a, b) {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * @param {object} [op]
 * @param {number}   [op.inicioMs]   hora del «servidor» al empezar (por defecto 14/12/2026 10:00 en Bogotá)
 * @param {number}   [op.pasoMs]     cuánto avanza el reloj en cada escritura (por defecto 1500: pasa el freno de 1 s)
 * @param {boolean}  [op.sinConexion]  lecturas *FromServer y getCountFromServer fallan; las escuchas entregan vacío fromCache
 * @param {number}   [op.denegarLotes] cuántos de los próximos commits se niegan (permission-denied) SIN que la conversación
 *   cambie: para data/mensajes.js eso NO es el freno (corta en 2 intentos con TEXTOS_CHAT.noAceptoRecargar)
 * @param {number}   [op.frenoLotes] cuántos de los próximos commits niega EL FRENO de 1 s porque el otro escribió entre
 *   medio: se niegan (permission-denied) y la conversación del lote queda con actualizadoEn = la hora del doble (así la
 *   página sabe que sí era el freno y sigue reintentando; 6 seguidos → TEXTOS_CHAT.noAceptoMensaje)
 * @param {boolean}  [op.colgarLotes]  los commits se aplican EN LOCAL (pendientes) y no responden hasta confirmarPendientes()
 * @param {number}   [op.perderRespuesta] cuántos commits entran al servidor pero responden 'unavailable'
 * @param {(ops:Array, leer:(ruta:string)=>object|undefined)=>(string|null)} [op.reglas]
 *   código de error para negar un lote (p. ej. 'permission-denied'), o null para dejarlo pasar
 * @param {number}   [op.frenoMs]  como chatConvEnvio: niega (permission-denied) el update de chat_conv/{id} que
 *   llegaría a frenoMs o menos de su actualizadoEn guardado (la hora del lote = el reloj + pasoMs)
 */
export function crearFirestoreChat(op = {}) {
  const store = new Map();      // ruta → datos (con TsFalso / TsPendiente)
  const pendientesDoc = new Set();   // rutas con escritura local sin confirmar
  const lotes = [];             // [{ops:[{tipo, ruta, datos}], resultado}] tal como se enviaron
  const consultas = [];         // [{ruta, filtros, via}]
  const lecturas = [];          // [{ruta, via}] getDoc / getDocFromServer
  const oyentes = new Set();
  const colgados = [];          // [{ok, ops}] commits que esperan confirmarPendientes()
  const opciones = { sinConexion: false, denegarLotes: 0, frenoLotes: 0, colgarLotes: false, perderRespuesta: 0, reglas: null, ...op };
  let reloj = Number.isFinite(op.inicioMs) ? op.inicioMs : Date.UTC(2026, 11, 14, 15, 0, 0);
  const paso = Number.isFinite(op.pasoMs) ? op.pasoMs : 1500;
  let n = 0;
  const db = { falso: true, tipo: 'firestore' };

  const siguienteHora = () => (reloj += paso);
  const ref = (path) => ({ tipo: 'doc', path, id: path.split('/').pop(), parent: { path: path.split('/').slice(0, -1).join('/') } });
  const autoId = () => {
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let s = 'Auto'; const k = ++n;
    for (let i = 0; i < 16; i++) s += abc[(k * 7 + i * 13) % abc.length];
    return s;
  };

  function fotoDoc(path, desdeCache) {
    const d = store.get(path);
    const pend = pendientesDoc.has(path);
    return {
      id: path.split('/').pop(),
      ref: ref(path),
      exists: () => d !== undefined,
      data: (o) => (d === undefined ? undefined : materializar(d, o && o.serverTimestamps)),
      get: (c) => (d === undefined ? undefined : materializar(campo(d, c), 'none')),
      metadata: { hasPendingWrites: pend, fromCache: !!desdeCache },
      _datos: d
    };
  }

  function ejecutar(q) {
    const pref = q.ruta + '/';
    let docs = [...store.keys()].filter((k) => k.startsWith(pref) && !k.slice(pref.length).includes('/'))
      .map((k) => ({ path: k, id: k.slice(pref.length), d: store.get(k) }));
    const OPS = {
      '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
      'in': (a, b) => Array.isArray(b) && b.includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b)
    };
    for (const f of q.filtros.filter((x) => x.t === 'where')) {
      if (!OPS[f.opr]) throw new Error('operador no soportado en el doble: ' + f.opr);
      docs = docs.filter((x) => OPS[f.opr](valorOrden(campo(x.d, f.campo)), valorOrden(f.valor)));
    }
    const orden = q.filtros.filter((x) => x.t === 'orderBy');
    for (const o of orden) docs = docs.filter((x) => campo(x.d, o.campo) !== undefined);   // como Firestore: sin el campo, fuera
    const dirFinal = orden.length ? orden[orden.length - 1].dir : 'asc';
    const cmp = (a, b) => {
      for (const o of orden) {
        const c = comparar(valorOrden(campo(a.d, o.campo)), valorOrden(campo(b.d, o.campo)));
        if (c) return o.dir === 'desc' ? -c : c;
      }
      const c = comparar(a.id, b.id);
      return dirFinal === 'desc' ? -c : c;
    };
    docs.sort(cmp);
    const sa = q.filtros.find((x) => x.t === 'startAfter');
    if (sa) {
      const cur = sa.foto && sa.foto._datos !== undefined ? { id: sa.foto.id, d: sa.foto._datos } : null;
      if (!cur) throw new Error('startAfter del doble: pase la foto (DocumentSnapshot) de un documento');
      docs = docs.filter((x) => cmp(x, cur) > 0);
    }
    const lim = q.filtros.find((x) => x.t === 'limit');
    if (lim) docs = docs.slice(0, lim.n);
    return docs.map((x) => x.path);
  }

  function fotoConsulta(q, desdeCache) {
    const rutas = desdeCache ? [] : ejecutar(q);
    const docs = rutas.map((p) => fotoDoc(p, desdeCache));
    return {
      docs, size: docs.length, empty: !docs.length,
      metadata: { fromCache: !!desdeCache, hasPendingWrites: docs.some((x) => x.metadata.hasPendingWrites) },
      forEach: (fn) => docs.forEach(fn),
      docChanges: () => docs.map((doc, i) => ({ type: 'added', doc, oldIndex: -1, newIndex: i }))
    };
  }

  function avisar() {
    for (const o of [...oyentes]) queueMicrotask(() => { if (oyentes.has(o)) o.entregar(); });
  }

  /** Aplica las operaciones de un lote. `pendiente`: como la compensación del SDK (aún sin servidor). */
  function aplicar(ops, pendiente) {
    const ms = pendiente ? reloj + 1 : siguienteHora();
    const marca = pendiente ? () => new TsPendiente(ms) : () => new TsFalso(ms);
    for (const o of ops) {
      if (o.tipo === 'set') store.set(o.ruta, resolverMarcas(o.datos, marca));
      else if (o.tipo === 'update') store.set(o.ruta, aplicarUpdate(store.get(o.ruta), resolverMarcas(o.datos, marca)));
      else if (o.tipo === 'delete') store.delete(o.ruta);
      if (pendiente) pendientesDoc.add(o.ruta); else pendientesDoc.delete(o.ruta);
    }
  }

  function comprometer(ops) {
    const registro = { ops, resultado: null };
    lotes.push(registro);
    // Validación como la del SDK antes de enviar: marca dentro de lista, update sin documento.
    try { for (const o of ops) resolverMarcas(o.datos || {}, () => 0); } catch (e) { registro.resultado = 'invalido'; return Promise.reject(errorCon('invalid-argument', e.message)); }
    for (const o of ops) {
      if (o.tipo === 'update' && !store.has(o.ruta)) { registro.resultado = 'no_existe'; return Promise.reject(errorCon('not-found', 'No document to update: ' + o.ruta)); }
    }
    if (opciones.denegarLotes > 0) { opciones.denegarLotes -= 1; registro.resultado = 'denegado'; return Promise.reject(errorCon('permission-denied', 'Missing or insufficient permissions.')); }
    if (opciones.frenoLotes > 0) {
      opciones.frenoLotes -= 1;
      registro.resultado = 'denegado'; registro.freno = true;
      // «El otro escribió entre medio»: la conversación del lote cambia de actualizadoEn, como con el freno de verdad.
      const hora = siguienteHora();
      for (const o of ops) {
        if (o.tipo === 'update' && /^chat_conv\/[^/]+$/.test(o.ruta)) store.set(o.ruta, { ...store.get(o.ruta), actualizadoEn: new TsFalso(hora) });
      }
      avisar();
      return Promise.reject(errorCon('permission-denied', 'Missing or insufficient permissions.'));
    }
    if (Number(opciones.frenoMs) > 0) {
      const hora = reloj + paso;
      for (const o of ops) {
        const previa = o.tipo === 'update' && /^chat_conv\/[^/]+$/.test(o.ruta) ? store.get(o.ruta) : null;
        const antes = previa ? valorOrden(previa.actualizadoEn) : null;
        if (typeof antes === 'number' && hora <= antes + Number(opciones.frenoMs)) {
          registro.resultado = 'denegado'; registro.freno = true; registro.hora = hora;
          return Promise.reject(errorCon('permission-denied', 'Missing or insufficient permissions.'));
        }
      }
    }
    if (typeof opciones.reglas === 'function') {
      const c = opciones.reglas(ops, (r) => store.get(r));
      if (c) { registro.resultado = 'denegado'; return Promise.reject(errorCon(c, 'Negado por las reglas del doble.')); }
    }
    if (opciones.colgarLotes) {
      aplicar(ops, true);
      registro.resultado = 'pendiente';
      avisar();
      return new Promise((ok) => colgados.push({ ok, ops, registro }));
    }
    registro.hora = reloj + paso;
    aplicar(ops, false);
    avisar();
    if (opciones.perderRespuesta > 0) { opciones.perderRespuesta -= 1; registro.resultado = 'entro_sin_respuesta'; return Promise.reject(errorCon('unavailable', 'Se perdió la respuesta.')); }
    registro.resultado = 'entro';
    return Promise.resolve();
  }

  const leerUno = async (r, servidor) => {
    lecturas.push({ ruta: r.path, via: servidor ? 'getDocFromServer' : 'getDoc' });
    if (servidor && opciones.sinConexion) throw errorCon('unavailable', 'Failed to get document because the client is offline.');
    return fotoDoc(r.path, false);
  };
  const leerVarios = async (q, servidor, via) => {
    consultas.push({ ruta: q.ruta, filtros: q.filtros, via });
    if (servidor && opciones.sinConexion) throw errorCon('unavailable', 'Failed to get documents because the client is offline.');
    return fotoConsulta(q, false);
  };

  const F = {
    serverTimestamp: () => MARCA_TS,
    doc(a, ...seg) {
      if (a && a.tipo === 'col') return ref(a.path + '/' + (seg.length ? seg.join('/') : autoId()));
      return ref(seg.join('/'));
    },
    collection(a, ...seg) {
      const base = a && a.tipo === 'doc' ? a.path + '/' : '';
      return { tipo: 'col', path: base + seg.join('/'), id: seg[seg.length - 1] };
    },
    where: (c, opr, valor) => ({ t: 'where', campo: c, opr, valor }),
    orderBy: (c, dir = 'asc') => ({ t: 'orderBy', campo: c, dir }),
    limit: (k) => ({ t: 'limit', n: k }),
    startAfter: (foto) => ({ t: 'startAfter', foto }),
    query: (col, ...filtros) => ({ tipo: 'query', ruta: col.path, filtros }),
    getDoc: (r) => leerUno(r, false),
    getDocFromServer: (r) => leerUno(r, true),
    getDocs: (q) => leerVarios(q.tipo === 'col' ? { ruta: q.path, filtros: [] } : q, false, 'getDocs'),
    getDocsFromServer: (q) => leerVarios(q.tipo === 'col' ? { ruta: q.path, filtros: [] } : q, true, 'getDocsFromServer'),
    async getCountFromServer(q) {
      consultas.push({ ruta: q.ruta, filtros: q.filtros, via: 'getCountFromServer' });
      if (opciones.sinConexion) throw errorCon('unavailable', 'offline');
      const count = ejecutar(q).length;
      return { data: () => ({ count }) };
    },
    setDoc: (r, datos) => comprometer([{ tipo: 'set', ruta: r.path, datos }]),
    updateDoc: (r, datos) => comprometer([{ tipo: 'update', ruta: r.path, datos }]),
    writeBatch() {
      const ops = [];
      const b = {
        set(r, datos) { ops.push({ tipo: 'set', ruta: r.path, datos }); return b; },
        update(r, datos) { ops.push({ tipo: 'update', ruta: r.path, datos }); return b; },
        delete(r) { ops.push({ tipo: 'delete', ruta: r.path }); return b; },
        commit: () => comprometer(ops)
      };
      return b;
    },
    /** onSnapshot(objetivo, [opciones], siguiente | {next, error}, [error]) */
    onSnapshot(objetivo, ...args) {
      let opts = {};
      if (args[0] && typeof args[0] === 'object' && typeof args[0].next !== 'function' && typeof args[0].error !== 'function') opts = args.shift() || {};
      let sig = args[0]; let mal = args[1];
      if (sig && typeof sig === 'object') { mal = sig.error; sig = sig.next; }
      const esDoc = objetivo && objetivo.tipo === 'doc';
      const q = esDoc ? null : (objetivo.tipo === 'col' ? { ruta: objetivo.path, filtros: [] } : objetivo);
      if (q) consultas.push({ ruta: q.ruta, filtros: q.filtros, via: 'onSnapshot' });
      let ultimaClave = null;
      const o = {
        opts,
        entregar() {
          try {
            const desdeCache = !!opciones.sinConexion;
            const foto = esDoc ? fotoDoc(objetivo.path, desdeCache) : fotoConsulta(q, desdeCache);
            // Sin includeMetadataChanges, un cambio SOLO de metadatos no se entrega (como el SDK).
            const clave = JSON.stringify(esDoc ? [foto._datos === undefined ? null : 1] : foto.docs.map((x) => [x.id, x._datos]),
              (k, v) => (v instanceof TsFalso ? 'T' + v.toMillis() : v instanceof TsPendiente ? 'P' + v.estimado : v));
            const meta = JSON.stringify(foto.metadata) + (esDoc ? '' : foto.docs.map((x) => JSON.stringify(x.metadata)).join(''));
            if (ultimaClave !== null && !opts.includeMetadataChanges && clave === ultimaClave.datos) return;
            if (ultimaClave !== null && clave === ultimaClave.datos && meta === ultimaClave.meta) return;
            ultimaClave = { datos: clave, meta };
            if (typeof sig === 'function') sig(foto);
          } catch (e) { if (typeof mal === 'function') mal(e); }
        }
      };
      oyentes.add(o);
      queueMicrotask(() => { if (oyentes.has(o)) o.entregar(); });
      return () => { oyentes.delete(o); };
    }
  };

  return {
    F, db, store, lotes, consultas, lecturas, opciones,
    /** Siembra un documento (las marcas se vuelven hora del servidor). */
    poner(path, datos) { store.set(path, resolverMarcas(datos, () => new TsFalso(siguienteHora()))); avisar(); },
    /** Lo guardado en una ruta, con las marcas como milisegundos (para comparar). */
    leer(path) {
      const d = store.get(path);
      return d === undefined ? undefined : JSON.parse(JSON.stringify(materializar(d, 'estimate'), (k, v) => (v && v._ms !== undefined ? v._ms : v)));
    },
    /** Escuchas abiertas ahora mismo. */
    oyentesActivos: () => oyentes.size,
    /** Hora actual del «servidor» y avanzarla (para el freno de 1 s). */
    ahora: () => reloj,
    avanzar(ms) { reloj += ms; },
    /** Sin red / con red: al volver, las escuchas reciben lo del servidor (fromCache false). */
    desconectar() { opciones.sinConexion = true; avisar(); },
    conectar() { opciones.sinConexion = false; avisar(); },
    /** Confirma los lotes colgados (colgarLotes): marcas → hora del servidor, sin pendientes. */
    confirmarPendientes() {
      const ms = siguienteHora();
      for (const r of pendientesDoc) if (hayPendientes(store.get(r))) store.set(r, confirmarMarcas(store.get(r), ms));
      pendientesDoc.clear();
      const lista = colgados.splice(0);
      for (const c of lista) c.registro.resultado = 'entro';
      opciones.colgarLotes = false;
      avisar();
      for (const c of lista) c.ok();
    }
  };
}

// ── Storage en memoria ─────────────────────────────────────────────────────────
const errorSt = (code) => { const e = new Error('Firebase Storage: ' + code); e.code = code; return e; };
const comoBlob = (datos, tipo) => {
  if (typeof Blob !== 'undefined' && datos instanceof Blob) return new Blob([datos], { type: tipo });
  const u = datos instanceof ArrayBuffer ? new Uint8Array(datos) : datos;
  return new Blob([u], { type: tipo });
};

/**
 * @param {object} [op]
 * @param {number|((ruta:string, modo:'resumable'|'simple')=>boolean)} [op.falloSubida]
 *   número: cuántas de las próximas subidas fallan a medio camino ('storage/retry-limit-exceeded');
 *   función: decide por ruta y modo.
 * @param {number}  [op.pasos]   eventos de progreso por subida reanudable (por defecto 4)
 * @param {boolean} [op.permitirSobrescribir]  por defecto false (la regla exige resource == null)
 * @param {Set<string>|null} [op.lectores]  si se da, solo estas rutas se pueden bajar (las demás: unauthorized)
 * @param {() => number} [op.ahoraMs]  hora de cada subida para timeCreated (por defecto Date.now)
 * @param {boolean|((ruta:string)=>boolean)} [op.colgarSubidas]  «sin señal»: la subida empieza y nunca avanza
 *   (sin eventos de progreso) hasta que se cancela o se llama a soltarSubidas()
 * @param {boolean} [op.colgarMetadatos]  getMetadata nunca responde (el SDK sin señal lo reintentaría 2 min)
 * @param {number}  [op.perderRespuestaSubida]  cuántas subidas GUARDAN el objeto pero responden con error
 */
export function crearStorageChat(op = {}) {
  const objetos = new Map();   // ruta → {blob, contentType, size, timeCreated}
  const subidas = [];          // {ruta, modo, size, contentType, resultado}
  const descargas = [];        // {ruta, via}
  const metadatos = [];        // rutas pedidas con getMetadata
  const colgadas = new Set();  // subidas colgadas: () => seguir
  const opciones = { falloSubida: 0, pasos: 4, permitirSobrescribir: false, ahoraMs: () => Date.now(), colgarSubidas: false,
    colgarMetadatos: false, perderRespuestaSubida: 0, ...op };
  const fecha = () => new Date(opciones.ahoraMs()).toISOString();
  const colgar = (ruta) => (typeof opciones.colgarSubidas === 'function' ? !!opciones.colgarSubidas(ruta) : !!opciones.colgarSubidas);
  const storage = { falso: true, tipo: 'storage' };

  const debeFallar = (ruta, modo) => {
    const f = opciones.falloSubida;
    if (typeof f === 'function') return !!f(ruta, modo);
    if (Number(f) > 0) { opciones.falloSubida = Number(f) - 1; return true; }
    return false;
  };
  function guardar(ruta, datos, meta, modo) {
    const tipo = (meta && meta.contentType) || (datos && datos.type) || 'application/octet-stream';
    const blob = comoBlob(datos, tipo);
    if (objetos.has(ruta) && !opciones.permitirSobrescribir) {
      subidas.push({ ruta, modo, size: blob.size, contentType: tipo, resultado: 'sobrescribir_negado' });
      throw errorSt('storage/unauthorized');
    }
    objetos.set(ruta, { blob, contentType: tipo, size: blob.size, timeCreated: fecha() });
    subidas.push({ ruta, modo, size: blob.size, contentType: tipo, resultado: 'subido' });
    return { ref: { fullPath: ruta }, metadata: { fullPath: ruta, size: blob.size, contentType: tipo } };
  }
  const leible = (ruta) => {
    if (opciones.lectores && !opciones.lectores.has(ruta)) throw errorSt('storage/unauthorized');
    const o = objetos.get(ruta);
    if (!o) throw errorSt('storage/object-not-found');
    return o;
  };

  const S = {
    ref: (_st, ruta) => ({ fullPath: ruta, name: String(ruta).split('/').pop(), bucket: 'prueba.test' }),
    uploadBytes: async (r, datos, meta) => {
      if (debeFallar(r.fullPath, 'simple')) { subidas.push({ ruta: r.fullPath, modo: 'simple', resultado: 'fallo' }); throw errorSt('storage/retry-limit-exceeded'); }
      return guardar(r.fullPath, datos, meta, 'simple');
    },
    uploadBytesResumable(r, datos, meta) {
      const total = datos && (datos.size != null ? datos.size : datos.byteLength) || 0;
      const snapshot = { bytesTransferred: 0, totalBytes: total, state: 'running', ref: r, metadata: null };
      const obs = [];
      let cancelada = false; let fin = false;
      let resolver; let rechazar;
      const promesa = new Promise((ok, mal) => { resolver = ok; rechazar = mal; });
      promesa.catch(() => {});
      const fallar = (e) => { if (fin) return; fin = true; snapshot.state = 'error'; for (const o of obs) if (o.error) o.error(e); rechazar(e); };
      const t = {
        snapshot,
        on(_evento, next, error, complete) {
          const o = typeof next === 'object' && next ? { next: next.next, error: next.error, complete: next.complete } : { next, error, complete };
          obs.push(o);
          return () => { const i = obs.indexOf(o); if (i >= 0) obs.splice(i, 1); };
        },
        then: (a, b) => promesa.then(a, b),
        catch: (b) => promesa.catch(b),
        cancel() {
          if (fin) return false;
          cancelada = true;
          subidas.push({ ruta: r.fullPath, modo: 'resumable', resultado: 'cancelada' });
          if (t._soltar) t._soltar();
          fallar(errorSt('storage/canceled'));
          return true;
        },
        pause: () => true,
        resume: () => true
      };
      const fallo = debeFallar(r.fullPath, 'resumable');
      (async () => {
        await Promise.resolve();
        if (colgar(r.fullPath)) {
          subidas.push({ ruta: r.fullPath, modo: 'resumable', resultado: 'colgada' });
          await new Promise((seguir) => { const f = () => { colgadas.delete(f); seguir(); }; colgadas.add(f); t._soltar = f; });
          if (cancelada || fin) return;
        }
        const pasos = Math.max(1, opciones.pasos);
        for (let i = 1; i <= pasos; i++) {
          if (cancelada || fin) return;
          if (fallo && i > pasos / 2) { subidas.push({ ruta: r.fullPath, modo: 'resumable', resultado: 'fallo' }); fallar(errorSt('storage/retry-limit-exceeded')); return; }
          snapshot.bytesTransferred = Math.round((total * i) / pasos);
          for (const o of obs) if (o.next) o.next({ ...snapshot });
          await Promise.resolve();
        }
        try {
          const res = guardar(r.fullPath, datos, meta, 'resumable');
          if (Number(opciones.perderRespuestaSubida) > 0) {
            opciones.perderRespuestaSubida = Number(opciones.perderRespuestaSubida) - 1;
            subidas[subidas.length - 1].resultado = 'subido_sin_respuesta';
            fallar(errorSt('storage/retry-limit-exceeded'));
            return;
          }
          fin = true; snapshot.state = 'success'; snapshot.metadata = res.metadata;
          for (const o of obs) if (o.complete) o.complete();
          resolver(snapshot);
        } catch (e) { fallar(e); }
      })();
      return t;
    },
    async getMetadata(r) {
      metadatos.push(r.fullPath);
      if (opciones.colgarMetadatos) return new Promise(() => {});
      const o = leible(r.fullPath);
      return { fullPath: r.fullPath, name: r.name, size: o.size, contentType: o.contentType, timeCreated: o.timeCreated };
    },
    async getBlob(r, max) {
      descargas.push({ ruta: r.fullPath, via: 'getBlob' });
      const o = leible(r.fullPath);
      if (max != null && o.size > max) throw errorSt('storage/server-file-wrong-size');
      return new Blob([o.blob], { type: o.contentType });   // como el real: el tipo GUARDADO
    },
    async getBytes(r, max) {
      descargas.push({ ruta: r.fullPath, via: 'getBytes' });
      const o = leible(r.fullPath);
      if (max != null && o.size > max) throw errorSt('storage/server-file-wrong-size');
      return o.blob.arrayBuffer();
    }
  };

  return {
    S, storage, objetos, subidas, descargas, metadatos, opciones,
    /** Siembra un objeto (como si ya estuviera subido); `timeCreated` en ISO (por defecto, ahora). */
    poner(ruta, bytes, contentType = 'application/octet-stream', { timeCreated = fecha() } = {}) {
      objetos.set(ruta, { blob: comoBlob(bytes, contentType), contentType, size: comoBlob(bytes, contentType).size, timeCreated });
    },
    /** Vuelve la señal: las subidas colgadas siguen (y las nuevas ya no se cuelgan). */
    soltarSubidas() { opciones.colgarSubidas = false; for (const f of [...colgadas]) f(); },
    /** Subidas colgadas ahora mismo. */
    colgadasAhora: () => colgadas.size,
    /** Bytes guardados en una ruta (Uint8Array), o null. */
    async bytes(ruta) { const o = objetos.get(ruta); return o ? new Uint8Array(await o.blob.arrayBuffer()) : null; }
  };
}

// ── Muestras de bytes (inventadas, en línea: ningún binario en el repo) ────────
const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0) & 0xFF);
const relleno = (n, x = 0) => new Array(Math.max(0, n)).fill(x);
const u32 = (v) => [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF];

/** JPEG mínimo bien formado (SOI · [APP1 Exif] · APP0 JFIF · DQT · SOS · datos · EOI) de `largo` bytes aprox. */
export function jpeg({ exif = false, largo = 64 } = {}) {
  const app1 = exif ? [0xFF, 0xE1, 0x00, 0x10, ...ascii('Exif\u0000\u0000'), ...relleno(8, 0x4D)] : [];
  const app0 = [0xFF, 0xE0, 0x00, 0x10, ...ascii('JFIF\u0000'), 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const cabeza = [0xFF, 0xD8, ...app1, ...app0, 0xFF, 0xDB, 0x00, 0x04, 0x00, 0x00, 0xFF, 0xDA, 0x00, 0x04, 0x00, 0x00];
  return new Uint8Array([...cabeza, ...relleno(largo - cabeza.length - 2, 0x11), 0xFF, 0xD9]);
}
export const MUESTRAS = Object.freeze({
  jpeg: () => jpeg(),
  jpegConExif: () => jpeg({ exif: true }),
  png: () => new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...u32(13), ...ascii('IHDR'), ...u32(1), ...u32(1), 8, 6, 0, 0, 0, ...relleno(30)]),
  gif87: () => new Uint8Array([...ascii('GIF87a'), ...relleno(40)]),
  gif89: () => new Uint8Array([...ascii('GIF89a'), ...relleno(40)]),
  webp: () => new Uint8Array([...ascii('RIFF'), ...u32(40), ...ascii('WEBPVP8 '), ...relleno(40)]),
  mp4: (marca = 'isom') => new Uint8Array([...u32(24), ...ascii('ftyp'), ...ascii(marca), ...u32(512), ...ascii('isommp41'), ...relleno(40)]),
  mov: () => new Uint8Array([...u32(20), ...ascii('ftyp'), ...ascii('qt  '), ...u32(0), ...ascii('qt  '), ...relleno(40)]),
  webm: () => new Uint8Array([0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, ...ascii('webm'), ...relleno(40)]),
  heic: () => new Uint8Array([...u32(24), ...ascii('ftyp'), ...ascii('heic'), ...u32(0), ...ascii('mif1heic'), ...relleno(40)]),
  pdf: () => new Uint8Array([...ascii('%PDF-1.7\n%prueba\n'), ...relleno(40, 0x20)]),
  html: () => new Uint8Array(ascii('<!DOCTYPE html><html><body><script>alert(1)</script></body></html>')),
  svg: () => new Uint8Array(ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')),
  // Un «JPEG» políglota: empieza como JPEG y trae HTML al final (comité §266: se muestra SOLO como image/jpeg).
  jpegConHtml: () => new Uint8Array([...jpeg(), ...ascii('<script>alert(1)</script>')])
});

/** Un File de prueba (si el entorno no tiene File, un Blob con name). */
export function archivoDe(bytes, name, type = '') {
  if (typeof File === 'function') return new File([bytes], name, { type });
  const b = new Blob([bytes], { type });
  Object.defineProperty(b, 'name', { value: name });
  return b;
}

/** Sesión de prueba (uids solo alfanuméricos, como exige el id de conversación). */
export const SESIONES = Object.freeze({
  admin: Object.freeze({ uid: 'msjAdmin1', nombre: 'Admin Prueba', esAdmin: true, legacy: false, rol: 'admin', activo: true }),
  tecnico: Object.freeze({ uid: 'msjTecnico1', nombre: 'Técnico Prueba', esAdmin: false, legacy: false, rol: 'tecnico', activo: true }),
  tercero: Object.freeze({ uid: 'msjTercero1', nombre: 'Tercero Prueba', esAdmin: false, legacy: false, rol: 'brigadista', activo: true })
});

/** Espera a que corran las microtareas y los avisos de las escuchas. */
export const esperarAvisos = () => new Promise((ok) => setTimeout(ok, 0));

/**
 * Un reloj de mentira para inyectar como `esperar(ms)`: nada espera de verdad. `correr(promesa)` deja correr
 * las microtareas y, cuando todo está quieto, salta al próximo temporizador (en orden de hora), hasta que la
 * promesa termina. `alAvanzar(ms)` se llama con cada salto (p. ej. para mover el reloj del doble de Firestore).
 * `temporizador` = {poner(fn, ms) → id, quitar(id)}: setTimeout/clearTimeout con ESTE reloj (opción `temporizador`
 * de data/mensajes.js: el tope de cada paso del envío, el de getMetadata y el vigía de la subida).
 */
export function crearRelojVirtual({ alAvanzar = () => {} } = {}) {
  let ahora = 0; let n = 0;
  const pendientes = [];   // {t, k, ok}
  const quieto = () => new Promise((ok) => setTimeout(ok, 0));
  const poner = (ms, ok) => { const x = { t: ahora + Math.max(0, Number(ms) || 0), k: ++n, ok }; pendientes.push(x); return x; };
  return {
    ahora: () => ahora,
    pendientes: () => pendientes.length,
    esperar: (ms) => new Promise((ok) => { poner(ms, ok); }),
    temporizador: Object.freeze({
      poner: (fn, ms) => poner(ms, () => { try { fn(); } catch (_) { /* como un setTimeout: no tumba el reloj */ } }),
      quitar: (x) => { const i = pendientes.indexOf(x); if (i >= 0) pendientes.splice(i, 1); }
    }),
    /** Deja correr lo que está listo SIN saltar en el tiempo. */
    quieto,
    async correr(promesa, { maxSaltos = 500 } = {}) {
      let listo = false;
      const p = Promise.resolve(promesa).finally(() => { listo = true; });
      p.catch(() => {});
      for (let i = 0; i < maxSaltos; i++) {
        await quieto();
        if (listo) return p;
        if (!pendientes.length) throw new Error('reloj virtual: nada que esperar y la promesa no termina');
        pendientes.sort((a, b) => (a.t - b.t) || (a.k - b.k));
        const x = pendientes.shift();
        if (x.t > ahora) { alAvanzar(x.t - ahora); ahora = x.t; }
        x.ok();
      }
      throw new Error('reloj virtual: demasiados saltos');
    }
  };
}
