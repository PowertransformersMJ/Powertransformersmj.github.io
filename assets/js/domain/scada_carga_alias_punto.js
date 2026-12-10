// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Cargabilidad SCADA · ALIAS DE PUNTO: medir un transformador con un RECONECTADOR (dominio puro) · `99 §253`
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-10, «sí, usa los reconectadores para los dos»): cuando el punto homologado de un
// transformador está muerto (su bahía marca 0 A) pero el reconectador de ese circuito sí mide, las CORRIENTES del
// reconectador se escriben como las del punto homologado, en su nivel, y reemplazan a las muertas.
// El SCADA exporta el reconectador bajo el CIRCUITO, sin tensión («/<circuito>/<estación>/<reconectador>/I R/…»), y el
// lector solo acepta filas «/<estación>/<kV>/<elemento>/…»: sin este alias, esas filas se descartan («sin nivel»).
// Reglas:
//   · solo CORRIENTES (I R, I S, I T): el reconectador trae P, Q y U en cero; se queda lo que el punto ya traía;
//   · el DESTINO debe ser un punto de la homologación vigente (no retirado, no «no usar»), con su estación y su nivel;
//   · el ORIGEN no puede ser ningún punto de la homologación (lo escondería) y no se repite;
//   · con fecha «desde» (AAAA-MM-DD, la del encabezado del archivo): antes de esa fecha no se toca nada;
//   · desde esa fecha, en cada variable que el reconectador trae, la fila del punto homologado SE QUITA y la del
//     reconectador toma su lugar (como el alias con «desde» de `99 §205`); si el archivo no trae el reconectador, la del
//     punto queda tal cual;
//   · lo aplica solo el paquete preparado (después de relevos y alias de elemento). La página vuelve a validar el
//     manifiesto contra la homologación vigente antes de leer el paquete.
// Funciones PURAS. Archivo NUEVO (L-102). Sin nombres reales (salen del Excel de la homologación, fuera del repo).
// ══════════════════════════════════════════════════════════════════════════════

import { normalizarTexto, nivelDe, fechaDeEncabezado } from './scada_carga_csv.js';
import { analizarClaveHomologada, claveEfectiva } from './scada_carga_homologacion.js';

/** Variables que se pasan: solo corrientes. */
const ES_CORRIENTE = /^i\s*[rst]$/i;
const tok = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** «AAAA-MM-DD» que existe en el calendario. */
function fechaValida(f) {
  const m = String(f).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/**
 * Valida la lista contra la homologación. Lanza un Error con texto llano.
 * @param {Array<{origenEst: string, origenElem: string, destino: string, nivel: string, desde: string}>} lista
 *        destino = clave homologada «/Estación/Elemento»; nivel = '13.8kV' (o '34.5kV', …)
 * @param {Object<string, object>} filas  filas de la homologación (como en validarAlias)
 * @returns {Array<{origenEst, origenElem, destino, nivel, desde}>} limpios
 */
export function validarAliasPunto(lista, filas) {
  const vigentes = new Set(); const puntos = new Set();
  for (const f of Object.values(filas || {})) {
    if (f.retirada || (f.decision && f.decision.tipo === 'no_usar')) continue;
    for (const t of [f.clave_excel, claveEfectiva(f)]) {
      const k = analizarClaveHomologada(t);
      if (!k) continue;
      vigentes.add(normalizarTexto(k.est) + '/' + normalizarTexto(k.elem));
      puntos.add(normalizarTexto(k.est) + '/' + normalizarTexto(k.elem));
    }
  }
  const out = [];
  for (const x of lista || []) {
    const oe = tok(x.origenEst); const ol = tok(x.origenElem); const de = tok(x.destino); const nv = tok(x.nivel); const ds = tok(x.desde);
    const donde = 'Alias de punto ' + oe + '/' + ol + '→' + de;
    if (!oe || !ol || !de || !nv || !ds) throw new Error(donde + ': faltan el origen, el destino, el nivel o la fecha «desde».');
    if (!nivelDe(nv)) throw new Error(donde + ': el nivel «' + nv + '» no es una tensión conocida (escriba, p. ej., 13.8kV).');
    if (!fechaValida(ds)) throw new Error(donde + ': la fecha «desde» se escribe AAAA-MM-DD y debe existir (llegó «' + ds + '»).');
    const k = analizarClaveHomologada(de);
    if (!k) throw new Error(donde + ': el destino se escribe como en la homologación, «/Estación/Elemento».');
    if (!vigentes.has(normalizarTexto(k.est) + '/' + normalizarTexto(k.elem))) throw new Error(donde + ': «' + de + '» no es un punto vigente de la homologación.');
    if (puntos.has(normalizarTexto(oe) + '/' + normalizarTexto(ol))) throw new Error(donde + ': el origen ya es un punto homologado; el alias lo escondería.');
    if (out.some((y) => normalizarTexto(y.origenEst) === normalizarTexto(oe) && normalizarTexto(y.origenElem) === normalizarTexto(ol))) {
      throw new Error(donde + ': hay dos alias de punto para el mismo origen.');
    }
    if (out.some((y) => normalizarTexto(y.destino) === normalizarTexto(de))) throw new Error(donde + ': dos orígenes para el mismo destino.');
    out.push({ origenEst: oe, origenElem: ol, destino: de, nivel: nv, desde: ds });
  }
  return out;
}

/**
 * Reescribe las corrientes de cada reconectador como las del punto homologado y quita las del punto en esas variables.
 * @param {string} texto  un archivo del exporte (encabezado + filas)
 * @param {Array} lista   ya validada
 * @returns {{texto: string, renombradas: number, reemplazadas: number}}
 */
export function aplicarAliasPunto(texto, lista) {
  const t = String(texto || '');
  const nada = { texto: t, renombradas: 0, reemplazadas: 0 };
  if (!lista || !lista.length) return nada;
  const lineas = t.split('\n');
  const cab = fechaDeEncabezado(String(lineas[0] || '').replace(/^﻿/, ''));
  if (!cab.ok) return nada;
  const A = lista.filter((x) => cab.fecha >= x.desde).map((x) => {
    const k = analizarClaveHomologada(x.destino);
    return { oEst: normalizarTexto(x.origenEst), oElem: normalizarTexto(x.origenElem), dEst: normalizarTexto(k.est), dElem: normalizarTexto(k.elem),
      dEstTxt: String(k.est).trim(), dElemTxt: String(k.elem).trim(), nivel: nivelDe(x.nivel), nivelTxt: tok(x.nivel) };
  });
  if (!A.length) return nada;
  const partes = lineas.map((l, i) => {
    if (i === 0) return null;
    const coma = l.indexOf(',');
    const segs = coma < 0 ? null : l.slice(0, coma).split('/');
    return segs && segs.length >= 6 ? { coma, segs, est: normalizarTexto(segs[1]), elem: normalizarTexto(segs[3]), variable: tok(segs[4]) } : null;
  });
  // 1.ª pasada: qué variables de cada destino trae el archivo por el reconectador.
  const traidas = new Set();
  for (let i = 1; i < lineas.length; i++) {
    const p = partes[i];
    const x = p && ES_CORRIENTE.test(p.variable) ? A.find((y) => y.oEst === p.est && y.oElem === p.elem) : null;
    if (x) traidas.add(x.dEst + '|' + x.nivel + '|' + x.dElem + '|' + p.variable.toLowerCase());
  }
  // 2.ª pasada: quitar las filas del destino reemplazadas y renombrar las del reconectador.
  const out = [lineas[0]];
  let renombradas = 0; let reemplazadas = 0;
  for (let i = 1; i < lineas.length; i++) {
    const p = partes[i];
    if (p) {
      const d = A.find((y) => y.dEst === p.est && y.dElem === p.elem);
      if (d && traidas.has(d.dEst + '|' + nivelDe(p.segs[2]) + '|' + d.dElem + '|' + p.variable.toLowerCase())) { reemplazadas++; continue; }
      const x = ES_CORRIENTE.test(p.variable) ? A.find((y) => y.oEst === p.est && y.oElem === p.elem) : null;
      if (x) {
        const segs = p.segs.slice();
        segs[1] = x.dEstTxt; segs[2] = x.nivelTxt; segs[3] = x.dElemTxt;
        out.push(segs.join('/') + lineas[i].slice(p.coma));
        renombradas++;
        continue;
      }
    }
    out.push(lineas[i]);
  }
  return { texto: out.join('\n'), renombradas, reemplazadas };
}
