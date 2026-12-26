// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Recomendaciones / sugerencias de diagnóstico · dominio puro
// ──────────────────────────────────────────────────────────────
// Cuando el veredicto NO es un aprobado limpio (normas que divergen, valor fuera
// de rango, dato sospechoso/faltante o sin umbral duro), el tablero deja una
// SUGERENCIA accionable para investigar / determinar el estado del transformador,
// conforme a la skill `pruebas-electricas/*/references/04-diagnostico.md` +
// `_conocimiento/{diagnostico-integrado-bateria,gestion-mantenimiento-predictivo}.md`.
//
// Principio rector (batería integrada): un solo hallazgo = INVESTIGAR; dos o más
// CONVERGENTES = diagnóstico. El motor predictivo es la TENDENCIA, no el valor
// puntual (IEEE C57.152). Funciones puras, sin DOM. node --test.
// ══════════════════════════════════════════════════════════════

import { ESTADOS, UMBRALES } from './pruebas_electricas_semaforo.js';

// Por familia: recomendación según el nivel del veredicto consolidado.
// aprueba (verde) · investigar (ámbar/naranja) · rechaza (rojo) · faltante (sin dato).
const RECOMENDACIONES = Object.freeze({
  tand: {
    aprueba: 'Dentro de norma; registrar FP₂₀ por modo (CH/CL/CHL), capacitancia y T como baseline. Re-ensayo rutinario (1–3 años).',
    investigar: 'Repetir con bujes limpios; medir IR/PI y agua en aceite (D1533); correr tip-up si falta; correlacionar con DGA y comparar histórico antes de escalar.',
    rechaza: 'FP₂₀ por encima del límite de servicio (1.0%): tratar según causa (secado si humedad, regeneración si aceite); si persiste, inspección interna.',
    faltante: 'Estabilizar T antes de corregir (usar factor del fabricante); verificar el modo GST/UST correcto antes de concluir.'
  },
  bushing: {
    aprueba: 'Dentro de norma; registrar FP₂₀, C1 y C2 como baseline y seguir la TENDENCIA de C1 (lo decisivo). Re-ensayo rutinario.',
    investigar: 'Capacitancia C1 a más de 5% de la placa, FP a más de 50% de la placa (NETA) o desde 1.5 veces (IEEE), o falta el dato de placa: conseguir la placa, repetir limpio, comparar fases homólogas, correr DGA y acortar el intervalo; planificar el reemplazo si la deriva se confirma.',
    rechaza: 'FP de 3 veces o más el de placa: IEEE C57.152 §7.3.3 (p. 60) pide retirar el buje de servicio. Repetir limpio para confirmar y reemplazarlo; un buje que falla puede arrastrar al transformador.',
    faltante: 'Superficie sucia/húmeda (salinidad del Caribe) sube el FP por fuga externa: limpiar y repetir; verificar el cableado del tap (C1/C2).'
  },
  excitacion: {
    aprueba: 'Patrón 2+1 sano; registrar I_exc por fase/TAP y tensión de prueba como baseline.',
    investigar: 'Desmagnetizar y repetir (magnetismo residual es el falso positivo #1); confirmar el tipo de núcleo y la conexión del ensayo; medir TTR y resistencia de devanados — la excitación anómala SOLA solo es "investigar", se vuelve espira en corto al converger con TTR>0.5% y/o R desbalanceada en la misma fase.',
    rechaza: 'Espira en corto / defecto de núcleo confirmado por convergencia: no energizar; inspección interna / reparación.',
    faltante: 'Medir a la misma tensión que el dato de fábrica y desmagnetizar antes (sobre todo tras prueba DC).'
  },
  relacion: {
    aprueba: 'Dentro de ±0.5% (NETA e IEEE); registrar relación teórica, %dev por fase/TAP y desfase como baseline.',
    investigar: 'Repetir con conexiones verificadas y núcleo desmagnetizado; medir excitación y R de devanados; si la desviación es uniforme en las 3 fases con el mismo signo, recalcular la relación teórica (factor √3 del grupo) — puede ser dato de placa, no falla.',
    rechaza: 'Repetir con conexiones verificadas y núcleo desmagnetizado, y confirmar la relación teórica (grupo de conexión, factor √3, toma). Si las tres fases se apartan igual, puede ser el dato de placa o un devanado de baja con tomas (IEEE C57.152, p. 33) y no una falla. Si se aparta una sola fase, o la desviación se confirma, tratarlo como espira en corto o devanado abierto: no energizar hasta aclararlo con excitación y resistencia.',
    faltante: 'Confirmar el grupo de conexión y la tensión declarada antes de concluir.'
  },
  resistencia: {
    aprueba: 'Desbalance dentro de norma; registrar Rs por fase/TAP, T de medida y Ts como baseline.',
    investigar: 'Verificar montaje Kelvin (4 hilos) y estabilización térmica; corregir a la misma Ts; reapretar conexiones accesibles; correlacionar con TTR, excitación y termografía bajo carga; comparar histórico.',
    rechaza: 'Devanado abierto / espira en corto / contacto del conmutador degradado: planificar intervención (reapriete u overhaul del LTC) o inspección interna.',
    faltante: 'La lectura "fluye" al inicio por inductancia: esperar estabilización y registrar la T del devanado; corriente de prueba ≤10% de la nominal (NETA; IEEE admite hasta 15%); verificar el montaje Kelvin antes de condenar una fase.'
  },
  aislamiento: {
    aprueba: 'Por encima del mínimo de NETA; IEEE le da más peso a la comparación con fábrica o con el ensayo anterior. Registrar IR₂₀, PI/DAR y T como baseline de tendencia.',
    investigar: 'Repetir con bujes limpios y terminal de guarda; medir FP/tan δ y agua en aceite (D1533); corregir a 20 °C y comparar con fábrica y con el ensayo anterior — acortar intervalo y vigilar tendencia.',
    rechaza: 'Índice de polarización por debajo de 1.0: no energizar; secado (vacío/calor) y reensayo; si persiste, inspección interna.',
    faltante: 'PI/DAR requiere la curva 30 s / 1 min / 10 min; verificar T estabilizada (top-oil) y la tensión de prueba según la tensión del devanado (NETA Tabla 100.5).'
  },
  nucleo: {
    aprueba: 'Aislamiento del núcleo dentro de norma; registrar el valor y la temperatura, y compararlo con el de fábrica.',
    investigar: 'Repetir a 500 V CC con la puesta a tierra del núcleo desconectada; comparar con fábrica y con el ensayo anterior; revisar humedad y posibles contactos entre núcleo, herrajes y tanque; correr DGA (una segunda puesta a tierra calienta el aceite).',
    rechaza: 'Núcleo puesto a tierra por un segundo punto: ubicar el contacto e intervenir antes de volver a servicio.',
    faltante: 'Medir núcleo–tierra a 500 V CC con la puesta a tierra del núcleo desconectada y anotar el resultado en MΩ.'
  },
  reactancia: {
    aprueba: 'Dentro de 3% (NETA e IEEE); guardar el valor por fase: es la referencia para ver si un cortocircuito movió los devanados.',
    investigar: 'Más de 3%: repetir en la toma de la placa y con la misma conexión; comparar las tres fases y el ensayo anterior; correlacionar con SFRA y con la capacitancia de los devanados, que confirman si hubo desplazamiento.',
    rechaza: 'Deformación de devanados confirmada por SFRA o capacitancia: no energizar; inspección interna.',
    faltante: 'Hace falta la impedancia de placa en la misma toma o las tres lecturas por fase; sin eso no hay contra qué comparar.'
  },
  collar: {
    aprueba: 'Pérdidas del collar dentro de norma; registrar como baseline del buje.',
    investigar: 'Pérdidas > 100 mW (0.1 W, NETA e IEEE): repetir con superficie limpia y seca; comparar entre bujes; correr FP/C1 del buje y DGA.',
    rechaza: 'Pérdidas muy altas: planificar reemplazo del buje y revisar riesgo asociado.',
    faltante: 'Verificar el montaje del collar y la limpieza de la superficie antes de concluir.'
  },
  drm: {
    aprueba: 'Registrar tiempos y curva por paso como baseline y comparar con el próximo ensayo.',
    investigar: 'Tiempo de transición fuera de la referencia (40–70 ms, por confirmar con el fabricante): pedir el dato del conmutador, comparar con el ensayo anterior y revisar contactos y resistencias de transición.',
    rechaza: 'Discontinuidad en la transición: no operar el conmutador bajo carga; inspección del cambiador.',
    faltante: 'Ni NETA ni IEEE fijan tiempos: comparar la curva y los tiempos con el ensayo de fábrica y con el anterior, y pedir al fabricante el dato del conmutador.'
  },
  sfra: {
    faltante: 'Ni NETA ni IEEE dan un número: comparar la curva con la de referencia (fábrica o ensayo anterior), con la misma toma y conexión, y entre fases. Una diferencia se confirma con reactancia de dispersión y capacitancia de devanados.'
  },
  dfr: {
    faltante: 'Ninguna de las dos normas da un número para la curva: comparar con el ensayo anterior y estimar la humedad del papel con el programa del equipo, a la temperatura medida.'
  },
  _generico: {
    aprueba: 'Dentro de norma; registrar el valor como baseline y mantener el seguimiento periódico (la tendencia manda sobre el valor puntual).',
    investigar: 'Resultado marginal o normas divergentes: correlacionar con las pruebas convergentes de la batería, comparar contra el histórico y acortar el intervalo de re-ensayo.',
    rechaza: 'Fuera de norma: priorizar según criticidad del activo × severidad; planificar la acción correctiva e inspección dirigida.',
    faltante: 'Dato insuficiente o sospechoso: confirmar la medición (método, temperatura, montaje) antes de emitir un veredicto.'
  }
});

function nivelDe(estado) {
  if (!estado || estado.nivel == null || estado.nivel < 0) return 'faltante';
  if (estado.nivel === 0) return 'aprueba';
  if (estado.nivel >= ESTADOS.ROJO.nivel) return 'rechaza';
  return 'investigar';
}

// Tipo de acción de mantenimiento por nivel de veredicto (taxonomía CBM/PdM):
//   aprueba → PREVENTIVA (rutina programada, prevenir antes del problema)
//   investigar → PREDICTIVA (basada en condición/tendencia, anticipar la falla)
//   rechaza → CORRECTIVA (corregir una falla ya presente)
//   faltante → DIAGNÓSTICA (confirmar la medición antes de concluir)
const TIPO_ACCION = Object.freeze({
  aprueba:    { tipo: 'preventiva',  etiqueta: 'Preventiva',  clase: 'b-g' },
  investigar: { tipo: 'predictiva',  etiqueta: 'Predictiva',  clase: 'b-a' },
  rechaza:    { tipo: 'correctiva',  etiqueta: 'Correctiva',  clase: 'b-r' },
  faltante:   { tipo: 'diagnostica', etiqueta: 'Diagnóstica', clase: 'b-n' }
});

// Cumple entre fases, pero el informe no trae contra qué comparar la relación.
const TEXTO_SIN_CALCULADA = 'Las fases coinciden entre sí (±0.5%), pero falta la relación calculada: sacarla de las tensiones de placa y de la toma para saber si cumple.';
// Solo la subió la tendencia: ninguna norma fija ese salto, así que se dice.
const TEXTO_DESMEJORA = 'Sigue dentro de norma, pero desmejoró frente a los ensayos anteriores (aviso del tablero, no un límite de norma): repetir la medición en las mismas condiciones para confirmarlo y acortar el intervalo.';

const faltaCalculada = (familia, nivel, ctx) => familia === 'relacion' && nivel === 'aprueba' && !!ctx.sinCalculada;

function textoNivel(familia, nivel, divergen) {
  const set = RECOMENDACIONES[familia] || RECOMENDACIONES._generico;
  let txt = set[nivel] || RECOMENDACIONES._generico[nivel];
  if (divergen && nivel !== 'faltante') {
    txt = `Las normas divergen — prima el criterio más conservador. ${txt}`;
  }
  return txt;
}

/**
 * Recomendación de diagnóstico para una prueba según su veredicto consolidado.
 * @param {string} familia
 * @param {{estado:object, divergen?:boolean, sinCalculada?:boolean}} ctx  estado consolidado + si las
 *   normas divergen + si a la relación le falta la calculada
 * @returns {string}
 */
export function recomendarPrueba(familia, ctx = {}) {
  const nivel = nivelDe(ctx.estado);
  return faltaCalculada(familia, nivel, ctx) ? TEXTO_SIN_CALCULADA : textoNivel(familia, nivel, ctx.divergen);
}

/**
 * Acción de mantenimiento CLASIFICADA (predictiva/preventiva/correctiva/diagnóstica)
 * para una prueba, sensible a la TENDENCIA: una prueba verde pero que EMPEORA
 * notablemente (≥5% relativo informe a informe; >3% en reactancia, IEEE) sube a PREDICTIVA (vigilar la
 * deriva, IEEE C57.152: la tendencia manda sobre el valor puntual). Marca
 * `relevante` los cambios que merecen resalte (fuera de norma, marginal, o deriva).
 * @param {string} familia
 * @param {{estado:object, tendencia?:string, delta?:number, divergen?:boolean, sinCalculada?:boolean}} ctx
 * @returns {{tipo:string, etiqueta:string, clase:string, relevante:boolean, texto:string}}
 */
export function accionPrueba(familia, ctx = {}) {
  let nivel = nivelDe(ctx.estado);
  // La reactancia tiene su propio límite de cambio entre ensayos: más de 3 % es
  // significativo (IEEE §7.2.12.5, p. 44).
  const cambio = Math.abs(Number(ctx.delta) || 0);
  const empeoraFuerte = ctx.tendencia === 'empeora' && (familia === 'reactancia' ? cambio > UMBRALES.reactancia.limite : cambio >= 5);
  // Una reactancia sin placa no tiene veredicto, pero su cambio sí lo juzga IEEE.
  const soloTendencia = empeoraFuerte && (nivel === 'aprueba' || (nivel === 'faltante' && familia === 'reactancia'));
  const sinCalculada = !soloTendencia && faltaCalculada(familia, nivel, ctx);
  if (soloTendencia) nivel = 'investigar';
  const t = TIPO_ACCION[sinCalculada ? 'faltante' : nivel];
  return {
    tipo: t.tipo,
    etiqueta: t.etiqueta,
    clase: t.clase,
    relevante: nivel === 'rechaza' || nivel === 'investigar',
    texto: sinCalculada ? TEXTO_SIN_CALCULADA
      : soloTendencia && familia !== 'reactancia' ? TEXTO_DESMEJORA : textoNivel(familia, nivel, ctx.divergen)
  };
}

export { RECOMENDACIONES, TIPO_ACCION };
