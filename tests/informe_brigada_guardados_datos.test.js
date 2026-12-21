// Informe Brigada · ARCHIVOS GUARDADOS (99 §272) · repositorio LOCAL (en memoria) de punta a punta, en node:
// la batería común del contrato (tests/informe_brigada_guardados_contrato.js, la MISMA que corre contra el
// emulador), el lector de sesión de respaldo y `prepararArchivo` de los dos módulos. Cero red.
// Datos INVENTADOS (uid de prueba, matrícula de prueba).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crearRepositorio } from '../assets/js/data/informes_brigada_local.js';
import { crearRepositorioGuardadosLocal, prepararArchivo as prepararLocal } from '../assets/js/data/informes_brigada_guardados_local.js';
import { prepararArchivo as prepararNube, huellaDe, crearRepositorioGuardados } from '../assets/js/data/informes_brigada_guardados.js';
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

/* ── La NUBE con un doble del SDK de Firestore que ordena como Firestore ─────────────────────────────────────────
   Sin orderBy (solo igualdad), Firestore entrega por ID de documento; con orderBy + startAfter(snapshot), el cursor
   usa los valores que tenía el documento CUANDO se leyó. Datos inventados. */
function dobleFirestore() {
  const docs = new Map();
  const consultas = [];
  const leer = (o, ruta) => ruta.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
  const F = {
    doc: (_d, col, id) => ({ col, id }),
    collection: (_d, col) => ({ col }),
    where: (campo, op, valor) => ({ t: 'where', campo, op, valor }),
    limit: (n) => ({ t: 'limit', n }),
    orderBy: (campo, dir) => ({ t: 'orderBy', campo, dir }),
    startAfter: (snap) => ({ t: 'startAfter', snap }),
    query: (c, ...r) => ({ col: c.col, r }),
    serverTimestamp: () => ({ __ts: true }),
    async getDoc(ref) { const x = docs.get(ref.col + '/' + ref.id); return { id: ref.id, exists: () => !!x, data: () => x }; },
    async getDocs(q) {
      consultas.push(q);
      let lista = [...docs.entries()].filter(([k]) => k.startsWith(q.col + '/')).map(([k, d]) => ({ id: k.slice(q.col.length + 1), d: { ...d } }));
      for (const c of q.r) if (c.t === 'where') lista = lista.filter((x) => leer(x.d, c.campo) === c.valor);
      const ob = q.r.find((c) => c.t === 'orderBy');
      const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      if (ob) {
        const clave = (x) => String(leer(x.d, ob.campo) ?? '');
        const cmp = (a, b) => (clave(a) < clave(b) ? 1 : clave(a) > clave(b) ? -1 : -porId(a, b));   // desc
        lista.sort(cmp);
        const sa = q.r.find((c) => c.t === 'startAfter');
        if (sa) lista = lista.filter((x) => cmp(x, { id: sa.snap.id, d: sa.snap._d }) > 0);
      } else {
        lista.sort(porId);
      }
      const lim = q.r.find((c) => c.t === 'limit');
      return { docs: lista.slice(0, lim ? lim.n : lista.length).map((x) => ({ id: x.id, _d: x.d, data: () => x.d })) };
    },
    async runTransaction(_d, fn) {
      return fn({
        get: (ref) => F.getDoc(ref),
        set: (ref, data) => { docs.set(ref.col + '/' + ref.id, { ...data, en: reloj() }); },
        update: (ref, data) => Object.assign(docs.get(ref.col + '/' + ref.id), data)
      });
    }
  };
  let t = Date.parse('2026-12-01T12:00:00Z');
  const reloj = () => new Date((t += 60000)).toISOString();
  return { F, docs, consultas };
}

describe('NUBE (doble del SDK): las consultas devuelven lo que promete el contrato', () => {
  const repoNube = (F) => crearRepositorioGuardados({ sdk: F, db: {}, storage: {}, sdkStorage: {}, sesion: () => SES.editor, config: () => CONFIG });

  test('DAT-3: listarDeEquipo con más de 50 archivos trae los 50 MÁS NUEVOS (Firestore sin orderBy entrega por ID)', async () => {
    const { F, consultas } = dobleFirestore();
    const nube = repoNube(F);
    const gids = [];
    for (let i = 0; i < 55; i++) {
      const bytes = pdfDe('equipo-' + i);
      const plan = planSubido({ gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: EQUIPO, tipo: 'pdf', nombre: 'I' + i + '.pdf',
        tamano: bytes.length, huella: await huellaHex(bytes), titulo: 'Informe de ensayo ' + i, fecha: hoyColombia() });
      await nube.crearSubido(plan);
      gids.push(plan.gid);
    }
    const lista = await nube.listarDeEquipo(EQUIPO.matricula);
    assert.equal(lista.length, 50);
    assert.deepEqual(lista.map((g) => g.id), gids.slice(5).reverse(), 'los 50 más nuevos, el más nuevo primero');
    assert.ok(lista.some((g) => g.id === gids[54]), 'el recién subido está');
    const q = consultas[consultas.length - 1];
    assert.deepEqual(q.r.filter((c) => c.t === 'limit').map((c) => c.n), [200], 'pide lo que deja la regla y recorta aquí');
    assert.equal((await nube.listarDeEquipo(EQUIPO.matricula, { limite: 51 })).length, 51);
  });

  test('DAT-4: «Cargar más» de informes: uno de la página 2 que se guarda entre páginas no desaparece (se pagina por creadoEn)', async () => {
    const { F, docs, consultas } = dobleFirestore();
    const base = Date.parse('2026-11-01T12:00:00Z');
    for (let i = 0; i < 60; i++) {
      const cuando = new Date(base + i * 60000).toISOString();
      docs.set('informes_brigada/ib_inf' + String(i).padStart(2, '0'), {
        esquema: 'ibr@1', modelo: 'F60-REFRIG@1', actividad: 'Informe de ensayo ' + i, equipo_ref: EQUIPO, estado: 'borrador', version: 0, rev: 1,
        contenido: contenido(), anulacion: null, creadoPor: { uid: 'uid-editor-1', nombre: 'Editor Uno Ensayo' }, creadoEn: cuando,
        actualizadoPor: { uid: 'uid-editor-1', nombre: 'Editor Uno Ensayo' }, actualizadoEn: cuando
      });
    }
    const nube = repoNube(F);
    const p1 = await nube.paginaInformes({});
    assert.equal(p1.filas.length, 50);
    assert.equal(p1.hayMas, true);
    // Mientras tanto otra persona guarda el informe 3 (de la página 2: de los más viejos).
    docs.get('informes_brigada/ib_inf03').actualizadoEn = new Date(base + 999 * 60000).toISOString();
    const p2 = await nube.paginaInformes({ cursor: p1.cursor });
    const vistos = new Set([...p1.filas, ...p2.filas].map((x) => x.id));
    assert.equal(vistos.size, 60, 'ninguno se pierde ni se repite');
    assert.ok(vistos.has('ib_inf03'));
    assert.equal(p2.hayMas, false);
    const ob = consultas[consultas.length - 1].r.find((c) => c.t === 'orderBy');
    assert.deepEqual([ob.campo, ob.dir], ['creadoEn', 'desc'], 'un campo que no cambia al guardar');
  });
});

describe('PAN-7: sin Object.hasOwn (Safari anterior a 15.4) se sube y se baja igual', () => {
  test('local: subir, registrar y descargar', async () => {
    const original = Object.hasOwn;
    delete Object.hasOwn;
    try {
      assert.equal(typeof Object.hasOwn, 'undefined');
      const h = escenarioLocal();
      const r = h.repo('editor');
      const bytes = pdfDe('safari-viejo');
      const plan = planSubido({ gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: EQUIPO, tipo: 'pdf', nombre: 'Viejo.pdf', tamano: bytes.length,
        huella: await huellaHex(bytes), titulo: 'Desde un iPad sin actualizar', fecha: hoyColombia(), almacen: 'local' });
      await r.subirBytes({ ruta: plan.ruta, bytes, huella: plan.datos.huella });
      const { meta } = await r.crearSubido(plan);
      const d = await r.descargar(meta);
      assert.equal(d.mime, 'application/pdf');
      assert.deepEqual([...d.bytes], [...bytes]);
    } finally {
      Object.hasOwn = original;
    }
  });
});
