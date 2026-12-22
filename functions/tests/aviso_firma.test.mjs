// Aviso de FIRMA PENDIENTE (99 §278) sobre la función del script, con dobles. Datos INVENTADOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../assets/js/domain/odt_afinia_cumplimiento_remitente.js';
import * as A from '../../assets/js/domain/odt_afinia_aviso_firma.js';
import { crearDepsRemitente } from '../cumplimiento_remitente.mjs';
import { crearAvisoFirma } from '../aviso_firma.mjs';
import { crearAdminFalso, FieldValue } from './firestore_admin_falso.mjs';

const AUD = '9000000001-ficticio0aprobado.apps.googleusercontent.com';
const CUMPL = { activo: false, remitente: 'remitente.sgm@prueba.test', responsable: 'RESPONSABLE FICTICIO DE AVISOS', audienciaScript: AUD, para: [{ correo: 'azt@prueba.test', nombre: 'Ing. Azt Corto' }], cc: [] };
const FIRMA = { activo: true, recordatorio: true, correo: 'jefe@prueba.test', nombre: 'Ing. Prueba', uid: 'uid-resp' };
function preparar({ firma = FIRMA, cumpl = CUMPL } = {}) {
  const f = crearAdminFalso();
  let ahora = Date.UTC(2026, 11, 22, 15, 0); let k = 0; const errores = [];
  f.store.set('odt_afinia_config/cumplimiento', cumpl);
  if (firma) f.store.set('odt_afinia_config/aviso_firma', firma);
  const odt = (id, nro, uid = 'uid-resp', estado = 'PENDIENTE_RESPONSABLE') => {
    f.store.set('odt_afinia/' + id, { nro, estado, subestacion: 'S/E', equipo: 'TR', fechaTrabajo: '14/11/2026', firmantes: { azt: { uid: 'a', nombre: 'Azt Nombre Largo', correo: 'AZT@prueba.test' }, responsable: { uid } } });
    f.store.set('odt_afinia/' + id + '/actos/azt', { en: { ms: ahora - 600000 } });
  };
  const deps = crearDepsRemitente({ db: f.db, FieldValue, logica: R, ahora: () => new Date(ahora), nuevoPrestamo: () => 'prestamo' + String(++k).padStart(16, '0'), log: (n, m, d) => { if (n === 'error') errores.push(m + JSON.stringify(d)); },
    verificarToken: async () => ({ iss: 'https://accounts.google.com', aud: AUD, email: CUMPL.remitente, email_verified: true, exp: ahora / 1000 + 3000 }) });
  deps.firma = crearAvisoFirma({ db: f.db, FieldValue, logica: A, remitente: R });
  const llamar = async (cuerpo) => (await R.atenderRemitente({ metodo: 'POST', tipo: 'application/json', autorizacion: 'Bearer ' + 'x'.repeat(40), cuerpo }, deps)).cuerpo;
  return { f, deps, odt, llamar, errores, avanzar: (ms) => { ahora += ms; }, cola: () => [...f.store.keys()].filter((x) => x.startsWith('odt_afinia_correos_firma/')) };
}
const ID1 = 'OdtPrueba00000000001'; const ID2 = 'OdtPrueba00000000002';

test('sale aunque los avisos de cumplimiento estén apagados; una sola vez; solo lo que le toca a él', async () => {
  const p = preparar(); p.odt(ID1, '90000001'); p.odt(ID2, '90000002', 'uid-otro'); p.odt('OdtPrueba00000000003', '90000003', 'uid-resp', 'LISTA');
  const r = await p.llamar({ accion: 'pendientes', cupo: 50 });
  assert.equal(r.activo, false); assert.equal(r.correos.length, 1);
  const c = r.correos[0];
  assert.deepEqual([c.para, c.asunto], [['jefe@prueba.test'], 'SGM · El Ing. Azt Corto firmó 1 ODT: falta su firma']);
  assert.ok(!c.html.includes('90000002') && !c.html.includes('90000003'));
  assert.equal((await p.llamar({ accion: 'pendientes' })).correos.length, 0, 'prestado');
  assert.equal((await p.llamar({ accion: 'resultado', id: c.id, prestamo: c.prestamo, ok: true })).estado, 'enviado');
  assert.equal((await p.llamar({ accion: 'resultado', id: c.id, prestamo: c.prestamo, ok: true })).estado, 'repetido');
  p.avanzar(3600000);
  assert.equal((await p.llamar({ accion: 'pendientes' })).correos.length, 0);
  assert.equal(p.f.store.has('odt_afinia_config/cumplimiento_resumen'), false, 'no suma en el resumen de notificaciones');
  p.avanzar(23 * 3600000);
  const m = await p.llamar({ accion: 'pendientes' });
  assert.deepEqual(m.correos.map((x) => x.asunto), ['SGM · Recordatorio: 1 ODT espera su firma']);
  p.f.store.set('odt_afinia/' + ID1, { ...p.f.leer('odt_afinia/' + ID1), estado: 'LISTA' });
  p.avanzar(24 * 3600000);
  assert.equal((await p.llamar({ accion: 'pendientes' })).correos.length, 0, 'firmada: ni recordatorio ni el viejo sin confirmar');
  assert.deepEqual(p.errores, []);
});
test('apagado o sin configurar no encola nada', async () => {
  for (const firma of [null, { ...FIRMA, activo: false }]) {
    const p = preparar({ firma }); p.odt(ID1, '90000001');
    assert.equal((await p.llamar({ accion: 'pendientes' })).correos.length, 0); assert.equal(p.cola().length, 0);
  }
});
test('si el script no confirma, lo vuelve a entregar; un resultado con otro préstamo no cambia nada', async () => {
  const p = preparar(); p.odt(ID1, '90000001');
  const a = (await p.llamar({ accion: 'pendientes' })).correos[0];
  p.avanzar(R.PRESTAMO_MS + 1);
  const b = (await p.llamar({ accion: 'pendientes' })).correos[0];
  assert.equal(b.id, a.id); assert.notEqual(b.prestamo, a.prestamo);
  assert.equal((await p.llamar({ accion: 'resultado', id: a.id, prestamo: a.prestamo, ok: true })).estado, 'prestamo_distinto');
  assert.equal((await p.llamar({ accion: 'resultado', id: b.id, prestamo: b.prestamo, ok: false, error: 'x' })).estado, 'error');
});
test('una falla del aviso de firma no detiene los avisos de cumplimiento', async () => {
  const p = preparar({ cumpl: { ...CUMPL, activo: true } });
  p.deps.firma.pendientes = async () => { throw new Error('falla inventada'); };
  p.f.store.set('odt_afinia_correos/Cumplim0000000000001_10', { umbral: 10, responsable: CUMPL.responsable, para: ['azt@prueba.test'], cc: [], asunto: 'a', texto: 't', html: 'h', nros: [], estado: 'pendiente', creadoEn: { ms: 1 }, intentos: 0 });
  const r = await p.llamar({ accion: 'pendientes' });
  assert.deepEqual([r.ok, r.correos.length, p.errores.length], [true, 1, 1]);
});
