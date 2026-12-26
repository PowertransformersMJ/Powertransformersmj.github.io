// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Cargabilidad SCADA · LECTURA de las curvas de un equipo con SUMA DE CIRCUITOS · 2026-10-24
// ──────────────────────────────────────────────────────────────
// Misma forma que `leerSeriesPunto` ({porMes: {AAAA-MM: {estado, serie?}}}) más el derivado de cada mes. Sin suma en la
// decisión de la fila devuelve EXACTAMENTE lo de `leerSeriesPunto` (las mismas lecturas, nada más). Con suma, lee el
// transformador y sus circuitos (con la caché de la sesión que ya existe) y compone cada MES COMPLETO con la misma función
// del importador, antes de cualquier recorte de rango: la cifra del mes sale igual en la lista y en el detalle.
//   · si la lectura de un circuito falla → ese mes queda «no se pudo leer» (el detalle ofrece «Reintentar»);
//   · si el documento de un circuito no existe → el nivel queda como hueco y su derivado en estado 'falta';
//   · el CANDADO de la lista rige también aquí: se lee el resumen GUARDADO del mes (la misma caché de la sesión) y, si su
//     derivado no vale (falta, otra firma, otra versión, medida del transformador distinta), el derivado del mes es ese
//     registro sin cifra aunque las curvas se puedan sumar; si esa lectura falla, el mes queda «no se pudo leer».
// Lo compuesto es una copia: nunca se modifica lo que guarda la caché. Solo getDoc por id (como siempre).
// Archivo NUEVO (L-102): importa solo `leerSeriesPunto` y `leerResumenMes` (ya publicadas) y el dominio nuevo.
// 2026-11-06: MEDIDA COMÚN de transformadores en paralelo (`decision.medida_comun`): cada mes leído sale con esos niveles
// en la parte de este transformador (÷ n o × su parte: corrientes con sus extras, P y Q; las tensiones no), sobre una COPIA (la caché de la
// sesión no se toca). Es el punto común de las curvas del detalle, la historia y la verificación de sobrecarga de la lista.
// Sin la marca, lo de siempre (sin suma: EXACTAMENTE lo de `leerSeriesPunto`).
// ══════════════════════════════════════════════════════════════

import { leerSeriesPunto, leerResumenMes } from './scada_carga.js';
import { especSuma, componerSerieMes } from '../domain/scada_carga_suma.js';
// Suma de circuitos DESDE un mes (2026-12-26): archivo NUEVO (L-102); sin `desde` en la decisión, la MISMA fila (nada cambia).
import { filaSumaDelMes } from '../domain/scada_carga_suma_desde.js';
import { analizarClaveHomologada, claveEfectiva } from '../domain/scada_carga_homologacion.js';
import { claveId } from '../domain/scada_carga_csv.js';
import { especMedidaComun, dividirSerie, dividirLectura } from '../domain/scada_carga_medida_comun.js';

/** La medida común de la fila SOLO si su clave es la del punto que se lee (si no, null: nada se divide). */
function medidaComunDe(fila, cid) {
  const mc = especMedidaComun(fila);
  if (!mc) return null;
  const k = analizarClaveHomologada(claveEfectiva(fila));
  return k && claveId(k.est, k.elem) === cid ? mc : null;
}

/**
 * Series de un equipo en varios meses, con sus niveles sumados si la homologación lo pide.
 * @param {string} cid     clave del punto del transformador
 * @param {string[]} meses 'AAAA-MM' que el catálogo tiene para ese punto
 * @param {object|null} fila  la fila de la homologación (con su decisión)
 * @param {{puntos?: object|null}} [op]  el catálogo de puntos (D5: otro transformador de la estación mide esa barra)
 * @returns {Promise<{porMes: Object<string, {estado: 'ok'|'no_existe'|'fallo', serie?: object, derivado?: Object<string, object>}>}>}
 */
export async function leerSeriesEquipo(cid, meses, fila, { puntos = null } = {}) {
  const spec = especSuma(fila);
  const mc = medidaComunDe(fila, cid);
  // Medida común sin suma: lo de `leerSeriesPunto` con sus niveles divididos (copia; la caché no se toca).
  if (mc && (!spec || spec.cid !== cid)) return dividirLectura(await leerSeriesPunto(cid, meses), mc);
  if (!spec || spec.cid !== cid) return leerSeriesPunto(cid, meses);
  const circuitos = [...new Set(Object.values(spec.porNivel).flatMap((x) => x.cids))];
  const [base, resumenes, ...otros] = await Promise.all([leerSeriesPunto(cid, meses), Promise.all(meses.map((m) => leerResumenMes(m))),
    ...circuitos.map((c) => leerSeriesPunto(c, meses))]);
  const porMes = {};
  meses.forEach((mes, i) => {
    const t = base.porMes[mes];
    if (!t || t.estado !== 'ok') { porMes[mes] = t; return; }
    // Un mes anterior al `desde` de la suma va con la medida propia: ni circuitos ni candado (sus lecturas no lo bloquean).
    const suya = especSuma(filaSumaDelMes(fila, mes));
    if (!suya) { porMes[mes] = mc ? dividirLectura({ porMes: { [mes]: t } }, mc).porMes[mes] : t; return; }
    const deMes = otros.map((o) => o.porMes[mes]);
    const rg = resumenes[i];
    if (deMes.some((x) => x && x.estado === 'fallo') || !rg || rg.estado === 'fallo') { porMes[mes] = { estado: 'fallo' }; return; }
    const series = Object.fromEntries(circuitos.map((c, k) => [c, deMes[k] && deMes[k].estado === 'ok' ? deMes[k].serie : null]));
    const guardadas = rg.estado === 'ok' && rg.datos && rg.datos.claves ? rg.datos.claves : {};
    const r = componerSerieMes({ mes, trafo: t.serie, circuitos: series, spec: suya, guardadas, puntos });
    porMes[mes] = { estado: 'ok', serie: mc ? dividirSerie(r.serie, mc) : r.serie, derivado: r.derivado };
  });
  return { porMes };
}
