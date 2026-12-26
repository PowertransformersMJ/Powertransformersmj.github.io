// Mínimo NETA de aislamiento por clase de tensión (domain/pruebas_electricas_schema.js).
// Dominio puro. node --test.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { minNetaGohm, kvAT } from '../assets/js/domain/pruebas_electricas_schema.js';

describe('minNetaGohm · NETA ATS-2025, Tabla 100.5 (p. 240), aislamiento líquido', () => {
  test('son tres filas: hasta 600 V, hasta 5 kV y más de 5 kV', () => {
    assert.equal(minNetaGohm(0.4), 0.1);
    assert.equal(minNetaGohm(0.6), 0.1);
    assert.equal(minNetaGohm(0.601), 1);
    assert.equal(minNetaGohm(5), 1);
    assert.equal(minNetaGohm(5.001), 5);
  });
  test('por encima de 5 kV el mínimo NO crece con la clase (la escalera de 15 a 30 GΩ no tiene norma)', () => {
    for (const kv of [13.8, 34.5, 66, 110, 220]) assert.equal(minNetaGohm(kv), 5, `${kv} kV`);
  });
  test('sin tensión → null', () => {
    assert.equal(minNetaGohm(null), null);
    assert.equal(minNetaGohm(undefined), null);
  });
});

describe('kvAT · tensión AT desde el texto de placa', () => {
  test('toma el MAYOR valor (AT)', () => {
    assert.equal(kvAT('110 / 34.5 / 13.8 kV'), 110);
    assert.equal(kvAT('34.5 / 13.8 kV'), 34.5);
  });
  test('un solo valor', () => {
    assert.equal(kvAT('115 kV'), 115);
  });
  test('vacío o sin números → null', () => {
    assert.equal(kvAT(''), null);
    assert.equal(kvAT(null), null);
    assert.equal(kvAT('sin datos'), null);
  });
});
