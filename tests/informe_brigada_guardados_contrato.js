// Informe Brigada · ARCHIVOS GUARDADOS (99 §271) · batería COMÚN del contrato del repositorio (§2.1).
// Ayudante (no es `.test.js`): la registran
//   · tests/informe_brigada_guardados_datos.test.js           → contra el repositorio LOCAL (en memoria);
//   · tests-rules/informes_brigada_guardados.rules.test.js     → contra la NUBE (emulador, reglas reales).
// Así el modo local se comporta como producción: mismos permisos, mismos «ya estaba», mismos errores.
// Datos INVENTADOS (matrícula de prueba, uid de prueba).
//
// `crear()` devuelve el escenario:
//   repo(quien)                → RepoGuardados con la sesión de 'editor' | 'editor2' | 'admin' | 'adminFuera' |
//                                'adminInactivo' | 'tecnico' (admin = administrador que además es editor)
//   informes(quien)            → { obtener(id), obtenerVersion(id, n) } (para armar los planes del PDF)
//   emitido({ emisor })        → Promise<informeId>: un informe NUEVO emitido v1 por `emisor` (huella H_VERSION)
//   anular(id)                 → Promise<void>: lo anula (como lo haría el administrador)
//   equipo                     → { transformador_id, matricula, subestacion, serie } del escenario
//   limites?()                 → los F.limit pedidos (solo la nube, que espía el SDK)
import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorIBR, nuevoIdArchivo } from '../assets/js/domain/informe_brigada_rutas.js';
import {
  nuevoIdGuardado, planSubido, planGenerado, siguienteReemplazo, hoyColombia, TOPES_GUARDADOS
} from '../assets/js/domain/informe_brigada_guardados.js';
import { huellaHex } from '../assets/js/domain/fichas_adjunto.js';

export const H_VERSION = 'ab'.repeat(32);
const H_OTRA = 'cd'.repeat(32);

const esCodigo = (cod) => (e) => {
  assert.ok(e instanceof ErrorIBR, 'debe ser ErrorIBR: ' + (e && e.message));
  assert.equal(e.codigo, cod, e.message);
  return true;
};

/** Un PDF mínimo distinto por `marca` (la página tipa por los bytes: empieza por %PDF-). */
export const pdfDe = (marca) => new TextEncoder().encode('%PDF-1.7\n% ensayo ' + marca + '\n%%EOF\n');

export function contratoRepoGuardados({ nombre, crear }) {
  describe('contrato del repositorio de archivos guardados · ' + nombre, () => {
    let h;
    const almacenDe = (r) => (r.modo === 'local' ? 'local' : 'storage');

    /** Sube y registra un informe hecho por fuera (como lo hace la pantalla). */
    async function subido(quien, marca, extra = {}) {
      const r = h.repo(quien);
      const bytes = pdfDe(marca);
      const plan = planSubido({
        gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: h.equipo, tipo: 'pdf', nombre: 'Informe ensayo ' + marca + '.pdf',
        tamano: bytes.length, huella: await huellaHex(bytes), titulo: 'Mantenimiento de ensayo ' + marca, fecha: hoyColombia(),
        almacen: almacenDe(r), ...extra
      });
      const s = await r.subirBytes({ ruta: plan.ruta, bytes, huella: plan.datos.huella });
      assert.deepEqual(s, { ruta: plan.ruta, yaEstaba: false });
      const c = await r.crearSubido(plan);
      return { plan, bytes, meta: c.meta, c };
    }

    /** Plan del PDF de la versión `n` del informe `id` (leído como `quien`). */
    async function planPdf(quien, id, { n = 1, reemplazo = 0, marca = 'pdf', versionDoc = null } = {}) {
      const inf = await h.informes(quien).obtener(id);
      const v = versionDoc || await h.informes(quien).obtenerVersion(id, n);
      const bytes = pdfDe(marca + '-' + id + '-' + reemplazo);
      const huella = await huellaHex(bytes);
      return { plan: planGenerado({ informe: inf, versionDoc: v, aid: nuevoIdArchivo(), huella, tamano: bytes.length, reemplazo, almacen: almacenDe(h.repo(quien)) }), bytes, huella };
    }
    async function guardarPdf(quien, p) {
      const r = h.repo(quien);
      await r.subirBytes({ ruta: p.plan.ruta, bytes: p.bytes, huella: p.huella });
      return r.crearGenerado(p.plan);
    }

    before(async () => { h = await crear(); });

    test('forma: modo, persistente y los métodos del contrato', () => {
      const r = h.repo('editor');
      assert.ok(r.modo === 'nube' || r.modo === 'local');
      assert.equal(r.persistente, r.modo === 'nube');
      for (const m of ['obtener', 'listarDeEquipo', 'listarDeInforme', 'buscarPorHuella', 'paginaGuardados', 'paginaInformes',
        'subirBytes', 'crearSubido', 'crearGenerado', 'retirar', 'descargar']) assert.equal(typeof r[m], 'function', m);
    });

    test('subido: subir + crear → obtener, listarDeEquipo, buscarPorHuella, paginaGuardados (de a 2) y descargar', async () => {
      const r = h.repo('editor');
      const vacio = (await r.paginaGuardados({ limite: 1 })).filas.length === 0;
      const a = await subido('editor', 'uno');
      const b = await subido('editor', 'dos');
      const c = await subido('editor', 'tres');
      assert.equal(c.c.yaEstaba, false);
      assert.equal(c.meta.origen, 'subido');
      assert.equal(c.meta.estado, 'vigente');
      assert.deepEqual(Object.keys(c.meta.subidoPor), ['uid', 'nombre']);
      assert.equal(typeof c.meta.en, 'string');

      const leido = await r.obtener(a.plan.gid);
      assert.equal(leido.id, a.plan.gid);
      assert.equal(leido.huella, a.plan.datos.huella);
      assert.equal(leido.almacen, almacenDe(r));
      assert.equal(await r.obtener('no-es-un-gid'), null);
      assert.equal(await r.obtener(nuevoIdGuardado()), null);

      const delEquipo = await r.listarDeEquipo(h.equipo.matricula);
      for (const x of [a, b, c]) assert.ok(delEquipo.some((g) => g.id === x.plan.gid), 'en la lista del equipo');
      assert.ok(delEquipo.every((g) => g.equipo_ref.matricula === h.equipo.matricula));
      assert.deepEqual(await r.listarDeEquipo(''), []);

      const dup = await r.buscarPorHuella(b.plan.datos.huella, { matricula: h.equipo.matricula });
      assert.deepEqual(dup.map((g) => g.id), [b.plan.gid]);
      assert.deepEqual(await r.buscarPorHuella(b.plan.datos.huella, { matricula: 'OTRA-MATRICULA' }), [], 'el mismo archivo en OTRO equipo no es duplicado');
      assert.deepEqual(await r.buscarPorHuella('no-es-huella', { matricula: h.equipo.matricula }), []);

      const p1 = await r.paginaGuardados({ limite: 2 });
      assert.deepEqual(p1.filas.map((g) => g.id), [c.plan.gid, b.plan.gid], 'los dos más recientes primero');
      assert.equal(p1.hayMas, true);
      assert.notEqual(p1.cursor, null);
      const p2 = await r.paginaGuardados({ limite: 2, cursor: p1.cursor });
      assert.equal(p2.filas[0].id, a.plan.gid);
      if (vacio) {
        assert.equal(p2.filas.length, 1);
        assert.equal(p2.hayMas, false);
        assert.equal(p2.cursor, null);
      }

      const d = await r.descargar(leido);
      assert.deepEqual([...d.bytes], [...a.bytes]);
      assert.equal(await huellaHex(d.bytes), leido.huella);
      assert.equal(d.mime, 'application/pdf');
      assert.equal(d.blob.type, 'application/pdf');
      assert.equal(d.blob.size, a.bytes.length);
      assert.equal(d.nombre, 'Informe ensayo uno.pdf');
    });

    test('crear dos veces el mismo → «ya estaba»; los mismos bytes en la misma ruta → «ya estaba»; otro archivo con ese gid → validación', async () => {
      const r = h.repo('editor');
      const x = await subido('editor', 'repetido');
      const otra = await r.crearSubido(x.plan);
      assert.equal(otra.yaEstaba, true);
      assert.equal(otra.meta.id, x.plan.gid);
      assert.deepEqual(await r.subirBytes({ ruta: x.plan.ruta, bytes: x.bytes, huella: x.plan.datos.huella }), { ruta: x.plan.ruta, yaEstaba: true });
      const ajeno = pdfDe('ajeno');
      await assert.rejects(r.subirBytes({ ruta: x.plan.ruta, bytes: ajeno, huella: await huellaHex(ajeno) }), esCodigo('sin_permiso'), 'nunca encima de otro archivo');
      const conOtraHuella = { ...x.plan, datos: { ...x.plan.datos, huella: H_OTRA } };
      await assert.rejects(r.crearSubido(conOtraHuella), esCodigo('validacion'));
    });

    test('entradas malas no llegan a la plataforma (validación)', async () => {
      const r = h.repo('editor');
      const x = pdfDe('malo');
      const hx = await huellaHex(x);
      await assert.rejects(r.subirBytes({ ruta: 'otra/carpeta/a' + 'b'.repeat(20), bytes: x, huella: hx }), esCodigo('validacion'));
      await assert.rejects(r.subirBytes({ ruta: 'informes_brigada_guardados/' + nuevoIdGuardado() + '/foto.pdf', bytes: x, huella: hx }), esCodigo('validacion'));
      await assert.rejects(r.subirBytes({ ruta: 'informes_brigada_guardados/' + nuevoIdGuardado() + '/' + nuevoIdArchivo(), bytes: new Uint8Array(0), huella: hx }), esCodigo('validacion'));
      await assert.rejects(r.subirBytes({ ruta: 'informes_brigada_guardados/' + nuevoIdGuardado() + '/' + nuevoIdArchivo(), bytes: x, huella: 'AB'.repeat(32) }), esCodigo('validacion'));
      const ok = await subido('editor', 'base-mala');
      await assert.rejects(r.crearSubido({ ...ok.plan, gid: nuevoIdGuardado() }), esCodigo('validacion'), 'la ruta es de otro gid');
      await assert.rejects(r.crearSubido({ ...ok.plan, datos: { ...ok.plan.datos, titulo: 'x' } }), esCodigo('validacion'));
      await assert.rejects(r.crearGenerado(ok.plan), esCodigo('validacion'), 'un plan de subido no entra como generado');
    });

    test('retirar: el admin sí (con motivo); el editor no; dos veces → estado; motivo corto → validación', async () => {
      const x = await subido('editor', 'retirable');
      await assert.rejects(h.repo('editor').retirar(x.plan.gid, 'Motivo suficientemente largo'), esCodigo('sin_permiso'));
      await assert.rejects(h.repo('admin').retirar(x.plan.gid, 'corto'), esCodigo('validacion'));
      const ret = await h.repo('admin').retirar(x.plan.gid, 'Archivo cargado al equipo equivocado');
      assert.equal(ret.estado, 'retirado');
      assert.equal(ret.retiro.motivo, 'Archivo cargado al equipo equivocado');
      assert.equal(typeof ret.retiro.en, 'string');
      assert.equal((await h.repo('editor').obtener(x.plan.gid)).estado, 'retirado');
      await assert.rejects(h.repo('admin').retirar(x.plan.gid, 'Otra vez el mismo motivo'), esCodigo('estado'));
      await assert.rejects(h.repo('admin').retirar(nuevoIdGuardado(), 'No existe este archivo'), esCodigo('no_existe'));
      // Un retirado ya no cuenta como duplicado (se puede volver a cargar).
      assert.deepEqual(await h.repo('editor').buscarPorHuella(x.plan.datos.huella, { matricula: h.equipo.matricula }), []);
    });

    test('permisos de subir y de bajar: técnico no; admin no editor baja; admin INACTIVO no baja', async () => {
      const x = await subido('editor', 'permisos');
      const bytes = pdfDe('tecnico');
      const plan = planSubido({
        gid: nuevoIdGuardado(), aid: nuevoIdArchivo(), equipo: h.equipo, tipo: 'pdf', nombre: 'tecnico.pdf', tamano: bytes.length,
        huella: await huellaHex(bytes), titulo: 'Intento del técnico', fecha: hoyColombia(), almacen: almacenDe(h.repo('tecnico'))
      });
      await assert.rejects(h.repo('tecnico').subirBytes({ ruta: plan.ruta, bytes, huella: plan.datos.huella }), esCodigo('sin_permiso'));
      await assert.rejects(h.repo('tecnico').crearSubido(plan), esCodigo('sin_permiso'));
      await assert.rejects(h.repo('tecnico').descargar(x.meta), esCodigo('sin_permiso'));
      await assert.rejects(h.repo('adminInactivo').descargar(x.meta), esCodigo('sin_permiso'));
      await assert.rejects(h.repo('adminFuera').subirBytes({ ruta: plan.ruta, bytes, huella: plan.datos.huella }), esCodigo('sin_permiso'), 'el admin que no es editor no sube');
      const d = await h.repo('adminFuera').descargar(x.meta);
      assert.deepEqual([...d.bytes], [...x.bytes]);
      // Leer la lista sí lo puede el equipo (técnico incluido): solo bajar el archivo está cerrado.
      assert.ok((await h.repo('tecnico').listarDeEquipo(h.equipo.matricula)).some((g) => g.id === x.plan.gid));
    });

    test('PDF generado: lo guarda quien emitió; un editor que no emitió no; un admin editor sí', async () => {
      const id = await h.emitido({ emisor: 'editor' });
      const p = await planPdf('editor', id);
      assert.equal(p.plan.gid, id + '_v1_pdf');
      assert.equal(p.plan.datos.huellaVersion, H_VERSION);
      await h.repo('editor2').subirBytes({ ruta: p.plan.ruta, bytes: p.bytes, huella: p.huella });   // subir lo puede cualquier editor
      await assert.rejects(h.repo('editor2').crearGenerado(p.plan), esCodigo('sin_permiso'));
      const g = await guardarPdf('editor', p);
      assert.equal(g.yaEstaba, false);
      assert.equal(g.meta.origen, 'generado');
      assert.equal(g.meta.version, 1);
      assert.equal(g.meta.reemplazo, 0);
      assert.equal(g.meta.subidoPor.uid, (await h.informes('editor').obtenerVersion(id, 1)).emitidoPor.uid);
      const d = await h.repo('editor').descargar(g.meta);
      assert.equal(d.nombre, p.plan.datos.nombre);

      // Otra computadora generó OTROS bytes de la misma versión: manda el primero (sin error, sin comparar huella).
      const otra = await planPdf('editor', id, { marca: 'otra-maquina' });
      assert.notEqual(otra.huella, p.huella);
      const y = await guardarPdf('editor', otra);
      assert.equal(y.yaEstaba, true);
      assert.equal(y.meta.huella, p.huella);

      const id2 = await h.emitido({ emisor: 'editor' });
      const pa = await planPdf('admin', id2);
      assert.equal((await guardarPdf('admin', pa)).yaEstaba, false, 'el admin editor guarda el PDF de una versión que no emitió');

      const lista = await h.repo('editor').listarDeInforme(id);
      assert.deepEqual(lista.map((x) => x.id), [id + '_v1_pdf']);
      assert.ok('vigente' in siguienteReemplazo(lista, 1));
      assert.deepEqual(await h.repo('editor').listarDeInforme('id/malo'), []);
    });

    test('reemplazos: _r1 con la base vigente no; con la base retirada sí; la cadena se sigue', async () => {
      const id = await h.emitido({ emisor: 'editor' });
      const base = await guardarPdf('editor', await planPdf('editor', id));
      const r1 = await planPdf('editor', id, { reemplazo: 1 });
      assert.equal(r1.plan.gid, id + '_v1_pdf_r1');
      await assert.rejects(guardarPdf('editor', r1), esCodigo('sin_permiso'), 'con la base vigente');
      await h.repo('admin').retirar(base.meta.id, 'PDF con un error de armado');
      const s = siguienteReemplazo(await h.repo('editor').listarDeInforme(id), 1);
      assert.deepEqual(s, { reemplazo: 1 });
      const g1 = await guardarPdf('editor', r1);
      assert.equal(g1.yaEstaba, false);
      assert.equal(g1.meta.reemplazo, 1);
      const r2 = await planPdf('editor', id, { reemplazo: 2 });
      await assert.rejects(guardarPdf('editor', r2), esCodigo('sin_permiso'), '_r2 con _r1 vigente');
      const lista = await h.repo('editor').listarDeInforme(id);
      assert.deepEqual(lista.map((x) => [x.reemplazo, x.estado]), [[1, 'vigente'], [0, 'retirado']]);
      assert.equal(siguienteReemplazo(lista, 1).vigente.id, id + '_v1_pdf_r1');
    });

    test('versión inexistente o con otra huella → sin permiso; informe anulado → estado (y el plan viejo no entra)', async () => {
      const id = await h.emitido({ emisor: 'editor' });
      const v = await h.informes('editor').obtenerVersion(id, 1);
      const sinVersion = await planPdf('editor', id, { versionDoc: { ...v, version: 2 } });
      assert.equal(sinVersion.plan.gid, id + '_v2_pdf');
      await assert.rejects(guardarPdf('editor', sinVersion), esCodigo('sin_permiso'));
      const otraHuella = await planPdf('editor', id, { versionDoc: { ...v, huella: H_OTRA } });
      await assert.rejects(guardarPdf('editor', otraHuella), esCodigo('sin_permiso'));

      const viejo = await planPdf('editor', id);
      await h.anular(id);
      const anulado = await h.informes('editor').obtener(id);
      assert.equal(anulado.estado, 'anulado');
      assert.throws(() => planGenerado({ informe: anulado, versionDoc: v, aid: nuevoIdArchivo(), huella: viejo.huella, tamano: viejo.bytes.length }), esCodigo('estado'));
      await assert.rejects(guardarPdf('editor', viejo), esCodigo('sin_permiso'), 'un plan armado antes de anular no entra');
    });

    test('topes: paginaGuardados({ limite: 500 }) pide como máximo 200; paginaInformes trae informes', async () => {
      const r = h.repo('editor');
      const p = await r.paginaGuardados({ limite: 500 });
      assert.ok(p.filas.length <= TOPES_GUARDADOS.lista);
      if (typeof h.limites === 'function') {
        const pedidos = h.limites();
        assert.ok(pedidos.length > 0);
        assert.equal(pedidos[pedidos.length - 1], TOPES_GUARDADOS.lista);
        assert.ok(pedidos.every((n) => n <= TOPES_GUARDADOS.lista), pedidos.join(','));
      }
      const i = await r.paginaInformes({ limite: 2 });
      assert.ok(i.filas.length >= 1 && i.filas.length <= 2);
      assert.ok(i.filas.every((x) => typeof x.id === 'string' && x.equipo_ref && typeof x.estado === 'string'));
      if (i.hayMas) {
        const j = await r.paginaInformes({ limite: 2, cursor: i.cursor });
        assert.ok(j.filas.every((x) => !i.filas.some((y) => y.id === x.id)), 'la página siguiente no repite');
      }
    });
  });
}
