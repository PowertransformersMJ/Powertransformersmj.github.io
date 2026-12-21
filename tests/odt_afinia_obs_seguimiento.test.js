// Firma de ODT Afinia · «POR SUBSANAR» · SEGUIMIENTO (pedido del 2026-12-21): cada ODT cuenta una vez y los puntos
// aparte; días en la lista; trazabilidad de las resueltas; línea de tiempo de un punto; y la pantalla (indicadores
// arriba, tarjetas solo de las abiertas, tabla de resueltas con el N.º que abre la ODT, contratista del último corte).
// Datos INVENTADOS (repo público).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIA_MS, SIN_CONTRATISTA, diasEntre, mediana, indicadoresObs, porContratista, textoSeguimiento, comoSeResolvio,
  resueltasOrdenadas, lineaDeTiempo, textoPasoResuelta
} from '../assets/js/domain/odt_afinia_obs_seguimiento.js';
import { crearDomFalso, crearFirestoreFalso, TS } from './odt_afinia_ui_dobles.js';
import { crearRepositorioObs } from '../assets/js/data/odt_afinia_obs.js';

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const dia = (n) => T0 + n * DIA_MS;
const obs = (o) => ({ id: 'id' + o.nro, subestacion: 'S/E Prueba', ...o });
const ABIERTA_A = obs({ nro: '90000001', estado: 'ABIERTA', creadoEnMs: dia(0), resumen: { 0: 'PENDIENTE', 1: 'PENDIENTE', 2: 'SUBSANADO' } });
const ABIERTA_B = obs({ nro: '90000002', estado: 'ABIERTA', creadoEnMs: dia(5), resumen: { 0: 'PENDIENTE', 1: 'VERIFICADO' } });
const RES_1 = obs({ nro: '90000003', estado: 'RESUELTA', creadoEnMs: dia(1), resumen: { 0: 'PENDIENTE', 1: 'PENDIENTE' },
  resolucion: { enMs: dia(11), por: { nombre: 'Admin De Prueba' }, nota: 'La cerró en Afinia el Responsable.' } });
const RES_2 = obs({ nro: '90000004', estado: 'RESUELTA', creadoEnMs: dia(2), resumen: { 0: 'VERIFICADO' },
  resolucion: { enMs: dia(6), por: { nombre: 'Admin De Prueba' }, nota: 'Todo verificado' } });
const RES_3 = obs({ nro: '90000005', estado: 'RESUELTA', creadoEnMs: dia(3), resumen: { 0: 'PENDIENTE' },
  resolucion: { enMs: dia(23), por: { nombre: 'Admin De Prueba' }, nota: 'Ya no va' } });
const LISTA = [ABIERTA_A, ABIERTA_B, RES_1, RES_2, RES_3];

describe('seguimiento · dominio', () => {
  test('diasEntre y mediana', () => {
    assert.equal(diasEntre(dia(0), dia(3) + 1000), 3);
    assert.equal(diasEntre(dia(3), dia(0)), null);
    assert.equal(diasEntre(null, dia(1)), null);
    assert.equal(mediana([5, 1, 3]), 3);
    assert.equal(mediana([4, 1, 3, 10]), 3.5);
    assert.equal(mediana([]), null);
  });
  test('cada ODT cuenta UNA vez; los puntos van aparte', () => {
    const k = indicadoresObs(LISTA);
    assert.equal(k.odtsAbiertas, 2, 'dos ODT abiertas, aunque tengan 5 puntos');
    assert.equal(k.puntosPendientes, 3);
    assert.equal(k.puntosPorVerificar, 1);
    assert.equal(k.puntosVerificados, 1);
    assert.equal(k.odtsResueltas, 3);
    assert.equal(k.odtsRegistradas, 5);
    assert.equal(k.puntosRegistrados, 9);
    assert.equal(k.puntosResueltosSinVerificar, 3);
    assert.equal(k.medianaDiasResolucion, 10, 'resueltas en 10, 4 y 20 días');
    assert.equal(indicadoresObs([]).medianaDiasResolucion, null);
  });
  test('por contratista, con el que falta al final', () => {
    const emp = new Map([['90000001', 'Contratista Beta'], ['90000003', 'Contratista Alfa'], ['90000004', 'Contratista Beta']]);
    const f = porContratista(LISTA, (n) => emp.get(n));
    assert.deepEqual(f.map((x) => [x.contratista, x.odtsAbiertas, x.puntosPendientes, x.odtsResueltas, x.puntosResueltas]), [
      ['Contratista Alfa', 0, 0, 1, 2], ['Contratista Beta', 1, 2, 1, 1], [SIN_CONTRATISTA, 1, 1, 1, 1]]);
  });
  test('la línea de la tarjeta: abierta con días; resuelta sin «Pendientes»', () => {
    const f = (ms) => 'F' + (ms - T0) / DIA_MS;
    assert.equal(textoSeguimiento(ABIERTA_A, dia(6) + 60000, f),
      'Pendientes 2 · Subsanados por verificar 1 · Verificados 0 · registrada el F0 · lleva 6 días en la lista');
    assert.equal(textoSeguimiento({ ...ABIERTA_B }, dia(6), f).endsWith('lleva 1 día en la lista'), true);
    assert.equal(textoSeguimiento(RES_1, dia(30), f), 'Resuelta el F11, 10 días después de registrada · 2 puntos: ninguno verificado');
    assert.equal(textoSeguimiento(RES_2, dia(30), f), 'Resuelta el F6, 4 días después de registrada · 1 punto: 1 verificado');
    assert.equal(textoSeguimiento({ estado: 'ABIERTA', resumen: { 0: 'PENDIENTE' } }, dia(1), f), 'Pendientes 1 · Subsanados por verificar 0 · Verificados 0');
  });
  test('cómo se resolvió y la trazabilidad, la más reciente primero', () => {
    assert.equal(comoSeResolvio(RES_1), 'Cerrada en Afinia');
    assert.equal(comoSeResolvio(RES_2), 'Puntos verificados');
    assert.equal(comoSeResolvio(RES_3), 'Dada por resuelta');
    const r = resueltasOrdenadas(LISTA);
    assert.deepEqual(r.map((x) => [x.nro, x.dias, x.puntos, x.como, x.por]), [
      ['90000005', 20, 1, 'Dada por resuelta', 'Admin De Prueba'], ['90000003', 10, 2, 'Cerrada en Afinia', 'Admin De Prueba'],
      ['90000004', 4, 1, 'Puntos verificados', 'Admin De Prueba']]);
  });
  test('línea de tiempo de un punto: registro, cambios, cierre con la ODT y días pendiente', () => {
    const pt = { estado: 'PENDIENTE', rev: 2, creadoEnMs: dia(0), creadoPor: { nombre: 'Admin De Prueba' }, rastro: {
      1: { de: 'PENDIENTE', a: 'SUBSANADO', enMs: dia(2), por: { nombre: 'Azt De Prueba' }, nota: 'cargado' },
      2: { de: 'SUBSANADO', a: 'PENDIENTE', enMs: dia(4), por: { nombre: 'Admin De Prueba' }, nota: 'falta la placa' } } };
    const a = lineaDeTiempo(pt, ABIERTA_A, dia(9));
    assert.deepEqual(a.pasos.map((p) => [p.tipo, (p.enMs - T0) / DIA_MS, p.por]), [['registro', 0, 'Admin De Prueba'], ['cambio', 2, 'Azt De Prueba'], ['cambio', 4, 'Admin De Prueba']]);
    assert.equal(a.diasPendiente, 5, 'cuenta desde que se devolvió');
    const r = lineaDeTiempo({ ...pt, rev: 0, rastro: {} }, RES_1, dia(30));
    assert.deepEqual(r.pasos.map((p) => p.tipo), ['registro', 'resuelta']);
    assert.equal(r.diasPendiente, null);
    assert.equal(textoPasoResuelta(r.pasos[1]), 'La ODT se dio por resuelta con este punto sin subsanar');
    assert.equal(textoPasoResuelta({ estado: 'SUBSANADO' }), 'La ODT se dio por resuelta con este punto subsanado y sin verificar');
    assert.deepEqual(lineaDeTiempo({ estado: 'VERIFICADO', rev: 0, rastro: {} }, RES_2, dia(30)).pasos.map((p) => p.tipo), ['registro'], 'verificado: no hay cierre extra');
  });
});

// ── Pantalla ─────────────────────────────────────────────────────────────────────────────────────────────────────
// El doble de DOM se pone DENTRO de la suite de pantalla: en Node 20 (el de la CI) un before() de raíz registrado
// después de la primera suite no corre antes de esta (en Node 24 sí); así lo vio la CI del merge 44be706.
let guardado;

const ADMIN = { uid: 'uid-admin-prueba', nombre: 'Admin De Prueba', correoPerfil: 'admin@prueba.test', rol: 'admin', esAdmin: true, legacy: false };
const AZT = { uid: 'uid-azt-prueba', nombre: 'Azt De Prueba', correoPerfil: 'azt@prueba.test', rol: 'tecnico', esAdmin: false, legacy: false };

async function base() {
  const fs = crearFirestoreFalso();
  fs.poner('odt_afinia_firmantes/' + AZT.uid, { uid: AZT.uid, nombre: AZT.nombre, correo: AZT.correoPerfil, en: TS });
  fs.poner('odt_afinia_config/firmantes', { azt: [AZT.uid], responsable: [] });
  for (const s of [ADMIN, AZT]) fs.poner('usuarios/' + s.uid, { nombre: s.nombre, rol: s.rol, activo: true });
  const repo = (s) => crearRepositorioObs({ sdk: fs.F, db: fs.db, sesion: () => s, tiempoLoteMs: 30 });
  const hab = { uid: AZT.uid, nombre: AZT.nombre, correo: AZT.correoPerfil };
  const reg = (nro, puntos) => repo(ADMIN).registrar({ form: { nro, subestacion: 'S/E Prueba ' + nro.slice(-1), equipo: 'TR-Prueba', fechaPrevista: '15/11/2026' }, azt: hab, puntos });
  const a = await reg('90000011', [{ texto: 'Falta el registro fotográfico', quien: 'contratista' }, { texto: 'Falta la placa', quien: 'contratista' }]);
  const b = await reg('90000012', [{ texto: 'Firmar la ODT', quien: 'contratista' }]);
  await repo(ADMIN).resolver(b.id, 'La cerró en Afinia el Responsable');
  return { fs, repo, abierta: a.id, resuelta: b.id };
}

const { montarPorSubsanar } = await import('../assets/js/ui/odt-afinia/por-subsanar.js');
const espera = async (cond) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 5)); };

describe('seguimiento · pantalla', () => {
  before(() => { guardado = globalThis.document; globalThis.document = crearDomFalso(); });
  after(() => { if (guardado === undefined) delete globalThis.document; else globalThis.document = guardado; });
  test('indicadores arriba, tarjeta solo de la abierta, resuelta en la tabla y contratista del corte', async () => {
    const { repo, resuelta } = await base();
    const c = document.createElement('div');
    const idas = [];
    await montarPorSubsanar(c, { vista: 'lista', repoObs: repo(ADMIN), sesion: ADMIN, alIr: (a) => idas.push(a),
      cargarEmpresas: async () => new Map([['90000011', 'Contratista Beta']]) });
    await espera(() => c.textContent.includes('Por contratista'));
    const t = c.textContent;
    assert.ok(t.includes('Indicadores de «Por subsanar»'));
    assert.ok(t.includes('1ODT por subsanar (abierta)'), 'una ODT abierta, con dos puntos');
    assert.ok(t.includes('2Puntos pendientes en esas ODT'));
    assert.ok(t.includes('1ODT resueltas (de 2 registradas)'));
    assert.equal(c.querySelectorAll('.odt-fila').length, 1, 'solo la abierta va en tarjeta');
    assert.ok(t.includes('Trazabilidad: ODT resueltas (1)'));
    assert.ok(t.includes('Cerrada en Afinia') && t.includes('La cerró en Afinia el Responsable'));
    assert.ok(t.includes('Contratista Beta') && t.includes('Sin dato en el corte'));
    const abrir = c.todos().find((x) => x.tagName === 'BUTTON' && x.textContent === '90000012');
    await abrir.disparar('click');
    assert.deepEqual(idas, ['subsanar=' + resuelta]);
  });
  test('sin el corte de Indicadores, lo dice; la lista sigue', async () => {
    const { repo } = await base();
    const c = document.createElement('div');
    await montarPorSubsanar(c, { vista: 'lista', repoObs: repo(AZT), sesion: AZT, alIr: () => {}, cargarEmpresas: async () => null });
    await espera(() => c.textContent.includes('No se pudo repartir'));
    assert.ok(c.textContent.includes('hace falta leer el último corte'));
    assert.equal(c.querySelectorAll('.odt-fila').length, 1);
  });
  test('el detalle muestra la línea de tiempo de cada punto, a la vista', async () => {
    const { repo, abierta, resuelta } = await base();
    const c = document.createElement('div');
    await montarPorSubsanar(c, { vista: 'detalle', obsId: abierta, repoObs: repo(ADMIN), sesion: ADMIN, alIr: () => {} });
    assert.equal(c.querySelectorAll('.odt-obs-tiempo').length, 2);
    assert.ok(c.textContent.includes('Sin cambios todavía.'));
    assert.ok(c.textContent.includes('Registrado'));
    const r = document.createElement('div');
    await montarPorSubsanar(r, { vista: 'detalle', obsId: resuelta, repoObs: repo(ADMIN), sesion: ADMIN, alIr: () => {} });
    assert.ok(r.textContent.includes('La ODT se dio por resuelta con este punto sin subsanar'));
  });
});
