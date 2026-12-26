// Semáforo normativo de Pruebas Eléctricas: los valores FRONTERA de cada
// calificador, con la norma que los respalda (99 §285). Cambiar un número aquí
// exige cambiar la norma citada: si una prueba se rompe, es a propósito.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  ESTADOS, UMBRALES,
  calificarTanDelta, calificarExcitacion, calificarRelacion,
  calificarResistencia, calificarAislamiento, calificarCollar,
  calificarDrm, drmFueraDeReferencia,
  estadoGlobal
} from '../assets/js/domain/pruebas_electricas_semaforo.js';
import { evaluarMultiNorma } from '../assets/js/domain/pruebas_electricas_multinorma.js';

const VERDE = 'b-g', AMBAR = 'b-a', NARANJA = 'b-o', ROJO = 'b-r', NEUTRAL = 'b-n';

describe('calificarTanDelta (NETA Tabla 100.3 · IEEE Tabla 18)', () => {
  test('hasta 0.5 → dentro de norma', () => {
    assert.equal(calificarTanDelta(0).clase, VERDE);
    assert.equal(calificarTanDelta(0.5).clase, VERDE);
  });
  test('0.5–1.0 → investigar (ya no hay banda «normal» hasta 0.7)', () => {
    assert.equal(calificarTanDelta(0.51).clase, NARANJA);
    assert.equal(calificarTanDelta(0.7).clase, NARANJA);
    assert.equal(calificarTanDelta(1.0).clase, NARANJA);
  });
  test('más de 1.0 → fuera del límite de servicio', () => {
    assert.equal(calificarTanDelta(1.01).clase, ROJO);
    assert.equal(calificarTanDelta(2.5).clase, ROJO);
  });
  test('sin dato → neutral', () => {
    for (const v of [null, undefined, NaN]) assert.equal(calificarTanDelta(v).clase, NEUTRAL);
  });
});

describe('calificarExcitacion (IEEE p. 34: 10% entre fases externas)', () => {
  test('hasta 10 → dentro; más → investigar, nunca rojo', () => {
    assert.equal(calificarExcitacion(5.1).clase, VERDE);
    assert.equal(calificarExcitacion(10).clase, VERDE);
    assert.equal(calificarExcitacion(10.1).clase, NARANJA);
    assert.equal(calificarExcitacion(40).clase, NARANJA);
  });
  test('la magnitud de la corriente NO cambia el margen (el corte de 50 mA no está en la norma)', () => {
    assert.equal(calificarExcitacion(6, 30).clase, VERDE);
    assert.equal(calificarExcitacion(6, 60).clase, VERDE);
  });
  test('sin dato → neutral', () => assert.equal(calificarExcitacion(null).clase, NEUTRAL));
});

describe('calificarRelacion (±0.5%, NETA p. 50 · IEEE p. 33)', () => {
  test('hasta 0.5 en valor absoluto → dentro; más → fuera', () => {
    for (const v of [0, 0.4, -0.4, 0.45, 0.5, -0.5]) assert.equal(calificarRelacion(v).clase, VERDE, String(v));
    for (const v of [0.51, -0.6, 1.26]) assert.equal(calificarRelacion(v).clase, ROJO, String(v));
  });
});

describe('calificarResistencia (NETA 2% · IEEE hasta 5%)', () => {
  test('hasta 2 → dentro; 2–5 → investigar (NETA); más de 5 → fuera (IEEE)', () => {
    assert.equal(calificarResistencia(1.8).clase, VERDE);
    assert.equal(calificarResistencia(2).clase, VERDE);
    assert.equal(calificarResistencia(2.1).clase, NARANJA);
    assert.equal(calificarResistencia(5).clase, NARANJA);
    assert.equal(calificarResistencia(5.1).clase, ROJO);
  });
  test('lectura marcada «verificar» → ámbar aunque el número esté en rango', () => {
    assert.equal(calificarResistencia(1, true).clase, AMBAR);
    assert.equal(calificarResistencia(null, true).clase, AMBAR);
  });
  test('sin dato → neutral', () => assert.equal(calificarResistencia(null).clase, NEUTRAL));
});

describe('calificarAislamiento (NETA Tabla 100.5: 5 GΩ en más de 5 kV)', () => {
  test('5 GΩ exactos cumplen; por debajo → investigar', () => {
    assert.equal(calificarAislamiento(5).clase, VERDE);
    assert.equal(calificarAislamiento(4.99).clase, NARANJA);
    assert.equal(calificarAislamiento(0).clase, NARANJA);
  });
  test('el mínimo depende de la tensión del devanado', () => {
    assert.equal(calificarAislamiento(1, 1).clase, VERDE);
    assert.equal(calificarAislamiento(0.05, 0.1).clase, NARANJA);
  });
  test('sin dato → neutral', () => assert.equal(calificarAislamiento(null).clase, NEUTRAL));
});

describe('calificarCollar (0.1 W = 100 mW, NETA p. 50 · IEEE p. 60)', () => {
  test('hasta 100 mW → dentro; más → investigar', () => {
    for (const v of [0, 80, 99, 100]) assert.equal(calificarCollar(v).clase, VERDE, String(v));
    for (const v of [100.1, 150]) assert.equal(calificarCollar(v).clase, NARANJA, String(v));
  });
  test('sin dato → neutral', () => assert.equal(calificarCollar(null).clase, NEUTRAL));
});

describe('calificarDrm (ninguna norma fija tiempos: nunca verde ni rojo)', () => {
  test('dentro de la referencia 40–70 ms → solo comparar', () => {
    assert.equal(calificarDrm(56, 66), ESTADOS.COMPARATIVO);
    assert.equal(calificarDrm(40, 70), ESTADOS.COMPARATIVO);
    assert.equal(calificarDrm(56, null), ESTADOS.COMPARATIVO);
  });
  test('fuera de la referencia → se avisa, pero no cambia el color ni el estado global', () => {
    assert.equal(calificarDrm(39, 60), ESTADOS.COMPARATIVO);
    assert.equal(calificarDrm(null, 71), ESTADOS.COMPARATIVO);
    assert.deepEqual([[39, 60], [null, 71], [40, 70], [null, null]].map(([a, b]) => drmFueraDeReferencia(a, b)), [true, true, false, false]);
  });
  test('sin datos → neutral', () => {
    assert.equal(calificarDrm(null, null).clase, NEUTRAL);
    assert.equal(calificarDrm(undefined, undefined).clase, NEUTRAL);
  });
});

describe('estadoGlobal (peor prueba define el estado del informe)', () => {
  test('toma el peor estado, ignorando neutrales', () => {
    assert.equal(estadoGlobal({ tand: ESTADOS.VERDE, relacion: ESTADOS.NARANJA, collar: ESTADOS.NEUTRAL }).clase, NARANJA);
  });
  test('rojo domina sobre todo', () => {
    assert.equal(estadoGlobal({ tand: ESTADOS.ROJO, relacion: ESTADOS.AMBAR, collar: ESTADOS.VERDE }).clase, ROJO);
  });
  test('todo neutral o vacío → neutral', () => {
    assert.equal(estadoGlobal({ a: ESTADOS.NEUTRAL }).clase, NEUTRAL);
    assert.equal(estadoGlobal({}).clase, NEUTRAL);
    assert.equal(estadoGlobal(null).clase, NEUTRAL);
  });
  test('una prueba comparativa no aprueba ni tapa a las que sí califican', () => {
    assert.equal(estadoGlobal({ drm: ESTADOS.COMPARATIVO }), ESTADOS.COMPARATIVO);
    assert.equal(estadoGlobal({ drm: ESTADOS.COMPARATIVO, tand: ESTADOS.VERDE }), ESTADOS.VERDE);
    assert.equal(estadoGlobal({ drm: ESTADOS.COMPARATIVO, tand: ESTADOS.ROJO }), ESTADOS.ROJO);
  });
});

describe('UMBRALES congelados: cada número, con su norma', () => {
  test('los límites son los de NETA ATS-2025 e IEEE C57.152-2013', () => {
    assert.equal(UMBRALES.tand.guia, 0.5);               // NETA 100.3 · IEEE Tabla 18
    assert.equal(UMBRALES.tand.limite, 1.0);             // IEEE Tabla 18
    assert.equal(UMBRALES.bushing.dfpPlacaPct, 50);      // NETA D.5
    assert.equal(UMBRALES.bushing.dc1Pct, 5);            // NETA D.5 · IEEE 7.3.3
    assert.equal(UMBRALES.bushing.fpRatioInvestigar, 1.5); // IEEE 7.3.3
    assert.equal(UMBRALES.bushing.fpRatioRetirar, 3);    // IEEE 7.3.3
    assert.equal(UMBRALES.excitacion.limite, 10);        // IEEE 7.2.11.1.1
    assert.equal(UMBRALES.relacion.limite, 0.5);         // NETA D.3 · IEEE 7.2.10.4
    assert.equal(UMBRALES.resistencia.limite, 2);        // NETA D.8 · IEEE 7.2.7
    assert.equal(UMBRALES.resistencia.satisfactorio, 5); // IEEE 7.2.7
    assert.equal(UMBRALES.aislamiento.minGohm, 5);       // NETA 100.5
    assert.equal(UMBRALES.aislamiento.ipMinimo, 1.0);    // NETA D.2 · IEEE 7.2.13.4
    assert.equal(UMBRALES.collar.limite, 100);           // NETA D.5 · IEEE 7.3.3
  });
  test('no quedan los números sin norma del tablero viejo', () => {
    assert.equal(UMBRALES.tand.normal, undefined);
    assert.equal(UMBRALES.excitacion.corrienteUmbralMA, undefined);
    assert.equal(UMBRALES.excitacion.deltaAltaCorriente, undefined);
  });
});

describe('las dos vías de calificar no se separan', () => {
  const barrido = (max, n = 400) => Array.from({ length: n + 1 }, (_, i) => +(max * i / n).toFixed(4));
  const casos = [
    ['tand', calificarTanDelta, barrido(2), {}],
    ['excitacion', calificarExcitacion, barrido(20), { forma: 'HLH' }],
    ['relacion', calificarRelacion, barrido(2), {}],
    ['resistencia', calificarResistencia, barrido(10), {}],
    ['aislamiento', calificarAislamiento, barrido(20), {}],
    ['collar', calificarCollar, barrido(200), {}]
  ];
  for (const [familia, calificar, valores, ctx] of casos) {
    test(`${familia}: el valor suelto da lo mismo que el peor de NETA e IEEE`, () => {
      for (const v of valores) {
        assert.equal(calificar(v), evaluarMultiNorma(familia, v, ctx).consolidado, `${familia} ${v}`);
      }
    });
  }
});
