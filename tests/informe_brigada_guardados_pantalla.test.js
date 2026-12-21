// Informe de Mantenimiento Brigada · PANTALLAS de los archivos guardados (99 §272, SPEC §5.8).
// Revisión ESTÁTICA (el texto del código): las pantallas necesitan maquetado y no corren en node.
//   · los tres archivos nuevos compilan e importan/exportan EXACTAMENTE lo del contrato;
//   · pdf-guardar.js: la guarda de la letra va antes de leer imágenes, quién emitió decide, el
//     orden del guardado, los avisos con su clave y nada de bajar por su cuenta;
//   · guardados.js: un doble clic no sube dos veces, la pestaña del PDF se abre en el clic,
//     toda ventana de confirmación recibe `esc` (sin él, selector.js lanza);
//   · los ganchos mínimos en app.js y editor.js, el ?v= del CSS y las clases nuevas;
//   · repo PÚBLICO: sin apellidos, sin números de 8 dígitos, sin correos; textos de «usted».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
/** El código sin comentarios (para no confundir lo que se explica con lo que se ejecuta). */
const codigo = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

const UI = 'assets/js/ui/informe-brigada/';
const GUARDADOS = leer(UI + 'guardados.js');
const TODOS = leer(UI + 'todos.js');
const PDF = leer(UI + 'pdf-guardar.js');
const APP = leer(UI + 'app.js');
const EDITOR = leer(UI + 'editor.js');
const NUEVOS = { 'guardados.js': GUARDADOS, 'todos.js': TODOS, 'pdf-guardar.js': PDF };

/** Índice del cierre que balancea la apertura en `i` (salta cadenas '…', "…" y `…`). */
function cierre(t, i, abre, cierra) {
  let prof = 0;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if (c === "'" || c === '"' || c === '`') {
      k++;
      while (k < t.length && t[k] !== c) { if (t[k] === '\\') k++; k++; }
      continue;
    }
    if (c === abre) prof++;
    else if (c === cierra && --prof === 0) return k;
  }
  throw new Error('sin cierre desde ' + t.slice(i, i + 60));
}
/**
 * El bloque `{ … }` de `cabecera`: si es una función (lleva paréntesis), su CUERPO, saltando los
 * parámetros (que pueden traer llaves de desestructuración); si no, la primera llave después.
 */
function bloque(t, cabecera) {
  const i = t.indexOf(cabecera);
  assert.ok(i >= 0, 'no encontré «' + cabecera + '»');
  let desde = i;
  const p = t.indexOf('(', i);
  if (/function\b/.test(cabecera) && p >= 0) desde = cierre(t, p, '(', ')');
  const a = t.indexOf('{', desde);
  return t.slice(i, cierre(t, a, '{', '}') + 1);
}
/** El cuerpo de una función exportada: desde su `export` hasta el siguiente `export` de primer nivel. */
function exportada(t, nombre) {
  const m = new RegExp('^export (?:async )?function ' + nombre + '\\b', 'm').exec(t);
  assert.ok(m, 'no encontré la función exportada ' + nombre);
  const resto = t.slice(m.index + 1);
  const j = resto.search(/^export /m);
  return t.slice(m.index, j < 0 ? t.length : m.index + 1 + j);
}
/** Contenido (con paréntesis balanceados) de cada llamada `nombre(` que no es método ni declaración. */
function llamadas(t, nombre) {
  const out = [];
  const re = new RegExp('(^|[^\\w.$])' + nombre.replace(/\./g, '\\.') + '\\(', 'g');
  let m;
  while ((m = re.exec(t))) {
    const a = m.index + m[0].length - 1;
    out.push(t.slice(a, cierre(t, a, '(', ')') + 1));
  }
  return out;
}
/** Exige que cada texto aparezca y en ese orden (primera aparición). */
function enOrden(t, partes, donde) {
  let antes = -1;
  let previo = '';
  for (const p of partes) {
    const i = t.indexOf(p);
    assert.ok(i >= 0, donde + ': falta «' + p + '»');
    assert.ok(i > antes, donde + ': «' + p + '» tiene que ir después de «' + previo + '»');
    antes = i;
    previo = p;
  }
}
const importaciones = (t) => [...codigo(t).matchAll(/^import[\s\S]*?from\s+'[^']+';/gm)].map((m) => m[0].replace(/\s+/g, ' '));
const exporta = (t) => [...t.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)].map((m) => m[1]).sort();

/* ── 1. compilan; importaciones y exportaciones exactas ─────────────────── */
describe('los tres archivos nuevos: compilan e importan/exportan lo del contrato (§5.1–5.3)', () => {
  for (const [nombre, src] of Object.entries(NUEVOS)) {
    test(nombre + ' compila', () => {
      const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    });
  }
  test('guardados.js', () => {
    assert.deepEqual(importaciones(GUARDADOS), [
      "import { confirmar, pedirTexto } from './selector.js';",
      "import * as G from '../../domain/informe_brigada_guardados.js';"
    ]);
    assert.deepEqual(exporta(GUARDADOS), ['descargarGuardado', 'montarArchivosDelEquipo', 'pintarPdfEnVersiones', 'retirarGuardado']);
  });
  test('todos.js', () => {
    assert.deepEqual(importaciones(TODOS), [
      "import * as G from '../../domain/informe_brigada_guardados.js';",
      "import { descargarGuardado, retirarGuardado } from './guardados.js';"
    ]);
    assert.deepEqual(exporta(TODOS), ['montarTodos']);
  });
  test('pdf-guardar.js', () => {
    assert.deepEqual(importaciones(PDF), [
      "import { extraerLamina } from './lamina.js';",
      "import { cargarPdfLib } from './cargador-pdf.js';",
      "import { pintarConHuella, revisarFuenteConPdfLib, ErrorPdf } from '../../domain/informe_brigada_pdf.js';",
      "import * as G from '../../domain/informe_brigada_guardados.js';"
    ]);
    assert.deepEqual(exporta(PDF), ['MODO_PDF', 'claveDe', 'generarPdfDeVersion', 'guardarPdfDeVersion', 'verPdfDePrueba']);
  });
  test('ninguno usa «export { … }» ni import() fuera de lo previsto', () => {
    for (const [nombre, src] of Object.entries(NUEVOS)) {
      assert.ok(!/^export \{/m.test(src), nombre);
      assert.ok(!/\bimport\(/.test(codigo(src)), nombre + ': nada de import() (el módulo del PDF llega por ctx.dep.cargar)');
    }
  });
});

/* ── 2 y 6b. pdf-guardar.js ─────────────────────────────────────────────── */
describe('pdf-guardar.js: orden del flujo, quién guarda y avisos (§5.3, §6)', () => {
  const GENERAR = codigo(exportada(PDF, 'generarPdfDeVersion'));
  const GUARDAR = codigo(exportada(PDF, 'guardarPdfDeVersion'));
  test('MODO_PDF es «simulacro» o «publicado» (nace en simulacro: A12)', () => {
    const m = /^export const MODO_PDF = '([a-z]+)';/m.exec(PDF);
    assert.ok(m, 'MODO_PDF con una sola línea literal');
    assert.ok(['simulacro', 'publicado'].includes(m[1]), m[1]);
  });
  test('generar: versión → documento → compositor → lámina → letra → imágenes → pintor (la letra ANTES de gastar lecturas, R2-M11)', () => {
    enOrden(GENERAR, ['obtenerVersion(', 'construirDocumento(', 'cargarPdfLib(', 'extraerLamina(', 'revisarFuenteConPdfLib(', 'resolverBytes(', 'pintarConHuella('], 'generarPdfDeVersion');
  });
  test('guardar: ¿ya hay? → siguiente reemplazo → armar → subir → registrar', () => {
    enOrden(GUARDAR, ['listarDeInforme(', 'siguienteReemplazo(', 'generarPdfDeVersion(', 'subirBytes(', 'crearGenerado('], 'guardarPdfDeVersion');
  });
  test('quién emitió decide (A15) y se exige al guardar', () => {
    assert.match(GENERAR, /versionDoc\.emitidoPor/);
    assert.match(GENERAR, /ctx\.esAdmin/);
    assert.match(GUARDAR, /generarPdfDeVersion\(\{[^}]*exigirEmisor: true/);
  });
  test('el documento es el de la versión EMITIDA, con su versionDoc', () => {
    const c = llamadas(GENERAR, 'ctx.dep.documento.construirDocumento');
    assert.equal(c.length, 1);
    assert.match(c[0], /estado: 'emitido'/);
    assert.match(c[0], /versionDoc/);
  });
  test('una ref sin bytes frena (nunca un PDF incompleto) y un emitido no lleva marca de agua', () => {
    assert.match(GENERAR, /const sinBytes = refs\.filter\(/);
    assert.match(GENERAR, /if \(sinBytes\.length \|\| alterada\)/);
    assert.match(GENERAR, /\.some\(\(h\) => h && h\.agua\)/);
  });
  test('falla pasajera frente a permanente: el texto con que se clasifica existe en el almacén (amarre con cerrarAvisos)', () => {
    assert.ok(PDF.includes("startsWith('No se pudieron leer ')"));
    assert.ok(leer('assets/js/data/informes_brigada_almacen.js').includes('No se pudieron leer '), 'cerrarAvisos cambió su texto: revise pdf-guardar.js');
    assert.ok(PDF.includes("includes('no coincid')"));
    assert.ok(leer('assets/js/data/informes_brigada_almacen.js').includes('no coincid'));
  });
  test('planGenerado recibe almacen y reemplazo (R2-I5)', () => {
    const c = llamadas(codigo(PDF), 'G.planGenerado');
    assert.equal(c.length, 1);
    assert.match(c[0], /almacen:/);
    assert.match(c[0], /reemplazo:/);
  });
  test('revisarFuenteConPdfLib( va antes de resolverBytes( en todo el archivo', () => {
    const t = codigo(PDF);
    assert.ok(t.indexOf('revisarFuenteConPdfLib(') < t.indexOf('resolverBytes('));
  });
  test('todo aviso del flujo lleva la clave del trabajo y el finally quita el que quedó', () => {
    const avisos = llamadas(codigo(PDF), 'ctx.avisar');
    assert.ok(avisos.length >= 1);
    for (const a of avisos) assert.ok(a.includes("clave: 'pdf-'"), a);
    const fin = /finally \{[\s\S]*?\n {4}\}/.exec(GUARDAR);
    assert.ok(fin && /quitarAviso\(/.test(fin[0]), 'quitarAviso( en el finally del guardado');
    assert.match(fin[0], /ctx\.pdfEnCurso\.delete\(clave\)/);
    assert.match(fin[0], /trabajos\.delete\(clave\)/);
  });
  test('no baja nada por su cuenta (la descarga es del repositorio)', () => {
    assert.ok(!/getDownloadURL|getBlob|getBytes|firebasejs|gstatic/.test(codigo(PDF)));
  });
  test('un trabajo por versión y un «Reintentar» que no regenera', () => {
    assert.match(GUARDAR, /if \(trabajos\.has\(clave\)\) return trabajos\.get\(clave\);/);
    assert.match(GUARDAR, /let p = preparados\.get\(clave\);/);
    assert.match(GUARDAR, /if \(!p\.subido\)/);
  });
});

/* ── 3. guardados.js ────────────────────────────────────────────────────── */
describe('guardados.js: subir una sola vez, pestaña en el clic, `esc` siempre (§5.1)', () => {
  const T = codigo(GUARDADOS);
  const MANEJADOR = bloque(T, 'async function alGuardar(ev) {');
  test('anti doble clic: `ev.detail > 1` y `subiendo = true` ANTES del primer await; `subiendo = false` en su finally (R2-M12)', () => {
    assert.match(MANEJADOR, /if \(subiendo \|\| ev\.detail > 1\) return;\n\s+subiendo = true;/);
    assert.ok(MANEJADOR.indexOf('subiendo = true;') < MANEJADOR.indexOf('await '), 'subiendo = true antes del primer await');
    assert.match(MANEJADOR, /\} finally \{\n\s+subiendo = false;/);
  });
  test('orden: ¿ya estaba? → confirmar → subir → registrar', () => {
    enOrden(T, ['buscarPorHuella(', 'confirmar(', 'subirBytes(', 'crearSubido('], 'guardados.js');
  });
  test('subidasEnCurso (y la carga por matrícula y huella): se anotan y se borran en un finally', () => {
    const f = bloque(T, 'async function subirYRegistrar(t) {');
    assert.match(f, /ctx\.subidasEnCurso\.add\(plan\.gid\);\n\s+cargasEnCurso\.add\(clave\);/);
    assert.match(f, /\} finally \{\n\s+ctx\.subidasEnCurso\.delete\(plan\.gid\);\n\s+cargasEnCurso\.delete\(clave\);\n\s+\}/);
  });
  test('DAT-2: el duplicado se vuelve a buscar DESPUÉS de subir y ANTES de registrar; una carga en curso del mismo archivo frena', () => {
    const f = bloque(T, 'async function subirYRegistrar(t) {');
    enOrden(f, ['repo.subirBytes(', 'repo.buscarPorHuella(prep.huella, { matricula })', 'repo.crearSubido(plan)'], 'subirYRegistrar');
    assert.match(f, /const otro = ya\.find\(\(d\) => d && d\.id !== plan\.gid\);/, 'el mismo id es una respuesta perdida, no un duplicado');
    assert.match(f, /if \(otro\) \{\n\s+pendiente = null;/);
    assert.match(T, /^const cargasEnCurso = new Set\(\);/m, 'vive en el módulo: cerrar la ventana no lo pierde');
    assert.match(T, /const claveCarga = \(huella\) => matricula \+ '\|' \+ huella;/);
    const g = bloque(T, 'async function alGuardar(ev) {');
    const EN_CURSO = 'cargasEnCurso.has(claveCarga(prep.huella))';
    enOrden(g, [EN_CURSO, 'repo.buscarPorHuella(', 'confirmar(', 'G.planSubido('], 'alGuardar');
    assert.equal(g.split(EN_CURSO).length, 3, 'antes de buscar y otra vez tras confirmar');
    assert.ok(g.lastIndexOf(EN_CURSO) > g.indexOf('confirmar(') && g.lastIndexOf(EN_CURSO) < g.indexOf('G.planSubido('), 'la segunda, tras confirmar');
  });
  test('«Ver»: window.open en el clic (antes del primer await) y w.close() si falla (R2-M15)', () => {
    const f = bloque(T, 'export async function descargarGuardado(');
    assert.ok(f.includes("window.open('', '_blank')"));
    assert.ok(f.indexOf("window.open('', '_blank')") < f.indexOf('await '), 'la pestaña se abre antes de esperar');
    assert.match(f, /w\.opener = null/);
    const rama = f.slice(f.indexOf('} catch (err) {'));
    assert.match(rama, /w\.close\(\)/);
    // «Ver PDF de prueba» en Versiones: también en el clic, sin ningún await en su manejador.
    const prueba = T.slice(T.indexOf("if (accion === 'prueba') {"), T.indexOf("if (accion === 'guardar') {"));
    assert.ok(prueba.includes("window.open('', '_blank')"));
    assert.ok(!/\bawait\b/.test(prueba));
    assert.match(prueba, /cerrarPestana\(w\)/);
  });
  test('TODA llamada a confirmar( y pedirTexto( lleva `esc:` (R2-B1: sin él, selector.js lanza)', () => {
    const c = [...llamadas(T, 'confirmar'), ...llamadas(T, 'pedirTexto')];
    assert.ok(c.length >= 2, 'hay ventanas de confirmación');
    for (const x of c) assert.ok(/\besc:/.test(x), x.slice(0, 80));
  });
  test('el título se revisa con la regla del dominio (R2-I7) y los nombres se pintan limpios (R1-14)', () => {
    assert.match(T, /G\.errorTitulo\(/);
    assert.ok(!/(^|[^.\w])errorActividad\(/.test(T), 'nada de errorActividad( suelto');
    assert.match(T, /G\.nombreLimpio\(m\.nombre, m\.tipo\)/);
    assert.ok(!/esc\(m\.nombre\)/.test(T), 'el nombre crudo nunca se pinta');
  });
  test('se cuelga del gancho de la ventana del equipo (§2.7) y no toca data-ver-version', () => {
    assert.ok(T.includes(`querySelector('[data-s="lista"]')`));
    assert.ok(!T.includes('data-ver-version'));
    assert.match(T, /querySelectorAll\('\[data-pdf-version\]'\)/);
  });
  test('retirados: «Ver» y «Descargar» solo para el admin; «Guardado por …» en los generados (R1-10, R1-1)', () => {
    assert.match(T, /puedeDescargar\(ctx\) && \(!retirado \|\| ctx\.esAdmin\)/);
    assert.match(T, /'PDF de SGM · versión ' \+ m\.version \+ ' · Guardado por ' \+ quienDe\(m\)/);
  });
  test('el estado del informe de cada PDF se lee con ctx.repo.obtener (no con listarDeEquipo de informes)', () => {
    assert.match(T, /ctx\.repo\.obtener\(x\)/);
    assert.ok(!/ctx\.repo\.listarDeEquipo/.test(T));
  });
});

/* ── 4. todos.js ────────────────────────────────────────────────────────── */
describe('todos.js: solo el repositorio, buscador con espera, «Cargar más» con cursor (§5.2)', () => {
  const T = codigo(TODOS);
  test('no consulta Firestore ni Storage directo', () => {
    assert.ok(!/firebasejs|gstatic|getDocs|getDoc\(|collection\(|F\.query|getBytes|getDownloadURL|onSnapshot/.test(T));
    assert.match(T, /ctx\.cargarGuardados\(\)/);
  });
  test('el buscador espera 120 ms (como listado.js)', () => {
    assert.match(T, /const ESPERA_BUSCAR = 120;/);
    assert.match(T, /setTimeout\(\(\) => \{ filtros\.texto = ev\.target\.value; pintar\(\); \}, ESPERA_BUSCAR\)/);
  });
  test('primera página: informes de a 50 (A14) y archivos de a 200; «Cargar más» pide con el cursor', () => {
    assert.match(T, /paginaInformes\(\{ limite: G\.TOPES_GUARDADOS\.informesPagina \}\)/);
    assert.match(T, /paginaGuardados\(\{ limite: G\.TOPES_GUARDADOS\.lista \}\)/);
    assert.match(T, /paginaInformes\(\{ limite: G\.TOPES_GUARDADOS\.informesPagina, cursor: datos\.cursorInformes \}\)/);
    assert.match(T, /paginaGuardados\(\{ limite: G\.TOPES_GUARDADOS\.lista, cursor: datos\.cursorGuardados \}\)/);
  });
  test('nunca recorta en silencio: el pie dice cuánto hay cargado y el buscador avisa', () => {
    assert.ok(TODOS.includes('informes creados más recientemente: puede haber más.'), 'se pagina por creadoEn (DAT-4)');
    assert.ok(TODOS.includes('archivos más recientes: puede haber más.'));
    assert.ok(TODOS.includes('Busca solo en lo cargado'));
  });
  test('encabezados ordenables con las claves del dominio y aria-sort', () => {
    assert.match(T, /new Set\(G\.CLAVES_ORDEN_TODOS\)/);
    assert.match(T, /aria-sort/);
  });
});

/* ── 5. editor.js ───────────────────────────────────────────────────────── */
describe('editor.js: tres ganchos mínimos (§5.5)', () => {
  const T = codigo(EDITOR);
  test('ctx.guardarPdf( UNA vez, dentro de emitir(), tras emitir, el aviso y vista.pintar(), en su propio try', () => {
    assert.equal(llamadas(T, 'ctx.guardarPdf').length, 1);
    const E = bloque(T, 'async function emitir() {');
    const i = E.indexOf('ctx.guardarPdf(');
    assert.ok(i > 0, 'dentro de emitir()');
    assert.ok(E.indexOf('ctx.repo.emitir(') < i);
    assert.ok(E.indexOf("' emitida.'") < i);
    assert.ok(E.lastIndexOf('vista.pintar()', i) > E.indexOf("' emitida.'"), 'después de vista.pintar()');
    assert.match(E, /try \{ if \(typeof ctx\.guardarPdf === 'function'\) ctx\.guardarPdf\(\{ informeId: st\.id, version: st\.doc\.version, origen: 'emision' \}\); \}\n\s+catch \(e\) \{ console\.warn\('\[informe-brigada\] PDF:', e\); \}/);
  });
  test('«Versiones»: el span del PDF y ctx.pintarPdfVersiones( dentro de verVersiones(); «Ver hojas» igual', () => {
    const V = bloque(T, 'async function verVersiones() {');
    assert.ok(V.includes(`<span class="ibr-ver-pdf" data-pdf-version="' + esc(x.version) + '"></span>`));
    assert.match(V, /if \(typeof ctx\.pintarPdfVersiones === 'function'\) ctx\.pintarPdfVersiones\(\{ ventana: v, informe: \{ id: st\.id, estado: st\.doc\.estado, version: st\.doc\.version, equipo_ref: st\.doc\.equipo_ref, actividad: st\.doc\.actividad \}, versiones: lista \}\);/);
    assert.ok(V.includes(`'<button type="button" class="ibr-btn" data-ver-version="' + i + '">Ver hojas</button>`));
    assert.match(V, /const b = ev\.target\.closest\('\[data-ver-version\]'\);/);
  });
  test('salir(): avisa (sin bloquear) si un PDF se sigue guardando', () => {
    const S = bloque(T, 'async function salir() {');
    assert.match(S, /if \(ctx\.pdfEnCurso && ctx\.pdfEnCurso\.size\) ctx\.avisar\(/);
    assert.ok(S.indexOf('fotos.pendientes()') < S.indexOf('ctx.pdfEnCurso'));
  });
  test('sin importaciones nuevas', () => {
    assert.deepEqual(importaciones(EDITOR), [
      "import { crearVentana, pedirTexto, confirmar } from './selector.js';",
      "import { crearEditorFotos } from './editor-fotos.js';",
      "import { montarVista } from './vista.js';"
    ]);
  });
});

/* ── 6. app.js ──────────────────────────────────────────────────────────── */
describe('app.js: perezosos, ctx, pestañas y guardia de la página (§5.4)', () => {
  const T = codigo(APP);
  test('PEREZOSOS con las tres claves nuevas', () => {
    const P = bloque(T, 'const PEREZOSOS = {');
    assert.ok(P.includes("guardados: './guardados.js'"));
    assert.ok(P.includes("todos: './todos.js'"));
    assert.ok(P.includes("pdfGuardar: './pdf-guardar.js'"));
  });
  test('ctx lleva pdfEnCurso y subidasEnCurso; beforeunload mira los dos', () => {
    assert.match(T, /pdfEnCurso: new Set\(\)/);
    assert.match(T, /subidasEnCurso: new Set\(\)/);
    assert.match(T, /window\.addEventListener\('beforeunload', \(ev\) => \{\n\s+if \(ctx\.pdfEnCurso\.size \|\| ctx\.subidasEnCurso\.size\) \{ ev\.preventDefault\(\); ev\.returnValue = ''; \}/);
  });
  test('la ventana del equipo recibe «Archivos guardados»', () => {
    const A = bloque(T, 'function abrirVentanaEquipo(equipo) {');
    enOrden(A, ['const v = abrirSelector(', 'montarArchivosDelEquipo(v'], 'abrirVentanaEquipo');
  });
  test('pestañas de la página y el panel «Todos»', () => {
    assert.ok(T.includes('data-ibr-pestana="todos"'));
    assert.ok(T.includes('data-ibr-pestana="parque"'));
    assert.ok(T.includes('id="ibrPanelTodos" role="tabpanel" aria-labelledby="ibrTabTodos" hidden'));
    assert.ok(T.includes('id="ibrPanelParque" role="tabpanel" aria-labelledby="ibrTabParque"'));
    assert.match(T, /T\.montarTodos\(\$\('todos'\), \{ ctx, alAbrirInforme: abrirInforme \}\)/);
  });
  test('los dos repositorios de guardados reciben la sesión de la página (R1-13/R2-I6)', () => {
    const local = llamadas(T, 'm.crearRepositorioGuardadosLocal');
    const nube = llamadas(T, 'm.crearRepositorioGuardados');
    assert.equal(local.length, 1);
    assert.equal(nube.length, 1);
    assert.match(local[0], /^\(\{[^]*\bsesion\b/);
    assert.match(local[0], /repoInformes: ctx\.repo/);
    assert.match(nube[0], /^\(\{[^]*\bsesion\b/);
    assert.match(T, /const sesion = \(\) => ctx\.usuario;/);
  });
  test('al volver del editor con «Todos» delante, se pone al día SOLO el informe que se cerró (R2-M14, SEG-2)', () => {
    const M = bloque(T, 'function mostrarListado() {');
    assert.ok(!/todos\.refrescar\(\)/.test(M), 'releer las dos primeras páginas en cada vuelta: hasta 250 lecturas');
    assert.match(M, /const cerrados = \[\.\.\.abiertos\];\n\s+abiertos\.clear\(\);/);
    assert.match(M, /if \(pestana === 'todos' && todos\) for \(const id of cerrados\) todos\.actualizarInforme\(id\);/);
    assert.match(M, /listado\.refrescarConteo\(\)/);
    const A = bloque(T, 'async function abrirInforme(id) {');
    assert.match(A, /abiertos\.add\(id\);/);
    assert.ok(A.indexOf('abiertos.add(id);') > A.indexOf('if (!doc)'), 'solo si se abrió');
    assert.match(A, /\$\('pestanas'\)\.hidden = true;/);
    assert.match(A, /\$\('todos'\)\.hidden = true;/);
    // todos.js: una lectura del informe y sus PDF; el cambio lo arma el dominio; nunca cargar() entero.
    const U = bloque(codigo(TODOS), 'async function actualizarInforme(id) {');
    assert.match(U, /if \(!id \|\| !datos\.cargado \|\| cargando\) return;/);
    assert.match(U, /ctx\.repo\.obtener\(id\)/);
    assert.match(U, /repo\.listarDeInforme\(id, \{ limite: G\.TOPES_GUARDADOS\.deInforme \}\)/);
    assert.match(U, /G\.cambiarInformeEnTodos\(datos, id, informe \|\| null, pdfs\)/);
    assert.ok(!/\bcargar\(|paginaInformes|paginaGuardados/.test(U));
    assert.match(codigo(TODOS), /refrescar,\n\s+actualizarInforme,/);
  });
  test('PAN-5: si falla la carga del módulo del PDF justo tras EMITIR, no hay aviso rojo fijo (solo la consola)', () => {
    const G2 = T.slice(T.indexOf('ctx.guardarPdf = (o) =>'), T.indexOf('ctx.pintarPdfVersiones ='));
    assert.match(G2, /console\.warn\('\[informe-brigada\] PDF:', err\);\n\s+if \(!\(o && o\.origen === 'emision'\)\) ctx\.avisar\(/);
    assert.match(G2, /return \{ estado: 'error', codigo: 'red' \};/);
  });
  test('PAN-5 (publicado): tras EMITIR con MODO_PDF publicado, la falla de carga SÍ avisa en amarillo; el espejo de app.js es igual a MODO_PDF', () => {
    const G2 = T.slice(T.indexOf('ctx.guardarPdf = (o) =>'), T.indexOf('ctx.pintarPdfVersiones ='));
    assert.match(G2, /else if \(MODO_PDF_ESPEJO === 'publicado'\) ctx\.avisar\('La versión quedó emitida, pero su PDF no se guardó en la plataforma[^']*«Versiones»\.', 'aviso', 0\);/);
    const espejo = /const MODO_PDF_ESPEJO = '(simulacro|publicado)';/.exec(APP);
    const modo = /export const MODO_PDF = '(simulacro|publicado)';/.exec(PDF);
    assert.ok(espejo && modo, 'faltan MODO_PDF o su espejo');
    assert.equal(espejo[1], modo[1], 'MODO_PDF de pdf-guardar.js y MODO_PDF_ESPEJO de app.js se cambian JUNTOS');
  });
  test('PAN-6: las pestañas se esconden también por estilo (sin depender del CSS) y no se cambian con un informe abierto', () => {
    const A = bloque(T, 'async function abrirInforme(id) {');
    assert.match(A, /\$\('pestanas'\)\.hidden = true;\n\s+\$\('pestanas'\)\.style\.display = 'none';/);
    const M = bloque(T, 'function mostrarListado() {');
    assert.match(M, /\$\('pestanas'\)\.hidden = false;\n\s+\$\('pestanas'\)\.style\.display = '';/);
    const P = bloque(T, 'function ponerPestanaPagina(p) {');
    assert.match(P, /^function ponerPestanaPagina\(p\) \{\n\s+if \(editorActual\) return;/);
  });
  test('ninguna importación estática nueva (lo nuevo va por import() o dep.cargar)', () => {
    assert.deepEqual(importaciones(APP), [
      "import { montarListado } from './listado.js';",
      "import { abrirSelector } from './selector.js';",
      "import { montarEditor } from './editor.js';",
      "import { montarConfiguracion } from './configuracion.js';"
    ]);
    assert.ok(T.includes("import('../../data/informes_brigada_guardados_local.js')"));
    assert.ok(T.includes("import('../../data/informes_brigada_guardados.js')"));
  });
  test('el objeto que devuelve el montaje suma mostrarTodos', () => {
    assert.match(T, /mostrarListado,\n\s+mostrarTodos,/);
  });
});

/* ── 7. HTML y CSS ──────────────────────────────────────────────────────── */
describe('HTML y CSS (§5.6, §5.7)', () => {
  test('la hoja de estilos del informe lleva ?v= (caché de 10 min, L-102)', () => {
    assert.match(leer('pages/informe-brigada.html'), /href="\.\.\/assets\/css\/informe-brigada\.css\?v=\d{4}-\d{2}-\d{2}"/);
  });
  test('existen las clases nuevas (y las pestañas de la página se ocultan de verdad)', () => {
    const css = leer('assets/css/informe-brigada.css');
    for (const c of ['.ibr-pestanas-pagina', '.ibr-guardados', '.ibr-g-cargar summary', '.ibr-g-form', '.ibr-g-retirado', '.ibr-g-retirado b',
      '.ibr-chip-tipo', '.ibr-ver-acciones', '.ibr-ver-pdf', '.ibr-todos-acciones']) {
      assert.ok(css.includes(c + ' {'), c);
    }
    assert.ok(css.includes('.ibr-pestanas-pagina[hidden] { display: none; }'), '.tab-bar pone display:flex y le gana a [hidden]');
  });
});

/* ── 8 y 9. repo PÚBLICO y textos de «usted» ────────────────────────────── */
describe('repo PÚBLICO y textos de «usted» en los tres archivos nuevos', () => {
  // Los apellidos se leen de scripts/guardia-firmas.mjs (SOSPECHOSO): así esta prueba no escribe ningún nombre.
  const fuente = /const SOSPECHOSO = \/\(([^)]*)\)\/i;/.exec(leer('scripts/guardia-firmas.mjs'));
  const GENERICAS = new Set(['firma', 'signature', '\\bsign', 'firmas-equipo']);
  const apellidos = fuente ? fuente[1].split('|').filter((x) => !GENERICAS.has(x)) : [];
  const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  test('la lista de apellidos se pudo leer de la guardia', () => { assert.ok(apellidos.length >= 4, apellidos.join(',')); });
  const USTED = /(?<!\p{L})(tú|puedes|tienes|quieres|debes)(?!\p{L})/iu;
  test('control: la expresión de «tú» sí encuentra «si tú quieres» (\\b no sirve con la «ú», R2-M4)', () => {
    assert.ok(USTED.test('si tú quieres'));
    assert.ok(!/\btú\b/.test('si tú quieres'), 'por qué no se usa \\b');
    assert.ok(!USTED.test('Usted puede descargarlo'));
  });
  for (const [nombre, src] of Object.entries(NUEVOS)) {
    test(nombre + ': sin apellidos, sin números de 8 dígitos, sin correos', () => {
      const t = sinTildes(src);
      for (const a of apellidos) assert.ok(!t.includes(a), nombre + ' nombra un apellido de la guardia');
      assert.ok(!/\b\d{8}\b/.test(src), nombre + ': número de 8 dígitos');
      assert.ok(!/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(src), nombre + ': correo');
    });
    test(nombre + ': textos de «usted»', () => {
      const m = USTED.exec(src);
      assert.ok(!m, nombre + ': «' + (m && m[0]) + '»');
    });
  }
});

/* ── 10. arreglos de la revisión adversarial (2026-12-19/21) ─────────────── */
describe('arreglos de la revisión: nota, doble clic, foco, avisos del PDF y «Versiones» en el celular', () => {
  const TG = codigo(GUARDADOS);
  const TT = codigo(TODOS);
  const TP = codigo(PDF);

  test('SEG-3: la nota se ve en la lista del equipo y en «Todos» (escapada), y el formulario dice que la ve todo el equipo', () => {
    const item = bloque(TG, 'function itemHtml(m) {');
    assert.ok(item.includes(`(m.nota ? '<div class="ibr-mini">Nota: ' + esc(m.nota) + '</div>' : '')`));
    const fila = bloque(TT, 'function filaHtml(f) {');
    assert.ok(fila.includes(`(f.nota ? '<div class="ibr-mini">Nota: ' + esc(f.nota) + '</div>' : '')`));
    assert.ok(GUARDADOS.includes('La nota la ve todo el equipo y no se borra'));
    assert.match(TG, /data-g="nota" rows="2" maxlength="500" aria-describedby="' \+ id \+ 'NotaAyuda"/);
  });

  test('PAN-4: un doble clic en «Ver» o «Descargar» no baja dos veces (ventana del equipo, «Versiones» y «Todos»)', () => {
    assert.match(bloque(TG, 'function alClic(ev) {'), /if \(\(accion === 'ver' \|\| accion === 'descargar'\) && ev\.detail > 1\) return;/);
    const versiones = TG.slice(TG.indexOf("if (accion === 'ver-pdf' || accion === 'descargar-pdf') {"), TG.indexOf("if (accion === 'prueba') {"));
    assert.match(versiones, /if \(ev\.detail > 1\) return;/);
    assert.match(bloque(TT, 'function alClic(ev) {'), /if \(\(accion === 'ver' \|\| accion === 'descargar' \|\| accion === 'descargar-pdf'\) && ev\.detail > 1\) return;/);
    const d = bloque(TG, 'export async function descargarGuardado(');
    assert.ok(d.indexOf('bajando.has(id)') < d.indexOf("window.open('', '_blank')"), 'antes de abrir otra pestaña');
    assert.match(d, /\} finally \{\n\s+if \(id\) bajando\.delete\(id\);/);
  });

  test('PAN-4 (de verdad): dos pedidos del MISMO archivo a la vez bajan una vez; terminado, se puede bajar otra', async () => {
    const { descargarGuardado } = await import('../assets/js/ui/informe-brigada/guardados.js');
    let llamadas = 0;
    let soltar;
    const puerta = new Promise((r) => { soltar = r; });
    const avisos = [];
    const repo = { async descargar(m) { llamadas += 1; await puerta; return { blob: new Blob([new Uint8Array([0x25])]), nombre: m.nombre }; } };
    const ctx = { puedeEditar: true, esAdmin: false, cargarGuardados: async () => repo, avisar: (...a) => avisos.push(a) };
    const meta = { id: 'g' + 'D'.repeat(20), tipo: 'pdf', nombre: 'ensayo.pdf' };
    const a = descargarGuardado({ ctx, meta });
    const b = descargarGuardado({ ctx, meta });
    const c = descargarGuardado({ ctx, meta, ver: true });   // mientras baja, «Ver» tampoco abre otra pestaña
    await Promise.resolve();
    soltar();
    await Promise.all([a, b, c]);
    assert.equal(llamadas, 1);
    assert.equal(avisos.filter(([t]) => /ya se está bajando/.test(t)).length, 2);
    assert.ok(!avisos.some(([, tipo]) => tipo === 'error'), JSON.stringify(avisos));
    await descargarGuardado({ ctx, meta: { ...meta, id: 'g' + 'E'.repeat(20) } });
    await descargarGuardado({ ctx, meta });
    assert.equal(llamadas, 3, 'otro archivo, y el mismo una vez terminado');
  });

  test('PAN-8: tras retirar, el foco vuelve a la fila del archivo o a «Mostrar retirados» (no se pierde en la página)', () => {
    assert.match(TT, /pintar\(\);\n\s+enfocarTrasRetirar\(f\.clave\);/);
    const ft = bloque(TT, 'function enfocarTrasRetirar(clave) {');
    assert.match(ft, /tbody\.querySelectorAll\('\[data-t-clave\]'\)/);
    assert.match(ft, /const destino = enFila \|\| \$\('retirados'\);/);
    assert.match(TG, /pintarLista\(\);\n\s+enfocarTrasRetirar\(nueva\.id\);/);
    const fg = bloque(TG, 'function enfocarTrasRetirar(gid) {');
    assert.match(fg, /sec\.querySelectorAll\('\[data-g-id\]'\)/);
    assert.match(fg, /sec\.querySelector\('\[data-g-accion="retirados"\]'\)/);
  });

  test('PDF-2: si el PDF guardado cambió caracteres, el aviso final queda FIJO (no se va en 9 s)', () => {
    const g = exportada(TP, 'guardarPdfDeVersion');
    assert.match(g, /avisos\.length \? 'aviso' : 'ok', avisos\.length \? 0 : 9000\);/);
  });

  test('PDF-3: en el PDF de prueba, la falta de Arial Narrow no manda a un botón que en simulacro no existe', () => {
    const v = exportada(TP, 'verPdfDePrueba');
    assert.match(v, /const motivo = err && err\.codigoPdf === 'fuente' \? MENSAJE\.fuentePrueba : textoError\(err\);/);
    const m = /fuentePrueba: '([^']+)'/.exec(PDF);
    assert.ok(m, 'MENSAJE.fuentePrueba');
    assert.match(m[1], /no tiene la letra Arial Narrow/);
    assert.ok(!/Guardar PDF en la plataforma|no se guarda/.test(m[1]), m[1]);
    // El del guardado (con «Publicado») sigue igual.
    assert.match(PDF, /fuente: 'Este computador no tiene la letra Arial Narrow del formato: [^']*«Versiones» → «Guardar PDF en la plataforma»\.'/);
  });

  test('PAN-1: en «Versiones» las acciones no se encogen bajo su botón más ancho y en el celular bajan de renglón', () => {
    const css = leer('assets/css/informe-brigada.css');
    assert.ok(css.includes('.ibr-sel-informes li > .ibr-ver-acciones { min-width: min-content; }'), 'le gana a `li > div { min-width: 0 }`');
    const m = /@media \(max-width: 600px\) \{([\s\S]*?)\n\}/.exec(css);
    assert.ok(m, 'la consulta de pantallas angostas');
    assert.ok(m[1].includes('.ibr-sel-informes li:has(> .ibr-ver-acciones) { flex-wrap: wrap; }'));
    assert.ok(m[1].includes('.ibr-ver-acciones { justify-content: flex-start; }'));
    assert.match(leer('pages/informe-brigada.html'), /informe-brigada\.css\?v=2026-12-21"/, 'la hoja cambió: ?v= nuevo');
  });
});
