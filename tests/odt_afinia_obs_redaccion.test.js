// Firma de ODT Afinia · «POR SUBSANAR» · CORREGIR LA REDACCIÓN de un punto (decisión del Ingeniero del 2026-12-14).
//   · dominio: quién y cuándo (admin con perfil que no es el AZT asignado, ODT ABIERTA, punto PENDIENTE, hasta el cambio
//     48), el texto y el motivo, cómo se reconoce una corrección y cómo se lee en el rastro;
//   · el lote (puro): UN update del punto {texto, rev, 'rastro.<rev>'} con los 6 campos que pide la regla, decidido con lo
//     que se VIO (si el punto cambió entretanto, no arma nada);
//   · el repositorio sobre el doble de Firestore: corregirPunto, el rev visto en cambiarPunto, y el «ya entró» que solo
//     reconoce la entrada PROPIA (dos personas pueden pelear el mismo rev de un punto PENDIENTE);
//   · la pantalla: «Corregir redacción» en dos pasos, el texto precargado, el aviso de recargar con un repositorio viejo,
//     el «NO repita», y lo que el AZT ve después (texto nuevo, «Redacción corregida el …» y el rastro con el anterior);
//   · los consumidores: la nota del AZT del Excel y la clasificación por documento con un título («Ing.») en el texto.
// Lo que el doble NO hace (evaluar reglas) lo prueba tests-rules/odt_afinia_obs.rules.test.js en el emulador.
// Datos INVENTADOS (repo público).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearDomFalso, crearFirestoreFalso, TS } from './odt_afinia_ui_dobles.js';
import { crearRepositorioObs } from '../assets/js/data/odt_afinia_obs.js';
import { planCorreccionPunto } from '../assets/js/data/odt_afinia_obs_redaccion.js';
import {
  REV_MAX_CORRECCION, TEXTOS_CORRECCION, MSG_PUNTO_CAMBIO, esCorreccion, ultimaCorreccion, motivoNoCorregir, errorCorreccion,
  entradaCorreccion, textoRastro
} from '../assets/js/domain/odt_afinia_obs_redaccion.js';
import { notaDelAzt } from '../assets/js/domain/odt_afinia_obs_excel.js';
import { clasificarPunto } from '../assets/js/domain/odt_afinia_obs_documento.js';

let guardado;
before(() => { guardado = globalThis.document; globalThis.document = crearDomFalso(); });
after(() => { if (guardado === undefined) delete globalThis.document; else globalThis.document = guardado; });
const { montarPorSubsanar } = await import('../assets/js/ui/odt-afinia/por-subsanar.js');

const ADMIN = { uid: 'uid-admin-prueba', nombre: 'Admin De Prueba', correoPerfil: 'admin@prueba.test', rol: 'admin', esAdmin: true, legacy: false };
const ADMIN2 = { uid: 'uid-admin2-prueba', nombre: 'Admin Dos De Prueba', correoPerfil: 'admin2@prueba.test', rol: 'admin', esAdmin: true, legacy: false };
const LEGACY = { uid: 'uid-legacy-prueba', nombre: '', rol: 'admin', esAdmin: true, legacy: true };
const AZT = { uid: 'uid-azt-prueba', nombre: 'Azt De Prueba', correoPerfil: 'azt@prueba.test', rol: 'tecnico', esAdmin: false, legacy: false };
const TERCERO = { uid: 'uid-tercero-prueba', nombre: 'Tercero De Prueba', correoPerfil: 'tercero@prueba.test', rol: 'tecnico', esAdmin: false, legacy: false };
const ID = 'ObsPrueba00000000001';
const NRO = '00000001';
const FORM = { nro: NRO, subestacion: 'S/E Prueba Norte', equipo: 'TR-Prueba', fechaPrevista: '15/11/2026' };
const PUNTOS = [{ texto: 'Falta el registro fotográfico', quien: 'contratista' }, { texto: 'Diligenciar el control previo', quien: 'azt' }];
const T0 = 'Falta el registro fotográfico';
const T1 = 'Falta el registro fotográfico de la placa del equipo';

// ═════════════════════════════════════════════════════════════════════════════
describe('dominio: quién corrige, qué texto y cómo se lee', () => {
  const obs = { id: ID, estado: 'ABIERTA', lectores: [AZT.uid] };
  const pend = { id: '0', estado: 'PENDIENTE', rev: 0, texto: T0, rastro: {} };
  test('solo un admin con perfil que no es el AZT asignado, con la ODT ABIERTA y el punto PENDIENTE, hasta el cambio 48', () => {
    assert.equal(motivoNoCorregir(obs, pend, ADMIN), null);
    assert.match(motivoNoCorregir(obs, pend, AZT), /Solo un administrador/);
    assert.match(motivoNoCorregir(obs, pend, TERCERO), /Solo un administrador/);
    assert.match(motivoNoCorregir(obs, pend, LEGACY), /Solo un administrador con perfil/);
    assert.match(motivoNoCorregir({ ...obs, lectores: [ADMIN.uid] }, pend, ADMIN), /Usted es el AZT asignado/);
    assert.match(motivoNoCorregir({ ...obs, estado: 'RESUELTA' }, pend, ADMIN), /resuelta/);
    for (const e of ['SUBSANADO', 'VERIFICADO']) assert.match(motivoNoCorregir(obs, { ...pend, estado: e }, ADMIN), /«Pendiente»/);
    assert.equal(REV_MAX_CORRECCION, 48);
    assert.equal(motivoNoCorregir(obs, { ...pend, rev: 47 }, ADMIN), null, 'la corrección 48 cabe');
    assert.match(motivoNoCorregir(obs, { ...pend, rev: 48 }, ADMIN), /cerca del máximo de 50/);
    assert.match(motivoNoCorregir(obs, null, ADMIN), /«Pendiente»/);
  });
  test('el texto: 5-600, distinto del actual (también tras limpiar espacios); el motivo: 3-500', () => {
    assert.equal(errorCorreccion(T0, T1, 'Se precisa el equipo'), null);
    assert.match(errorCorreccion(T0, T0, 'Se precisa el equipo'), /quedó igual/);
    assert.match(errorCorreccion(T0, '  Falta el   registro fotográfico ', 'Se precisa'), /quedó igual/);
    assert.match(errorCorreccion(T0, 'Mal', 'Se precisa'), /al menos 5/);
    assert.match(errorCorreccion(T0, 'x'.repeat(601), 'Se precisa'), /hasta 600/);
    assert.match(errorCorreccion(T0, T1, ''), /motivo de la corrección/);
    assert.match(errorCorreccion(T0, T1, ' a '), /motivo de la corrección/);
    assert.match(errorCorreccion(T0, T1, 'm'.repeat(501)), /hasta 500/);
    // Un prefijo de «a quién le toca» reasigna al AGREGAR un punto, no aquí: se pide quitarlo.
    assert.match(errorCorreccion(T0, 'AZT: ' + T1, 'Se reasigna'), /quite «AZT:» \(a quién le toca no cambia\)/);
    assert.match(errorCorreccion(T0, '- Contratista: ' + T1, 'Se reasigna'), /quite «- Contratista:»/);
    assert.equal(errorCorreccion(T0, 'ODT: ' + T1, 'Se precisa'), null, '«ODT:» o «Control previo:» son parte del texto');
    assert.equal(errorCorreccion(T0, 'Control previo: ' + T1, 'Se precisa'), null);
    assert.match(TEXTOS_CORRECCION.linea, /a quién le toca no cambia/);
    assert.match(TEXTOS_CORRECCION.recargar, /Cmd \+ Shift \+ R/);
  });
  test('una corrección se reconoce por de = a = PENDIENTE y el texto anterior; en el rastro se lee con su motivo y el texto anterior', () => {
    const corr = { ...entradaCorreccion(T0, '  Se precisa   el equipo '), por: { uid: ADMIN.uid, nombre: ADMIN.nombre } };
    assert.deepEqual(entradaCorreccion(T0, '  Se precisa   el equipo '), { de: 'PENDIENTE', a: 'PENDIENTE', nota: 'Se precisa el equipo', antes: T0 });
    assert.ok(esCorreccion(corr));
    for (const e of [null, {}, { de: 'PENDIENTE', a: 'SUBSANADO', nota: 'x' }, { de: 'SUBSANADO', a: 'PENDIENTE', nota: 'x' },
      { de: 'PENDIENTE', a: 'PENDIENTE', nota: 'x' }, { de: 'PENDIENTE', a: 'PENDIENTE', antes: 3 }]) assert.equal(esCorreccion(e), false, JSON.stringify(e));
    assert.equal(textoRastro(corr), 'Redacción corregida · motivo: «Se precisa el equipo» · decía antes: «' + T0 + '»');
    // Las demás entradas se leen como siempre.
    assert.equal(textoRastro({ de: 'PENDIENTE', a: 'SUBSANADO', nota: 'Se subió la foto' }), 'Pendiente → Subsanado · por verificar · «Se subió la foto»');
    assert.equal(textoRastro({ de: 'SUBSANADO', a: 'VERIFICADO', nota: '' }), 'Subsanado · por verificar → Verificado');
    const pt = { rastro: { 1: { de: 'PENDIENTE', a: 'SUBSANADO', nota: 'x' }, 2: { de: 'SUBSANADO', a: 'PENDIENTE', nota: 'y' }, 3: { ...corr, antes: 'A' }, 4: { ...corr, antes: 'B' } } };
    assert.equal(ultimaCorreccion(pt).antes, 'B');
    assert.equal(ultimaCorreccion(pt).rev, 4);
    assert.equal(ultimaCorreccion({ rastro: {} }), null);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('el lote (puro): UN update del punto con la forma exacta que pide la regla', () => {
  const obs = { id: ID, estado: 'ABIERTA', lectores: [AZT.uid], resumen: { 0: 'PENDIENTE', 1: 'SUBSANADO' } };
  const pt = { id: '0', estado: 'PENDIENTE', rev: 2, texto: T0, rastro: { 1: {}, 2: {} } };
  test('texto limpio, rev + 1 y la entrada de 6 campos {de, a, nota, por, en, antes}; la obs no se toca', () => {
    const p = planCorreccionPunto({ obs, punto: pt, antes: T0, revVista: 2, texto: '  ' + T1 + '  ', nota: 'Se precisa el equipo', sesion: ADMIN, ts: TS });
    assert.equal(p.rev, 3);
    assert.equal(p.texto, T1);
    assert.deepEqual(p.operaciones, [{
      tipo: 'update', ruta: ['odt_afinia_obs', ID, 'puntos', '0'],
      datos: { texto: T1, rev: 3, 'rastro.3': { de: 'PENDIENTE', a: 'PENDIENTE', nota: 'Se precisa el equipo', antes: T0, por: { uid: ADMIN.uid, nombre: ADMIN.nombre }, en: TS } }
    }]);
    assert.deepEqual(Object.keys(p.operaciones[0].datos['rastro.3']).sort(), ['a', 'antes', 'de', 'en', 'nota', 'por']);
    // Sin revVista (opcional) también arma, con el texto visto.
    assert.equal(planCorreccionPunto({ obs, punto: pt, antes: T0, texto: T1, nota: 'Se precisa', sesion: ADMIN, ts: TS }).rev, 3);
  });
  test('no arma nada si el punto ya no es el que se vio, si quien corrige no puede o si el texto no sirve', () => {
    const base = { obs, punto: pt, antes: T0, revVista: 2, texto: T1, nota: 'Se precisa el equipo', sesion: ADMIN, ts: TS };
    const cambio = (e) => e.codigo === 'estado' && e.message === MSG_PUNTO_CAMBIO;
    assert.throws(() => planCorreccionPunto({ ...base, antes: 'Otro texto que se vio' }), cambio);
    assert.throws(() => planCorreccionPunto({ ...base, antes: undefined }), cambio);
    assert.throws(() => planCorreccionPunto({ ...base, revVista: 1 }), cambio);
    assert.throws(() => planCorreccionPunto({ ...base, sesion: AZT }), (e) => e.codigo === 'estado' && /Solo un administrador/.test(e.message));
    assert.throws(() => planCorreccionPunto({ ...base, obs: { ...obs, lectores: [ADMIN.uid] } }), /Usted es el AZT asignado/);
    assert.throws(() => planCorreccionPunto({ ...base, punto: { ...pt, estado: 'SUBSANADO' } }), /«Pendiente»/);
    // Si además el punto ya no es el que se vio (el AZT lo marcó después), primero se pide recargar.
    assert.throws(() => planCorreccionPunto({ ...base, revVista: 1, punto: { ...pt, estado: 'SUBSANADO' } }), cambio);
    assert.throws(() => planCorreccionPunto({ ...base, texto: T0 }), (e) => e.codigo === 'validacion' && /quedó igual/.test(e.message));
    assert.throws(() => planCorreccionPunto({ ...base, nota: '' }), /motivo/);
    assert.throws(() => planCorreccionPunto({ ...base, obs: { ...obs, id: 'corto' } }), /sin identificador/);
    assert.throws(() => planCorreccionPunto({ ...base, punto: { ...pt, id: '40' } }), /Punto sin identificador/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
/** Un Firestore falso con la lista blanca, las habilitaciones y los perfiles; un repositorio por persona. */
function base(op = {}) {
  const fs = crearFirestoreFalso(op);
  for (const s of [AZT, ADMIN2]) fs.poner('odt_afinia_firmantes/' + s.uid, { uid: s.uid, nombre: s.nombre, correo: s.correoPerfil, en: TS });
  fs.poner('odt_afinia_config/firmantes', { azt: [AZT.uid, ADMIN2.uid], responsable: [] });
  for (const s of [ADMIN, ADMIN2, AZT, TERCERO]) fs.poner('usuarios/' + s.uid, { nombre: s.nombre, rol: s.rol, activo: true });
  const repo = (s, F = fs.F) => crearRepositorioObs({ sdk: F, db: fs.db, sesion: () => s, tiempoLoteMs: 30 });
  return { fs, repo };
}
async function conObs({ azt = AZT, op } = {}) {
  const b = base(op);
  const { id } = await b.repo(ADMIN).registrar({ form: FORM, azt: { uid: azt.uid, nombre: azt.nombre, correo: azt.correoPerfil }, puntos: PUNTOS });
  return { ...b, id };
}
const punto = (fs, id, k) => fs.store.get('odt_afinia_obs/' + id + '/puntos/' + k);
/** Un SDK cuyo lote, al enviarse, deja que OTRA persona ocupe antes el mismo rev y luego falla por la red. */
function otroGanaYFallaLaRed(fs, id, k, entrada) {
  return {
    ...fs.F,
    writeBatch: (d) => {
      const b = fs.F.writeBatch(d);
      return {
        set: b.set, update: b.update,
        commit: () => {
          const p = punto(fs, id, k);
          const rev = p.rev + 1;
          fs.poner('odt_afinia_obs/' + id + '/puntos/' + k, { ...p, rev, rastro: { ...p.rastro, [rev]: { ...entrada, en: TS } } });
          const e = new Error('sin red'); e.code = 'unavailable';
          return Promise.reject(e);
        }
      };
    }
  };
}

describe('repositorio sobre el doble de Firestore', () => {
  test('corregirPunto: UN update del punto (texto, rev, rastro con el texto anterior); el estado y la obs no cambian', async () => {
    const { fs, repo, id } = await conObs();
    const obsAntes = JSON.stringify(fs.store.get('odt_afinia_obs/' + id));
    const lotes = fs.lotes.length;
    const r = await repo(ADMIN).corregirPunto(id, '0', { texto: T1, nota: 'Se precisa el equipo', antes: T0, revVista: 0 });
    assert.deepEqual(r, { estado: 'entro', rev: 1, texto: T1 });
    assert.equal(fs.lotes.length, lotes + 1);
    assert.deepEqual(fs.lotes[lotes].ops.map((o) => [o.tipo, o.ruta]), [['update', 'odt_afinia_obs/' + id + '/puntos/0']]);
    const p = punto(fs, id, '0');
    assert.equal(p.texto, T1); assert.equal(p.rev, 1); assert.equal(p.estado, 'PENDIENTE'); assert.equal(p.quien, 'contratista');
    assert.deepEqual({ ...p.rastro['1'], en: null }, { de: 'PENDIENTE', a: 'PENDIENTE', nota: 'Se precisa el equipo', antes: T0, por: { uid: ADMIN.uid, nombre: ADMIN.nombre }, en: null });
    assert.equal(JSON.stringify(fs.store.get('odt_afinia_obs/' + id)), obsAntes, 'la obs (resumen, ultimo) no se toca');
    // Lo que lee la pantalla: la corrección con su hora.
    const leido = await repo(AZT).leer(id);
    assert.ok(esCorreccion(leido.puntos.find((x) => x.id === '0').rastro['1']));
  });
  test('ni el AZT, ni un tercero, ni el admin sin perfil, ni el admin que es el AZT asignado corrigen; no se escribe nada', async () => {
    const { fs, repo, id } = await conObs();
    const lotes = fs.lotes.length;
    const c = { texto: T1, nota: 'Se precisa el equipo', antes: T0, revVista: 0 };
    await assert.rejects(repo(AZT).corregirPunto(id, '0', c), (e) => e.codigo === 'sin_permiso' && /Solo un administrador/.test(e.message));
    await assert.rejects(repo(TERCERO).corregirPunto(id, '0', c), (e) => e.codigo === 'sin_permiso');
    await assert.rejects(repo(LEGACY).corregirPunto(id, '0', c), (e) => e.codigo === 'sin_permiso' && /perfil/.test(e.message));
    await assert.rejects(repo(ADMIN).corregirPunto('corto', '0', c), (e) => e.codigo === 'no_existe');
    await assert.rejects(repo(ADMIN).corregirPunto(id, '40', c), (e) => e.codigo === 'no_existe');
    assert.equal(fs.lotes.length, lotes);
    const b = await conObs({ azt: ADMIN2 });
    const lotesB = b.fs.lotes.length;
    await assert.rejects(b.repo(ADMIN2).corregirPunto(b.id, '0', c), (e) => e.codigo === 'estado' && /Usted es el AZT asignado/.test(e.message));
    assert.equal(b.fs.lotes.length, lotesB);
    await b.repo(ADMIN).corregirPunto(b.id, '0', c);
    assert.equal(punto(b.fs, b.id, '0').texto, T1, 'otro admin sí');
  });
  test('lo que se VIO manda: una corrección sobre un texto que ya cambió, o un «subsanado» sobre un punto corregido, piden recargar', async () => {
    const { fs, repo, id } = await conObs();
    await repo(ADMIN2).corregirPunto(id, '0', { texto: T1, nota: 'Primera corrección', antes: T0, revVista: 0 });
    const lotes = fs.lotes.length;
    // Otro admin con la caja abierta desde antes (vio T0, rev 0): no pisa la corrección.
    await assert.rejects(repo(ADMIN).corregirPunto(id, '0', { texto: T0 + ' y de la caja', nota: 'Segunda', antes: T0, revVista: 0 }),
      (e) => e.codigo === 'estado' && e.message === MSG_PUNTO_CAMBIO);
    // El AZT con la página abierta desde antes (rev 0): no marca subsanado algo que ya no dice lo que él leyó.
    await assert.rejects(repo(AZT).cambiarPunto(id, '0', 'subsanar', 'Se subió la foto', 0), (e) => e.codigo === 'estado' && e.message === MSG_PUNTO_CAMBIO);
    assert.equal(fs.lotes.length, lotes, 'nada se escribió');
    assert.equal(punto(fs, id, '0').estado, 'PENDIENTE');
    // Con lo vigente (rev 1), sí; y una pantalla vieja que no manda el rev sigue como antes.
    await repo(AZT).cambiarPunto(id, '0', 'subsanar', 'Se subió la foto de la placa', 1);
    assert.equal(punto(fs, id, '0').estado, 'SUBSANADO');
    await repo(AZT).cambiarPunto(id, '1', 'subsanar', 'Control diligenciado');
    assert.equal(punto(fs, id, '1').estado, 'SUBSANADO');
    // Y el admin no corrige un punto ya SUBSANADO; si lo vio todavía Pendiente (rev 1), se le pide recargar.
    await assert.rejects(repo(ADMIN).corregirPunto(id, '0', { texto: 'Otro texto distinto', nota: 'x y z', antes: T1, revVista: 2 }), /«Pendiente»/);
    await assert.rejects(repo(ADMIN).corregirPunto(id, '0', { texto: 'Otro texto distinto', nota: 'x y z', antes: T1, revVista: 1 }),
      (e) => e.codigo === 'estado' && e.message === MSG_PUNTO_CAMBIO);
  });
  test('«ya entró» reconoce solo la entrada PROPIA: si la red falla y otra persona ocupó ese rev, se dice que NO quedó', async () => {
    // El AZT marca subsanado; la red falla y, entretanto, un admin corrigió la redacción (rev 1 ajeno).
    const a = await conObs();
    const Fa = otroGanaYFallaLaRed(a.fs, a.id, '0', { ...entradaCorreccion(T0, 'Se precisa'), por: { uid: ADMIN.uid, nombre: ADMIN.nombre } });
    await assert.rejects(a.repo(AZT, Fa).cambiarPunto(a.id, '0', 'subsanar', 'Se subió la foto', 0), (e) => e.codigo === 'no_entro');
    // El admin corrige; la red falla y, entretanto, el AZT marcó subsanado (rev 1 ajeno).
    const b = await conObs();
    const Fb = otroGanaYFallaLaRed(b.fs, b.id, '0', { de: 'PENDIENTE', a: 'SUBSANADO', nota: 'Se subió la foto', por: { uid: AZT.uid, nombre: AZT.nombre } });
    await assert.rejects(b.repo(ADMIN, Fb).corregirPunto(b.id, '0', { texto: T1, nota: 'Se precisa', antes: T0, revVista: 0 }), (e) => e.codigo === 'no_entro');
    // Control: si la entrada de ese rev ES la propia, se da por hecha (como siempre).
    const c = await conObs();
    const Fc = otroGanaYFallaLaRed(c.fs, c.id, '0', { ...entradaCorreccion(T0, 'Se precisa'), por: { uid: ADMIN.uid, nombre: ADMIN.nombre } });
    assert.equal((await c.repo(ADMIN, Fc).corregirPunto(c.id, '0', { texto: T1, nota: 'Se precisa', antes: T0, revVista: 0 })).estado, 'entro');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
const caja = () => document.createElement('div');
const botones = (el) => el.todos().filter((x) => x.tagName === 'BUTTON');
const botonesExactos = (el, texto) => botones(el).filter((b) => b.textContent === texto);
const visible = (el) => { for (let n = el; n; n = n.parentNode) if (n.hidden) return false; return true; };
const campo = (c, id) => c.todos().find((x) => x.id === id);
function sinRestos(el) {
  const restos = [];
  (function recorrer(n) {
    if (n.childNodes && n.childNodes.length) { n.childNodes.forEach(recorrer); return; }
    if (['null', 'undefined', 'false', 'NaN'].includes(String(n.textContent).trim())) restos.push(n.textContent);
  })(el);
  assert.deepEqual(restos, [], 'quedó un resto pintado como texto: ' + restos.join(', '));
}
async function hasta(cond, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('no se cumplió a tiempo');
    await new Promise((r) => setTimeout(r, 5));
  }
}
function montar(s, repoObs, id) {
  const c = caja();
  return montarPorSubsanar(c, { sesion: s, repoObs, alIr: () => {}, alContar: () => {}, vista: 'detalle', obsId: id }).then(() => c);
}

describe('pantalla: «Corregir redacción» en dos pasos', () => {
  test('el admin lo ve en cada punto PENDIENTE; el AZT, un tercero y el admin que es el AZT asignado, no', async () => {
    const { repo, id } = await conObs();
    const c = await montar(ADMIN, repo(ADMIN), id);
    assert.equal(botonesExactos(c, TEXTOS_CORRECCION.boton).length, 2);
    assert.ok(!visible(botonesExactos(c, TEXTOS_CORRECCION.confirmar)[0]), '«Guardar corrección» escondido hasta pulsar el botón');
    const cAzt = await montar(AZT, repo(AZT), id);
    assert.equal(botonesExactos(cAzt, TEXTOS_CORRECCION.boton).length, 0);
    assert.equal(botonesExactos(cAzt, 'Marcar subsanado').length, 2, 'lo del AZT sigue igual');
    // Un punto SUBSANADO ya no se corrige.
    await repo(AZT).cambiarPunto(id, '1', 'subsanar', 'Control diligenciado');
    assert.equal(botonesExactos(await montar(ADMIN, repo(ADMIN), id), TEXTOS_CORRECCION.boton).length, 1);
    const b = await conObs({ azt: ADMIN2 });
    const cAdminAzt = await montar(ADMIN2, b.repo(ADMIN2), b.id);
    assert.equal(botonesExactos(cAdminAzt, TEXTOS_CORRECCION.boton).length, 0);
    // Se le dice por qué (como en «Verificar»), una vez por punto Pendiente.
    assert.equal(cAdminAzt.textContent.split('la redacción la corrige otro administrador').length - 1, 2);
    assert.equal(botonesExactos(await montar(ADMIN, b.repo(ADMIN), b.id), TEXTOS_CORRECCION.boton).length, 2);
    assert.ok(!cAzt.textContent.includes('la redacción la corrige otro administrador'), 'el AZT técnico no ve ese aviso');
  });
  test('el texto viene precargado; igual o sin motivo no escribe; con motivo corrige y el rastro guarda el texto anterior', async () => {
    const { fs, repo, id } = await conObs();
    const c = await montar(ADMIN, repo(ADMIN), id);
    const abrir = botonesExactos(c, TEXTOS_CORRECCION.boton)[0];
    await abrir.disparar('click');
    const guardar = botonesExactos(c, TEXTOS_CORRECCION.confirmar)[0];
    assert.ok(visible(guardar) && !visible(abrir), 'segundo paso a la vista; el primero, escondido');
    assert.equal(campo(c, 'odtObsRedaccion0').value, T0, 'precargado con el texto actual');
    const lotes = fs.lotes.length;
    await guardar.disparar('click');
    assert.ok(c.textContent.includes('El texto quedó igual'));
    campo(c, 'odtObsRedaccion0').value = T1;
    await guardar.disparar('click');
    assert.ok(c.textContent.includes('Escriba el motivo de la corrección'));
    assert.equal(fs.lotes.length, lotes, 'nada se escribió');
    // «Cancelar» vuelve al primer paso; al volver a abrir, el texto se precarga de nuevo.
    await botonesExactos(c, 'Cancelar')[0].disparar('click');
    assert.ok(visible(abrir) && !visible(guardar));
    await abrir.disparar('click');
    assert.equal(campo(c, 'odtObsRedaccion0').value, T0);
    campo(c, 'odtObsRedaccion0').value = T1;
    campo(c, 'odtObsRedaccionNota0').value = 'Se precisa el equipo';
    await guardar.disparar('click');
    assert.equal(punto(fs, id, '0').texto, T1);
    const t = c.textContent;
    assert.ok(t.includes(TEXTOS_CORRECCION.hecho(1)));
    assert.ok(t.includes('1. ' + T1));
    assert.ok(t.includes('Redacción corregida el ') && t.includes(' por Admin De Prueba (el texto anterior está en el rastro).'));
    assert.ok(t.includes('Admin De Prueba · Redacción corregida · motivo: «Se precisa el equipo» · decía antes: «' + T0 + '»'));
    assert.ok(t.includes('Rastro (1 cambio)'));
    sinRestos(c);
    // El AZT ve lo mismo: el texto nuevo, la marca y el rastro; y sigue pudiendo marcarlo subsanado.
    const cAzt = await montar(AZT, repo(AZT), id);
    assert.ok(cAzt.textContent.includes('1. ' + T1) && cAzt.textContent.includes('decía antes: «' + T0 + '»'));
    await botonesExactos(cAzt, 'Marcar subsanado')[0].disparar('click');
    campo(cAzt, 'odtObsNota0subsanar').value = 'Se subió la foto de la placa';
    await botonesExactos(cAzt, 'Confirmar')[0].disparar('click');
    assert.equal(punto(fs, id, '0').estado, 'SUBSANADO');
    assert.equal(punto(fs, id, '0').rev, 2);
    sinRestos(cAzt);
  });
  test('con un repositorio viejo (sin corregirPunto) se pide recargar ANTES de escribir nada: no se ofrece el botón', async () => {
    const { fs, repo, id } = await conObs();
    const viejo = { ...repo(ADMIN) };
    delete viejo.corregirPunto;
    const lotes = fs.lotes.length;
    const c = await montar(ADMIN, viejo, id);
    assert.equal(botonesExactos(c, TEXTOS_CORRECCION.boton).length, 0);
    assert.equal(c.textContent.split(TEXTOS_CORRECCION.recargar).length - 1, 2, 'el aviso en cada punto Pendiente');
    assert.equal(fs.lotes.length, lotes);
    sinRestos(c);
  });
  test('si el AZT marcó el punto después de que el admin abrió la página, al guardar se le pide recargar (no «solo Pendiente»)', async () => {
    const { fs, repo, id } = await conObs();
    const c = await montar(ADMIN, repo(ADMIN), id);
    await repo(AZT).cambiarPunto(id, '0', 'subsanar', 'Se subió la foto');
    await botonesExactos(c, TEXTOS_CORRECCION.boton)[0].disparar('click');
    campo(c, 'odtObsRedaccion0').value = T1;
    campo(c, 'odtObsRedaccionNota0').value = 'Se precisa el equipo';
    await botonesExactos(c, TEXTOS_CORRECCION.confirmar)[0].disparar('click');
    assert.ok(c.textContent.includes(MSG_PUNTO_CAMBIO));
    assert.equal(punto(fs, id, '0').texto, T0);
  });
  test('el AZT con la página abierta desde antes de una corrección: al confirmar se le pide recargar (no se marca)', async () => {
    const { fs, repo, id } = await conObs();
    const c = await montar(AZT, repo(AZT), id);
    await repo(ADMIN).corregirPunto(id, '0', { texto: T1, nota: 'Se precisa el equipo', antes: T0, revVista: 0 });
    await botonesExactos(c, 'Marcar subsanado')[0].disparar('click');
    campo(c, 'odtObsNota0subsanar').value = 'Se subió la foto';
    await botonesExactos(c, 'Confirmar')[0].disparar('click');
    assert.ok(c.textContent.includes(MSG_PUNTO_CAMBIO));
    assert.equal(punto(fs, id, '0').estado, 'PENDIENTE');
    assert.ok(!botonesExactos(c, 'Confirmar')[0].disabled, 'se puede reintentar tras recargar');
  });
  test('«NO repita»: con un lote que tarda, «Guardar corrección» y «Cancelar» siguen bloqueados; cuando entra, se vuelve a leer', async () => {
    const { fs, id } = await conObs();
    let soltar; const demora = new Promise((r) => { soltar = r; });
    const enviados = [];
    const F = { ...fs.F, writeBatch: (d) => { const b = fs.F.writeBatch(d); return { set: b.set, update: b.update, commit: () => { enviados.push(1); return demora.then(() => b.commit()); } }; } };
    const repoLento = crearRepositorioObs({ sdk: F, db: fs.db, sesion: () => ADMIN, tiempoLoteMs: 30 });
    const c = await montar(ADMIN, repoLento, id);
    await botonesExactos(c, TEXTOS_CORRECCION.boton)[0].disparar('click');
    campo(c, 'odtObsRedaccion0').value = T1;
    campo(c, 'odtObsRedaccionNota0').value = 'Se precisa el equipo';
    const guardar = botonesExactos(c, TEXTOS_CORRECCION.confirmar)[0];
    await guardar.disparar('click');
    assert.ok(c.textContent.includes('NO repita'));
    assert.ok(guardar.disabled && botonesExactos(c, 'Cancelar')[0].disabled);
    await guardar.disparar('click');
    assert.equal(enviados.length, 1, 'un segundo clic no pide otro lote');
    soltar();
    await hasta(() => c.textContent.includes(TEXTOS_CORRECCION.hecho(1)));
    assert.equal(punto(fs, id, '0').texto, T1);
    sinRestos(c);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('consumidores: la nota del AZT en el Excel y la clasificación por documento', () => {
  const en = (d, h) => Date.UTC(2026, 10, d, h + 5, 0);   // hora de Colombia → UTC
  const sub = { de: 'PENDIENTE', a: 'SUBSANADO', nota: 'Hecho', por: { uid: AZT.uid }, enMs: en(1, 10) };
  const dev = { de: 'SUBSANADO', a: 'PENDIENTE', nota: 'Sigue mal', por: { uid: ADMIN.uid }, enMs: en(2, 10) };
  const corr = { ...entradaCorreccion(T0, 'Se precisa'), por: { uid: ADMIN.uid }, enMs: en(3, 10) };
  test('una corrección no esconde la devolución y se avisa si llegó DESPUÉS de la nota del AZT', () => {
    assert.equal(notaDelAzt({ rastro: { 1: sub, 2: dev, 3: corr } }),
      'Hecho (01/11/2026 10:00) · Devuelto el 02/11/2026 10:00: Sigue mal · Redacción del punto corregida después, el 03/11/2026 10:00');
    assert.equal(notaDelAzt({ rastro: { 1: sub, 2: dev } }), 'Hecho (01/11/2026 10:00) · Devuelto el 02/11/2026 10:00: Sigue mal', 'sin corrección, como siempre');
    assert.equal(notaDelAzt({ rastro: { 1: corr } }), null, 'solo una corrección: el AZT no ha escrito nada');
    assert.equal(notaDelAzt({ rastro: { 1: corr, 2: { ...sub, enMs: en(4, 10) } } }), 'Hecho (04/11/2026 10:00)', 'la nota respondió al texto corregido');
  });
  test('un título abreviado («Ing.») delante de un nombre no cambia el documento de un punto', () => {
    const casos = [
      ['Control previo, firma del Ing. Persona Prueba: falta la firma.', 'Control previo, firma del Persona Prueba: falta la firma.'],
      ['Corregir el nombre del Ing. Persona Prueba en el control previo.', 'Corregir el nombre del Persona Prueba en el control previo.'],
      ['Falta la firma del Ing. Persona Prueba en el control previo y en el registro fotográfico.', 'Falta la firma del Persona Prueba en el control previo y en el registro fotográfico.'],
      ['Enviar al Ing. Persona Prueba el control previo corregido.', 'Enviar al Persona Prueba el control previo corregido.'],
      ['ODT y control previo: el personal no coincide. La ODT trae 3 personas (jefe Ing. Persona Prueba, Persona Dos); el control previo dice otro encargado.',
        'ODT y control previo: el personal no coincide. La ODT trae 3 personas (jefe Persona Prueba, Persona Dos); el control previo dice otro encargado.']
    ];
    for (const [con, sin] of casos) {
      for (const quien of ['contratista', 'azt']) {
        assert.deepEqual(clasificarPunto({ texto: con, quien }), clasificarPunto({ texto: sin, quien }), quien + ': ' + con);
      }
    }
    assert.equal(clasificarPunto({ texto: casos[0][0], quien: 'contratista' }).etiqueta, 'Control previo');
  });
});
