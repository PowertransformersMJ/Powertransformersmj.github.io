// Evaluación por norma (domain/pruebas_electricas_multinorma.js). Cada prueba se
// evalúa contra NETA y contra IEEE POR SEPARADO; el resultado es el más estricto y
// lo que ninguna de las dos cuantifica solo se compara (99 §285).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluarMultiNorma, segmentarPorCuerpo, conteoPorCuerpo, metricaPrueba, contextoPrueba,
  deltaExternas, formaExcitacion, fasesABC, CRITERIOS_MULTINORMA, CUERPOS, ORDEN_CUERPOS
} from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';

const porCuerpo = (familia, valor, ctx) => {
  const ev = evaluarMultiNorma(familia, valor, ctx);
  const [neta, ieee] = segmentarPorCuerpo(ev);
  return { neta: neta.estado, ieee: ieee.estado, resultado: ev.consolidado, divergen: ev.divergen };
};
const { VERDE, AMBAR, NARANJA, ROJO, NEUTRAL } = ESTADOS;

describe('catálogo: todo criterio se puede buscar en el papel', () => {
  const familias = Object.keys(CRITERIOS_MULTINORMA);
  test('cubre las doce pruebas del tablero', () => {
    assert.deepEqual([...familias].sort(), ['aislamiento', 'bushing', 'collar', 'dfr', 'drm', 'excitacion', 'nucleo', 'reactancia', 'relacion', 'resistencia', 'sfra', 'tand']);
  });
  test('cada criterio es de NETA o de IEEE, con cláusula y página', () => {
    for (const f of familias) {
      for (const o of CRITERIOS_MULTINORMA[f]) {
        assert.ok(ORDEN_CUERPOS.includes(o.cuerpo), `${f}: cuerpo ${o.cuerpo}`);
        if (f === 'drm' && o.cuerpo === 'IEEE') continue; // IEEE no trae esa prueba: no hay página que citar
        assert.match(o.clausula, /^(§7\.|Anexo )/, f);
        assert.match(o.pagina, /^p\. \d+/, f);
      }
    }
  });
  test('cada prueba muestra las dos normas, en el mismo orden', () => {
    for (const f of familias) {
      assert.deepEqual(segmentarPorCuerpo(evaluarMultiNorma(f, null)).map((c) => [c.id, c.opticas.length > 0]), [['NETA', true], ['IEEE', true]], f);
    }
  });
  test('ningún criterio cita una fuente que no sea esas dos ediciones', () => {
    const texto = JSON.stringify(familias.map((f) => evaluarMultiNorma(f, 1, {}).opticas));
    assert.doesNotMatch(texto, /industria|Doble|MO\.00418|IEEE (Std )?62|C57\.19|CIGRE|por clase \(/i);
    assert.equal(CUERPOS.NETA.nombre, 'ANSI/NETA ATS-2025');
    assert.equal(CUERPOS.IEEE.nombre, 'IEEE C57.152-2013');
  });
  test('sin valor, ninguna prueba sale aprobada', () => {
    for (const f of familias) assert.equal(evaluarMultiNorma(f, null, {}).consolidado, NEUTRAL, f);
  });
});

describe('tan δ', () => {
  test('0.30% → cumple las dos', () => {
    assert.deepEqual(porCuerpo('tand', 0.30), { neta: VERDE, ieee: VERDE, resultado: VERDE, divergen: false });
  });
  test('0.5135% → las dos mandan a investigar: no divergen', () => {
    assert.deepEqual(porCuerpo('tand', 0.5135), { neta: NARANJA, ieee: NARANJA, resultado: NARANJA, divergen: false });
  });
  test('1.2% → IEEE lo saca de servicio y ese es el resultado', () => {
    assert.deepEqual(porCuerpo('tand', 1.2), { neta: NARANJA, ieee: ROJO, resultado: ROJO, divergen: false });
  });
});

describe('resistencia de devanados: el caso en que las normas se separan', () => {
  test('0.58% → cumple las dos', () => {
    assert.deepEqual(porCuerpo('resistencia', 0.58), { neta: VERDE, ieee: VERDE, resultado: VERDE, divergen: false });
  });
  test('2.5% → NETA investiga, IEEE lo acepta: divergen y manda NETA', () => {
    assert.deepEqual(porCuerpo('resistencia', 2.5), { neta: NARANJA, ieee: AMBAR, resultado: NARANJA, divergen: true });
  });
  test('6% → fuera también para IEEE', () => {
    assert.deepEqual(porCuerpo('resistencia', 6), { neta: NARANJA, ieee: ROJO, resultado: ROJO, divergen: false });
  });
});

describe('relación de transformación', () => {
  test('1.26% → fuera en las dos', () => {
    assert.deepEqual(porCuerpo('relacion', 1.26), { neta: ROJO, ieee: ROJO, resultado: ROJO, divergen: false });
  });
});

describe('aislamiento: el mínimo es de NETA; IEEE compara', () => {
  test('5 GΩ exactos en 110 kV cumplen el mínimo de NETA; IEEE no califica el GΩ', () => {
    assert.deepEqual(porCuerpo('aislamiento', 5, { minClase: 5 }), { neta: VERDE, ieee: NEUTRAL, resultado: VERDE, divergen: false });
  });
  test('4.9 GΩ → investigar', () => {
    assert.equal(porCuerpo('aislamiento', 4.9).resultado, NARANJA);
  });
  test('devanado de baja: el mínimo baja y el rótulo lo dice', () => {
    const ev = evaluarMultiNorma('aislamiento', 0.2, { minClase: 0.1 });
    assert.equal(ev.consolidado, VERDE);
    assert.equal(ev.opticas[0].umbral, '≥ 0.1 GΩ (devanado de hasta 600 V)');
  });
  test('índice de polarización: escala de IEEE y mínimo de NETA', () => {
    const ip = (ipMin) => { const r = porCuerpo('aislamiento', 8, { ipMin }); return [r.neta, r.ieee]; };
    assert.deepEqual(ip(0.9), [ROJO, ROJO]);
    assert.deepEqual(ip(1.05), [VERDE, NARANJA]);
    assert.deepEqual(ip(1.2), [VERDE, AMBAR]);
    assert.deepEqual(ip(1.6), [VERDE, VERDE]);
  });
});

describe('excitación: patrón (NETA) y diferencia entre externas (IEEE)', () => {
  test('patrón típico y externas parejas → cumple las dos, con cualquier corriente', () => {
    assert.deepEqual(porCuerpo('excitacion', 6, { forma: 'HLH' }), { neta: VERDE, ieee: VERDE, resultado: VERDE, divergen: false });
  });
  test('externas a más de 10% → investigar en las dos', () => {
    assert.deepEqual(porCuerpo('excitacion', 12, { forma: 'HLH' }), { neta: NARANJA, ieee: NARANJA, resultado: NARANJA, divergen: false });
  });
  test('patrón distinto del típico → verificar el núcleo y la conexión, no «defecto»', () => {
    for (const forma of ['LHL', 'similares']) {
      const ev = evaluarMultiNorma('excitacion', 3, { forma });
      assert.equal(ev.consolidado, AMBAR, forma);
      assert.match(ev.opticas[0].nota, /tipo de núcleo y conexión/);
    }
  });
  test('sin las tres fases, NETA queda sin calificar e IEEE sigue', () => {
    assert.deepEqual(porCuerpo('excitacion', 3, { forma: null }), { neta: NEUTRAL, ieee: VERDE, resultado: VERDE, divergen: false });
  });
  test('la diferencia es entre A y C sobre la mayor; la central no cuenta', () => {
    assert.equal(deltaExternas({ A: 20, B: 12, C: 18 }), 10);
    assert.equal(deltaExternas({}, [20, 12, 18]), 10); // sin rótulos: las dos mayores
    assert.equal(deltaExternas({ A: 20 }, [20]), null);
  });
  test('forma del patrón', () => {
    assert.equal(formaExcitacion({ A: 20, B: 12, C: 19 }), 'HLH');
    assert.equal(formaExcitacion({ A: 12, B: 20, C: 13 }), 'LHL');
    assert.equal(formaExcitacion({ A: 12, B: 13, C: 14 }), 'similares');
    assert.equal(formaExcitacion({}, [20, 12, 19]), 'HLH');
    assert.equal(formaExcitacion({}, [20, 12]), null);
    assert.deepEqual(fasesABC(['Fase A', 'B', 'fase c'], [1, 2, 3]), { A: 1, B: 2, C: 3 });
  });
});

describe('bujes: cada uno contra SU placa', () => {
  const placa = (o) => ({ dfpPlacaMaxPct: 10, fpRatioPlacaMax: 1.1, dc1MaxPct: 1, dc1AumentoMaxPct: 1, ...o });
  test('cerca de su placa → cumple, aunque el FP absoluto pase de 0.5%', () => {
    assert.deepEqual(porCuerpo('bushing', 0.64, placa()), { neta: VERDE, ieee: VERDE, resultado: VERDE, divergen: false });
  });
  test('FP 1.82 veces la placa → investigar en las dos', () => {
    assert.deepEqual(porCuerpo('bushing', 0.64, placa({ dfpPlacaMaxPct: 82, fpRatioPlacaMax: 1.82 })), { neta: NARANJA, ieee: NARANJA, resultado: NARANJA, divergen: false });
  });
  test('FP 3 veces la placa → IEEE pide retirarlo', () => {
    assert.equal(porCuerpo('bushing', 0.9, placa({ dfpPlacaMaxPct: 200, fpRatioPlacaMax: 3 })).resultado, ROJO);
  });
  test('capacitancia: NETA mira la diferencia, IEEE solo el aumento', () => {
    assert.deepEqual(porCuerpo('bushing', 0.3, placa({ dc1MaxPct: 6, dc1AumentoMaxPct: -6 })), { neta: NARANJA, ieee: VERDE, resultado: NARANJA, divergen: true });
    assert.deepEqual(porCuerpo('bushing', 0.3, placa({ dc1MaxPct: 6, dc1AumentoMaxPct: 6 })), { neta: NARANJA, ieee: NARANJA, resultado: NARANJA, divergen: false });
  });
  test('sin FP de placa → verificar, nunca un verde', () => {
    const ev = evaluarMultiNorma('bushing', 0.3, { dc1MaxPct: 1 });
    assert.equal(ev.consolidado, AMBAR);
    assert.ok(ev.opticas.some((o) => /no trae FP de placa/.test(o.nota)));
  });
});

describe('pruebas comparativas (DRM, SFRA, DFR): nunca aprueban ni rechazan', () => {
  test('con cualquier valor quedan sin veredicto', () => {
    for (const f of ['drm', 'sfra', 'dfr']) {
      const ev = evaluarMultiNorma(f, 55, {});
      assert.equal(ev.consolidado, NEUTRAL, f);
      assert.ok(ev.opticas.every((o) => o.evaluable === false), f);
    }
  });
});

describe('conteoPorCuerpo: cuántas mediciones cumple cada norma', () => {
  test('separa los dos cuerpos', () => {
    const [neta, ieee] = conteoPorCuerpo([0.5, 2.5, 6].map((v) => evaluarMultiNorma('resistencia', v)));
    assert.deepEqual([neta.total, neta.cumplen, neta.vigilar, neta.investigar, neta.fuera], [3, 1, 0, 2, 0]);
    assert.deepEqual([ieee.total, ieee.cumplen, ieee.vigilar, ieee.investigar, ieee.fuera], [3, 1, 1, 0, 1]);
  });
  test('sin mediciones no inventa conteos', () => {
    assert.deepEqual(conteoPorCuerpo([]).map((c) => [c.id, c.total]), [['NETA', 0], ['IEEE', 0]]);
  });
});

describe('metricaPrueba y contextoPrueba: el peor caso y sus datos', () => {
  const inf = {
    tand: [{ valor_pct: 0.2 }, { valor_pct: 0.51 }],
    excitacion: { delta_ext_pct: 3, fases: [{ fase: 'A', valor: 20 }, { fase: 'B', valor: 12 }, { fase: 'C', valor: 19.4 }] },
    relacion: [{ desviacion_pct: -1.26 }, { desviacion_pct: 0.21 }],
    resistencia: [{ delta_max_pct: 0.58 }, { delta_max_pct: 0.11 }, { delta_max_pct: 9, no_medido: true }],
    aislamiento: [{ gohm: 6.0 }, { gohm: 5.0 }],
    collar: { max_mw: 40 },
    bushing: { fp_max_pct: 0.6, dfp_placa_max_pct: 12, fp_ratio_placa_max: 1.12, dc1_max_pct: 2, dc1_aumento_max_pct: -2 },
    ip_min: 1.4
  };
  test('tan δ = máx · relación = máx |desv| · resistencia = máx medido · aislamiento = mín', () => {
    assert.equal(metricaPrueba('tand', inf), 0.51);
    assert.equal(metricaPrueba('excitacion', inf), 3);
    assert.equal(metricaPrueba('relacion', inf), 1.26);
    assert.equal(metricaPrueba('resistencia', inf), 0.58);
    assert.equal(metricaPrueba('aislamiento', inf), 5.0);
    assert.equal(metricaPrueba('collar', inf), 40);
    assert.equal(metricaPrueba('bushing', inf), 0.6);
  });
  test('familia sin dato → null', () => {
    assert.equal(metricaPrueba('tand', {}), null);
    assert.equal(metricaPrueba('aislamiento', { aislamiento: [] }), null);
    assert.equal(metricaPrueba('tand', null), null);
  });
  test('el contexto trae placa del buje, forma del patrón e índice de polarización', () => {
    assert.deepEqual(contextoPrueba('bushing', inf), { kvs: [], kvAT: null, dfpPlacaMaxPct: 12, fpRatioPlacaMax: 1.12, dc1MaxPct: 2, dc1AumentoMaxPct: -2, sinFpPlaca: 0, sinC1Placa: 0 });
    assert.equal(contextoPrueba('excitacion', inf).forma, 'HLH');
    const { minClase, ipMin } = contextoPrueba('aislamiento', inf, { minClase: 5 });
    assert.deepEqual([minClase, ipMin], [5, 1.4]);
  });
});
