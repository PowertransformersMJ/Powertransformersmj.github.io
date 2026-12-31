// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Lo que enseña la pestaña Tendencia · dominio puro
// ──────────────────────────────────────────────────────────────
// Ordena lo que ya calculó `analisisTendencia` para poder verlo: la curva por
// conexión y con su fecha real, el valor frente a su umbral, el plan de acción de
// la unidad y su fila en la tabla del parque (99 §305).
//
// Aquí NO se califica nada: el veredicto sale de `pruebas_electricas_multinorma.js`
// y la acción de `pruebas_electricas_recomendaciones.js`. Los números de los
// umbrales salen de UMBRALES. Funciones puras, sin DOM ni Firestore. node --test.
// ══════════════════════════════════════════════════════════════

import { UMBRALES as U, ESTADOS } from './pruebas_electricas_semaforo.js';
import { segmentarPorCuerpo, codigoSeccion } from './pruebas_electricas_multinorma.js';
import { ordenarInformes, ordenInforme, etiquetaFecha } from './pruebas_electricas_bloques.js';
import { completarInforme, unirTand } from './pruebas_electricas_medicion.js';
import { familiaPrueba } from './pruebas_electricas_rotulos.js';
import { analisisTendencia, anotarCambios, cambiosAnoAno } from './pruebas_electricas_tendencia.js';
import { conexion, POR_CONEXION } from './pruebas_electricas_conexion.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** AAAAMMDD → año con decimales. Sin día, el centro del mes; sin mes, el centro del año. */
export function tiempo(orden) {
  const a = Math.floor(orden / 10000), m = Math.floor(orden / 100) % 100, d = orden % 100;
  if (!a) return null;
  return m ? a + (m - 1) / 12 + ((d || 15) - 1) / 372 : a + 0.5;
}

/* ─── La curva ────────────────────────────────────────────────── */

const NOMBRE = { delta: 'delta', estrella: 'estrella', otra: 'conexión sin indicar' };

/**
 * Las líneas de una prueba: una por conexión si el equipo se ensayó en varias, y un punto
 * por fecha (el peor) en cada una.
 * @param {object} m  elemento de `analisisTendencia`
 * @returns {Array<{id:string, nombre:string, puntos:Array<{t:number, x:*, y:number}>}>}
 */
export function lineasDe(m) {
  const puntos = (m.detalle || []).filter((p) => p.y != null && tiempo(p.orden) != null);
  const clave = (p) => (POR_CONEXION.has(m.key) ? conexion(p.config) : 'valor');
  const ids = ['delta', 'estrella', 'otra', 'valor'].filter((id) => puntos.some((p) => clave(p) === id));
  return ids.map((id) => {
    const porDia = new Map();
    for (const p of puntos.filter((q) => clave(q) === id)) {
      const u = porDia.get(p.orden);
      if (!u || (m.invertir ? p.y < u.y : p.y > u.y)) porDia.set(p.orden, p);
    }
    return { id, nombre: ids.length > 1 ? NOMBRE[id] : m.titulo, puntos: [...porDia.values()].map((p) => ({ t: tiempo(p.orden), x: p.x, y: p.y })).sort((a, b) => a.t - b.t) };
  });
}

/** Los cambios entre ensayos seguidos; con dos conexiones, los de cada una por aparte. */
export function cambiosDe(m, lineas) {
  if (lineas.length < 2) return [{ nombre: '', cambios: m.cambios || [] }];
  return lineas.map((l) => ({ nombre: l.nombre, cambios: cambiosAnoAno(l.puntos, m.invertir === true) })).filter((l) => l.cambios.length);
}

/* ─── El valor frente a su umbral ─────────────────────────────── */

const zona = (desde, hasta, nivel, texto) => ({ desde, hasta, nivel, texto });
const maximo = (inv, bad, u) => [
  zona(0, inv, 'g', `hasta ${inv}${u}`),
  zona(inv, bad ?? Infinity, 'o', 'investigar'),
  ...(bad != null ? [zona(bad, Infinity, 'r', `más de ${bad}${u}`)] : [])
];
const barra = (nombre, valor, unidad, zonas) => ({ nombre, valor, unidad, zonas });

/**
 * Las barras de umbral de una prueba: el valor vigente dentro de sus zonas. Vacío si no hay
 * con qué comparar (un buje sin placa, por ejemplo).
 * @param {object} m  elemento de `analisisTendencia`
 */
export function barrasUmbral(m) {
  const c = m.ctx || {}, v = num(m.vigente);
  const lista = {
    tand: () => [barra('', v, '%', maximo(m.guia, m.limite, '%'))],
    bushing: () => [
      barra('Capacitancia frente a la placa', num(c.dc1MaxPct), '%', maximo(U.bushing.dc1Pct, null, '%')),
      barra('Factor de potencia frente a la placa', num(c.fpRatioPlacaMax), ' veces', [
        zona(0, U.bushing.fpRatioInvestigar, 'g', `menos de ${U.bushing.fpRatioInvestigar} veces`),
        zona(U.bushing.fpRatioInvestigar, U.bushing.fpRatioRetirar, 'o', 'investigar'),
        zona(U.bushing.fpRatioRetirar, Infinity, 'r', `${U.bushing.fpRatioRetirar} veces: retirar`)])
    ],
    excitacion: () => [barra('Diferencia entre fases externas', v, '%', maximo(U.excitacion.limite, null, '%'))],
    relacion: () => {
      const r = [zona(0, U.relacion.limite, 'g', `hasta ${U.relacion.limite}%`), zona(U.relacion.limite, Infinity, 'r', 'fuera de norma')];
      const entre = Math.max(num(c.entreFasesPct) ?? -1, num(c.externasPct) ?? -1);
      return [barra('Contra la calculada', c.sinCalculada ? null : v, '%', r), barra('Entre fases', entre < 0 ? null : entre, '%', r)];
    },
    resistencia: () => [barra('Desbalance entre fases', v, '%', maximo(U.resistencia.limite, U.resistencia.satisfactorio, '%'))],
    aislamiento: () => [
      barra('Resistencia', v, ' GΩ', [zona(0, m.limite, 'o', `investigar: menos de ${m.limite}`), zona(m.limite, Infinity, 'g', `${m.limite} GΩ o más`)]),
      barra('Índice de polarización', num(c.ipMin), '', c.equipoNuevo
        ? [zona(0, U.aislamiento.ipMinimo, 'r', 'menos de 1'), zona(U.aislamiento.ipMinimo, Infinity, 'g', '1 o más')]
        : [zona(0, U.aislamiento.ipMinimo, 'r', 'menos de 1'), zona(U.aislamiento.ipMinimo, U.aislamiento.ipDudoso, 'a', `dudoso hasta ${U.aislamiento.ipDudoso}`), zona(U.aislamiento.ipDudoso, Infinity, 'g', 'aceptable')])
    ],
    nucleo: () => [barra('', v, ' MΩ', [zona(0, U.nucleo.minMohm, 'o', `investigar: menos de ${U.nucleo.minMohm}`), zona(U.nucleo.minMohm, Infinity, 'g', `${U.nucleo.minMohm} MΩ o más`)])],
    reactancia: () => [
      barra('Frente a la placa o entre fases', v, '%', maximo(U.reactancia.limite, null, '%')),
      barra('Cambio desde el ensayo anterior', num(c.cambioPct), '%', [zona(0, U.reactancia.sinCambio, 'g', `hasta ${U.reactancia.sinCambio}%`), zona(U.reactancia.sinCambio, U.reactancia.limite, 'a', 'vigilar'), zona(U.reactancia.limite, Infinity, 'o', 'investigar')])
    ],
    collar: () => [barra('', v, ' mW', maximo(U.collar.limite, null, ' mW'))]
  }[m.key];
  return (lista ? lista() : []).filter((b) => b.valor != null).map((b) => {
    // El tope de la barra deja ver la última zona y siempre alcanza al valor.
    const corte = Math.max(...b.zonas.map((z) => z.desde)), tope = Math.max(corte * 1.35, b.valor * 1.1);
    return { ...b, tope, zonas: b.zonas.map((z) => ({ ...z, hasta: Math.min(z.hasta, tope) })) };
  });
}

/* ─── La acción, en una línea ─────────────────────────────────── */

/** Qué hacer, en corto. Es la guía del tablero apoyada en la norma: el texto completo está
 * en `pruebas_electricas_recomendaciones.js`. */
export const ACCION_CORTA = Object.freeze({
  tand: { investigar: 'Repetir con bujes limpios y corregir a 20 °C; medir agua en el aceite.', rechaza: 'Buscar la causa: secado si es humedad, regeneración si es el aceite.' },
  bushing: { investigar: 'Repetir limpio, comparar las fases y medir más seguido.', rechaza: 'Repetir limpio para confirmar; retirar y reemplazar el buje.', verificar: 'Conseguir la placa de los bujes para poder calificarlos.' },
  excitacion: { investigar: 'Desmagnetizar y repetir; ver relación y resistencia de devanados.', rechaza: 'Solo si otra prueba lo confirma.', verificar: 'Confirmar el tipo de núcleo y la conexión del ensayo.' },
  relacion: { investigar: 'Repetir con las conexiones verificadas.', rechaza: 'Repetir con las conexiones verificadas; si se confirma, no energizar hasta aclararlo.' },
  resistencia: { investigar: 'Revisar montaje, temperatura y conexiones, y repetir.', rechaza: 'Planificar la intervención de la conexión o del cambiador.', verificar: 'Confirmar la lectura contra el informe.' },
  aislamiento: { investigar: 'Repetir con guarda y bujes limpios; medir tangente δ y agua en el aceite.', rechaza: 'No energizar: secado y nuevo ensayo.', verificar: 'Repetir y comparar con el ensayo anterior: el índice de polarización es dudoso.' },
  nucleo: { investigar: 'Repetir a 500 V CC y revisar contactos a tierra.', rechaza: 'Solo si se confirma otro punto a tierra.' },
  reactancia: { investigar: 'Repetir en la misma toma y contrastar con SFRA.', rechaza: 'Solo si SFRA confirma la deformación.' },
  collar: { investigar: 'Repetir con la superficie limpia y seca; medir el buje.', rechaza: 'Solo si la medida del buje lo confirma.' }
});

const cifra = (v) => String(+Number(v).toFixed(3));
const unidadDe = (m) => (m.unidad === '%' ? '%' : ` ${m.unidad}`);

/** Lo que piden las normas para el resultado vigente: «NETA e IEEE: investigar». */
function dicenNormas(m) {
  const c = segmentarPorCuerpo(m).filter((x) => x.estado.nivel > 0);
  if (c.length === 2 && c[0].estado === c[1].estado) return `NETA e IEEE: ${c[0].estado.etiqueta}`;
  return c.map((x) => `${x.id}: ${x.estado.etiqueta}`).join(' · ');
}

const RANGO = { correctiva: 0, predictiva: 1, diagnostica: 2, preventiva: 3 };

/**
 * La acción de una prueba en una línea: tipo, qué hacer y por qué.
 * @param {object} m  elemento de `analisisTendencia`
 */
export function accionCorta(m) {
  const a = m.accion, corta = ACCION_CORTA[m.key] || {}, nivel = m.estado ? m.estado.nivel : -1;
  const de = (tipo, etiqueta, clase, que, por) => ({ key: m.key, prueba: m.titulo, tipo, etiqueta, clase, que, por, nivel });
  const suya = (que, por) => de(a.tipo, a.etiqueta, a.clase, que, por);
  if (nivel >= ESTADOS.ROJO.nivel) return suya(corta.rechaza, dicenNormas(m));
  if (nivel === ESTADOS.NARANJA.nivel) return suya(corta.investigar, dicenNormas(m));
  if (m.porConfirmar) return suya('Confirmar en «Editar datos» el valor que se leyó sin IA.', 'Nadie ha confirmado la lectura');
  if (nivel === ESTADOS.AMBAR.nivel) return suya(corta.verificar || corta.investigar, dicenNormas(m) || 'Falta confirmar el dato');
  if (a.tipo === 'predictiva') {
    const pct = m.limite != null && m.vigente != null && !m.invertir ? `; va en ${Math.round(m.vigente / (m.guia ?? m.limite) * 100)}% del valor de investigar` : '';
    return suya('Repetir en las mismas condiciones para confirmar el cambio.', m.key === 'reactancia' ? `Cambió ${m.delta > 0 ? '+' : ''}${cifra(m.delta)}% desde el ensayo anterior` : `Aviso del tablero, no de la norma: desmejoró desde el ensayo anterior${pct}`);
  }
  if (a.tipo === 'diagnostica') return suya(m.key === 'relacion' ? 'Sacar la relación calculada de la placa y de la toma.' : 'Confirmar la medición y conseguir con qué compararla.', 'El informe no trae contra qué comparar');
  // Hoy cumple, pero un ensayo anterior no: esa lectura sigue sin explicar.
  if (m.previoMalo) {
    const p = m.previoMalo;
    return de('diagnostica', 'Diagnóstica', 'b-n', `Confirmar con el laboratorio la lectura de ${p.x}.`, `${p.y != null ? `Dio ${cifra(p.y)}${unidadDe(m)}` : 'Salió mal'} (${p.estado.etiqueta}) y después volvió a cumplir`);
  }
  return suya('Seguir el plan normal de ensayos.', 'Dentro de norma');
}

/** El plan de la unidad: primero lo más urgente y, al final, juntas las que solo siguen su rutina. */
export function planDeAccion(analisis) {
  const todas = analisis.map(accionCorta), rutina = todas.filter((a) => a.tipo === 'preventiva');
  const resto = todas.filter((a) => a.tipo !== 'preventiva').sort((a, b) => RANGO[a.tipo] - RANGO[b.tipo] || b.nivel - a.nivel);
  return rutina.length ? [...resto, { ...rutina[0], key: null, prueba: rutina.map((a) => a.prueba).join(' · ') }] : resto;
}

/* ─── Tangente δ, sección por sección ─────────────────────────── */

const LADO2 = { H: 'alta', L: 'baja' }, LADO3 = { H: 'alta', L: 'media', T: 'terciario' };
function nombreSeccion(code, tres) {
  const l = [...code.slice(1)].map((x) => (tres ? LADO3 : LADO2)[x]);
  if (l.some((x) => !x)) return '';
  return l.length === 1 ? `${l[0]} contra tierra` : `${l[0]} contra ${l[1]}`;
}
const kvDe = (t) => { const m = String(t).toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*kv/); return m ? Number(m[1].replace(',', '.')) : 0; };

// CLH es el mismo aislamiento que CHL, medido desde el otro lado: una sola curva para los dos.
const mismaSeccion = (c) => (/^C[HLT]{2}$/.test(c) ? `C${[...c.slice(1)].sort().join('')}` : c);

// Sección → FP (%) de un informe: la de mayor tensión de ensayo; lo corregido a mano manda.
function seccionesDe(inf, bloques) {
  const out = new Map();
  const u = unirTand((bloques || []).filter((b) => familiaPrueba(b) === 'tand'), inf.ano);
  for (const s of (u ? u.series : []).slice().sort((a, b) => kvDe(a.nombre) - kvDe(b.nombre))) {
    for (const p of s.puntos) if (!p.deOtro && !p.sinCorregir && num(p.y) != null) out.set(codigoSeccion(p.x), p.y);
  }
  const editadas = (inf.editados || []).map(String);
  for (const t of Array.isArray(inf.tand) ? inf.tand : []) {
    const mano = editadas.includes('tand') || editadas.includes(`tand:${t.code}`);
    if (num(t.valor_pct) != null && (!u || mano)) out.set(codigoSeccion(t.code), t.valor_pct);
  }
  return out;
}

/**
 * La evolución de cada sección de aislamiento (CH, CL, CHL…); las sumas (CH+CHL) no entran.
 * @param {Array} informes
 * @param {function(object):Array} bloquesDe  bloques ya leídos de un informe
 */
export function evolucionSecciones(informes, bloquesDe) {
  const series = new Map();
  for (const inf of ordenarInformes(informes)) {
    const x = etiquetaFecha(inf.fecha, inf.ano), t = tiempo(ordenInforme(x, inf.ano));
    if (t == null) continue;
    for (const [cod, y] of seccionesDe(inf, bloquesDe(inf))) {
      if (!/^C[HLT]{1,2}$/.test(cod)) continue;
      const c = mismaSeccion(cod);
      const l = series.get(c) || [], igual = l.find((p) => p.t === t);
      if (!igual) l.push({ t, x, y }); else if (y > igual.y) igual.y = y;
      series.set(c, l);
    }
  }
  const tres = [...series.keys()].some((c) => c.includes('T'));
  return [...series].map(([code, puntos]) => ({ code, nombre: nombreSeccion(code, tres), puntos }))
    .sort((a, b) => b.puntos[b.puntos.length - 1].y - a.puntos[a.puntos.length - 1].y);
}

/* ─── La fila de una unidad en la tabla del parque ────────────── */

/**
 * Deja los informes como los deja el tablero: completados con sus bloques y con el cambio de
 * la reactancia anotado. No toca los que recibe.
 * @param {Array} informes
 * @param {Map<string, object|null>} detalle  id → {bloques}; el que falta no se pudo leer
 * @param {number[]} kvs
 */
export function completarTodos(informes, detalle, kvs) {
  const docs = (informes || []).map((inf) => {
    const d = detalle.get(inf.id), base = { ...inf, sin_detalle: !detalle.has(inf.id) };
    return d && d.bloques && d.bloques.length ? completarInforme(base, d.bloques, kvs) : base;
  });
  anotarCambios(docs);
  return docs;
}

/**
 * @param {Array} informes  ya completados
 * @param {{kvs:number[], anoUnidad:(number|null)}} base
 * @param {object} estado  el estado vigente de la unidad (`estadoVigente`)
 */
export function filaParque(informes, base, estado) {
  const analisis = analisisTendencia(informes, base), docs = ordenarInformes(informes), ultimo = docs[docs.length - 1];
  const [primera] = planDeAccion(analisis);
  return {
    estado, n: docs.length, ultimo: ultimo ? etiquetaFecha(ultimo.fecha, ultimo.ano) : null,
    accion: primera || null,
    pruebas: Object.fromEntries(analisis.map((m) => [m.key, { estado: m.estado, valor: m.vigente, unidad: m.unidad, lineas: lineasDe(m), invertir: m.invertir }]))
  };
}

/** Primero la más comprometida: por estado, luego por acción y luego por serie. */
export const ordenParque = (a, b) => ((b.estado ? b.estado.nivel : -2) - (a.estado ? a.estado.nivel : -2))
  || ((a.accion ? RANGO[a.accion.tipo] : 9) - (b.accion ? RANGO[b.accion.tipo] : 9))
  || String(a.serie).localeCompare(String(b.serie));
