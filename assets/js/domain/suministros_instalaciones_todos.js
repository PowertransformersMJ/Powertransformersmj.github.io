// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Dónde se instaló CADA accesorio del contrato, todos a la vez (99 §239)
// ──────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-11-28): «necesito detalle de todos los accesorios cada
// uno de ellos» → «¿Agrego un botón «Ver todos»…?» → «Sí, agrégalo».
//
// Junta, para los accesorios que muestra la tabla «Stock por ítem», el MISMO detalle
// de cada uno (`instalacionesDeItem`, 99 §238): el cuadre con −Egresos y la ubicación
// salen de allí, aquí no se repiten. Los reparte en tres grupos:
//  · con instalaciones: del que más unidades instaladas al que menos (a igual cantidad,
//    por código);
//  · sin instalaciones todavía, con lo que queda disponible (por código);
//  · sin cantidad en el contrato: inicial 0, sin ingresos y sin instalaciones (por código).
// Y un resumen general: cuántos accesorios tienen instalaciones, cuántos transformadores
// y subestaciones distintos recibieron algo, y lo instalado POR UNIDAD de medida (nunca
// se suman kg con unidades ni metros: 99 §143.5, §144.5).
//
// Módulo PURO (sin DOM ni Firebase). Las pruebas usan datos inventados.
// ══════════════════════════════════════════════════════════════

import { instalacionesDeItem } from './suministros_instalaciones.js';
import { normal } from './ordenes_contrato_nexo.js';

const r3 = (n) => Number(Number(n).toFixed(3));
const txt = (v) => String(v == null ? '' : v).trim();
const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const porCodigo = (a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true });

/**
 * El stock que pinta la tabla para un ítem: el mismo número que compara el detalle de §238
 * (`item._calc.stock`, o `item.stock` si el tablero no lo calculó).
 * @returns {{ inicial:number, ingresado:number, egresado:(number|null), actual:number }}
 */
export function stockDeFila(item) {
  const s = (item && item._calc && item._calc.stock) || (item && item.stock) || {};
  const inicial = numero(s.inicial) ?? numero(item && item.stock_inicial) ?? 0;
  const ingresado = numero(s.ingresado) ?? 0;
  const egresado = numero(s.egresado);           // null: la tabla no lo trae y no se compara
  const actual = numero(s.actual) ?? r3(inicial + ingresado - (egresado || 0));
  return { inicial, ingresado, egresado, actual };
}

/**
 * Transformadores distintos que recibieron algo, entre todos los accesorios. La clave es la del detalle
 * (matrícula | subestación); un transformador sin subestación indicada es el mismo que el ÚNICO con esa
 * matrícula y subestación, como en `instalacionesDeItem` (no se cuenta dos veces).
 */
function transformadoresDistintos(grupos) {
  const t = new Map();
  for (const g of grupos) {
    for (const f of g.det.filas) {
      if (f.sinTransformador) continue;
      const m = normal(f.matricula);
      const s = normal(f.subestacion);
      t.set(m + '|' + s, { m, s });
    }
  }
  for (const [k, x] of [...t]) {
    if (x.s) continue;
    const conSE = [...t.values()].filter((y) => y.m === x.m && y.s);
    if (conSE.length === 1) t.delete(k);
  }
  const lista = [...t.values()];
  return {
    transformadores: lista.length,
    subestaciones: new Set(lista.map((x) => x.s).filter(Boolean)).size,
    transformadoresSinSubestacion: lista.filter((x) => !x.s).length
  };
}

/** Totales por unidad de medida (Und, Kg, Mt…), cada una por separado, en el orden en que aparecen. */
function totalesPorUnidad(grupos) {
  const u = new Map();
  for (const g of grupos) {
    if (!(g.det.total > 0)) continue;
    const k = normal(g.unidad) || 'und';
    const x = u.get(k) || { unidad: g.unidad, total: 0, registrado: 0, porRegistrar: 0, accesorios: 0 };
    x.total = r3(x.total + g.det.total);
    x.registrado = r3(x.registrado + g.det.registrado);
    x.porRegistrar = r3(x.porRegistrar + g.det.porRegistrar);
    x.accesorios += 1;
    u.set(k, x);
  }
  return [...u.values()];
}

/**
 * Dónde se instaló cada accesorio que muestra la tabla.
 * @param {object}   p
 * @param {object[]} p.catalogo        filas del tablero ({ codigo, nombre, unidad, _calc:{ stock } })
 * @param {string[]} [p.codigos]       los códigos que deja ver el filtro de la tabla (sin él: todos)
 * @param {object[]} [p.movimientos]   y el resto, igual que `instalacionesDeItem`
 * @param {object}   [p.nexo]
 * @param {object[]} [p.parque]
 * @param {string}   [p.parqueEstado]
 */
export function instalacionesDeTodos({ catalogo, codigos, movimientos, nexo, parque, parqueEstado } = {}) {
  const vistos = new Set();
  const cat = [];
  for (const r of (Array.isArray(catalogo) ? catalogo : [])) {
    const c = r && txt(r.codigo);
    if (!c || vistos.has(c)) continue;
    vistos.add(c);
    cat.push(r);
  }
  const visibles = Array.isArray(codigos) ? new Set(codigos.map(txt)) : null;
  const items = visibles ? cat.filter((r) => visibles.has(txt(r.codigo))) : cat;

  const con = [];
  const sin = [];
  const sinCantidad = [];
  for (const item of items) {
    const stock = stockDeFila(item);
    const det = instalacionesDeItem({ codigo: txt(item.codigo), item, movimientos, nexo, parque, parqueEstado,
      egresadoTabla: stock.egresado == null ? undefined : stock.egresado });
    const g = { codigo: det.codigo, nombre: det.nombre, unidad: det.unidad, stock, det };
    if (det.total > 0 || (det.cuadre && !det.cuadre.cuadra)) con.push(g);   // un descuadre se muestra, no se esconde
    else if (!(stock.inicial > 0) && !(stock.ingresado > 0)) sinCantidad.push(g);
    else sin.push(g);
  }
  con.sort((a, b) => (b.det.total - a.det.total) || porCodigo(a, b));
  sin.sort(porCodigo);
  sinCantidad.sort(porCodigo);

  const conUnidades = con.filter((g) => g.det.total > 0);
  return {
    accesorios: cat.length,
    mostrados: items.length,
    filtrado: !!visibles && items.length !== cat.length,
    con,
    sin,
    sinCantidad,
    resumen: {
      conInstalaciones: conUnidades.length,
      ...transformadoresDistintos(conUnidades),
      porUnidad: totalesPorUnidad(conUnidades),
      // Accesorios con unidades que no dicen en qué transformador (sin matrícula, o por registrar sin ubicar).
      conSinUbicar: conUnidades.filter((g) => g.det.sinTransformador > 0 || g.det.sinDesglose > 0).length,
      //  · las que no dicen transformador salen al final de su tabla; las por registrar que un módulo de órdenes
      //    viejo no desglosa, solo en la nota del accesorio (no tienen fila): la pantalla lo dice distinto.
      conSinTransformador: conUnidades.filter((g) => g.det.sinTransformador > 0).length,
      conSinDesglose: conUnidades.filter((g) => g.det.sinDesglose > 0).length,
      descuadrados: con.filter((g) => g.det.cuadre && !g.det.cuadre.cuadra).map((g) => g.codigo),
      // ¿Todos los mostrados se pudieron comparar con −Egresos? (si la tabla no trae la cifra, no se dice que cuadra)
      comparados: [...con, ...sin, ...sinCantidad].every((g) => g.det.cuadre)
    }
  };
}
