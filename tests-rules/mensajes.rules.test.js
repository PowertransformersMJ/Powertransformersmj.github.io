// ══════════════════════════════════════════════════════════════
// Mensajes · chat directo de SGM (99 §266) · reglas en el emulador (Firestore + Storage a la vez).
// Archivo NUEVO a propósito (L-102): no cambia ninguna prueba existente.
// ──────────────────────────────────────────────────────────────
//   · chat_conv/{convId}: la crea SOLO un admin con perfil que es uno de los dos (el otro, activo y no visitante; nombres
//     y creadoPor de los perfiles; nace vacía). Se lee POR EL ID: el miembro recibe «no existe» de una conversación que
//     todavía no está; cualquier otro, «sin permiso». La lista va con array-contains + limit ≤ 50.
//   · Enviar = UN lote {mensaje + conversación}, atados en las dos direcciones; freno de 1 s por conversación; resumen ''
//     o el texto exacto (≤ 140); pendientePara = el otro; leido solo en la clave propia.
//   · Marcar leído: solo leido (la clave propia, al último mensaje, si hay novedad) y pendientePara.
//   · mensajes/{msgId}: 4 campos, por = el perfil, acuerdo aceptado, adjuntos revisados UNO POR UNO (0 a 10).
//   · chat_acuerdos/{uid}__{versión}: solo su dueño, la versión VIGENTE y su texto EXACTO (el literal de la regla), una
//     vez por versión; al pasar a v2 (reglas cambiadas aquí mismo) quien aceptó v1 crea el de v2 y no queda atrapado.
//   · Storage chat/{convId}/{autor}/{msgId}/{archivoId}: miembro, su carpeta, conversación existente, octet-stream,
//     1 B..100 MiB (miniatura ≤ 512 KiB), sin sobrescribir, listar ni borrar.
//   · PRESUPUESTO: con 10 adjuntos al tope, el mensaje y la conversación dejan ≥ 30 % del tope de 1000 expresiones
//     (relleno calibrado, molde tests-rules/facturacion_actas_aliados.rules.test.js) y se MIDE cuánto queda libre.
// Cada negativa con su control positivo (L-73/L-78). uids inventados con prefijo `msj` y SOLO alfanuméricos (el ID de la
// conversación los separa con '__'). Nunca clearFirestore(): el emulador lo comparten los archivos de tests-rules.
// El tope de 100 MiB se amarra en tests/mensajes_reglas_estatico.test.js (aquí, el borde chico). Datos INVENTADOS.
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test, before, after, describe } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as FS from 'firebase/firestore';
import * as ST from 'firebase/storage';
import { File as ArchivoNode } from 'node:buffer';
// La capa de datos REAL y lo puro que usa la pantalla (bloque «capa de datos» al final, antes del presupuesto):
import { crearRepositorioMensajes, ErrorChat } from '../assets/js/data/mensajes.js';
import { idConversacion, fusionarMensajes, masViejo, vistoPorOtro, archivoAgregadoDespues, idAcuerdo } from '../assets/js/domain/mensajes.js';
import { ACUERDO_CHAT, TEXTOS_CHAT } from '../assets/js/domain/mensajes_textos.js';
import { contarPendientes } from '../assets/js/ui/mensajes/aviso-campana.js';
import { tieneConversacion } from '../assets/js/ui/mensajes/burbuja.js';   // 99 §269: el botón de abajo a la derecha
import { esRolVisitante } from '../assets/js/domain/acceso_por_rol.js';

const {
  doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, orderBy, limit, writeBatch,
  serverTimestamp, Timestamp, getCountFromServer, deleteField
} = FS;
const { ref, uploadBytes, getBytes, deleteObject, listAll } = ST;

const PROJECT_ID = 'demo-sgm-rules';
const REGLAS_FS = readFileSync('firestore.rules', 'utf8');
const REGLAS_ST = readFileSync('storage.rules', 'utf8');
const MIB = 1024 * 1024;
const TOPE_BYTES = 100 * MIB;
const TOPE_MINI = 512 * 1024;

/* ── personas inventadas ─────────────────────────────────────────────────────── */
const P = {
  msjAdmin: { rol: 'admin', nombre: 'Admin Mensajes Prueba' },
  msjAdminDos: { rol: 'admin', nombre: 'Otra Admin Mensajes' },
  msjAzt: { rol: 'tecnico', nombre: 'Tecnico Azt Mensajes' },
  msjTec: { rol: 'tecnico', nombre: 'Tercero Mensajes Prueba' },
  msjTecDos: { rol: 'tecnico', nombre: 'Otro Tercero Mensajes' },
  msjVisit: { rol: 'visitante', nombre: 'Visitante Mensajes' },
  msjInact: { rol: 'tecnico', nombre: 'Inactivo Mensajes', activo: false },
  // Sin acuerdo aceptado (para las pruebas del acuerdo):
  msjNuevo: { rol: 'tecnico', nombre: 'Nuevo Sin Acuerdo', sinAcuerdo: true },
  msjVisitDos: { rol: 'visitante', nombre: 'Visitante Sin Acuerdo', sinAcuerdo: true },
  msjInactDos: { rol: 'tecnico', nombre: 'Inactivo Sin Acuerdo', activo: false, sinAcuerdo: true }
};
// Personas para conversaciones nuevas (una conversación por pareja: cada prueba con estado propio usa una nueva).
const POOL = Array.from({ length: 90 }, (_, i) => 'msjP' + String(i + 1).padStart(2, '0'));
for (const u of POOL) P[u] = { rol: 'tecnico', nombre: 'Persona ' + u.slice(4) + ' Prueba' };
const ARRANQUE = 'msjArranque';   // admin de arranque: en /admins, SIN perfil
let nPool = 0;
const pareja = () => { assert.ok(nPool < POOL.length, 'se acabaron las personas de prueba'); return POOL[nPool++]; };

const nombre = (uid) => (P[uid] ? P[uid].nombre : '');
const autor = (uid) => ({ uid, nombre: nombre(uid) });
const idConv = (a, b) => [a, b].sort().join('__');
const otroDe = (c, uid) => c.split('__').find((x) => x !== uid);
let nId = 0;
/** Id de mensaje o de archivo: 20 alfanuméricos. */
const ID = (p = 'M') => ('msj' + p + String(++nId).padStart(6, '0')).padEnd(20, 'x');
const antes = (s = 60) => Timestamp.fromMillis(Date.now() - s * 1000);
// Una hora puesta por el CLIENTE (no la del servidor). Nunca Timestamp.now(): en el emulador local puede caer en el MISMO
// milisegundo que request.time y la negativa pasaría por azar (pasó en una corrida completa).
const horaCliente = () => Timestamp.fromMillis(Date.now() - 5000);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
// El acuerdo VIGENTE tal cual (la regla compara el texto carácter a carácter con su literal).
const ACUERDO_TEXTO = ACUERDO_CHAT.texto;
const ID_ACUERDO = (uid, version = ACUERDO_CHAT.version) => uid + '__' + version;
const JPG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0x11, 0x22, 0x33, 0xFF, 0xD9]);
const OCT = { contentType: 'application/octet-stream' };
const relleno = (n) => { const b = new Uint8Array(n); b.set(JPG.subarray(0, Math.min(n, JPG.length))); return b; };

let testEnv;
const db = (uid) => (uid ? testEnv.authenticatedContext(uid).firestore() : testEnv.unauthenticatedContext().firestore());
const st = (uid) => (uid ? testEnv.authenticatedContext(uid).storage() : testEnv.unauthenticatedContext().storage());
const sinReglas = (fn) => testEnv.withSecurityRulesDisabled((ctx) => fn(ctx));
async function leer(ruta) {
  let v;
  await sinReglas(async (ctx) => { const s = await getDoc(doc(ctx.firestore(), ruta)); v = s.exists() ? s.data() : undefined; });
  return v;
}

/** La conversación como la crea la página (con `extra` se sabotea un campo). */
function convNueva(creador, a, b, extra = {}) {
  const [x, y] = [a, b].sort();
  return {
    miembros: [x, y], nombres: { [x]: nombre(x), [y]: nombre(y) }, creadoPor: autor(creador),
    creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp(), ultimo: null, pendientePara: null, leido: {}, ...extra
  };
}
/** Una conversación ya existente (sembrada sin reglas, hace un minuto: el freno de 1 s no estorba). */
function sembrarConvEn(f, a, b, extra = {}) {
  const c = idConv(a, b); const [x, y] = c.split('__');
  return f(c, {
    miembros: [x, y], nombres: { [x]: nombre(x), [y]: nombre(y) }, creadoPor: autor('msjAdmin'),
    creadoEn: antes(), actualizadoEn: antes(), ultimo: null, pendientePara: null, leido: {}, ...extra
  });
}
async function sembrarConv(a, b, extra) {
  let c;
  await sinReglas((ctx) => sembrarConvEn((id, d) => { c = id; return setDoc(doc(ctx.firestore(), 'chat_conv', id), d); }, a, b, extra));
  return c;
}
const sembrarMsg = (c, m, por, extra = {}) => sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c, 'mensajes', m), {
  por: autor(por), en: antes(), texto: 'Mensaje viejo', adjuntos: [], ...extra
}));
/** Una conversación nueva del admin con una persona (sembrada). */
const convLibre = (extra) => sembrarConv('msjAdmin', pareja(), extra);

/** Un adjunto como lo describe la página. */
const adj = (extra = {}) => ({ id: ID('F'), nombre: 'foto de la celda.jpg', tipo: 'image/jpeg', bytes: 2048, mini: true, ...extra });
const resumenDe = (t) => (Array.from(t).length <= 120 ? t : '');
const quitar = (o, claves) => { const c = { ...o }; for (const k of claves) delete c[k]; return c; };

/**
 * Enviar: UN lote {mensaje + conversación} como el de la página. Con las opciones se sabotea una parte:
 * msg / conv / ultimo (campos de más o cambiados), sinMsg / sinConv (falta una mitad), extraMsgs (otros mensajes).
 */
function loteEn(d, uid, c, { msgId = ID(), texto = 'Buenos días, quedo atento.', adjuntos = [], resumen, msg = {}, quitarMsg = [],
  conv = {}, ultimo = {}, sinMsg = false, sinConv = false, extraMsgs = [] } = {}) {
  const b = writeBatch(d);
  if (!sinMsg) {
    b.set(doc(d, 'chat_conv', c, 'mensajes', msgId),
      quitar({ por: autor(uid), en: serverTimestamp(), texto, adjuntos, ...msg }, quitarMsg));
  }
  for (const m of extraMsgs) b.set(doc(d, 'chat_conv', c, 'mensajes', m), { por: autor(uid), en: serverTimestamp(), texto: 'Otro', adjuntos: [] });
  if (!sinConv) {
    b.update(doc(d, 'chat_conv', c), {
      actualizadoEn: serverTimestamp(),
      ultimo: { msgId, por: uid, resumen: resumen ?? resumenDe(texto), en: serverTimestamp(), ...ultimo },
      pendientePara: otroDe(c, uid) ?? null,
      [`leido.${uid}`]: { msgId, en: serverTimestamp() },
      ...conv
    });
  }
  return b.commit();
}
const lote = (uid, c, o) => loteEn(db(uid), uid, c, o);
/** Marcar leído (b): leido.<uid> al último y, si se pasa, pendientePara. */
const marcar = (uid, c, msgId, extra = {}) => updateDoc(doc(db(uid), 'chat_conv', c), { [`leido.${uid}`]: { msgId, en: serverTimestamp() }, ...extra });
const ultimoDe = (msgId, por, s = 30) => ({ msgId, por, resumen: '', en: antes(s) });

const rutaSt = (c, a, m, f) => `chat/${c}/${a}/${m}/${f}`;
const subir = (uid, r, bytes = JPG, meta = OCT) => uploadBytes(ref(st(uid), r), bytes, meta);
const bajar = (uid, r) => getBytes(ref(st(uid), r));
const sembrarArchivo = (r, bytes = JPG) => sinReglas((ctx) => uploadBytes(ref(ctx.storage(), r), bytes, OCT));

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: REGLAS_FS, host: '127.0.0.1', port: 8080 },
    storage: { rules: REGLAS_ST, host: '127.0.0.1', port: 9199 }
  });
  await sinReglas(async (ctx) => {
    const d = ctx.firestore();
    for (const [uid, p] of Object.entries(P)) {
      await setDoc(doc(d, 'usuarios', uid), { email: uid.toLowerCase() + '@prueba.test', rol: p.rol, activo: p.activo ?? true, nombre: p.nombre });
      if (!p.sinAcuerdo) await setDoc(doc(d, 'chat_acuerdos', ID_ACUERDO(uid)), { version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: antes(3600) });
    }
    await setDoc(doc(d, 'admins', ARRANQUE), { email: 'arranque.mensajes@prueba.test' });
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

// ═════════════════════════════════════════════════════════════════════════════
describe('crear la conversación: solo un admin con perfil que es uno de los dos', () => {
  test('el admin la crea con una persona activa del equipo; el otro miembro la lee (y la lista)', async () => {
    const otro = pareja(); const c = idConv('msjAdmin', otro);
    await assertSucceeds(setDoc(doc(db('msjAdmin'), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
    const s = await assertSucceeds(getDoc(doc(db(otro), 'chat_conv', c)));
    assert.equal(s.exists(), true);
    assert.deepEqual(s.data().nombres, { msjAdmin: nombre('msjAdmin'), [otro]: nombre(otro) });
    const l = await assertSucceeds(getDocs(query(collection(db(otro), 'chat_conv'), where('miembros', 'array-contains', otro), orderBy('actualizadoEn', 'desc'), limit(50))));
    assert.deepEqual(l.docs.map((x) => x.id), [c]);
    // Volver a «crearla» (setDoc sobre la que ya existe) es un cambio: negado.
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
  });

  test('nadie más la crea: técnico, admin ajeno (entre dos terceros), admin de arranque sin perfil, admin inactivo, visitante, anónimo', async () => {
    const otro = pareja(); const c = idConv('msjAdmin', otro);
    // Un técnico no abre conversaciones, ni siquiera con el admin.
    await assertFails(setDoc(doc(db(otro), 'chat_conv', c), convNueva(otro, 'msjAdmin', otro)));
    // Un admin no crea una conversación entre otras dos personas.
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', idConv('msjAzt', 'msjTec')), convNueva('msjAdmin', 'msjAzt', 'msjTec')));
    // El admin de arranque (/admins, sin perfil) tampoco.
    const cA = idConv(ARRANQUE, 'msjAzt');
    await assertFails(setDoc(doc(db(ARRANQUE), 'chat_conv', cA), { ...convNueva(ARRANQUE, ARRANQUE, 'msjAzt'), creadoPor: { uid: ARRANQUE, nombre: '' } }));
    await assertFails(setDoc(doc(db(null), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
    // Control: la misma conversación, creada por el admin con perfil, entra.
    await assertSucceeds(setDoc(doc(db('msjAdmin'), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
  });

  test('el otro: activo, no visitante y con perfil; nunca consigo mismo; el ID canónico (uidA < uidB, alfanuméricos)', async () => {
    for (const malo of ['msjVisit', 'msjInact']) {
      await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', idConv('msjAdmin', malo)), convNueva('msjAdmin', 'msjAdmin', malo)), malo);
    }
    // Sin perfil (no existe en /usuarios).
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', idConv('msjAdmin', 'msjFantasma')), convNueva('msjAdmin', 'msjAdmin', 'msjFantasma')));
    // Consigo mismo.
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', 'msjAdmin__msjAdmin'), {
      ...convNueva('msjAdmin', 'msjAdmin', 'msjAdmin'), miembros: ['msjAdmin', 'msjAdmin'], nombres: { msjAdmin: nombre('msjAdmin') }
    }));
    const otro = pareja(); const c = idConv('msjAdmin', otro); const [x, y] = c.split('__');
    // ID al revés (uidB__uidA), con un solo '_' o con un uid que lleva '_'.
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', y + '__' + x), { ...convNueva('msjAdmin', 'msjAdmin', otro), miembros: [y, x] }));
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', x + '_' + y), convNueva('msjAdmin', 'msjAdmin', otro)));
    // miembros distinto del ID.
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', c), { ...convNueva('msjAdmin', 'msjAdmin', otro), miembros: [x, 'msjTec'] }));
    // Control.
    await assertSucceeds(setDoc(doc(db('msjAdmin'), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
  });

  test('nombres y creadoPor = los de los perfiles; forma exacta (8 campos); nace vacía con la hora del servidor', async () => {
    const otro = pareja(); const c = idConv('msjAdmin', otro);
    const base = convNueva('msjAdmin', 'msjAdmin', otro);
    const malos = {
      'nombre falso del otro': { nombres: { ...base.nombres, [otro]: 'Nombre Inventado' } },
      'nombre falso propio': { nombres: { ...base.nombres, msjAdmin: 'Otro Nombre' } },
      'nombres con un tercero': { nombres: { msjAdmin: nombre('msjAdmin'), msjTec: nombre('msjTec') } },
      'nombres de más': { nombres: { ...base.nombres, msjTec: nombre('msjTec') } },
      'creadoPor ajeno': { creadoPor: autor(otro) },
      'creadoPor con nombre falso': { creadoPor: { uid: 'msjAdmin', nombre: 'Falso' } },
      'campo de más': { notas: 'x' },
      'nace con ultimo': { ultimo: { msgId: ID(), por: 'msjAdmin', resumen: '', en: serverTimestamp() } },
      'nace con pendientePara': { pendientePara: otro },
      'nace con leido': { leido: { msjAdmin: { msgId: ID(), en: serverTimestamp() } } },
      'creadoEn del cliente': { creadoEn: horaCliente() },
      'actualizadoEn del cliente': { actualizadoEn: horaCliente() }
    };
    for (const [caso, extra] of Object.entries(malos)) {
      await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', c), { ...base, ...extra }), caso);
    }
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_conv', c), quitar(base, ['leido'])), 'campo de menos');
    await assertSucceeds(setDoc(doc(db('msjAdmin'), 'chat_conv', c), base));
    const v = await leer('chat_conv/' + c);
    assert.equal(v.creadoEn.toMillis(), v.actualizadoEn.toMillis());
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('leer: POR EL ID (get) y por miembros con tope (list)', () => {
  test('get de una conversación INEXISTENTE: el miembro recibe «no existe»; tercero, admin ajeno y anónimo, negado', async () => {
    const c = idConv('msjAdmin', 'msjNoCreada');
    const s = await assertSucceeds(getDoc(doc(db('msjAdmin'), 'chat_conv', c)));
    assert.equal(s.exists(), false);
    for (const u of ['msjTec', 'msjAdminDos', null]) await assertFails(getDoc(doc(db(u), 'chat_conv', c)), String(u));
  });

  test('get de una existente: los dos miembros sí; tercero, admin ajeno, arranque, anónimo no; visitante o desactivado, aunque estén en el ID, no', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro);
    await assertSucceeds(getDoc(doc(db('msjAdmin'), 'chat_conv', c)));
    await assertSucceeds(getDoc(doc(db(otro), 'chat_conv', c)));
    for (const u of ['msjTec', 'msjAdminDos', ARRANQUE, null]) await assertFails(getDoc(doc(db(u), 'chat_conv', c)), String(u));
    for (const u of ['msjVisit', 'msjInact']) {
      const cu = await sembrarConv('msjAdmin', u);
      await assertSucceeds(getDoc(doc(db('msjAdmin'), 'chat_conv', cu)));   // control: el otro miembro sí
      await assertFails(getDoc(doc(db(u), 'chat_conv', cu)), u);
    }
    // El admin de arranque (sin perfil), aunque esté en el ID: no.
    const cA = await sembrarConv(ARRANQUE, 'msjAzt');
    await assertSucceeds(getDoc(doc(db('msjAzt'), 'chat_conv', cA)));
    await assertFails(getDoc(doc(db(ARRANQUE), 'chat_conv', cA)));
  });

  test('list: solo las propias (array-contains del propio uid) y con limit ≤ 50; el contador de pendientes también', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro, { pendientePara: otro });
    const q = (u, quien, n) => query(collection(db(u), 'chat_conv'), where('miembros', 'array-contains', quien), orderBy('actualizadoEn', 'desc'), ...(n ? [limit(n)] : []));
    const r = await assertSucceeds(getDocs(q(otro, otro, 50)));
    assert.deepEqual(r.docs.map((x) => x.id), [c]);
    await assertFails(getDocs(q(otro, otro, 51)));
    await assertFails(getDocs(q(otro, otro, 0)));            // sin limit
    await assertFails(getDocs(q('msjTec', otro, 50)));       // las de otro
    await assertFails(getDocs(q('msjAdminDos', 'msjAdmin', 50)));
    await assertFails(getDocs(q('msjVisit', 'msjVisit', 50)));
    await assertFails(getDocs(q(null, otro, 50)));
    const contar = (u, n) => getCountFromServer(query(collection(db(u), 'chat_conv'), where('miembros', 'array-contains', u), where('pendientePara', '==', u), ...(n ? [limit(n)] : [])));
    const k = await assertSucceeds(contar(otro, 50));
    assert.equal(k.data().count, 1);
    await assertFails(contar(otro, 0));
  });

  // 99 §269 · el botón de abajo a la derecha pregunta «¿tiene alguna conversación?» con UN conteo (limit 1).
  const tiene = (u, quien = u, n = 1) => getCountFromServer(query(collection(db(u), 'chat_conv'), where('miembros', 'array-contains', quien), ...(n ? [limit(n)] : [])));
  test('99 §269 · «¿tiene alguna conversación?» (miembros array-contains uid + limit 1): el miembro sí (1; 0 quien no tiene ninguna); sin limit o las de otro, no', async () => {
    const otro = pareja(); await sembrarConv('msjAdmin', otro);
    assert.equal((await assertSucceeds(tiene(otro))).data().count, 1);
    const nadie = pareja();   // activo y con acuerdo, sin conversaciones
    assert.equal((await assertSucceeds(tiene(nadie))).data().count, 0);
    await assertFails(tiene(otro, otro, 0));          // sin limit
    await assertFails(tiene('msjTec', otro));         // las de otro
    // La función REAL del botón (burbuja.js) contra las reglas.
    assert.equal(await tieneConversacion({ uid: otro }, { sdk: FS, db: db(otro) }), true);
    assert.equal(await tieneConversacion({ uid: nadie }, { sdk: FS, db: db(nadie) }), false);
  });
  test('99 §269 · el mismo conteo: visitante, desactivado, admin de arranque sin perfil y anónimo, negado aunque estén en una conversación', async () => {
    for (const u of ['msjVisit', 'msjInact']) await sembrarConv('msjAdmin', u);
    await sembrarConv(ARRANQUE, 'msjAzt');
    await assertSucceeds(tiene('msjAdmin'));          // control: el otro miembro sí
    for (const u of ['msjVisit', 'msjInact', ARRANQUE]) await assertFails(tiene(u), u);
    await assertFails(tiene(null, 'msjVisit'));
    await assert.rejects(tieneConversacion({ uid: 'msjVisit' }, { sdk: FS, db: db('msjVisit') }), (e) => !!e && e.codigo === 'sin_permiso');
  });

  test('mensajes: get y list (limit ≤ 50) solo los miembros', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID();
    await sembrarMsg(c, m, 'msjAdmin');
    await assertSucceeds(getDoc(doc(db(otro), 'chat_conv', c, 'mensajes', m)));
    const qm = (u, n) => query(collection(db(u), 'chat_conv', c, 'mensajes'), orderBy('en', 'desc'), ...(n ? [limit(n)] : []));
    const r = await assertSucceeds(getDocs(qm('msjAdmin', 50)));
    assert.equal(r.size, 1);
    await assertFails(getDocs(qm('msjAdmin', 51)));
    await assertFails(getDocs(qm('msjAdmin', 0)));
    for (const u of ['msjTec', 'msjAdminDos', 'msjVisit', null]) {
      await assertFails(getDoc(doc(db(u), 'chat_conv', c, 'mensajes', m)), String(u));
      await assertFails(getDocs(qm(u, 50)), String(u));
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('enviar: UN lote {mensaje + conversación}, atados en las dos direcciones', () => {
  test('el lote completo entra (texto o adjuntos); queda ultimo, pendientePara = el otro y leido propio', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID();
    await assertSucceeds(lote('msjAdmin', c, { msgId: m, texto: 'Hola, le escribo por la ODT de prueba.' }));
    const v = await leer('chat_conv/' + c);
    assert.equal(v.ultimo.msgId, m);
    assert.equal(v.ultimo.resumen, 'Hola, le escribo por la ODT de prueba.');
    assert.equal(v.pendientePara, otro);
    assert.equal(v.leido.msjAdmin.msgId, m);
    // Solo adjuntos (texto vacío), del otro lado.
    await esperar(1100);
    await assertSucceeds(lote(otro, c, { texto: '', adjuntos: [adj()] }));
  });

  test('mensaje sin lote, conversación sin mensaje, dos mensajes en un lote: negados (control: el lote normal)', async () => {
    const c = await convLibre();
    await assertFails(lote('msjAdmin', c, { sinConv: true }));
    await assertFails(lote('msjAdmin', c, { sinMsg: true }));
    await assertFails(lote('msjAdmin', c, { extraMsgs: [ID()] }));
    await assertSucceeds(lote('msjAdmin', c));
  });

  test('repetir un msgId viejo (con o sin volver a escribir el mensaje): negado', async () => {
    const otro = pareja(); const viejo = ID();
    const c = await sembrarConv('msjAdmin', otro, { ultimo: ultimoDe(viejo, 'msjAdmin'), pendientePara: otro, leido: { msjAdmin: { msgId: viejo, en: antes(30) } } });
    await sembrarMsg(c, viejo, 'msjAdmin');
    await assertFails(lote('msjAdmin', c, { msgId: viejo }));
    await assertFails(lote('msjAdmin', c, { msgId: viejo, sinMsg: true }));
    await assertSucceeds(lote('msjAdmin', c));
  });

  test('ultimo.resumen: \'\' o el texto EXACTO del mensaje si tiene 140 o menos; un resumen falso, negado', async () => {
    const c1 = await convLibre();
    await assertFails(lote('msjAdmin', c1, { texto: 'ok', resumen: 'Ya firmé las 20 ODT, puede pagar' }));
    await assertFails(lote('msjAdmin', c1, { texto: 'ok', resumen: 'ok ' }));
    await assertSucceeds(lote('msjAdmin', c1, { texto: 'ok', resumen: 'ok' }));
    const c2 = await convLibre();
    await assertSucceeds(lote('msjAdmin', c2, { texto: 'Un texto cualquiera', resumen: '' }));
    // size() de las reglas cuenta unidades UTF-16 (como .length de JS: un emoji vale 2), no puntos de código.
    const t140 = 'ñ'.repeat(138) + '😀'; const t141 = 'a'.repeat(141); const emoji141 = 'ñ'.repeat(139) + '😀';
    assert.equal(t140.length, 140);
    assert.equal(emoji141.length, 141);
    assert.equal(Array.from(emoji141).length, 140);
    const c3 = await convLibre();
    await assertFails(lote('msjAdmin', c3, { texto: t141, resumen: t141 }));
    await assertFails(lote('msjAdmin', c3, { texto: emoji141, resumen: emoji141 }), '140 puntos de código pero 141 unidades UTF-16');
    await assertSucceeds(lote('msjAdmin', c3, { texto: t140, resumen: t140 }));
  });

  test('por y nombre del perfil; ultimo.por = quien envía; en = hora del servidor', async () => {
    const c = await convLibre(); const otro = otroDe(c, 'msjAdmin');
    await assertFails(lote('msjAdmin', c, { msg: { por: autor(otro) } }));
    await assertFails(lote('msjAdmin', c, { msg: { por: { uid: 'msjAdmin', nombre: 'Nombre Falso' } } }));
    await assertFails(lote('msjAdmin', c, { ultimo: { por: otro } }));
    await assertFails(lote('msjAdmin', c, { msg: { en: horaCliente() } }));
    await assertFails(lote('msjAdmin', c, { ultimo: { en: horaCliente() } }));
    await assertFails(lote('msjAdmin', c, { conv: { actualizadoEn: horaCliente() } }));
    await assertSucceeds(lote('msjAdmin', c));
  });

  test('la conversación al enviar: solo actualizadoEn, ultimo, pendientePara (= el otro) y leido (solo la clave propia)', async () => {
    const c = await convLibre(); const otro = otroDe(c, 'msjAdmin');
    const malos = {
      'pendientePara = quien envía': { conv: { pendientePara: 'msjAdmin' } },
      'pendientePara null': { conv: { pendientePara: null } },
      'leído ajeno': { conv: { [`leido.${otro}`]: { msgId: ID(), en: serverTimestamp() } } },
      'leido propio con otro msgId': { conv: { 'leido.msjAdmin': { msgId: ID(), en: serverTimestamp() } } },
      'miembros cambiados': { conv: { miembros: ['msjAdmin', 'msjTec'] } },
      'nombres cambiados': { conv: { [`nombres.${otro}`]: 'Otro Nombre' } },
      'creadoPor cambiado': { conv: { creadoPor: autor(otro) } },
      'campo de más': { conv: { notas: 'x' } },
      'ultimo con campo de más': { ultimo: { clase: 'texto' } },
      'msgId de ultimo inválido': { msgId: 'corto' }
    };
    for (const [caso, o] of Object.entries(malos)) await assertFails(lote('msjAdmin', c, o), caso);
    await assertSucceeds(lote('msjAdmin', c));
  });

  test('freno de 1 s por conversación: recién actualizada, no; pasado el segundo, sí', async () => {
    const c1 = await convLibre({ actualizadoEn: Timestamp.now() });
    await assertFails(lote('msjAdmin', c1));
    const c2 = await convLibre({ actualizadoEn: antes(2) });
    await assertSucceeds(lote('msjAdmin', c2));
    await assertFails(lote('msjAdmin', c2));   // enseguida: menos de 1 s desde el anterior
    await esperar(1200);
    await assertSucceeds(lote('msjAdmin', c2));
  });

  test('tercero, admin ajeno, visitante o desactivado (aunque estén en el ID), anónimo: no envían', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro);
    for (const u of ['msjTec', 'msjAdminDos']) await assertFails(lote(u, c), u);
    await assertFails(loteEn(db(null), 'msjAdmin', c));
    for (const u of ['msjVisit', 'msjInact']) {
      const cu = await sembrarConv('msjAdmin', u);
      await assertFails(lote(u, cu), u);
      await assertSucceeds(lote('msjAdmin', cu));   // control: el otro miembro, en la misma conversación
    }
    await assertSucceeds(lote(otro, c));
  });

  test('un mensaje nunca cambia ni se borra; la conversación tampoco se borra', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID();
    await sembrarMsg(c, m, 'msjAdmin', { texto: 'Original' });
    await assertSucceeds(getDoc(doc(db('msjAdmin'), 'chat_conv', c, 'mensajes', m)));   // control: lo ve
    await assertFails(updateDoc(doc(db('msjAdmin'), 'chat_conv', c, 'mensajes', m), { texto: 'Editado' }));
    await assertFails(deleteDoc(doc(db('msjAdmin'), 'chat_conv', c, 'mensajes', m)));
    await assertFails(deleteDoc(doc(db('msjAdmin'), 'chat_conv', c)));
    await assertFails(deleteDoc(doc(db(otro), 'chat_conv', c)));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('el mensaje: forma exacta, texto y adjuntos revisados UNO POR UNO', () => {
  test('texto: algo más que espacios o al menos un adjunto; 0 a 4000; 4 campos exactos', async () => {
    const c = await convLibre();
    await assertFails(lote('msjAdmin', c, { texto: '' }));
    await assertFails(lote('msjAdmin', c, { texto: '   \n  ' }));
    await assertFails(lote('msjAdmin', c, { texto: 'x'.repeat(4001) }));
    // El tope cuenta unidades UTF-16 (.length de JS): 3999 letras + un emoji son 4001.
    await assertFails(lote('msjAdmin', c, { texto: 'x'.repeat(3999) + '😀' }));
    await assertFails(lote('msjAdmin', c, { msg: { texto: 12 } }));
    await assertFails(lote('msjAdmin', c, { msg: { clase: 'texto' } }));
    await assertFails(lote('msjAdmin', c, { quitarMsg: ['adjuntos'] }));
    await assertFails(lote('msjAdmin', c, { msg: { adjuntos: { a: 1 } } }));
    await assertSucceeds(lote('msjAdmin', c, { texto: 'x'.repeat(3998) + '😀' }));
    const c2 = await convLibre();
    await assertSucceeds(lote('msjAdmin', c2, { texto: 'x'.repeat(4000) }));
    await esperar(1100);
    await assertSucceeds(lote('msjAdmin', c2, { texto: '  ', adjuntos: [adj()] }));
  });

  test('adjuntos: hasta 10; el 11.º, negado; se revisa CADA posición (0 a 5 en el mensaje, 6 a 9 en la conversación)', async () => {
    const c = await convLibre();
    const diez = Array.from({ length: 10 }, () => adj());
    const conMalo = (k, malo) => diez.map((a, i) => (i === k ? { ...a, ...malo } : a));
    await assertFails(lote('msjAdmin', c, { adjuntos: [...diez, adj()] }));
    for (const k of [0, 4, 5, 6, 8, 9]) {
      await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(k, { id: 'a/b' + 'x'.repeat(17) }) }), 'id en ' + k);
      await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(k, { nombre: 'Informe\u202Efdp.apk' }) }), 'nombre en ' + k);
      await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(k, { bytes: 0 }) }), 'bytes en ' + k);
      await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(k, { mini: 'true' }) }), 'mini en ' + k);
      await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(k, { extra: 1 }) }), 'campo de más en ' + k);
    }
    // El 7.º malo con solo 7 adjuntos (lo revisa la conversación, con su propio tamaño de lista).
    await assertFails(lote('msjAdmin', c, { adjuntos: conMalo(6, { tipo: 'x'.repeat(101) }).slice(0, 7) }));
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: diez }));
  });

  test('id: 20 alfanuméricos (con él se arma la ruta de Storage); un id con «/», corto o largo, negado', async () => {
    const c = await convLibre();
    for (const id of ['../x' + 'a'.repeat(16), 'a/b' + 'x'.repeat(17), 'a'.repeat(19), 'a'.repeat(21), 'a'.repeat(19) + '_', 7]) {
      await assertFails(lote('msjAdmin', c, { adjuntos: [adj({ id })] }), String(id));
    }
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: [adj({ id: 'aB3'.repeat(6) + 'zZ' })] }));
  });

  test('nombre: 1 a 180 sin controles, sin caracteres de dirección (U+202E…) y sin barras', async () => {
    const c = await convLibre();
    const malos = ['Informe\u202Efdp.apk', 'a\u200Eb.pdf', 'a\u200Fb.pdf', 'x\u202Ay.pdf', 'x\u2066y.pdf', 'x\u2069y.pdf',
      'linea\nnueva.pdf', 'campana\u0007.pdf', 'carpeta/x.pdf', 'carpeta\\x.pdf', '', 'n'.repeat(181)];
    for (const nombreArchivo of malos) await assertFails(lote('msjAdmin', c, { adjuntos: [adj({ nombre: nombreArchivo })] }), JSON.stringify(nombreArchivo));
    // Control en el borde: 180 puntos de código, con tildes, ñ y un emoji.
    const n180 = 'Acta de visita año 2031 — señal ' + '😀'; const largo = n180 + 'x'.repeat(180 - Array.from(n180).length);
    assert.equal(Array.from(largo).length, 180);
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: [adj({ nombre: largo })] }));
  });

  test('tipo (mime DECLARADO, solo informativo): ASCII imprimible de 0 a 100', async () => {
    const c = await convLibre();
    for (const tipo of ['imagen/jpég', 't'.repeat(101), 'text/html\n', 5]) await assertFails(lote('msjAdmin', c, { adjuntos: [adj({ tipo })] }), String(tipo));
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: [adj({ tipo: '' }), adj({ tipo: 't'.repeat(100) })] }));
  });

  test('bytes: entero de 1 a 100 MiB (decimal, 0, texto o de más: negado); mini: sí/no', async () => {
    const c = await convLibre();
    for (const bytes of [1.5, 0, -1, TOPE_BYTES + 1, '2048']) await assertFails(lote('msjAdmin', c, { adjuntos: [adj({ bytes })] }), String(bytes));
    for (const mini of ['true', 1, null]) await assertFails(lote('msjAdmin', c, { adjuntos: [adj({ mini })] }), String(mini));
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: [adj({ bytes: TOPE_BYTES, mini: false }), adj({ bytes: 1 })] }));
  });

  test('un adjunto con 5 campos exactos y que sea un mapa', async () => {
    const c = await convLibre();
    await assertFails(lote('msjAdmin', c, { adjuntos: [{ ...adj(), clase: 'imagen' }] }));
    await assertFails(lote('msjAdmin', c, { adjuntos: [quitar(adj(), ['mini'])] }));
    await assertFails(lote('msjAdmin', c, { adjuntos: ['foto.jpg'] }));
    await assertSucceeds(lote('msjAdmin', c, { adjuntos: [adj()] }));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('marcar leído: solo la clave propia de leido y pendientePara', () => {
  /** Una conversación con un mensaje del otro sin leer por el admin. */
  async function conNovedad(extra = {}) {
    const otro = pareja(); const m = ID();
    const c = await sembrarConv('msjAdmin', otro, {
      ultimo: ultimoDe(m, otro), pendientePara: 'msjAdmin', leido: { [otro]: { msgId: m, en: antes(30) } }, actualizadoEn: antes(30), ...extra
    });
    await sembrarMsg(c, m, otro, { texto: 'Le respondo' });
    return { c, m, otro };
  }

  test('el que tiene la novedad la marca y pendientePara queda null; repetirlo (sin novedad), negado', async () => {
    const { c, m } = await conNovedad();
    await assertSucceeds(marcar('msjAdmin', c, m, { pendientePara: null }));
    const v = await leer('chat_conv/' + c);
    assert.equal(v.leido.msjAdmin.msgId, m);
    assert.equal(v.pendientePara, null);
    await assertFails(marcar('msjAdmin', c, m, { pendientePara: null }));
    await assertFails(marcar('msjAdmin', c, m));
  });

  test('leído ajeno, de un tercero, con otro msgId, a mano o con otro cambio: negado (control al final)', async () => {
    const { c, m, otro } = await conNovedad();
    await assertFails(updateDoc(doc(db('msjAdmin'), 'chat_conv', c), { [`leido.${otro}`]: { msgId: m, en: serverTimestamp() }, pendientePara: null }), 'ajeno');
    // Tercero y admin ajeno: con pendientePara sin tocar (lo que pediría la regla si fueran miembros): solo el ID los frena.
    await assertFails(marcar('msjTec', c, m), 'tercero');
    await assertFails(marcar('msjAdminDos', c, m), 'admin ajeno');
    await assertFails(marcar('msjAdmin', c, ID(), { pendientePara: null }), 'otro msgId');
    await assertFails(updateDoc(doc(db('msjAdmin'), 'chat_conv', c), { 'leido.msjAdmin': { msgId: m, en: horaCliente() }, pendientePara: null }), 'hora del cliente');
    await assertFails(updateDoc(doc(db('msjAdmin'), 'chat_conv', c), { 'leido.msjAdmin': { msgId: m, en: serverTimestamp(), visto: true }, pendientePara: null }), 'campo de más');
    await assertFails(marcar('msjAdmin', c, m, { pendientePara: null, actualizadoEn: serverTimestamp() }), 'con actualizadoEn');
    await assertFails(marcar('msjAdmin', c, m, { pendientePara: null, [`leido.${otro}`]: deleteField() }), 'borra el leído del otro');
    await assertSucceeds(marcar('msjAdmin', c, m, { pendientePara: null }));
  });

  test('pendientePara mal: si era quien lee debe quedar null; si no era él, no cambia', async () => {
    const { c, m, otro } = await conNovedad();
    await assertFails(marcar('msjAdmin', c, m), 'sin limpiar el propio pendiente');
    await assertFails(marcar('msjAdmin', c, m, { pendientePara: otro }), 'pasarle el pendiente al otro');
    await assertSucceeds(marcar('msjAdmin', c, m, { pendientePara: null }));
    // pendientePara de nadie (null): marcar no lo toca; ponérselo a alguien, negado.
    const b = await conNovedad({ pendientePara: null });
    await assertFails(marcar('msjAdmin', b.c, b.m, { pendientePara: 'msjAdmin' }));
    await assertSucceeds(marcar('msjAdmin', b.c, b.m));
  });

  test('sin ningún mensaje (ultimo null) no hay nada que marcar', async () => {
    const c = await convLibre();
    await assertFails(marcar('msjAdmin', c, ID(), { pendientePara: null }));
    const { c: c2, m } = await conNovedad();
    await assertSucceeds(marcar('msjAdmin', c2, m, { pendientePara: null }));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('el acuerdo de uso POR VERSIÓN: chat_acuerdos/{uid}__{versión}, solo su dueño, el texto EXACTO; sin él no se envía', () => {
  const acuerdo = (extra = {}) => ({ version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: serverTimestamp(), ...extra });
  test('sin acuerdo no envía; ajeno, id viejo, otra versión, texto distinto (una letra, sin saltos de línea) o mal formado: negado; el propio entra y luego sí envía', async () => {
    assert.equal(ID_ACUERDO('msjNuevo'), idAcuerdo('msjNuevo'), 'el id es el que arma la página');
    const c = await sembrarConv('msjAdmin', 'msjNuevo');
    const r = doc(db('msjNuevo'), 'chat_acuerdos', ID_ACUERDO('msjNuevo'));
    const s = await assertSucceeds(getDoc(r));   // «¿ya lo aceptó?»: lee el suyo aunque no exista
    assert.equal(s.exists(), false);
    await assertFails(lote('msjNuevo', c));
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_acuerdos', ID_ACUERDO('msjNuevo')), acuerdo()), 'ajeno');
    await assertFails(setDoc(doc(db('msjAdmin'), 'chat_acuerdos', ID_ACUERDO('msjAdmin', 'chat-acuerdo-v1x')), acuerdo()), 'id con otra versión');
    await assertFails(setDoc(doc(db('msjNuevo'), 'chat_acuerdos', 'msjNuevo'), acuerdo()), 'id sin versión (el modelo viejo)');
    await assertFails(setDoc(doc(db('msjNuevo'), 'chat_acuerdos', ID_ACUERDO('msjNuevo', 'chat-acuerdo-v2')), acuerdo({ version: 'chat-acuerdo-v2' })), 'otra versión');
    await assertFails(setDoc(r, acuerdo({ version: 'chat-acuerdo-v2' })), 'versión distinta de la del id');
    await assertFails(setDoc(r, acuerdo({ texto: ACUERDO_TEXTO.replace('no se borra', 'no se borrá') })), 'una letra distinta');
    await assertFails(setDoc(r, acuerdo({ texto: ACUERDO_TEXTO.replace(/\n/g, ' ') })), 'sin los saltos de línea');
    await assertFails(setDoc(r, acuerdo({ texto: ACUERDO_TEXTO.replace(/\n/g, '\\n') })), 'el salto escrito como dos caracteres');
    await assertFails(setDoc(r, acuerdo({ texto: ACUERDO_TEXTO + ' ' })), 'un espacio de más');
    await assertFails(setDoc(r, acuerdo({ texto: 'x'.repeat(200) })), 'otro texto del largo que sea');
    await assertFails(setDoc(r, acuerdo({ en: horaCliente() })), 'hora del cliente');
    await assertFails(setDoc(r, acuerdo({ ip: 'x' })), 'campo de más');
    await assertFails(setDoc(r, quitar(acuerdo(), ['texto'])), 'campo de menos');
    await assertSucceeds(setDoc(r, acuerdo()));   // control: el texto VIGENTE, con sus saltos de línea, entra
    await assertSucceeds(lote('msjNuevo', c));
    // Una vez: ni se cambia ni se borra.
    await assertFails(setDoc(r, acuerdo()), 'otra vez');
    await assertFails(updateDoc(r, { texto: ACUERDO_TEXTO + ' Cambiado.' }));
    await assertFails(deleteDoc(r));
  });

  test('visitante, desactivado y anónimo no aceptan; nadie lee ni lista el de otro', async () => {
    for (const u of ['msjVisitDos', 'msjInactDos']) await assertFails(setDoc(doc(db(u), 'chat_acuerdos', ID_ACUERDO(u)), acuerdo()), u);
    await assertFails(setDoc(doc(db(null), 'chat_acuerdos', ID_ACUERDO('msjVisitDos')), acuerdo()));
    await assertSucceeds(getDoc(doc(db('msjAzt'), 'chat_acuerdos', ID_ACUERDO('msjAzt'))));   // control: el suyo
    await assertSucceeds(getDoc(doc(db('msjAzt'), 'chat_acuerdos', ID_ACUERDO('msjAzt', 'chat-acuerdo-v9'))));   // el suyo de otra versión (no existe)
    for (const u of ['msjAdmin', 'msjTec', null]) await assertFails(getDoc(doc(db(u), 'chat_acuerdos', ID_ACUERDO('msjAzt'))), String(u));
    await assertFails(getDocs(query(collection(db('msjAdmin'), 'chat_acuerdos'), limit(10))));
  });

  test('pasar a v2 (las reglas cambiadas como dice su cabecera): quien aceptó v1 no envía hasta aceptar v2, y lo CREA sin quedar atrapado', async () => {
    const V2 = { version: 'chat-acuerdo-v2', titulo: ACUERDO_CHAT.titulo, texto: ACUERDO_TEXTO + '\n7. Punto nuevo de prueba (v2).' };
    const ultima = "'6. Si envió algo por error, escriba al administrador de SGM para pedir que se retire.';";
    const vigente = "function chatAcuerdoVigente() { return 'chat-acuerdo-v1'; }";
    for (const a of [ultima, vigente]) assert.equal(REGLAS_FS.split(a).length, 2, 'el ancla «' + a.slice(0, 40) + '» cambió');
    const REGLAS_V2 = REGLAS_FS.replace(vigente, "function chatAcuerdoVigente() { return 'chat-acuerdo-v2'; }")
      .replace(ultima, ultima.slice(0, -2) + "\\n'\n        + '7. Punto nuevo de prueba (v2).';");
    const env = await initializeTestEnvironment({ projectId: 'demo-sgm-mensajes-acuerdo-v2', firestore: { rules: REGLAS_V2, host: '127.0.0.1', port: 8080 } });
    try {
      let c;
      await env.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.firestore();
        for (const u of ['msjAdmin', 'msjAzt', 'msjTec']) await setDoc(doc(s, 'usuarios', u), { email: u.toLowerCase() + '@prueba.test', rol: P[u].rol, activo: true, nombre: P[u].nombre });
        await setDoc(doc(s, 'chat_acuerdos', ID_ACUERDO('msjAzt')), { version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: antes(3600) });   // aceptó v1
        await sembrarConvEn((id, datos) => { c = id; return setDoc(doc(s, 'chat_conv', id), datos); }, 'msjAdmin', 'msjAzt');
      });
      const dAzt = env.authenticatedContext('msjAzt').firestore();
      await assertFails(loteEn(dAzt, 'msjAzt', c), 'con v1 ya no envía: la regla exige v2');
      await assertFails(setDoc(doc(env.authenticatedContext('msjTec').firestore(), 'chat_acuerdos', ID_ACUERDO('msjTec')),
        { version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: serverTimestamp() }), 'nadie acepta ya la v1');
      // La capa de datos (con ACUERDO_CHAT = v2) lo lleva solo: no aceptado → acepta (CREA otro documento) → envía.
      const repo = crearRepositorioMensajes({ sdk: FS, db: dAzt, sesion: sesionCapa('msjAzt'), acuerdo: V2 });
      assert.equal(await repo.acuerdoAceptado(), false);
      assert.deepEqual(await repo.aceptarAcuerdo(), { yaEstaba: false });
      assert.equal((await repo.enviar(c, { texto: 'Acepté la versión nueva.' })).estado, 'enviado');
      await env.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.firestore();
        const v1 = (await getDoc(doc(s, 'chat_acuerdos', ID_ACUERDO('msjAzt')))).data();
        const v2 = (await getDoc(doc(s, 'chat_acuerdos', ID_ACUERDO('msjAzt', 'chat-acuerdo-v2')))).data();
        assert.deepEqual([v1.version, v1.texto], [ACUERDO_CHAT.version, ACUERDO_TEXTO], 'el de v1 queda igual');
        assert.deepEqual([v2.version, v2.texto], [V2.version, V2.texto]);
      });
    } finally {
      await env.cleanup();
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('Storage chat/{convId}/{autor}/{msgId}/{archivoId}', () => {
  test('subir y bajar: el miembro sí (en su carpeta, octet-stream); el otro miembro lo baja', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID(); const f = ID('F');
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, f)));
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, f + '_mini')));
    const b = await assertSucceeds(bajar(otro, rutaSt(c, 'msjAdmin', m, f)));
    assert.deepEqual(new Uint8Array(b), JPG);
    await assertSucceeds(bajar('msjAdmin', rutaSt(c, 'msjAdmin', m, f + '_mini')));
    await assertSucceeds(subir(otro, rutaSt(c, otro, ID(), ID('F'))));
  });

  test('tercero, admin ajeno, arranque, visitante, desactivado y anónimo: ni suben ni bajan', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID(); const f = ID('F');
    const r = rutaSt(c, 'msjAdmin', m, f); await sembrarArchivo(r);
    await assertSucceeds(bajar(otro, r));   // control
    for (const u of ['msjTec', 'msjAdminDos', ARRANQUE, null]) {
      await assertFails(bajar(u, r), String(u));
      if (u) await assertFails(subir(u, rutaSt(c, u, ID(), ID('F'))), u);
    }
    await assertFails(subir(null, rutaSt(c, 'msjAdmin', ID(), ID('F'))));
    for (const u of ['msjVisit', 'msjInact']) {
      const cu = await sembrarConv('msjAdmin', u); const ru = rutaSt(cu, 'msjAdmin', ID(), ID('F'));
      await sembrarArchivo(ru);
      await assertSucceeds(bajar('msjAdmin', ru));   // control: el otro miembro
      await assertFails(bajar(u, ru), u);
      await assertFails(subir(u, rutaSt(cu, u, ID(), ID('F'))), u);
    }
    // El admin de arranque (sin perfil), aunque esté en el ID de una conversación que existe: no.
    const cA = await sembrarConv(ARRANQUE, 'msjAzt'); const rA = rutaSt(cA, 'msjAzt', ID(), ID('F'));
    await assertSucceeds(subir('msjAzt', rA));   // control: el otro miembro
    await assertFails(bajar(ARRANQUE, rA));
    await assertFails(subir(ARRANQUE, rutaSt(cA, ARRANQUE, ID(), ID('F'))));
  });

  test('sin conversación no se sube (`T__zz`); con ella, sí', async () => {
    const c = 'msjTec__zz'; const r = () => rutaSt(c, 'msjTec', ID(), ID('F'));
    await assertFails(subir('msjTec', r()));
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c), { miembros: ['msjTec', 'zz'] }));
    await assertSucceeds(subir('msjTec', r()));
  });

  test('carpeta del otro (autor ajeno), ids inválidos o conversación mal escrita: negado', async () => {
    const otro = pareja(); const c = await sembrarConv('msjAdmin', otro); const m = ID(); const f = ID('F');
    await assertFails(subir('msjAdmin', rutaSt(c, otro, m, f)), 'autor ajeno');
    await assertFails(subir(otro, rutaSt(c, 'msjAdmin', m, f + '_mini')), 'la miniatura del mensaje del otro');
    await assertFails(subir('msjAdmin', rutaSt(c, 'msjAdmin', 'corto', f)), 'msgId');
    await assertFails(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, 'archivo.pdf')), 'archivoId');
    await assertFails(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, f + '_otro')), 'sufijo');
    await assertFails(subir('msjAdmin', rutaSt(c.replace('__', '_'), 'msjAdmin', m, f)), 'convId');
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, f)));
  });

  test('contentType: solo application/octet-stream (text/html, image/svg+xml, image/jpeg: negado)', async () => {
    const c = await convLibre(); const r = () => rutaSt(c, 'msjAdmin', ID(), ID('F'));
    for (const contentType of ['text/html', 'image/svg+xml', 'image/jpeg', 'application/pdf']) {
      await assertFails(subir('msjAdmin', r(), JPG, { contentType }), contentType);
    }
    await assertSucceeds(subir('msjAdmin', r(), JPG, OCT));
  });

  test('tamaño: 0 B no, 1 B sí; miniatura hasta 512 KiB (un byte más, no); el archivo, más que eso sí', async () => {
    const c = await convLibre(); const r = (s = '') => rutaSt(c, 'msjAdmin', ID(), ID('F') + s);
    await assertFails(subir('msjAdmin', r(), new Uint8Array(0)));
    await assertSucceeds(subir('msjAdmin', r(), new Uint8Array([7])));
    await assertFails(subir('msjAdmin', r('_mini'), relleno(TOPE_MINI + 1)));
    await assertSucceeds(subir('msjAdmin', r('_mini'), relleno(TOPE_MINI)));
    await assertSucceeds(subir('msjAdmin', r(), relleno(TOPE_MINI + 1)));
  });

  test('sobrescribir, listar y borrar: nunca (ni el autor)', async () => {
    const c = await convLibre(); const m = ID(); const r = rutaSt(c, 'msjAdmin', m, ID('F'));
    await assertSucceeds(subir('msjAdmin', r));
    await assertFails(subir('msjAdmin', r, relleno(64)));
    await assertFails(listAll(ref(st('msjAdmin'), 'chat/' + c)));
    await assertFails(listAll(ref(st('msjAdmin'), 'chat/' + c + '/msjAdmin/' + m)));
    await assertFails(deleteObject(ref(st('msjAdmin'), r)));
    const b = await assertSucceeds(bajar('msjAdmin', r));   // sigue ahí, con lo primero que se subió
    assert.equal(b.byteLength, JPG.length);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('recorrido completo (como la página): crear, subir, enviar, contar, leer, bajar, marcar, responder', () => {
  test('admin ↔ persona del equipo', async () => {
    const otro = pareja(); const c = idConv('msjAdmin', otro);
    await assertSucceeds(setDoc(doc(db('msjAdmin'), 'chat_conv', c), convNueva('msjAdmin', 'msjAdmin', otro)));
    await assertFails(lote('msjAdmin', c));   // recién creada: el freno de 1 s (la página reintenta a los 1,2 s)
    await esperar(1200);
    const m1 = ID(); const f1 = ID('F');
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m1, f1), relleno(4096)));
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m1, f1 + '_mini'), relleno(512)));
    await assertSucceeds(lote('msjAdmin', c, { msgId: m1, texto: 'Le envío el informe de prueba.', adjuntos: [adj({ id: f1, nombre: 'informe.pdf', tipo: 'application/pdf', bytes: 4096, mini: true })] }));
    const contar = (u) => getCountFromServer(query(collection(db(u), 'chat_conv'), where('miembros', 'array-contains', u), where('pendientePara', '==', u), limit(50)));
    assert.equal((await assertSucceeds(contar(otro))).data().count, 1);
    const msgs = await assertSucceeds(getDocs(query(collection(db(otro), 'chat_conv', c, 'mensajes'), orderBy('en', 'desc'), limit(50))));
    assert.equal(msgs.size, 1);
    const a = msgs.docs[0].data().adjuntos[0];
    assert.equal((await assertSucceeds(bajar(otro, rutaSt(c, msgs.docs[0].data().por.uid, m1, a.id)))).byteLength, 4096);
    assert.equal((await assertSucceeds(bajar(otro, rutaSt(c, 'msjAdmin', m1, a.id + '_mini')))).byteLength, 512);
    await assertSucceeds(marcar(otro, c, m1, { pendientePara: null }));
    assert.equal((await assertSucceeds(contar(otro))).data().count, 0);
    const visto = (await assertSucceeds(getDoc(doc(db('msjAdmin'), 'chat_conv', c)))).data().leido[otro];
    assert.equal(visto.msgId, m1);   // el «Visto dd/mm hh:mm» del admin
    await esperar(1100);
    // El admin tiene otras conversaciones de estas pruebas con pendientes: se cuenta contra lo que tenía antes.
    const base = (await assertSucceeds(contar('msjAdmin'))).data().count;
    const m2 = ID();
    await assertSucceeds(lote(otro, c, { msgId: m2, texto: 'Recibido, gracias.' }));
    assert.equal((await assertSucceeds(contar('msjAdmin'))).data().count, base + 1);
    await assertSucceeds(marcar('msjAdmin', c, m2, { pendientePara: null }));
    assert.equal((await assertSucceeds(contar('msjAdmin'))).data().count, base);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// LA CAPA DE DATOS REAL (assets/js/data/mensajes.js, y el contador de ui/mensajes/aviso-campana.js) contra estas MISMAS
// reglas, con el SDK de npm inyectado y los DOS emuladores (molde tests-rules/informes_brigada.rules.test.js). Amarra
// las costuras: lo que escribe la página (campos, forma, lote atado, ruta y tipo en Storage, acuerdo, leido y
// pendientePara, resumen) la regla lo acepta tal cual, y lo que la regla niega llega a la pantalla como ErrorChat en
// llano. Node no tiene getBlob (@firebase/storage lo niega fuera del navegador): se envuelve getBytes. Tampoco tiene
// createImageBitmap: el redibujo de las fotos se inyecta y devuelve un JPEG limpio (JFIF, sin Exif).
// Personas PROPIAS (msjCapa…), sembradas aquí: no dependen de lo que hicieron las pruebas de arriba.
// ═════════════════════════════════════════════════════════════════════════════
const CAPA = {
  msjCapaUno: { rol: 'tecnico', nombre: 'Capa Uno Prueba' },
  msjCapaDos: { rol: 'tecnico', nombre: 'Capa Dos Sin Acuerdo', sinAcuerdo: true },
  msjCapaTres: { rol: 'tecnico', nombre: 'Capa Tres Prueba' },
  msjCapaCuatro: { rol: 'tecnico', nombre: 'Capa Cuatro Prueba' },
  msjCapaCinco: { rol: 'tecnico', nombre: 'Capa Cinco Prueba' },
  msjCapaSeis: { rol: 'tecnico', nombre: 'Capa Seis Sin Acuerdo', sinAcuerdo: true },
  msjCapaSiete: { rol: 'tecnico', nombre: 'Capa Siete Prueba' },
  msjCapaInact: { rol: 'tecnico', nombre: 'Capa Inactivo Prueba', activo: false },
  msjCapaVisit: { rol: 'visitante', nombre: 'Capa Visitante Prueba' }
};
const perfilCapa = (uid) => CAPA[uid] || P[uid];
const quienCapa = (uid) => ({ uid, nombre: perfilCapa(uid).nombre });
/** La sesión con la forma de sesionGlobal() (data/odt_afinia_lotes.js), que es la que usa la página. */
const sesionCapa = (uid, extra = {}) => () => {
  const p = perfilCapa(uid);
  return { uid, nombre: p.nombre, correoPerfil: uid.toLowerCase() + '@prueba.test', rol: p.rol, activo: p.activo ?? true,
    esAdmin: p.rol === 'admin', legacy: false, ...extra };
};
const ST_NODE = { ...ST, getBlob: async (r, max) => new Blob([await ST.getBytes(r, max)]) };
const redibujos = [];
/** El redibujo inyectado: un JPEG limpio de 3000 B y su miniatura de 600 B (los dos JFIF, sin Exif). */
async function fotoLimpia(archivoFoto, params) {
  redibujos.push({ nombre: archivoFoto.name, soloMini: params.soloMini === true, lado: params.lado, calidad: params.calidad, ladoMini: params.ladoMini });
  return { foto: params.soloMini ? null : new Blob([relleno(3000)]), mini: new Blob([relleno(600)]) };
}
const repoCapa = (uid, extra = {}) => crearRepositorioMensajes({
  sdk: FS, db: db(uid), sdkStorage: ST_NODE, storage: st(uid), sesion: sesionCapa(uid), prepararImagen: fotoLimpia, ...extra
});
const esChat = (codigo) => (e) => e instanceof ErrorChat && e.codigo === codigo;
const enc = (s) => new TextEncoder().encode(s);
const archivo = (bytes, nombreArchivo, tipo = '') => new ArchivoNode([bytes], nombreArchivo, { type: tipo });
const CON_EXIF = Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x0E, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4D, 0x4D, 0x00, 0x2A,
  0x00, 0x00, 0xFF, 0xD9]);
const MP4 = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6F, 0x6D, 0x00, 0x00, 0x02, 0x00,
  0x69, 0x73, 0x6F, 0x6D, 0x6D, 0x70, 0x34, 0x31]);
const HEIC = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00, 0x00, 0x00,
  0x6D, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63]);
const PDF = enc('%PDF-1.4\n% documento inventado para las pruebas\n%%EOF\n');
const HTML_COMO_PNG = enc('<html><body><script>document.title = "x";</script></body></html>');
const CLAVES_CONV = ['actualizadoEn', 'creadoEn', 'creadoPor', 'leido', 'miembros', 'nombres', 'pendientePara', 'ultimo'];
/** Una conversación sembrada sin reglas (hace un minuto: el freno de 1 s no estorba). */
function convCapa(c, extra = {}) {
  const [x, y] = c.split('__');
  return { miembros: [x, y], nombres: { [x]: perfilCapa(x).nombre, [y]: perfilCapa(y).nombre }, creadoPor: quienCapa('msjAdmin'),
    creadoEn: antes(), actualizadoEn: antes(), ultimo: null, pendientePara: null, leido: {}, ...extra };
}

/** Abre una escucha de la capa y espera la primera entrega que cumpla `cond` (o su error); al final la cierra. */
function esperarEscucha(abrir, cond, ms = 15000) {
  return new Promise((ok, mal) => {
    let quitar = () => {};
    let listo = false;
    const fin = (f, v) => { if (listo) return; listo = true; clearTimeout(t); setTimeout(() => quitar(), 0); f(v); };
    const t = setTimeout(() => fin(mal, new Error('la escucha no entregó lo esperado a tiempo')), ms);
    quitar = abrir((v) => { if (cond(v)) fin(ok, v); }, (e) => fin(mal, e));
  });
}
/** Lo que hay en Storage bajo chat/{convId}/{autor}: [[msgId, [archivoId…]]…] (sin reglas: solo para mirar). */
async function carpetasDe(c, uid) {
  const out = [];
  await sinReglas(async (ctx) => {
    const raiz = await listAll(ref(ctx.storage(), `chat/${c}/${uid}`));
    for (const p of raiz.prefixes) out.push([p.name, (await listAll(p)).items.map((i) => i.name).sort()]);
  });
  return out.sort();
}
async function cuantosMensajes(c) {
  let n;
  await sinReglas(async (ctx) => { n = (await getDocs(collection(ctx.firestore(), 'chat_conv', c, 'mensajes'))).size; });
  return n;
}
const bytesDeBlob = async (b) => [...new Uint8Array(await b.arrayBuffer())];

describe('capa de datos (data/mensajes.js) contra las reglas: lo que escribe la página pasa; lo negado llega en llano', () => {
  before(async () => {
    await sinReglas(async (ctx) => {
      const d = ctx.firestore();
      for (const [uid, p] of Object.entries(CAPA)) {
        await setDoc(doc(d, 'usuarios', uid), { email: uid.toLowerCase() + '@prueba.test', rol: p.rol, activo: p.activo ?? true, nombre: p.nombre });
        if (!p.sinAcuerdo) await setDoc(doc(d, 'chat_acuerdos', ID_ACUERDO(uid)), { version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: antes(3600) });
      }
    });
  });

  test('crear: el miembro lee «no existe» antes; el admin la crea con la forma exacta; repetir devuelve la misma; la regla niega visitante, inactivo o nombre viejo', async () => {
    const admin = repoCapa('msjAdmin');
    const c = idConversacion('msjAdmin', 'msjCapaUno');
    assert.deepEqual(await admin.abrirConversacion(c), { existe: false, conv: null });
    const r1 = await admin.crearConversacion({ uid: 'msjCapaUno', nombre: CAPA.msjCapaUno.nombre });
    assert.deepEqual([r1.creada, r1.convId], [true, c]);
    const g = await leer('chat_conv/' + c);
    assert.deepEqual(Object.keys(g).sort(), CLAVES_CONV);
    assert.deepEqual(g.miembros, c.split('__'));
    assert.deepEqual(g.nombres, { msjAdmin: P.msjAdmin.nombre, msjCapaUno: CAPA.msjCapaUno.nombre });
    assert.deepEqual(g.creadoPor, quienCapa('msjAdmin'));
    assert.deepEqual([g.ultimo, g.pendientePara, g.leido], [null, null, {}]);
    assert.ok(g.creadoEn.isEqual(g.actualizadoEn));
    const r2 = await admin.crearConversacion({ uid: 'msjCapaUno', nombre: CAPA.msjCapaUno.nombre });
    assert.deepEqual([r2.creada, r2.convId], [false, c]);
    const delOtro = await repoCapa('msjCapaUno').abrirConversacion(c);
    assert.equal(delOtro.existe, true);
    assert.deepEqual(delOtro.conv.otro, quienCapa('msjAdmin'));
    assert.equal(delOtro.conv.novedad, false);
    // La regla niega: la capa lo dice en llano y no queda nada escrito.
    for (const o of ['msjCapaVisit', 'msjCapaInact']) {
      await assert.rejects(admin.crearConversacion({ uid: o, nombre: CAPA[o].nombre }), esChat('sin_permiso'), o);
      assert.equal(await leer('chat_conv/' + idConversacion('msjAdmin', o)), undefined, o);
    }
    // Lista de personas vieja (el perfil cambió de nombre): negado; con el nombre del perfil, entra.
    await assert.rejects(admin.crearConversacion({ uid: 'msjCapaTres', nombre: 'Nombre Viejo De Prueba' }), esChat('sin_permiso'));
    assert.equal((await admin.crearConversacion({ uid: 'msjCapaTres', nombre: CAPA.msjCapaTres.nombre })).creada, true);
    // Solo un admin la crea (la capa lo frena antes de la red).
    await assert.rejects(repoCapa('msjCapaUno').crearConversacion(quienCapa('msjCapaCuatro')), esChat('sin_permiso'));
  });

  test('enviar con archivos: texto normalizado, PDF, foto redibujada (sin Exif), video y HTML disfrazado; Storage en la carpeta propia y octet-stream; lote atado', async () => {
    const admin = repoCapa('msjAdmin');
    const c = idConversacion('msjAdmin', 'msjCapaUno');
    const progreso = [];
    const n0 = redibujos.length;
    const archivos = [
      archivo(PDF, 'Informe de prueba.pdf', 'application/pdf'),
      archivo(CON_EXIF, 'IMG_0001.JPG', 'image/jpeg'),
      archivo(MP4, 'video corto.mp4', 'video/mp4'),
      archivo(HTML_COMO_PNG, 'foto.png', 'image/png')
    ];
    const r = await admin.enviar(c, { texto: '  Buenos días.\r\nLe envío los soportes.  ', archivos }, (p) => progreso.push(p));
    assert.equal(r.estado, 'enviado');
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(redibujos.slice(n0), [{ nombre: 'IMG_0001.JPG', soloMini: false, lado: 2560, calidad: 0.85, ladoMini: 640 }]);
    for (const f of ['preparando', 'subiendo', 'subido', 'guardando']) assert.ok(progreso.some((p) => p.fase === f), f);
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.deepEqual(Object.keys(m).sort(), ['adjuntos', 'en', 'por', 'texto']);
    assert.deepEqual(m.por, quienCapa('msjAdmin'));
    assert.equal(m.texto, 'Buenos días.\nLe envío los soportes.');
    assert.deepEqual(m.adjuntos.map((a) => [a.nombre, a.tipo, a.bytes, a.mini]), [
      ['Informe de prueba.pdf', 'application/pdf', PDF.length, false],
      ['IMG_0001.jpg', 'image/jpeg', 3000, true],
      ['video corto.mp4', 'video/mp4', MP4.length, false],
      ['foto.png', 'image/png', HTML_COMO_PNG.length, false]
    ]);
    for (const a of m.adjuntos) assert.deepEqual(Object.keys(a).sort(), ['bytes', 'id', 'mini', 'nombre', 'tipo']);
    const g = await leer('chat_conv/' + c);
    assert.deepEqual([g.ultimo.msgId, g.ultimo.por, g.ultimo.resumen, g.pendientePara], [r.msgId, 'msjAdmin', m.texto, 'msjCapaUno']);
    assert.ok(g.ultimo.en.isEqual(m.en) && g.actualizadoEn.isEqual(m.en) && g.leido.msjAdmin.en.isEqual(m.en), 'la misma hora del servidor');
    assert.deepEqual(Object.keys(g.leido), ['msjAdmin']);
    assert.equal(g.leido.msjAdmin.msgId, r.msgId);
    // Storage: todo en la carpeta del autor, como application/octet-stream; la foto, con su miniatura.
    const esperados = m.adjuntos.flatMap((a) => (a.mini ? [a.id, a.id + '_mini'] : [a.id])).sort();
    assert.deepEqual(await carpetasDe(c, 'msjAdmin'), [[r.msgId, esperados]]);
    for (const a of esperados) {
      const meta = await ST.getMetadata(ref(st('msjCapaUno'), `chat/${c}/msjAdmin/${r.msgId}/${a}`));
      assert.equal(meta.contentType, 'application/octet-stream', a);
    }
  });

  test('el otro: lista en vivo con «nuevo», mensajes, baja cada archivo RETIPADO por sus bytes, cuenta, marca leído y responde; el admin ve «Visto»', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaUno');
    const tec = repoCapa('msjCapaUno');
    const contar = () => contarPendientes(sesionCapa('msjCapaUno'), { sdk: FS, db: db('msjCapaUno') });
    const lista = await esperarEscucha((ok, mal) => tec.escucharConversaciones(ok, mal), (x) => !x.desdeCache && x.lista.some((k) => k.id === c));
    const conv = lista.lista.find((k) => k.id === c);
    assert.deepEqual([conv.novedad, conv.pendientePara, conv.otro.nombre], [true, 'msjCapaUno', P.msjAdmin.nombre]);
    const vivo = await esperarEscucha((ok, mal) => tec.escucharMensajes(c, ok, mal), (x) => !x.desdeCache && x.mensajes.length > 0);
    assert.equal(vivo.hayMas, false);
    const msg = vivo.mensajes[vivo.mensajes.length - 1];
    assert.deepEqual([msg.id, msg.pendiente, msg.por.uid], [conv.ultimo.msgId, false, 'msjAdmin']);
    const [pdf, foto, video, html] = msg.adjuntos;
    const b1 = await tec.bajarArchivo(c, msg, pdf);
    assert.deepEqual([b1.clase, b1.mime, b1.blob.type, b1.etiqueta], ['archivo', 'application/octet-stream', 'application/octet-stream', 'PDF']);
    assert.deepEqual(await bytesDeBlob(b1.blob), [...PDF]);
    assert.equal((await tec.bajarArchivo(c, msg, pdf)).blob, b1.blob, 'una bajada por archivo en la sesión (caché): el MISMO blob');
    const b2 = await tec.bajarArchivo(c, msg, foto);
    assert.deepEqual([b2.clase, b2.blob.type], ['imagen', 'image/jpeg']);
    assert.deepEqual(await bytesDeBlob(b2.blob), [...relleno(3000)], 'llega la foto REDIBUJADA, no la original con Exif');
    const b2m = await tec.bajarArchivo(c, msg, foto, { mini: true });
    assert.deepEqual([b2m.blob.type, b2m.bytes], ['image/jpeg', 600]);
    const b3 = await tec.bajarArchivo(c, msg, video);
    assert.deepEqual([b3.clase, b3.blob.type], ['video', 'video/mp4']);
    const b4 = await tec.bajarArchivo(c, msg, html);
    assert.deepEqual([b4.clase, b4.blob.type], ['archivo', 'application/octet-stream'], 'un HTML con nombre .png NUNCA se muestra como imagen');
    await assert.rejects(tec.bajarArchivo(c, msg, pdf, { mini: true }), esChat('no_existe'));
    // El contador de la campana (1 consulta de conteo) y marcar leído.
    assert.equal(await contar(), 1);
    assert.equal(await tec.marcarLeido(c, conv), true);
    const g = await leer('chat_conv/' + c);
    assert.equal(g.pendientePara, null);
    assert.deepEqual([g.leido.msjCapaUno.msgId, g.leido.msjAdmin.msgId], [msg.id, msg.id], 'la clave del otro no se toca');
    assert.equal(await contar(), 0);
    assert.equal(await tec.marcarLeido(c, conv), false, 'el mismo msgId no se vuelve a intentar');
    const fresca = (await tec.abrirConversacion(c)).conv;
    assert.equal(fresca.novedad, false);
    assert.equal(await repoCapa('msjCapaUno').marcarLeido(c, fresca), false, 'sin novedad no escribe');
    // «Visto dd/mm hh:mm» del admin.
    const admin = repoCapa('msjAdmin');
    const visto = vistoPorOtro((await admin.abrirConversacion(c)).conv, 'msjAdmin');
    assert.equal(visto.msgId, msg.id);
    assert.equal(typeof visto.enMs, 'number');
    // Responde (si cae dentro del freno de 1 s, la capa reintenta a los 1,2 s) y el admin lo marca.
    assert.equal((await tec.enviar(c, { texto: 'Recibido, gracias.' })).estado, 'enviado');
    const conAdmin = (await admin.abrirConversacion(c)).conv;
    assert.deepEqual([conAdmin.pendientePara, conAdmin.novedad, conAdmin.ultimo.resumen], ['msjAdmin', true, 'Recibido, gracias.']);
    assert.equal(await admin.marcarLeido(c, conAdmin), true);
    assert.equal((await leer('chat_conv/' + c)).pendientePara, null);
  });

  test('10 archivos con nombres y tipos raros, texto de 4000 (ñ y emoji) y de 120 con su resumen: la regla acepta lo que limpia la capa', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaTres');   // la creó la primera prueba de este bloque
    const tres = repoCapa('msjCapaTres');
    const raros = [
      ['Informe\u202Efdp.apk', 'application/vnd.android.package-archive', 'Informefdp.apk', 'application/vnd.android.package-archive'],
      ['carpeta/sub\\archivo.pdf', 'application/pdf', 'carpetasubarchivo.pdf', 'application/pdf'],
      ['x'.repeat(300) + '.pdf', 'application/pdf', 'x'.repeat(180), 'application/pdf'],
      ['\u{1F600}'.repeat(200), '', '\u{1F600}'.repeat(180), ''],
      ['\u0000\u0007control\u0085.txt', 'text/plain', 'control.txt', 'text/plain'],
      ['', 'tipo/raro-ñ', 'archivo', ''],
      ['   ', 'x'.repeat(150), 'archivo', ''],
      ['ñandú año señal.docx', 'application/msword', 'ñandú año señal.docx', 'application/msword'],
      ['\u200Binvisible\uFEFF\u2066.txt\u2069', 'text/plain', 'invisible.txt', 'text/plain'],
      ['acta\u200E final\u200F.xlsx', 'application/vnd.ms-excel', 'acta final.xlsx', 'application/vnd.ms-excel']
    ];
    const archivos = raros.map(([n, t], i) => archivo(enc('contenido de prueba ' + i), n, t));
    const texto = 'ñ'.repeat(3000) + '\u{1F600}'.repeat(500);
    assert.equal(texto.length, 4000);
    const r = await tres.enviar(c, { texto, archivos });
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.deepEqual(m.adjuntos.map((a) => [a.nombre, a.tipo]), raros.map((x) => [x[2], x[3]]));
    assert.equal(m.texto, texto);
    let g = await leer('chat_conv/' + c);
    assert.deepEqual([g.ultimo.msgId, g.ultimo.resumen, g.pendientePara], [r.msgId, '', 'msjAdmin']);
    // 120 unidades (con emoji): el resumen es el texto entero y la regla lo acepta.
    const t120 = 'ñ'.repeat(100) + '\u{1F600}'.repeat(10);
    assert.equal(t120.length, 120);
    const r2 = await tres.enviar(c, { texto: t120 });
    g = await leer('chat_conv/' + c);
    assert.deepEqual([g.ultimo.msgId, g.ultimo.resumen], [r2.msgId, t120]);
    // 130 caracteres pero 150 unidades UTF-16 (la regla cuenta unidades, como .length): sin resumen, y entra.
    const t150 = 'ñ'.repeat(110) + '\u{1F600}'.repeat(20);
    assert.deepEqual([t150.length, Array.from(t150).length], [150, 130]);
    const r3 = await tres.enviar(c, { texto: t150 });
    g = await leer('chat_conv/' + c);
    assert.deepEqual([g.ultimo.msgId, g.ultimo.resumen], [r3.msgId, '']);
    // Lo que la capa frena ANTES de la red (la regla también lo negaría): 11 archivos, 4001, 0 B, solo espacios.
    const antesDe = await cuantosMensajes(c);
    await assert.rejects(tres.enviar(c, { texto: 'x', archivos: [...archivos, archivo(enc('once'), 'once.txt')] }), esChat('validacion'));
    await assert.rejects(tres.enviar(c, { texto: texto + 'a' }), esChat('validacion'));
    await assert.rejects(tres.enviar(c, { texto: '', archivos: [archivo(new Uint8Array(0), 'vacio.txt')] }), esChat('validacion'));
    await assert.rejects(tres.enviar(c, { texto: ' \n\t ' }), esChat('validacion'));
    assert.equal(await cuantosMensajes(c), antesDe);
  });

  test('reintento sin duplicar: sin acuerdo el lote se niega (ErrorChat «acuerdo», con e.envio); aceptado, el MISMO envío reusa los ids y no vuelve a subir', async () => {
    const admin = repoCapa('msjAdmin');
    const { convId: c } = await admin.crearConversacion(quienCapa('msjCapaDos'));
    const dos = repoCapa('msjCapaDos');
    assert.equal(await dos.acuerdoAceptado(), false);
    const envio = { texto: 'Primer mensaje con soporte.', archivos: [archivo(PDF, 'soporte.pdf', 'application/pdf')] };
    let fallo = null;
    await assert.rejects(dos.enviar(c, envio), (e) => { fallo = e; return esChat('acuerdo')(e); });
    assert.equal(fallo.envio, envio, 'el error lleva el envío para «Reintentar»');
    const subidos = await carpetasDe(c, 'msjCapaDos');
    assert.equal(subidos.length, 1, 'lo subido queda (nada se borra)');
    assert.equal(subidos[0][1].length, 1);
    assert.equal((await leer('chat_conv/' + c)).ultimo, null, 'sin acuerdo no entró ningún mensaje');
    assert.deepEqual(await dos.aceptarAcuerdo(), { yaEstaba: false });
    const ac = await leer('chat_acuerdos/' + ID_ACUERDO('msjCapaDos'));
    assert.deepEqual(Object.keys(ac).sort(), ['en', 'texto', 'version']);
    assert.deepEqual([ac.version, ac.texto], [ACUERDO_CHAT.version, ACUERDO_CHAT.texto]);
    assert.deepEqual(await repoCapa('msjCapaDos').aceptarAcuerdo(), { yaEstaba: true }, 'otra pestaña: ya estaba (lo lee del servidor)');
    const progreso = [];
    const r = await dos.enviar(c, envio, (p) => progreso.push(p));
    assert.equal(r.estado, 'enviado');
    assert.equal(r.msgId, subidos[0][0], 'los MISMOS ids del primer intento');
    assert.deepEqual(await carpetasDe(c, 'msjCapaDos'), subidos, 'no subió nada nuevo (sobrescribir lo negaría la regla)');
    assert.ok(!progreso.some((p) => p.fase === 'preparando'), 'no vuelve a preparar');
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.equal(m.adjuntos[0].id, subidos[0][1][0]);
    assert.equal((await dos.enviar(c, envio)).msgId, r.msgId, 'el mismo envío ya guardado no escribe otro');
    assert.equal(await cuantosMensajes(c), 1);
  });

  test('la ventana en vivo (50) y «Ver mensajes anteriores» (startAfter + limit 50) pasan la regla y no pierden ninguno', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaCuatro');
    const base = Date.now() - 600 * 1000;
    const ids = Array.from({ length: 55 }, () => ID());
    const en = (i) => Timestamp.fromMillis(base + i * 1000);
    await sinReglas(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'chat_conv', c), convCapa(c, {
        actualizadoEn: en(54), ultimo: { msgId: ids[54], por: 'msjAdmin', resumen: '', en: en(54) }, pendientePara: 'msjCapaCuatro',
        leido: { msjAdmin: { msgId: ids[54], en: en(54) } }
      }));
      for (let i = 0; i < 55; i++) {
        await setDoc(doc(d, 'chat_conv', c, 'mensajes', ids[i]), { por: quienCapa('msjAdmin'), en: en(i), texto: 'Mensaje ' + (i + 1), adjuntos: [] });
      }
    });
    const cuatro = repoCapa('msjCapaCuatro');
    const vivo = await esperarEscucha((ok, mal) => cuatro.escucharMensajes(c, ok, mal), (x) => !x.desdeCache && x.mensajes.length === 50);
    assert.equal(vivo.hayMas, true);
    assert.deepEqual(vivo.mensajes.map((x) => x.id), ids.slice(5));
    let mapa = fusionarMensajes(new Map(), vivo.mensajes);
    const ant = await cuatro.mensajesAnteriores(c, masViejo(mapa));
    assert.equal(ant.hayMas, false);
    assert.deepEqual(ant.mensajes.map((x) => x.id), ids.slice(0, 5));
    mapa = fusionarMensajes(mapa, ant.mensajes);
    assert.equal(mapa.size, 55);
    assert.equal(await cuatro.marcarLeido(c, (await cuatro.abrirConversacion(c)).conv), true);
    assert.deepEqual([(await leer('chat_conv/' + c)).pendientePara], [null]);
  });

  test('un miembro desactivado después: abrir, escuchar, la lista y enviar llegan como «sin permiso» en llano (nunca como lista vacía)', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaInact');
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c), convCapa(c)));
    const inact = repoCapa('msjCapaInact');
    await assert.rejects(inact.abrirConversacion(c), esChat('sin_permiso'));
    await assert.rejects(esperarEscucha((ok, mal) => inact.escucharMensajes(c, ok, mal), (x) => !x.desdeCache), esChat('sin_permiso'));
    await assert.rejects(esperarEscucha((ok, mal) => inact.escucharConversaciones(ok, mal), (x) => !x.desdeCache), esChat('sin_permiso'));
    // R1: la regla también le niega LEER la conversación → no es el freno: error de una, sin los ~18 s de reintentos.
    const t0 = Date.now();
    await assert.rejects(inact.enviar(c, { texto: 'Hola' }), (e) => esChat('sin_permiso')(e) && e.message === TEXTOS_CHAT.noAceptoRecargar);
    assert.ok(Date.now() - t0 < 5000, 'tardó ' + (Date.now() - t0) + ' ms');
    assert.equal(await cuantosMensajes(c), 0);
    assert.equal((await repoCapa('msjAdmin').abrirConversacion(c)).existe, true, 'control: el admin sí la abre');
  });

  test('R1 · la sesión con un nombre viejo (el perfil cambió): NO es el freno → error RÁPIDO (2 intentos, ≈ 1,2 s, antes 6 y ≈ 18 s) que pide copiar lo escrito y recargar', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaTres');
    const antesDe = await cuantosMensajes(c);
    let commits = 0;
    const sdk = { ...FS, writeBatch: (d) => { const b = FS.writeBatch(d); const commit = b.commit.bind(b); b.commit = () => { commits += 1; return commit(); }; return b; } };
    // El esperar de verdad (1,2 s): la capa sabe que no es el freno porque el reintento sale > 1 s después de leer actualizadoEn.
    const viejo = repoCapa('msjCapaTres', { sdk, sesion: sesionCapa('msjCapaTres', { nombre: 'Nombre Viejo De Prueba' }), azar: () => 0 });
    const t0 = Date.now();
    await assert.rejects(viejo.enviar(c, { texto: 'Hola' }), (e) => esChat('sin_permiso')(e) && e.message === TEXTOS_CHAT.noAceptoRecargar);
    const ms = Date.now() - t0;
    assert.equal(commits, 2, 'el primero y UN reintento');
    assert.ok(ms >= 1200 && ms < 5000, 'tardó ' + ms + ' ms');
    assert.equal(await cuantosMensajes(c), antesDe);
    assert.equal((await repoCapa('msjCapaTres').enviar(c, { texto: 'Hola' })).estado, 'enviado', 'control: con el nombre del perfil, entra');
  });

  test('personasParaConversar (solo admin): lo que la regla deja leer (limit 200), sin él, sin visitantes ni inactivos', async () => {
    const lista = await repoCapa('msjAdmin').personasParaConversar();
    let esperadas;
    await sinReglas(async (ctx) => {
      const r = await getDocs(query(collection(ctx.firestore(), 'usuarios'), limit(200)));
      esperadas = r.docs.filter((x) => x.id !== 'msjAdmin' && /^[A-Za-z0-9]{1,128}$/.test(x.id) && x.data().activo === true
        && !esRolVisitante(x.data().rol)).map((x) => x.id).sort();
    });
    assert.deepEqual(lista.map((x) => x.uid).sort(), esperadas);
    for (const u of ['msjAdmin', 'msjCapaVisit', 'msjCapaInact', 'msjVisit', 'msjInact']) assert.ok(!lista.some((x) => x.uid === u), u);
    assert.ok(lista.every((x) => Object.keys(x).sort().join() === 'correo,nombre,rol,uid'));
    await assert.rejects(repoCapa('msjCapaUno').personasParaConversar(), esChat('sin_permiso'));
  });

  test('«enviar original» va tal cual con su miniatura limpia; una foto que el navegador no abre (HEIC) va como archivo y se avisa', async () => {
    const admin = repoCapa('msjAdmin');
    const { convId: c } = await admin.crearConversacion(quienCapa('msjCapaCinco'));
    const cinco = repoCapa('msjCapaCinco');
    const n0 = redibujos.length;
    const r = await admin.enviar(c, { texto: '', archivos: [archivo(CON_EXIF, 'IMG_0002.JPG', 'image/jpeg')], original: true });
    assert.deepEqual(redibujos.slice(n0).map((x) => x.soloMini), [true], 'con original solo se hace la miniatura');
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.deepEqual(m.adjuntos.map((a) => [a.nombre, a.tipo, a.bytes, a.mini]), [['IMG_0002.JPG', 'image/jpeg', CON_EXIF.length, true]]);
    const b = await cinco.bajarArchivo(c, { id: r.msgId, por: { uid: 'msjAdmin' } }, m.adjuntos[0]);
    assert.deepEqual(await bytesDeBlob(b.blob), [...CON_EXIF], 'el original tal cual (la persona lo eligió)');
    const mini = await cinco.bajarArchivo(c, { id: r.msgId, por: { uid: 'msjAdmin' } }, m.adjuntos[0], { mini: true });
    assert.deepEqual([mini.blob.type, mini.bytes], ['image/jpeg', 600]);
    const sinLienzo = repoCapa('msjAdmin', { prepararImagen: async () => { throw new Error('formato no soportado'); } });
    const r2 = await sinLienzo.enviar(c, { texto: 'Foto del celular', archivos: [archivo(HEIC, 'IMG_0003.HEIC', 'image/heic')] });
    assert.equal(r2.avisos.length, 1);
    assert.ok(r2.avisos[0].startsWith(TEXTOS_CHAT.fotoComoArchivo), r2.avisos[0]);
    const m2 = await leer(`chat_conv/${c}/mensajes/${r2.msgId}`);
    assert.deepEqual(m2.adjuntos.map((a) => [a.nombre, a.tipo, a.bytes, a.mini]), [['IMG_0003.HEIC', 'image/heic', HEIC.length, false]]);
    const b2 = await cinco.bajarArchivo(c, { id: r2.msgId, por: { uid: 'msjAdmin' } }, m2.adjuntos[0]);
    assert.deepEqual([b2.clase, b2.blob.type, b2.etiqueta], ['archivo', 'application/octet-stream', 'Imagen HEIC (iPhone)']);
  });

  test('convenciones-2 · rechazado (sin acuerdo) y la persona CORRIGE el texto: el envío nuevo hereda el msgId, reusa lo subido y la regla lo acepta', async () => {
    const admin = repoCapa('msjAdmin');
    const { convId: c } = await admin.crearConversacion(quienCapa('msjCapaSeis'));
    const seis = repoCapa('msjCapaSeis');
    const pdf = archivo(PDF, 'acta de prueba.pdf', 'application/pdf');
    const viejo = { texto: 'Primer texto con un error', archivos: [pdf] };
    await assert.rejects(seis.enviar(c, viejo), esChat('acuerdo'));
    const subidos = await carpetasDe(c, 'msjCapaSeis');
    assert.equal(subidos.length, 1);
    assert.deepEqual(await seis.aceptarAcuerdo(), { yaEstaba: false });
    const r = await seis.enviar(c, { texto: 'Texto corregido', archivos: [pdf] });
    assert.equal(r.estado, 'enviado');
    assert.equal(r.msgId, subidos[0][0], 'heredó el msgId');
    assert.deepEqual(await carpetasDe(c, 'msjCapaSeis'), subidos, 'nada nuevo en Storage (sin huérfanos de más)');
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.deepEqual([m.texto, m.adjuntos[0].id], ['Texto corregido', subidos[0][1][0]]);
    await assert.rejects(seis.enviar(c, viejo), (e) => esChat('validacion')(e) && e.message === TEXTOS_CHAT.envioReemplazado);
    assert.equal(await cuantosMensajes(c), 1);
  });

  test('reglas-1 · relleno tardío (límite CONOCIDO de storage.rules): la regla deja subir a un mensaje ya enviado; la bajada lo detecta por timeCreated', async () => {
    const c = idConversacion('msjAdmin', 'msjCapaSiete');
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c), convCapa(c)));
    const m = ID(); const f = ID('F');
    const enMs = Date.now() - 3600 * 1000;
    const adjunto = { id: f, nombre: 'acta.pdf', tipo: 'application/pdf', bytes: PDF.length, mini: false };
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c, 'mensajes', m),
      { por: quienCapa('msjAdmin'), en: Timestamp.fromMillis(enMs), texto: 'Le envío el acta', adjuntos: [adjunto] }));
    const siete = repoCapa('msjCapaSiete');
    const msg = { id: m, por: { uid: 'msjAdmin' }, enMs };
    await assert.rejects(siete.bajarArchivo(c, msg, adjunto), esChat('no_existe'), 'el archivo nunca se subió');
    await assertSucceeds(subir('msjAdmin', rutaSt(c, 'msjAdmin', m, f), PDF));   // una hora después: la regla lo deja
    const b = await siete.bajarArchivo(c, msg, adjunto);
    // R2: la bajada no espera la hora; la pantalla usa subidoEnMs si ya viene, y si no, subidoEnMsPromesa.
    const hora = b.subidoEnMs !== null ? b.subidoEnMs : await b.subidoEnMsPromesa;
    assert.equal(typeof hora, 'number');
    assert.equal(await b.subidoEnMsPromesa, hora);
    assert.ok(Math.abs(hora - Date.now()) < 5 * 60 * 1000, 'timeCreated del emulador');
    assert.equal(archivoAgregadoDespues(msg, hora), true, 'la pantalla lo marca «Archivo agregado después del envío»');
    // Control: lo que envía la página (sube y después escribe el lote) NO se marca.
    const r = await repoCapa('msjAdmin').enviar(c, { texto: 'Normal', archivos: [archivo(PDF, 'normal.pdf', 'application/pdf')] });
    const g = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    const normal = { id: r.msgId, por: { uid: 'msjAdmin' }, enMs: g.en.toMillis() };
    const b2 = await siete.bajarArchivo(c, normal, g.adjuntos[0]);
    const hora2 = b2.subidoEnMs !== null ? b2.subidoEnMs : await b2.subidoEnMsPromesa;
    assert.equal(typeof hora2, 'number');
    assert.equal(archivoAgregadoDespues(normal, hora2), false);
  });

  // ── Integración (costuras pantalla ↔ datos ↔ reglas que los dobles no cubren: la regla REAL del freno y el
  //    task.cancel() del SDK real contra el emulador de Storage) ──
  test('integración datos-1 · 3 mensajes a la vez en la MISMA conversación (2 de un lado y 1 del otro) contra el freno REAL de 1 s: entran los 3, sin duplicados', async () => {
    const otro = pareja();
    const c = idConversacion('msjAdmin', otro);
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c), convCapa(c)));
    const admin = repoCapa('msjAdmin');
    const el = repoCapa(otro);
    const textos = ['Primero de la fila', 'Segundo de la fila', 'Respuesta al mismo tiempo'];
    const rs = await Promise.all([admin.enviar(c, { texto: textos[0] }), admin.enviar(c, { texto: textos[1] }), el.enviar(c, { texto: textos[2] })]);
    assert.deepEqual(rs.map((r) => r.estado), ['enviado', 'enviado', 'enviado']);
    assert.equal(new Set(rs.map((r) => r.msgId)).size, 3);
    assert.equal(await cuantosMensajes(c), 3, 'ninguno se perdió ni se duplicó');
    for (let i = 0; i < 3; i++) assert.equal((await leer(`chat_conv/${c}/mensajes/${rs[i].msgId}`)).texto, textos[i]);
    const ultimo = (await leer('chat_conv/' + c)).ultimo.msgId;
    assert.ok(rs.some((r) => r.msgId === ultimo), 'la conversación apunta a uno de los tres');
  });

  test('integración pantalla-8 + pantalla-3 · «Cancelar envío» con el SDK real (task.cancel) a media subida; corregir el texto y enviar con el MISMO archivo: hereda el msgId, sube a la misma ruta y la regla lo acepta', async () => {
    const otro = pareja();
    const c = idConversacion('msjAdmin', otro);
    await sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'chat_conv', c), convCapa(c)));
    const rutas = [];
    const espia = { ...ST_NODE, uploadBytesResumable: (r, b, m) => { rutas.push(r.fullPath); return ST.uploadBytesResumable(r, b, m); } };
    const repo = repoCapa(otro, { sdkStorage: espia });
    const bytes = new Uint8Array(3 * MIB); bytes.set(PDF);
    const grande = archivo(bytes, 'informe grande.pdf', 'application/pdf');
    const viejo = { texto: 'Informe con un error', archivos: [grande] };
    let cancelo = null;
    const fases = [];
    await assert.rejects(repo.enviar(c, viejo, (p) => {
      fases.push(p.fase);
      if (cancelo === null && p.fase === 'subiendo' && p.fraccion < 1) cancelo = repo.cancelar(viejo);
    }), (e) => esChat('cancelado')(e) && e.envio === viejo && e.message === TEXTOS_CHAT.envioCancelado);
    assert.equal(cancelo, true, 'cancelar() cortó la subida en curso');
    assert.equal(rutas.length, 1);
    assert.deepEqual(await carpetasDe(c, otro), [], 'la subida cancelada no dejó nada en Storage');
    assert.equal(await cuantosMensajes(c), 0);
    assert.ok(!fases.includes('guardando'), 'no llegó a escribir el lote');
    // La persona corrige el texto y envía con el MISMO archivo (lo que hace la pantalla: un envío nuevo con los mismos File).
    const r = await repo.enviar(c, { texto: 'Informe corregido', archivos: [grande] });
    assert.equal(r.estado, 'enviado');
    assert.equal(r.msgId, rutas[0].split('/')[3], 'heredó el msgId del envío cancelado');
    assert.equal(rutas.length, 2);
    assert.equal(rutas[1], rutas[0], 'la MISMA ruta (mismo id de archivo)');
    const carpetas = await carpetasDe(c, otro);
    assert.deepEqual(carpetas, [[r.msgId, [rutas[0].split('/')[4]]]]);
    const m = await leer(`chat_conv/${c}/mensajes/${r.msgId}`);
    assert.deepEqual([m.texto, m.adjuntos.length, m.adjuntos[0].bytes], ['Informe corregido', 1, bytes.length]);
    await assert.rejects(repo.enviar(c, viejo), (e) => esChat('validacion')(e) && e.message === TEXTOS_CHAT.envioReemplazado);
    assert.equal(await cuantosMensajes(c), 1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// PRESUPUESTO: Firestore evalúa ≤ 1000 expresiones por documento escrito (L-110: el emulador sí lo aplica). Se mide con
// RELLENO (n términos `1 == 1`), como en tests-rules/facturacion_actas_aliados.rules.test.js: 1) cuántos caben solos en
// una regla vacía (cap); 2) con las reglas del repo + 30 % de ese relleno al final de chatMensajeNuevo y de
// chatConvEnvio, un envío en el PEOR caso (10 adjuntos al tope: id, nombre de 180, tipo de 100, 100 MiB, miniatura; texto
// de 4000, o de 140 con su resumen) DEBE entrar; 3) control: con el relleno entero, no entra. Y se MIDE (búsqueda binaria)
// cuánto relleno cabe de verdad en el mensaje y en la conversación.
// ═════════════════════════════════════════════════════════════════════════════
describe('presupuesto — un envío con 10 adjuntos al tope deja ≥ 30 % del tope de 1000 expresiones', () => {
  const U = '1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1';
  const FUNCIONES = '    function chatPadU() { return ' + U + '; }\n    function chatPadV() { return ' + Array(10).fill('chatPadU()').join(' && ') + '; }\n';
  const pad = (n) => [...Array(Math.floor(n / 100)).fill('chatPadV()'), ...Array(Math.floor((n % 100) / 10)).fill('chatPadU()'), ...Array(n % 10).fill('1 == 1')].join(' && ') || 'true';
  const NOMBRE180 = ('Informe de inspección año 2031 señal ' + 'x'.repeat(200)).slice(0, 176) + '.pdf';
  const ADJ10 = Array.from({ length: 10 }, (_, i) => ({
    id: ('Z' + i).padEnd(20, 'q'), nombre: NOMBRE180, tipo: ('application/x-tipo-' + i + '-').padEnd(100, 'y'), bytes: TOPE_BYTES, mini: true
  }));
  const T140 = 'Texto de prueba con ñ y tildes: ' + 'á'.repeat(140 - 32);
  const CASOS = {
    'texto de 4000': { texto: 'Texto largo de prueba. '.repeat(200).slice(0, 4000), resumen: '' },
    'texto de 140 con su resumen': { texto: T140, resumen: T140 }
  };
  const finMsg = '        && u.msgId == m && u.en == request.time;';
  const finConv = "        && n.leido[yo] == {'msgId': u.msgId, 'en': request.time};";
  const ancla = '    function chatRutaConv(c)';
  function conRelleno(nMsg, nConv) {
    for (const a of [finMsg, finConv, ancla]) assert.equal(REGLAS_FS.split(a).length, 2, 'el ancla «' + a + '» cambió: ajuste esta prueba');
    return REGLAS_FS.replace(finMsg, finMsg.slice(0, -1) + ' && ' + pad(nMsg) + ';')
      .replace(finConv, finConv.slice(0, -1) + ' && ' + pad(nConv) + ';')
      .replace(ancla, FUNCIONES + ancla);
  }
  const vacia = (n) => "rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents {\n" + FUNCIONES
    + '    function chatPad() { return ' + pad(n) + '; }\n    match /cal/{id} { allow create: if chatPad(); }\n} }';
  let nProyecto = 0;
  async function intento(reglas, { crear = false, caso } = {}) {
    const env = await initializeTestEnvironment({ projectId: 'demo-sgm-mensajes-presupuesto-' + (++nProyecto), firestore: { rules: reglas, host: '127.0.0.1', port: 8080 } });
    try {
      const d = env.authenticatedContext('msjAdmin').firestore();
      if (crear) { const b = writeBatch(d); b.set(doc(d, 'cal', 'x'), { a: 1 }); await b.commit(); return 'entra'; }
      let c;
      await env.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.firestore();
        for (const u of ['msjAdmin', 'msjAzt']) await setDoc(doc(s, 'usuarios', u), { email: u.toLowerCase() + '@prueba.test', rol: P[u].rol, activo: true, nombre: P[u].nombre });
        await setDoc(doc(s, 'chat_acuerdos', ID_ACUERDO('msjAdmin')), { version: ACUERDO_CHAT.version, texto: ACUERDO_TEXTO, en: antes(3600) });
        await sembrarConvEn((id, datos) => { c = id; return setDoc(doc(s, 'chat_conv', id), datos); }, 'msjAdmin', 'msjAzt');
      });
      await loteEn(d, 'msjAdmin', c, { ...CASOS[caso], adjuntos: ADJ10 });
      return 'entra';
    } catch (e) {
      return /1000 expressions/.test(String(e && e.message)) ? 'tope' : 'niega: ' + String(e && e.message).slice(0, 200);
    } finally {
      await env.cleanup();
    }
  }
  /** El mayor n con el que `prueba(n)` da 'entra' (búsqueda binaria entre lo y hi). */
  async function mayor(prueba, lo, hi) {
    assert.equal(await prueba(lo), 'entra');
    assert.equal(await prueba(hi), 'tope');
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (await prueba(m) === 'entra') lo = m; else hi = m; }
    return lo;
  }

  test('calibrado y MEDIDO: con ≥ 30 % de relleno en el mensaje y en la conversación, el envío entra; con el relleno entero, no', async (t) => {
    const cap = await mayor((n) => intento(vacia(n), { crear: true }), 50, 400);
    const margen = Math.ceil(cap * 0.3);
    const pct = (n) => Math.round((1000 * n) / cap) / 10;
    for (const caso of Object.keys(CASOS)) {
      const de = { caso };
      assert.equal(await intento(conRelleno(0, 0), de), 'entra', caso + ': el envío real no entra');
      assert.equal(await intento(conRelleno(margen, 0), de), 'entra', caso + ': el mensaje ya no deja 30 % libre (caben ' + cap + ' términos solos)');
      assert.equal(await intento(conRelleno(0, margen), de), 'entra', caso + ': la conversación ya no deja 30 % libre (caben ' + cap + ' términos solos)');
      assert.equal(await intento(conRelleno(margen, margen), de), 'entra', caso + ': el lote ya no deja 30 % libre en cada documento');
      assert.equal(await intento(conRelleno(cap, 0), de), 'tope', caso + ': control: el relleno entero en el mensaje pasa el tope');
      assert.equal(await intento(conRelleno(0, cap), de), 'tope', caso + ': control: el relleno entero en la conversación pasa el tope');
      const libreMsg = await mayor((n) => intento(conRelleno(n, 0), de), margen, cap);
      const libreConv = await mayor((n) => intento(conRelleno(0, n), de), margen, cap);
      t.diagnostic(`presupuesto medido (${caso}, 10 adjuntos al tope): caben ${cap} términos en una regla vacía; libres en el mensaje ${libreMsg} (${pct(libreMsg)} %), en la conversación ${libreConv} (${pct(libreConv)} %); exigido ≥ ${margen} (30 %)`);
      assert.ok(libreMsg >= margen && libreConv >= margen, caso);
    }
  });
});
