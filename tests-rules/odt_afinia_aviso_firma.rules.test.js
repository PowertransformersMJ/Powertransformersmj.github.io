// Reglas del aviso de FIRMA PENDIENTE (99 §278), en el emulador. Prefijo af_. Datos INVENTADOS.
import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection, query, limit, orderBy } from 'firebase/firestore';
let env;
const P = { af_admin: { rol: 'admin', nombre: 'Admin Aviso Prueba', activo: true }, af_tec: { rol: 'tecnico', nombre: 'Tecnico Aviso Prueba', activo: true } };
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-sgm-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (c) => {
    for (const [u, d] of Object.entries(P)) await setDoc(doc(c.firestore(), 'usuarios', u), { ...d, email: u + '@prueba.test' });
    await setDoc(doc(c.firestore(), 'odt_afinia_correos_firma/firma_recordatorio_20261222'), { estado: 'enviado', creadoEn: 1 });
  });
});
after(async () => { await env.cleanup(); });
const de = (u) => (u ? env.authenticatedContext(u) : env.unauthenticatedContext()).firestore();
const BIEN = { activo: true, recordatorio: true, correo: 'jefe@prueba.test', nombre: 'Ing. Prueba', uid: 'af_admin' };
const RUTA = 'odt_afinia_config/aviso_firma';
test('interruptor: el admin, solo con su uid y la forma exacta; nadie más lo lee ni lo escribe', async () => {
  await assertSucceeds(setDoc(doc(de('af_admin'), RUTA), BIEN));
  await assertSucceeds(setDoc(doc(de('af_admin'), RUTA), { ...BIEN, activo: false }));
  await assertSucceeds(getDoc(doc(de('af_admin'), RUTA)));
  for (const mal of [{ uid: 'af_tec' }, { correo: 'no-es-correo' }, { nombre: '' }, { activo: 'sí' }, { otra: 1 }]) await assertFails(setDoc(doc(de('af_admin'), RUTA), { ...BIEN, ...mal }));
  for (const u of ['af_tec', null]) { await assertFails(getDoc(doc(de(u), RUTA))); await assertFails(setDoc(doc(de(u), RUTA), { ...BIEN, uid: u || 'x' })); }
  await assertFails(deleteDoc(doc(de('af_admin'), RUTA)));
});
test('estado y cola: los escribe solo el servidor; los lee solo el admin (lista ≤ 20)', async () => {
  const cola = (u, n) => getDocs(query(collection(de(u), 'odt_afinia_correos_firma'), orderBy('creadoEn', 'desc'), limit(n)));
  await assertSucceeds(cola('af_admin', 10)); await assertFails(cola('af_admin', 21)); await assertFails(cola('af_tec', 10));
  await assertSucceeds(getDoc(doc(de('af_admin'), 'odt_afinia_config/aviso_firma_estado')));
  await assertFails(getDoc(doc(de('af_tec'), 'odt_afinia_config/aviso_firma_estado')));
  await assertFails(setDoc(doc(de('af_admin'), 'odt_afinia_config/aviso_firma_estado'), { avisadas: {} }));
  await assertFails(setDoc(doc(de('af_admin'), 'odt_afinia_correos_firma/firma_recordatorio_20261223'), { para: ['x@prueba.test'] }));
});
