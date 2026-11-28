// «Ver dónde se instaló cada accesorio (todos)» (99 §239). Pedido del Ingeniero (2026-11-28): «necesito detalle de todos
// los accesorios cada uno de ellos» → «Sí, agrégalo». Reutiliza el detalle de §238 (`instalacionesDeItem` y sus piezas de HTML).
// SOLO datos INVENTADOS (repositorio público): códigos S0x, nombres «Accesorio de prueba …», matrículas TX-n, subestaciones
// ALFA/BETA/GAMMA/DELTA, órdenes 9xxx y movimientos MOV-2026-9xxx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instalacionesDeTodos, stockDeFila } from '../assets/js/domain/suministros_instalaciones_todos.js';
import { instalacionesDeItem } from '../assets/js/domain/suministros_instalaciones.js';
import { htmlTodos, textoResumenTodos, piezasListas, idItem } from '../assets/js/ui/suministros-instalaciones-todos.js';
import * as INST from '../assets/js/ui/suministros-instalaciones.js';
import { calcularNexo, existenciaConOrdenes, NEXO_CONTRATOS, TABLA_ACCESORIOS } from '../assets/js/domain/ordenes_contrato_nexo.js';
import { computarStockDesdeMovimientos } from '../assets/js/domain/stock_calculo.js';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

// ── Datos inventados ──
const CID = '4125000143';            // el contrato con nexo (su vigencia la fija NEXO_CONTRATOS)
const CID_SIN_NEXO = '4123000081';
const fila = (codigo, nombre, unidad, inicial) => ({ codigo, nombre, unidad, stock_inicial: inicial, valor_unitario: 100, marcas_disponibles: [] });
const CAT = [
  fila('S01', 'Accesorio de prueba A', 'Und', 10),
  fila('S02', 'Accesorio de prueba B', 'Und', 6),
  fila('S03', 'Accesorio de prueba C', 'Und', 12),
  fila('S04', 'Accesorio de prueba D', 'Und', 4),     // sin instalaciones: queda todo disponible
  fila('S05', 'Accesorio de prueba E', 'Und', 0),     // 0 en el contrato
  fila('S09', 'Accesorio de prueba F', 'Mt', 0),      // 0 en el contrato pero con un ingreso: tiene disponible
  fila('S10', 'Accesorio de prueba H', 'Und', 0),     // 0 en el contrato
  fila('S11', 'Accesorio de prueba G', 'Kg', 50)      // kilos: no se suman con unidades
];
const mov = (o) => ({ id: 'm-' + o.codigo, contrato_id: CID, tipo: 'EGRESO', cantidad: 1, matricula: 'TX-1', transformador_id: 'doc-tx1',
  subestacion: 'ALFA', zona: 'BOLIVAR', departamento: 'bolivar', fecha_entrega: '2026-03-01', ...o });
const TX2 = { matricula: 'TX-2', transformador_id: 'doc-tx2', subestacion: 'BETA', zona: 'ORIENTE', departamento: 'cesar' };
const TX3 = { matricula: 'TX-3', transformador_id: 'doc-tx3', subestacion: 'GAMMA', zona: 'OCCIDENTE', departamento: 'cordoba' };
const MOVS = [
  mov({ codigo: 'MOV-2026-9001', suministro_id: 'S03', cantidad: 3 }),                                   // TX-1 · ALFA
  mov({ codigo: 'MOV-2026-9002', suministro_id: 'S03', cantidad: 2, ...TX2 }),
  mov({ codigo: 'MOV-2026-9003', suministro_id: 'S02', cantidad: 2 }),                                   // TX-1 · ALFA otra vez
  mov({ codigo: 'MOV-2026-9004', suministro_id: 'S02', cantidad: 1, subestacion: '' }),                  // TX-1 sin S/E: es el mismo
  mov({ codigo: 'MOV-2026-9005', suministro_id: 'S01', cantidad: 3, ...TX3 }),
  mov({ codigo: 'MOV-2026-9006', suministro_id: 'S11', cantidad: 0.5, ...TX2 }),
  mov({ codigo: 'MOV-2026-9007', suministro_id: 'S11', cantidad: 0.25, matricula: 'TX-4', transformador_id: 'doc-tx4', subestacion: '' }),
  mov({ codigo: 'MOV-2026-9008', suministro_id: 'S09', tipo: 'INGRESO', cantidad: 3, matricula: '', transformador_id: '', subestacion: '' })
];
const nombreDe = (c) => Object.keys(TABLA_ACCESORIOS).find((k) => TABLA_ACCESORIOS[k] === c);
const orden = (numero, o) => ({ clave: 'ENTRADA_' + numero, tipo: 'ENTRADA', numero, fechaISO: '2026-05-01', creadoEn: 111, version: 1,
  zona: 'OCCIDENTE', transformador: 'TX-5 · S/E DELTA', items: [], ...o });
const O1 = orden('9101', { items: [{ codigo: '', descripcion: nombreDe('S01'), unidad: 'UND', cantidad: 2 }] });   // S01 por registrar

/**
 * El tablero, con las MISMAS cuentas que la prueba de §238 (y su amarre con suministros-dashboard-public.js):
 * stock por movimientos + lo pendiente del nexo, en `_calc.stock` como lo deja `recomputarTodo`.
 */
function tablero({ catalogo = CAT, movimientos = MOVS, ordenes = null, contratoId = CID } = {}) {
  const by = new Map();
  for (const m of movimientos) { if (!by.has(m.suministro_id)) by.set(m.suministro_id, []); by.get(m.suministro_id).push(m); }
  const cat = catalogo.map((s) => ({ ...s, stock: computarStockDesdeMovimientos(s.stock_inicial, by.get(s.codigo) || []) }));
  const nexo = NEXO_CONTRATOS[contratoId] && ordenes ? calcularNexo({ ordenes, catalogo: cat, contratoId, movimientos }) : null;
  const pend = nexo ? (nexo.porItemPendiente || nexo.porItem || {}) : {};
  const filas = cat.map((r) => {
    const stock = existenciaConOrdenes(r.stock, pend[r.codigo] ? pend[r.codigo].cantidad : 0);
    return { ...r, _stockMov: r.stock, stock, _calc: { stock } };
  });
  return { filas, nexo, movimientos };
}
const todos = (extra = {}, codigos) => {
  const t = tablero(extra);
  return instalacionesDeTodos({ catalogo: t.filas, codigos, movimientos: t.movimientos, nexo: t.nexo, parque: null, parqueEstado: 'leyendo' });
};
const sinEtiquetas = (h) => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// ── Grupos, orden y cuadre ──
test('tres grupos: con instalaciones (de más a menos; a igual cantidad, por código), sin instalaciones y sin cantidad', () => {
  const r = todos();
  assert.equal(r.accesorios, 8);
  assert.equal(r.mostrados, 8);
  assert.equal(r.filtrado, false);
  assert.deepEqual(r.con.map((g) => [g.codigo, g.det.total]), [['S03', 5], ['S01', 3], ['S02', 3], ['S11', 0.75]]);
  assert.deepEqual(r.sin.map((g) => [g.codigo, g.stock.actual]), [['S04', 4], ['S09', 3]], 'con su disponible (S09 por su ingreso)');
  assert.deepEqual(r.sinCantidad.map((g) => g.codigo), ['S05', 'S10']);
});

test('cada accesorio es EXACTAMENTE su detalle de §238 y cuadra con su columna −Egresos', () => {
  const t = tablero();
  const r = todos();
  for (const g of [...r.con, ...r.sin, ...r.sinCantidad]) {
    const item = t.filas.find((x) => x.codigo === g.codigo);
    const det = instalacionesDeItem({ codigo: g.codigo, item, movimientos: MOVS, nexo: null, parque: null, parqueEstado: 'leyendo',
      egresadoTabla: item._calc.stock.egresado });
    assert.deepEqual(g.det, det, `${g.codigo}: mismo detalle`);
    assert.equal(g.det.total, item._calc.stock.egresado, `${g.codigo}: total = −Egresos`);
    assert.ok(g.det.cuadre.cuadra, `${g.codigo}: cuadra`);
  }
  assert.equal(r.resumen.comparados, true);
  assert.deepEqual(r.resumen.descuadrados, []);
});

test('resumen: transformadores distintos entre accesorios (el mismo, una vez; sin subestación, se junta al único con esa matrícula)', () => {
  const r = todos().resumen;
  assert.equal(r.conInstalaciones, 4);
  // TX-1·ALFA (S03, S02 y S02 sin S/E), TX-2·BETA (S03, S11), TX-3·GAMMA (S01) y TX-4 sin S/E (S11).
  assert.equal(r.transformadores, 4);
  assert.equal(r.subestaciones, 3);
  assert.equal(r.transformadoresSinSubestacion, 1);
  assert.equal(r.conSinUbicar, 0);
});

test('no se suman unidades distintas: lo instalado va por unidad de medida (99 §143.5, §144.5)', () => {
  const r = todos();
  assert.deepEqual(r.resumen.porUnidad.map((x) => [x.unidad, x.total, x.accesorios]), [['Und', 11, 3], ['Kg', 0.75, 1]]);
  const h = htmlTodos(r, 'sin_nexo', { contratoId: CID });
  assert.match(h, /En total, cada unidad de medida por separado \(no se suman unidades distintas\): <b>11 Und<\/b> · <b>0,75 Kg<\/b>\./);
  assert.doesNotMatch(sinEtiquetas(h), /11,75/, 'nunca la suma de unidades con kilos');
  // Con una sola unidad, el total va solo.
  const und = todos({ catalogo: CAT.filter((x) => x.codigo !== 'S11') });
  assert.match(htmlTodos(und, 'sin_nexo'), /En total: <b>11 Und<\/b>\./);
});

test('el índice da lo instalado por accesorio, cada uno en su unidad, y enlaza a su encabezado', () => {
  const h = htmlTodos(todos(), 'sin_nexo', { contratoId: CID });
  const lis = [...h.matchAll(/<ol class="inst-todos-indice">([\s\S]*?)<\/ol>/g)][0][1].match(/<li>[\s\S]*?<\/li>/g).map(sinEtiquetas);
  assert.deepEqual(lis, [
    'S03 Accesorio de prueba C: 5 Und · 2 transformadores',
    'S01 Accesorio de prueba A: 3 Und · 1 transformador',
    'S02 Accesorio de prueba B: 3 Und · 2 transformadores',
    'S11 Accesorio de prueba G: 0,75 Kg · 2 transformadores'
  ]);
  const destinos = [...h.matchAll(/data-inst-todos-ir="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(destinos.length >= 6);
  for (const id of destinos) assert.match(h, new RegExp(`id="${id}"`), `el enlace a ${id} tiene destino`);
  const ids = [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'ids únicos');
});

// ── HTML: estructura, accesibilidad y reutilización ──
test('cada accesorio con instalaciones: encabezado propio, su resumen con lo disponible y la MISMA tabla del detalle individual', () => {
  const r = todos();
  const h = htmlTodos(r, 'sin_nexo', { contratoId: CID });
  for (const g of r.con) {
    assert.match(h, new RegExp(`<h4 class="inst-todos-h4" id="${idItem(g.codigo)}" tabindex="-1"[^>]*><code>${g.codigo}</code> ${g.nombre}</h4>`));
    const tabla = INST.htmlTablaTransformadores(g.det);
    assert.ok(tabla.length > 0);
    assert.ok(h.includes(tabla), `${g.codigo}: la tabla de la vista es la del detalle`);
    assert.ok(INST.htmlDetalle(g.det, 'sin_nexo').includes(tabla), `${g.codigo}: y la del detalle individual`);
  }
  // Mismas columnas y orden que el detalle.
  const cols = [...INST.htmlTablaTransformadores(r.con[0].det).matchAll(/<th role="columnheader" scope="col"[^>]*>([^<]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(cols, ['Subestación', 'Transformador', 'Zona / Depto.', 'Cantidad', 'Entregas', 'Estado']);
  assert.match(h, /Total instalado: <b>5 Und<\/b> en <b>2<\/b> transformadores de <b>2<\/b> subestaciones\.<br>Registrado en Movimientos: <b>5 Und<\/b>\.<br>Disponible: <b>7 Und<\/b> de <b>12 Und<\/b> iniciales\./);
  assert.equal((h.match(/<caption class="inst-sr">/g) || []).length, r.con.length + 2, 'un caption por tabla (4 accesorios + 2 cortas)');
});

test('tablas cortas: sin instalaciones (con su disponible) y sin cantidad en el contrato, con caption, scope y encabezado', () => {
  const h = htmlTodos(todos(), 'sin_nexo', { contratoId: CID });
  const sin = h.slice(h.indexOf('id="instTodosSin"'), h.indexOf('id="instTodosCero"'));
  assert.match(sin, /Sin instalaciones todavía <span class="inst-sub">\(2\)<\/span><\/h4>/);
  assert.match(sin, /<th scope="col">Código<\/th><th scope="col">Accesorio<\/th><th scope="col" class="inst-num">Disponible<\/th>/);
  assert.match(sin, /<tr><th scope="row"><code>S04<\/code><\/th><td>Accesorio de prueba D<\/td><td class="inst-num"><b>4<\/b>&nbsp;Und<\/td><\/tr>/);
  assert.match(sin, /<tr><th scope="row"><code>S09<\/code><\/th><td>Accesorio de prueba F<\/td><td class="inst-num"><b>3<\/b>&nbsp;Mt<\/td><\/tr>/);
  const cero = h.slice(h.indexOf('id="instTodosCero"'));
  assert.match(cero, /Sin cantidad en el contrato <span class="inst-sub">\(2\)<\/span><\/h4>/);
  assert.match(cero, /<th scope="col" class="inst-num">Unidad<\/th>/);
  assert.deepEqual([...cero.matchAll(/<th scope="row"><code>(S\d+)<\/code>/g)].map((m) => m[1]), ['S05', 'S10']);
  assert.match(h, /Más abajo: <a [^>]*>Sin instalaciones todavía \(2\)<\/a> · <a [^>]*>Sin cantidad en el contrato \(2\)<\/a>/);
});

test('cabecera de la vista: título enfocable, imprimir y cerrar (arriba y abajo), contrato y sello de impresión', () => {
  const h = htmlTodos(todos(), 'sin_nexo', { contratoId: CID });
  assert.match(h, /<h3 class="inst-todos-titulo" id="instTodosTitulo" tabindex="-1" data-inst-foco="titulo">Dónde se instaló cada accesorio<\/h3>/);
  assert.equal((h.match(/data-inst-todos-cerrar/g) || []).length, 2);
  assert.equal((h.match(/data-inst-todos-imprimir/g) || []).length, 1);
  assert.match(h, /Contrato <b>4125000143<\/b><span class="inst-todos-impreso" data-inst-todos-impreso><\/span>/);
  // Los dos «Cerrar» de la vista no se confunden con el «Cerrar» del detalle de §238 abierto a la vez.
  assert.match(h, /data-inst-foco="cerrar-arriba" aria-label="Cerrar la vista de todos">Cerrar<\/button>/);
  assert.match(h, /data-inst-foco="cerrar-abajo">Cerrar la vista de todos<\/button>/);
  assert.match(INST.htmlDetalle(todos().con[0].det, 'sin_nexo'), />Cerrar<\/button>/, 'el del detalle sigue igual');
  // Ctrl/Cmd+P recorta el tablero (marco de alto fijo): una línea visible manda al botón, y el botón la tiene de descripción.
  assert.match(h, /data-inst-todos-imprimir data-inst-foco="imprimir" aria-describedby="instTodosAyuda">Imprimir esta vista<\/button>/);
  assert.match(h, /<p class="inst-todos-ayuda" id="instTodosAyuda">Para imprimir, use el botón «Imprimir esta vista»: con Ctrl\+P \(Cmd\+P en Mac\) el tablero sale cortado\.<\/p>/);
});

test('dentro de la vista, solo ella es una región: cada accesorio y cada grupo es una sección sin nombre con su h4', () => {
  const r = todos();
  const h = htmlTodos(r, 'sin_nexo', { contratoId: CID });
  assert.doesNotMatch(h, /aria-labelledby/, 'sin regiones internas (la de afuera la pone crearVistaTodos)');
  assert.doesNotMatch(h, /role="region"/);
  assert.equal((h.match(/<section class="inst-todos-(item|grupo)">/g) || []).length, r.con.length + 2);
  assert.equal((h.match(/<h4 class="inst-todos-h4"/g) || []).length, r.con.length + 2, 'un encabezado por accesorio y por grupo');
  assert.match(leer('../assets/js/ui/suministros-instalaciones-todos.js'), /vista\.setAttribute\('aria-labelledby', ID_TITULO\)/);
});

test('resumen general: cuántos accesorios tienen instalaciones y en cuántos transformadores distintos', () => {
  const r = todos();
  assert.equal(textoResumenTodos(r),
    '4 de los 8 accesorios del contrato tienen instalaciones, en 4 transformadores distintos de 3 subestaciones (1 sin subestación indicada). ' +
    'Además, 2 no tienen instalaciones todavía y 2 no tienen cantidad en el contrato.');
  assert.match(htmlTodos(r, 'sin_nexo'), /<b>4<\/b> de los <b>8<\/b> accesorios del contrato tienen instalaciones, en <b>4<\/b> transformadores distintos/);
  assert.match(htmlTodos(r, 'sin_nexo'), /El total de cada accesorio es igual a su columna −Egresos de la tabla\./);
});

test('frases del resumen: uno solo, ninguno y un solo transformador', () => {
  const uno = todos({ catalogo: [CAT[0]], movimientos: [MOVS[4]] });
  assert.equal(textoResumenTodos(uno), 'El único accesorio del contrato tiene instalaciones, en 1 transformador de 1 subestación.');
  const ninguno = todos({ movimientos: [] });
  assert.equal(textoResumenTodos(ninguno), 'Ninguno de los 8 accesorios del contrato tiene instalaciones todavía (3 no tienen cantidad en el contrato).');
  assert.doesNotMatch(htmlTodos(ninguno, 'sin_nexo'), /inst-todos-indice/, 'sin índice si nadie tiene instalaciones');
  const cero = todos({ catalogo: [CAT[4]], movimientos: [] });
  assert.equal(textoResumenTodos(cero), 'El único accesorio del contrato no tiene cantidad en el contrato.');
});

// ── Búsqueda y filtro de la tabla ──
test('respeta la búsqueda y el filtro de la tabla (los códigos que deja ver) y lo dice', () => {
  const r = todos({}, ['S02', 'S04', 'S11']);
  assert.equal(r.mostrados, 3);
  assert.equal(r.accesorios, 8);
  assert.equal(r.filtrado, true);
  assert.deepEqual(r.con.map((g) => g.codigo), ['S02', 'S11']);
  assert.deepEqual(r.sin.map((g) => g.codigo), ['S04']);
  assert.equal(r.resumen.transformadores, 3, 'TX-1 (con y sin S/E), TX-2 y TX-4');
  const h = htmlTodos(r, 'sin_nexo', { filtro: 'búsqueda «prueba»' });
  assert.match(h, /La tabla tiene una búsqueda o un filtro \(búsqueda «prueba»\): aquí están solo los <b>3<\/b> de <b>8<\/b> accesorios que deja ver\./);
  assert.equal(textoResumenTodos(r).split('.')[0], '2 de los 3 accesorios que deja ver el filtro de la tabla tienen instalaciones, en 3 transformadores distintos de 2 subestaciones (1 sin subestación indicada)');
  // Todos los códigos: no es filtro. Ninguno: lo dice. Sin catálogo: también.
  assert.equal(todos({}, CAT.map((x) => x.codigo)).filtrado, false);
  const nada = todos({}, []);
  assert.equal(nada.mostrados, 0);
  assert.match(htmlTodos(nada, 'ok'), /Ningún accesorio coincide con la búsqueda o el filtro de la tabla\./);
  assert.doesNotMatch(htmlTodos(nada, 'ok'), /<table/);
  assert.match(htmlTodos(todos({ catalogo: [] }), 'ok'), /Todavía no hay accesorios para mostrar en este contrato\./);
});

test('un filtro que no deja ver ninguno: dice cuál es y no ofrece imprimir una hoja en blanco', () => {
  const nada = todos({}, []);
  const h = htmlTodos(nada, 'ok', { contratoId: CID, filtro: 'estado Crítico' });
  assert.match(h, /<p class="inst-resumen inst-vacio">Ningún accesorio coincide con la búsqueda o el filtro de la tabla \(estado Crítico\)\.<\/p>/);
  assert.doesNotMatch(h, /data-inst-todos-imprimir/, 'sin «Imprimir esta vista»');
  assert.doesNotMatch(h, /inst-todos-ayuda|aria-describedby/, 'ni su ayuda');
  assert.match(h, /data-inst-todos-cerrar/, 'cerrar sí');
  // El filtro va escapado y tal cual (un «$&» no es un patrón de reemplazo).
  assert.match(htmlTodos(nada, 'ok', { filtro: 'búsqueda «<b>$&»' }), /\(búsqueda «&lt;b&gt;\$&amp;»\)\./);
  // Sin accesorios en el contrato no hay filtro que nombrar; y con alguno a la vista, imprimir vuelve.
  assert.match(htmlTodos(todos({ catalogo: [] }), 'ok', { filtro: 'estado OK' }), /Todavía no hay accesorios para mostrar en este contrato\.<\/p>/);
  assert.match(htmlTodos(todos({}, ['S04']), 'ok', { filtro: 'búsqueda «D»' }), /data-inst-todos-imprimir/);
});

// ── Con nexo (por registrar) y sin nexo ──
test('lo por registrar de las órdenes entra en cada accesorio y en el resumen, y sigue cuadrando', () => {
  const t = tablero({ ordenes: [O1] });
  assert.ok(t.nexo && t.nexo.activo);
  const r = instalacionesDeTodos({ catalogo: t.filas, movimientos: MOVS, nexo: t.nexo, parque: null, parqueEstado: 'leyendo' });
  const s01 = r.con.find((g) => g.codigo === 'S01');
  assert.deepEqual([s01.det.total, s01.det.registrado, s01.det.porRegistrar], [5, 3, 2]);
  assert.ok(s01.det.cuadre.cuadra);
  assert.deepEqual(r.con.map((g) => [g.codigo, g.det.total]).slice(0, 2), [['S01', 5], ['S03', 5]], 'empate: por código');
  assert.equal(r.resumen.transformadores, 5, 'TX-5 · DELTA, según la orden');
  assert.deepEqual(r.resumen.porUnidad[0], { unidad: 'Und', total: 13, registrado: 11, porRegistrar: 2, accesorios: 3 });
  const h = htmlTodos(r, 'ok');
  assert.match(h, /En total, cada unidad de medida por separado \(no se suman unidades distintas\): <b>13 Und<\/b> · <b>0,75 Kg<\/b>\. De eso, por registrar según las órdenes de entrada: <b>2 Und<\/b>\./);
  assert.match(h, /Por registrar \(según las órdenes de entrada\): <b>2 Und<\/b>/);
  assert.doesNotMatch(h, /no se cruza con las órdenes/);
  // Todo registrado: lo dice.
  assert.match(htmlTodos(todos(), 'ok'), /Todo está registrado en Movimientos\./);
});

test('contrato SIN nexo (4123000081): la nota una sola vez y nada «por registrar»', () => {
  const movs = MOVS.map((m) => ({ ...m, contrato_id: CID_SIN_NEXO }));
  const t = tablero({ movimientos: movs, contratoId: CID_SIN_NEXO, ordenes: [O1] });
  assert.equal(t.nexo, null);
  const r = instalacionesDeTodos({ catalogo: t.filas, movimientos: movs, nexo: null, parque: null });
  const estado = INST.estadoOrdenes({ contratoId: CID_SIN_NEXO, ordenes: null, nexo: null });
  assert.equal(estado, 'sin_nexo');
  const h = htmlTodos(r, estado, { contratoId: CID_SIN_NEXO });
  assert.equal((h.match(/no se cruza con las órdenes de entrada y salida/g) || []).length, 1);
  assert.doesNotMatch(h, /[Pp]or registrar/);
  for (const g of r.con) assert.ok(g.det.cuadre.cuadra);
});

test('leyendo o sin poder leer las órdenes: la nota una sola vez, arriba', () => {
  const r = todos();
  assert.equal((htmlTodos(r, 'leyendo').match(/Leyendo las órdenes de entrada y salida/g) || []).length, 1);
  assert.equal((htmlTodos(r, 'error').match(/No se pudieron leer las órdenes/g) || []).length, 1);
});

// ── Casos borde ──
test('disponible: de lo inicial, con ingresos, y si se instaló más de lo que había', () => {
  const movs = [mov({ codigo: 'MOV-2026-9201', suministro_id: 'S04', cantidad: 6 }),
    mov({ codigo: 'MOV-2026-9202', suministro_id: 'S02', tipo: 'INGRESO', cantidad: 4, matricula: '', transformador_id: '', subestacion: '' }),
    mov({ codigo: 'MOV-2026-9203', suministro_id: 'S02', cantidad: 1 })];
  const h = htmlTodos(todos({ movimientos: movs }), 'sin_nexo');
  assert.match(h, /Disponible: <b>-2 Und<\/b> de <b>4 Und<\/b> iniciales \(se instaló más de lo que había\)\./);
  assert.match(h, /Disponible: <b>9 Und<\/b> de <b>6 Und<\/b> iniciales y <b>4 Und<\/b> de ingresos\./);
  assert.match(h, /1 ingreso al inventario por 4 Und \(MOV-2026-9202\)/, 'los ingresos, aparte (pieza del detalle)');
});

test('un descuadre con −Egresos se muestra arriba y en el accesorio (no se esconde)', () => {
  const t = tablero();
  const filas = t.filas.map((x) => (x.codigo === 'S03' ? { ...x, _calc: { stock: { ...x._calc.stock, egresado: 9 } } } : x));
  const r = instalacionesDeTodos({ catalogo: filas, movimientos: MOVS });
  assert.deepEqual(r.resumen.descuadrados, ['S03']);
  const h = htmlTodos(r, 'sin_nexo');
  assert.match(h, /⚠ No cuadra con la columna −Egresos de la tabla: S03\./);
  assert.match(h, /La suma de este detalle \(5 Und\) no coincide con la columna −Egresos de la tabla \(9 Und\)/);
  assert.doesNotMatch(h, /El total de cada accesorio es igual/);
});

test('unidades sin transformador indicado: el resumen lo avisa', () => {
  const movs = [mov({ codigo: 'MOV-2026-9301', suministro_id: 'S03', cantidad: 2, matricula: '', transformador_id: '', subestacion: '' })];
  const r = todos({ movimientos: movs });
  assert.equal(r.resumen.conSinUbicar, 1);
  assert.equal(r.resumen.transformadores, 0);
  const h = htmlTodos(r, 'sin_nexo');
  assert.match(h, /En <b>1<\/b> accesorio hay unidades que no dicen en qué transformador/);
  assert.match(h, /<b>2&nbsp;Und<\/b> · sin transformador indicado/);
  assert.equal(textoResumenTodos(r).split('.')[0], '1 de los 8 accesorios del contrato tiene instalaciones');
});

test('índice y aviso: lo que no quedó en un transformador se dice aparte, y dónde se ve', () => {
  const indice = (h) => [...h.matchAll(/<ol class="inst-todos-indice">([\s\S]*?)<\/ol>/g)][0][1].match(/<li>[\s\S]*?<\/li>/g).map(sinEtiquetas);
  // 5 Und en TX-1 y 3 Und sin transformador: no parece que las 8 fueron a TX-1.
  const movs = [mov({ codigo: 'MOV-2026-9501', suministro_id: 'S03', cantidad: 5 }),
    mov({ codigo: 'MOV-2026-9502', suministro_id: 'S03', cantidad: 3, matricula: '', transformador_id: '', subestacion: '' })];
  const r = todos({ movimientos: movs });
  assert.deepEqual([r.resumen.conSinTransformador, r.resumen.conSinDesglose], [1, 0]);
  const h = htmlTodos(r, 'sin_nexo');
  assert.deepEqual(indice(h), ['S03 Accesorio de prueba C: 8 Und · 1 transformador + 3 Und sin transformador']);
  assert.match(h, /En <b>1<\/b> accesorio hay unidades que no dicen en qué transformador: se ven al final de su tabla\./);
  assert.match(h, /Sin transformador indicado/, 'y sí están al final de su tabla');

  // Un módulo de órdenes viejo (sin detalle por línea): lo por registrar no tiene fila, solo la nota del accesorio.
  const pend = { S02: { cantidad: 4 } };
  const conPendiente = (movimientos) => tablero({ movimientos }).filas
    .map((x) => (x.codigo === 'S02' ? { ...x, _calc: { stock: existenciaConOrdenes(x._stockMov, 4) } } : x));
  const movsViejo = [mov({ codigo: 'MOV-2026-9503', suministro_id: 'S01', cantidad: 2 })];
  const viejo = instalacionesDeTodos({ catalogo: conPendiente(movsViejo), movimientos: movsViejo, nexo: { activo: true, porItemPendiente: pend } });
  const s02 = viejo.con.find((g) => g.codigo === 'S02');
  assert.deepEqual([s02.det.sinDesglose, s02.det.filas.length, s02.det.cuadre.cuadra], [4, 0, true]);
  assert.deepEqual([viejo.resumen.conSinTransformador, viejo.resumen.conSinDesglose], [0, 1]);
  const hv = htmlTodos(viejo, 'ok');
  assert.match(hv, /En <b>1<\/b> accesorio hay unidades por registrar que esta versión de la página no ubica: lo dice la nota del accesorio/);
  assert.doesNotMatch(hv, /se ven al final de su tabla/, 'no tiene tabla: no se manda a buscarla');
  assert.ok(indice(hv).includes('S02 Accesorio de prueba B: 4 Und · por registrar sin ubicar'));
  assert.match(hv, /4 Und de las órdenes están por registrar y esta versión de la página no sabe en qué transformador/);

  // Parte en un transformador y parte por registrar sin ubicar: también aparte en el índice.
  const movsMixto = [mov({ codigo: 'MOV-2026-9504', suministro_id: 'S02', cantidad: 1 })];
  const mixto = instalacionesDeTodos({ catalogo: conPendiente(movsMixto), movimientos: movsMixto, nexo: { activo: true, porItemPendiente: pend } });
  assert.ok(indice(htmlTodos(mixto, 'ok')).includes('S02 Accesorio de prueba B: 5 Und · 1 transformador + 4 Und por registrar sin ubicar'));
});

test('texto escapado: nombres, códigos y filtro con HTML no se ejecutan', () => {
  const cat = [fila('S0<b>', '<img src=x onerror=alert(1)>', 'Und', 3)];
  const r = instalacionesDeTodos({ catalogo: tablero({ catalogo: cat, movimientos: [mov({ codigo: 'MOV-2026-9401', suministro_id: 'S0<b>', matricula: '<i>TX</i>' })] }).filas,
    movimientos: [mov({ codigo: 'MOV-2026-9401', suministro_id: 'S0<b>', matricula: '<i>TX</i>' })] });
  const h = htmlTodos(r, 'sin_nexo', { contratoId: '"><script>', filtro: '<script>x</script>' });
  assert.doesNotMatch(h, /<img|<script|<i>TX|<b>">/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(h, /id="instTodos-S0_b_"/, 'el id solo lleva caracteres seguros');
});

test('stock de la fila: el de _calc (el que pinta la tabla) y, sin él, el del catálogo', () => {
  assert.deepEqual(stockDeFila({ _calc: { stock: { inicial: 5, ingresado: 1, egresado: 2, actual: 4 } }, stock: { inicial: 9 } }),
    { inicial: 5, ingresado: 1, egresado: 2, actual: 4 });
  assert.deepEqual(stockDeFila({ stock_inicial: 7 }), { inicial: 7, ingresado: 0, egresado: null, actual: 7 });
  // Sin la cifra de la tabla no se compara (no se afirma que cuadra).
  const r = instalacionesDeTodos({ catalogo: [{ codigo: 'S03', nombre: 'Accesorio de prueba C', unidad: 'Und', stock_inicial: 12 }], movimientos: MOVS });
  assert.equal(r.con[0].det.cuadre, null);
  assert.equal(r.resumen.comparados, false);
  assert.doesNotMatch(htmlTodos(r, 'sin_nexo'), /igual a su columna −Egresos/);
});

test('un código repetido en el catálogo se muestra una sola vez', () => {
  const r = instalacionesDeTodos({ catalogo: [...tablero().filas, tablero().filas[2]], movimientos: MOVS });
  assert.equal(r.accesorios, 8);
  assert.equal(r.con.filter((g) => g.codigo === 'S03').length, 1);
});

// ── Amarres: carga perezosa, caché vieja, estilos e impresión ──
test('amarre: el módulo de §238 carga la vista perezosa, comprueba que exista y la repinta con la tabla', () => {
  const ui = leer('../assets/js/ui/suministros-instalaciones.js');
  assert.match(ui, /import\(['"]\.\/suministros-instalaciones-todos\.js['"]\)/, 'import() perezoso: si falla, el detalle sigue');
  assert.match(ui, /typeof m\.crearVistaTodos !== 'function'/, 'comprueba la función (módulo viejo en caché)');
  assert.match(ui, /alPintarTabla\(\) \{ decorar\(\); pintar\('datos'\); devolverFoco\(\); repintarTodos\(\); \}/);
  assert.match(ui, /if \(todos\) try \{ todos\.alPintarTabla\(\); \} catch/, 'un error de la vista no tumba el detalle');
  assert.match(ui, /99 §239/);
  for (const p of ['htmlResumenInstalado', 'htmlAvisosItem', 'htmlTablaTransformadores', 'htmlIngresos']) {
    assert.equal(typeof INST[p], 'function', `${p} exportada`);
  }
  for (const f of ['assets/js/suministros-dashboard-public.js', 'assets/js/ui/suministros-instalaciones.js']) {
    assert.doesNotMatch(leer('../' + f), /^import[^;]*suministros-instalaciones-todos/m, `${f}: sin import estático`);
  }
});

test('amarre: la vista pide las piezas por espacio de nombres y, con un vecino viejo en caché, no se muestra', () => {
  const v = leer('../assets/js/ui/suministros-instalaciones-todos.js');
  assert.match(v, /import \* as INST from '\.\/suministros-instalaciones\.js';/, 'L-102 (5): espacio de nombres');
  assert.doesNotMatch(v, /import \{[^}]*\} from '\.\/suministros-instalaciones\.js'/);
  assert.match(v, /if \(!tbody \|\| typeof datos !== 'function' \|\| !piezasListas\(\)\) return null;/);
  assert.equal(piezasListas(), true);
  const viejo = { ...INST };
  delete viejo.htmlTablaTransformadores;
  assert.equal(piezasListas(viejo), false);
});

test('amarre: botón accesible, anuncio, foco, Escape, impresión y hoja de estilo propia', () => {
  const v = leer('../assets/js/ui/suministros-instalaciones-todos.js');
  assert.match(v, /aria-expanded="false" ` \+\s*`aria-controls="\$\{ID_VISTA\}"/);
  assert.match(v, /setAttribute\('aria-expanded', 'true'\)/);
  assert.match(v, /aria-live="polite"/);
  assert.match(v, /elFoco\('titulo'\)\?\.focus\(\)/, 'foco al título al abrir');
  assert.match(v, /if \(enfocarBoton\) boton\.focus\(\)/, 'foco al botón al cerrar');
  assert.match(v, /e\.key !== 'Escape'/);
  assert.match(v, /win\.print\(\)/);
  assert.match(v, /addEventListener\('afterprint'/);
  assert.match(v, /suministros-instalaciones-todos\.css/, 'con el HTML viejo en caché, el módulo enlaza su hoja');
  const html = leer('../pages/suministros-dashboard.html');
  assert.match(html, /<!-- 99 §239[^>]*-->\s*<link rel="stylesheet" href="\.\.\/assets\/css\/suministros-instalaciones-todos\.css"\/>/);
});

test('amarre: con la tabla sin filas (filtro sin coincidencias) el tablero también avisa a la vista', () => {
  const src = leer('../assets/js/suministros-dashboard-public.js');
  const vacio = src.slice(src.indexOf("'Sin coincidencias.'"), src.indexOf('tbody.innerHTML = rows.map'));
  assert.match(vacio, /99 §239/);
  assert.match(vacio, /if \(instalaciones\) try \{ instalaciones\.alPintarTabla\(\); \} catch/);
  assert.match(vacio, /return;/);
});

test('amarre: con un tablero VIEJO en caché (no avisa con la tabla vacía), la vista se entera sola de que cambiaron las filas', () => {
  const v = leer('../assets/js/ui/suministros-instalaciones-todos.js');
  assert.match(v, /const Observador = win\.MutationObserver;\s*const observador = typeof Observador === 'function'/, 'comprueba que exista');
  assert.match(v, /try \{ if \(!vista\.hidden && codigosVisibles\(\)\.join\('\\n'\) !== firmaPintada\) pintar\('datos'\); \} catch/,
    'solo si cambiaron los códigos visibles, y un error no sale de la vista');
  assert.match(v, /firmaPintada = codigos\.join\('\\n'\);/);
  assert.match(v, /observador\.observe\(tbody, \{ childList: true \}\)/, 'mira las filas de la tabla');
  const cerrar = v.slice(v.indexOf('function cerrar('), v.indexOf('/** Imprime SOLO la vista'));
  assert.match(cerrar, /if \(observador\) observador\.disconnect\(\);/, 'cerrada, deja de mirar');
});

test('amarre: el anuncio a los lectores de pantalla espera a que se deje de escribir (uno, no uno por letra)', () => {
  const v = leer('../assets/js/ui/suministros-instalaciones-todos.js');
  assert.match(v, /const ESPERA_ANUNCIO = (\d+);/);
  const ms = Number(v.match(/const ESPERA_ANUNCIO = (\d+);/)[1]);
  assert.ok(ms >= 400 && ms <= 1000, `espera razonable (${ms} ms)`);
  const anunciar = v.slice(v.indexOf('function anunciar()'), v.indexOf('function pintar('));
  assert.match(anunciar, /win\.clearTimeout\(esperaAnuncio\);\s*esperaAnuncio = win\.setTimeout\(/);
  assert.match(anunciar, /ultimoResumen === resumenAnunciado\) return;/, 'si al final quedó igual a lo ya dicho, calla');
  const pintar = v.slice(v.indexOf('function pintar('), v.indexOf('function abrir()'));
  assert.doesNotMatch(pintar, /anuncio\.textContent =/, 'pintar no anuncia directo');
  for (const f of ['function abrir()', 'function cerrar(']) {
    const cuerpo = v.slice(v.indexOf(f), v.indexOf('}', v.indexOf('anuncio.textContent', v.indexOf(f))));
    assert.match(cuerpo, /win\.clearTimeout\(esperaAnuncio\)/, `${f}: borra un anuncio pendiente`);
  }
});

test('amarre: estilos de la vista (fichas por el ancho de su caja, papel legible, contraste)', () => {
  const css = leer('../assets/css/suministros-instalaciones-todos.css');
  assert.match(css, /container-type: inline-size; container-name: inst-todos;/);
  assert.match(css, /@container inst-todos \(max-width: \d+px\)/, 'fichas por el ancho de la caja');
  assert.doesNotMatch(css, /@media \(max-width/, 'sin consulta por ancho de pantalla');
  assert.match(css, /content: attr\(data-etiqueta\);\s*content: attr\(data-etiqueta\) \/ "";/, 'etiqueta visible, muda para el lector');
  assert.match(css, /\.inst-todos code \{[^}]*color: var\(--brand-deep\)/, 'códigos con contraste AA');
  // `body.aqua a` (0,1,2) pintaba los enlaces del índice en --brand (4:1 sobre el resumen): hace falta (0,2,1) o más.
  assert.match(css, /\.inst-todos \.inst-todos-indice a,\s*\.inst-todos \.inst-todos-saltos a \{ color: var\(--brand-deep\);/, 'enlaces AA');
  const papel = css.slice(css.indexOf('@media print'));
  assert.ok(papel.length > 0, 'hay @media print');
  assert.match(papel, /\.inst-todos-barra,\s*\.inst-todos-acciones,\s*\.inst-todos-ayuda,\s*\.inst-todos-pie \{ display: none !important; \}/,
    'sin botones ni la ayuda de imprimir en papel');
  // Chrome repite el <tfoot> al pie de cada hoja: el total COMPLETO quedaba bajo una parte de las filas.
  assert.match(papel, /\.inst-todos \.inst-tabla tfoot \{ display: table-row-group; \}/, 'el total, una sola vez');
  // Título y resumen enteros, y pegados a su tabla.
  assert.match(papel, /\.inst-todos-h4, \.inst-todos \.inst-resumen \{ break-inside: avoid; page-break-inside: avoid; \}/);
  assert.match(papel, /\.inst-todos \.inst-caja \{ break-before: avoid; page-break-before: avoid; \}/);
  assert.match(papel, /container-type: normal;/, 'en papel, tabla de verdad');
  assert.match(papel, /overflow: visible !important/, 'nada recortado');
  assert.match(papel, /break-inside: avoid/);
  assert.match(papel, /print-color-adjust: exact/, 'chips con su color (L-89)');
  assert.match(papel, /html\.inst-todos-imprimiendo \.inst-todos-fuera \{ display: none !important; \}/);
  assert.doesNotMatch(css, /body\.(?!aqua\b)/, 'ninguna clase de <body> nueva (la de impresión va en <html>)');
});
