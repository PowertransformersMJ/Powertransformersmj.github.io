// Aviso de FIRMA PENDIENTE por correo (99 §278): decisiones del turno, correo y pantalla. Datos INVENTADOS.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../assets/js/domain/odt_afinia_aviso_firma.js';
import { crearDomFalso, crearFirestoreFalso } from './odt_afinia_ui_dobles.js';
import { crearRepositorioAvisoFirma } from '../assets/js/data/odt_afinia_aviso_firma.js';
import { montarSeccionAvisoFirma } from '../assets/js/ui/odt-afinia/indicadores-aviso-firma.js';

const MIN = 60000;
const MARTES_10 = Date.UTC(2026, 11, 22, 15, 0);      // martes 22/12/2026 10:00 en Colombia
const o = (k, firmadaMs) => ({ id: ('Odt' + k).padEnd(20, '0'), nro: '9000000' + k, subestacion: 'S/E <Prueba>', equipo: 'TR', fechaTrabajo: '14/11/2026', azt: 'Ing. Persona Uno', firmadaMs });
const turno = (x) => A.decidirTurno({ pendientes: [], ahoraMs: MARTES_10, recordatorio: true, ...x });

describe('qué toca en cada turno', () => {
  test('una nueva se avisa una sola vez; la que ya se firmó sale de la lista', () => {
    const a = o(1, MARTES_10 - 10 * MIN);
    const d = turno({ pendientes: [a], avisadas: { otra: '2026-12-01' } });
    assert.deepEqual([d.nuevas.length, d.recordar.length, d.avisadas], [1, 0, { [a.id]: '2026-12-22' }]);
    assert.deepEqual(turno({ pendientes: [a], avisadas: d.avisadas }).nuevas, []);
  });
  test('espera mientras el AZT sigue firmando, pero no para siempre', () => {
    const recien = o(1, MARTES_10 - MIN);
    assert.equal(turno({ pendientes: [o(2, MARTES_10 - 5 * MIN), recien] }).nuevas.length, 0);
    assert.equal(turno({ pendientes: [o(2, MARTES_10 - 21 * MIN), recien] }).nuevas.length, 2);
  });
  test('recordatorio: lunes a viernes, de 7 a 12, uno al día, solo de lo avisado un día anterior', () => {
    const a = o(1, 0); const av = { [a.id]: '2026-12-21' };
    const con = (ahoraMs, x = {}) => turno({ pendientes: [a], avisadas: av, ahoraMs, ...x }).recordar.length;
    assert.equal(con(Date.UTC(2026, 11, 22, 11, 59)), 0, '6:59 a. m.');
    assert.equal(con(Date.UTC(2026, 11, 22, 12, 0)), 1, '7:00 a. m.');
    assert.equal(con(Date.UTC(2026, 11, 22, 17, 0)), 0, 'mediodía');
    assert.equal(con(Date.UTC(2026, 11, 26, 13, 0)), 0, 'sábado');
    assert.equal(con(Date.UTC(2026, 11, 27, 13, 0)), 0, 'domingo');
    assert.equal(con(MARTES_10, { ultimoRecordatorio: '2026-12-22' }), 0);
    assert.equal(con(MARTES_10, { recordatorio: false }), 0);
    assert.equal(con(MARTES_10, { avisadas: { [a.id]: '2026-12-22' } }), 0, 'avisada hoy');
    assert.equal(turno({}).recordar.length, 0);
  });
});
test('el correo: asunto, enlace, hora de Colombia, texto escapado y firma propia', () => {
  const c = A.armarCorreoFirma({ tipo: 'nuevas', odts: [o(2, MARTES_10), o(1, MARTES_10 - MIN)], nombre: 'Ing. Prueba' });
  assert.equal(c.asunto, 'SGM · El Ing. Persona Uno firmó 2 ODT: falta su firma');
  assert.ok(c.html.includes('#odt=' + o(1).id) && c.html.includes('S/E &lt;Prueba&gt;') && c.html.includes('22/12/2026 09:59'));
  assert.ok(c.html.indexOf('90000001') < c.html.indexOf('90000002') && !c.html.includes('informe de Afinia'));
  assert.ok(c.texto.includes('Buen día, Ing. Prueba:') && c.texto.includes(A.URL_ODT));
  assert.equal(A.armarCorreoFirma({ tipo: 'recordatorio', odts: [o(1, 0)], nombre: 'X' }).asunto, 'SGM · Recordatorio: 1 ODT espera su firma');
  assert.ok(A.esIdCorreoFirma(A.idCorreoFirma('nuevas', MARTES_10, [o(1)])) && A.esIdCorreoFirma(A.idCorreoFirma('recordatorio', MARTES_10, [o(1)])));
  assert.ok(!A.esIdCorreoFirma('Cumplim0000000000001_10'));
});
describe('pantalla', () => {
  let g; before(() => { g = globalThis.document; globalThis.document = crearDomFalso(); });
  after(() => { if (g === undefined) delete globalThis.document; else globalThis.document = g; });
  const ADMIN = { uid: 'uid-admin-prueba', nombre: 'Admin De Prueba', esAdmin: true, legacy: false };
  test('solo admin; guarda en dos pasos la forma exacta, con SU uid', async () => {
    const fs = crearFirestoreFalso(); const c = document.createElement('div');
    assert.equal(montarSeccionAvisoFirma(c, { sesion: { ...ADMIN, esAdmin: false } }), null);
    const repo = { ...crearRepositorioAvisoFirma({ sdk: fs.F, db: fs.db, sesion: () => ADMIN }), listarCorreos: async () => [] };
    const s = montarSeccionAvisoFirma(c, { sesion: ADMIN, repo });
    await s.cargar();
    assert.ok(c.textContent.includes('sin configurar') && c.textContent.includes('Todavía no se ha enviado ninguno.'));
    const id = (x) => c.todos().find((e) => e.id === x); const b = (t) => c.todos().find((e) => e.tagName === 'BUTTON' && e.textContent === t);
    await b('Guardar').disparar('click');
    assert.ok(c.textContent.includes('Escriba un correo válido'));
    id('odtAvfActivo').checked = true; id('odtAvfCorreo').value = 'Persona@prueba.test'; id('odtAvfNombre').value = 'Ing. Prueba';
    await b('Guardar').disparar('click');
    assert.equal(fs.store.has('odt_afinia_config/aviso_firma'), false, 'el primer paso no escribe');
    await b('Sí, guardar').disparar('click');
    assert.deepEqual({ ...fs.store.get('odt_afinia_config/aviso_firma') }, { activo: true, recordatorio: true, correo: 'persona@prueba.test', nombre: 'Ing. Prueba', uid: ADMIN.uid });
    assert.ok(c.textContent.includes('Hoy: ACTIVO, con recordatorio'));
  });
});
