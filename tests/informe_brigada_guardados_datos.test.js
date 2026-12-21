// Informe Brigada · ARCHIVOS GUARDADOS (99 §271) · repositorio LOCAL (en memoria) de punta a punta, en node:
// la batería común del contrato (tests/informe_brigada_guardados_contrato.js, la MISMA que corre contra el
// emulador), el lector de sesión de respaldo y `prepararArchivo` de los dos módulos. Cero red.
// Datos INVENTADOS (uid de prueba, matrícula de prueba).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crearRepositorio } from '../assets/js/data/informes_brigada_local.js';
import { crearRepositorioGuardadosLocal, prepararArchivo as prepararLocal } from '../assets/js/data/informes_brigada_guardados_local.js';
import { prepararArchivo as prepararNube, huellaDe } from '../assets/js/data/informes_brigada_guardados.js';
import { ACTIVIDAD_REFRIGERACION, ErrorIBR, nuevoIdArchivo } from '../assets/js/domain/informe_brigada_rutas.js';
import { nuevoIdGuardado, planSubido, hoyColombia } from '../assets/js/domain/informe_brigada_guardados.js';
import { huellaHex } from '../assets/js/domain/fichas_adjunto.js';
import { contratoRepoGuardados, H_VERSION, pdfDe } from './informe_brigada_guardados_contrato.js';

const SES = {
  editor: { uid: 'uid-editor-1', nombre: 'Editor Uno Ensayo', rol: 'tecnico', activo: true },
  editor2: { uid: 'uid-editor-2', nombre: 'Editor Dos Ensayo', rol: 'tecnico', activo: true },
  admin: { uid: 'uid-admin-1', nombre: 'Admin Ensayo', rol: 'admin', activo: true },
  adminFuera: { uid: 'uid-admin-fuera', nombre: 'Admin Fuera Ensayo', rol: 'admin', activo: true },
  adminInactivo: { uid: 'uid-admin-inactivo', nombre: 'Admin Inactivo Ensayo', rol: 'admin', activo: false },
  tecnico: { uid: 'uid-tecnico-1', nombre: 'Tecnico Ensayo', rol: 'tecnico', activo: true }
};
// El admin inactivo sigue en la lista de editores (como en el emulador): aun así no sube ni baja.
const CONFIG = { editores: ['uid-editor-1', 'uid-editor-2', 'uid-admin-1', 'uid-admin-inactivo'] };
const EQUIPO = { transformador_id: 'tx-ensayo-1', matricula: 'T9-Z/Z-PRU', subestacion: 'Ensayo Norte', serie: 'SERIE-ENSAYO-001' };
const contenido = () => ({ esquema: 'ibr@1', equipo: { matricula: EQUIPO.matricula }, odt: ['ODT-ENSAYO-1'], firmas: {} });
const esCodigo = (cod) => (e) => e instanceof ErrorIBR && e.codigo === cod;

/** El escenario local: UN repositorio de informes y UN repositorio de guardados; la sesión cambia por llamada. */
function escenarioLocal() {
  const sesInf = { actual: SES.editor };
  const repoInf = crearRepositorio({ sesion: () => sesInf.actual, almacenamiento: null });
  const sesG = { actual: null };
  const base = crearRepositorioGuardadosLocal({ repoInformes: repoInf, sesion: () => sesG.actual, config: () => CONFIG });
  const repo = (quien) => new Proxy(base, {
    get(t, k) {
      const v = t[k];
      return typeof v === 'function' ? (...a) => { sesG.actual = SES[quien]; return v.apply(t, a); } : v;
    }
  });
  return {
    base, repoInf,
    repo,
    informes: () => repoInf,
    equipo: EQUIPO,
    async emitido({ emisor = 'editor' } = {}) {
      sesInf.actual = SES[emisor];
      const inf = await repoInf.crear({ equipo_ref: EQUIPO, actividad: ACTIVIDAD_REFRIGERACION, modelo: 'F60-REFRIG@1', contenido: contenido() });
      await repoInf.emitir(inf.id, { contenido: contenido(), revEsperada: 1, huella: H_VERSION });
      return inf.id;
    },
    async anular(id) {
      sesInf.actual = SES.admin;
      const inf = await repoInf.obtener(id);
      await repoInf.anular(id, inf.rev, 'Anulado en la prueba de ensayo');
    }
  };
}

contratoRepoGuardados({ nombre: 'LOCAL (en memoria)', crear: async () => escenarioLocal() });

describe('repositorio local: lo propio del modo local', () => {
  test('no persiste, almacén «local», y los bytes perdidos se dicen claro', async () => {
    const h = escenarioLocal();
    const r = h.repo('editor');
    assert.equal(r.modo, 'local');
    assert.equal(r.persistente, false);
    const bytes = pdfDe('sin-bytes');
    const comun = { gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: EQUIPO, tipo: 'pdf', nombre: 'x.pdf', tamano: bytes.length,
      huella: await huellaHex(bytes), titulo: 'Sin bytes en memoria', fecha: hoyColombia() };
    const plan = planSubido({ ...comun, almacen: 'local' });
    // Un plan para la nube no entra al local: el almacén va en la meta.
    await assert.rejects(r.crearSubido(planSubido({ ...comun, almacen: 'storage' })), esCodigo('validacion'));
    const { meta } = await r.crearSubido(plan);
    assert.equal(meta.almacen, 'local');
    await assert.rejects(r.descargar(meta), (e) => esCodigo('no_existe')(e) && /se pierden al recargar/.test(e.message));
  });

  test('huella alterada: los bytes no son los que dice la meta → no se entregan', async () => {
    const h = escenarioLocal();
    const r = h.repo('editor');
    const bytes = pdfDe('alterado');
    const otra = 'cd'.repeat(32);
    const plan = planSubido({ gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: EQUIPO, tipo: 'pdf', nombre: 'alterado.pdf', tamano: bytes.length,
      huella: otra, titulo: 'Huella que no corresponde', fecha: hoyColombia(), almacen: 'local' });
    await r.subirBytes({ ruta: plan.ruta, bytes, huella: otra });
    const { meta } = await r.crearSubido(plan);
    await assert.rejects(r.descargar(meta), (e) => esCodigo('validacion')(e) && /huella/.test(e.message));
    await assert.rejects(r.descargar({ ...meta, tamano: meta.tamano + 1 }), (e) => esCodigo('validacion')(e) && /tamaño/.test(e.message));
    await assert.rejects(r.descargar({ ...meta, ruta: 'informes_brigada_guardados/' + nuevoIdGuardado() + '/' + nuevoIdArchivo() }), esCodigo('validacion'));
  });

  test('paginaInformes: de a N con cursor numérico, sin repetir', async () => {
    const h = escenarioLocal();
    const ids = [await h.emitido(), await h.emitido(), await h.emitido()];
    const r = h.repo('editor');
    const p1 = await r.paginaInformes({ limite: 2 });
    assert.equal(p1.filas.length, 2);
    assert.equal(p1.hayMas, true);
    assert.equal(p1.cursor, 2);
    const p2 = await r.paginaInformes({ limite: 2, cursor: p1.cursor });
    assert.equal(p2.filas.length, 1);
    assert.equal(p2.hayMas, false);
    assert.equal(p2.cursor, null);
    assert.deepEqual([...p1.filas, ...p2.filas].map((x) => x.id).sort(), ids.sort());
  });

  test('sin `sesion`: el repositorio lee la sesión publicada por el guard (lector de respaldo)', async () => {
    const antes = globalThis.__sgmSession;
    try {
      const repoInf = crearRepositorio({ sesion: () => SES.editor, almacenamiento: null });
      const r = crearRepositorioGuardadosLocal({ repoInformes: repoInf, config: () => CONFIG });
      const bytes = pdfDe('respaldo');
      const huella = await huellaHex(bytes);
      const ruta = 'informes_brigada_guardados/' + nuevoIdGuardado() + '/' + nuevoIdArchivo();
      globalThis.__sgmSession = { user: { uid: 'uid-editor-1' }, role: 'tecnico', profile: { nombre: 'Editor Uno Ensayo', rol: 'tecnico', activo: true } };
      assert.deepEqual(await r.subirBytes({ ruta, bytes, huella }), { ruta, yaEstaba: false });
      globalThis.__sgmSession = { user: { uid: 'uid-tecnico-1' }, role: 'tecnico', profile: { nombre: 'Tecnico Ensayo', rol: 'tecnico', activo: true } };
      await assert.rejects(r.subirBytes({ ruta, bytes, huella }), esCodigo('sin_permiso'), 'el técnico no es editor');
      globalThis.__sgmSession = { user: { uid: 'uid-editor-1' }, profile: { nombre: 'Editor Uno Ensayo', rol: 'tecnico', activo: false } };
      await assert.rejects(r.subirBytes({ ruta, bytes, huella }), esCodigo('sin_permiso'), 'perfil inactivo');
      globalThis.__sgmSession = undefined;
      await assert.rejects(r.subirBytes({ ruta, bytes, huella }), esCodigo('sin_permiso'), 'sin sesión');
    } finally {
      globalThis.__sgmSession = antes;
    }
  });
});

describe('prepararArchivo (nube y local): tamaño sin leer → bytes → tipo por los bytes → huella → nombre', () => {
  const PREPARAR = [['nube', prepararNube], ['local', prepararLocal]];
  for (const [nombre, preparar] of PREPARAR) {
    test(`${nombre}: con Blob, con Uint8Array y con File dan lo mismo`, async () => {
      const bytes = pdfDe('preparar');
      const h = await huellaHex(bytes);
      const deU8 = await preparar(bytes, { nombre: 'C:\\fakepath\\Informe final.pdf' });
      assert.deepEqual({ ...deU8, bytes: [...deU8.bytes] }, { bytes: [...bytes], tamano: bytes.length, tipo: 'pdf', huella: h, nombre: 'Informe final.pdf' });
      const deBlob = await preparar(new Blob([bytes]), { nombre: 'acta.docx' });
      assert.equal(deBlob.nombre, 'acta.docx.pdf', 'la extensión sale del tipo REAL');
      assert.equal(deBlob.huella, h);
      const deFile = await preparar(new File([bytes], 'Informe\u202Efdp.apk'));
      assert.equal(deFile.nombre, 'Informefdp.apk.pdf', 'sin la marca que invierte el texto');
      assert.equal(await huellaDe(bytes), h);
    });

    test(`${nombre}: más de 50 MB se rechaza SIN leer el archivo; vacío y tipos que no son PDF ni Word, con su motivo`, async () => {
      let leido = false;
      const grande = { size: 50 * 1024 * 1024 + 1, name: 'grande.pdf', arrayBuffer: async () => { leido = true; return new ArrayBuffer(8); } };
      await assert.rejects(preparar(grande), (e) => esCodigo('validacion')(e) && /el máximo es 50 MB/.test(e.message));
      assert.equal(leido, false, 'no se llamó a arrayBuffer');
      await assert.rejects(preparar(new Uint8Array(0)), (e) => esCodigo('validacion')(e) && /vacío/.test(e.message));
      const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]);
      await assert.rejects(preparar(png), (e) => esCodigo('validacion')(e) && /imagen/.test(e.message));
      const zip = new Uint8Array([0x50, 0x4B, 0x03, 0x04, ...new TextEncoder().encode('xl/workbook.xml')]);
      await assert.rejects(preparar(zip), (e) => esCodigo('validacion')(e) && /comprimido/.test(e.message));
      await assert.rejects(preparar(null), esCodigo('validacion'));
      const roto = { size: 10, arrayBuffer: async () => { throw new Error('no se pudo leer'); } };
      await assert.rejects(preparar(roto), (e) => esCodigo('validacion')(e) && /No se pudo leer/.test(e.message));
    });
  }
});
