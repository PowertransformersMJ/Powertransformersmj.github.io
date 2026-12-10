// Cargabilidad SCADA · orden por defecto: PRIMERO los de sobrecarga sostenida en cualquier devanado (`99 §250`, pedido del
// Ingeniero 2026-12-09: «deben aparecer de primeros los que presentan sobrecarga sostenida en cualquiera de sus devanados»).
// Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ordenarFilas } from '../assets/js/domain/scada_carga_vista.js';

const fila = (matricula, clase, pct, extra = {}) => ({ matricula, clase, pct, ...extra });
const FILAS = [
  fila('F-110-SIN', 'firme', 110),                                  // cifra alta, sin sostenida
  fila('F-97-SOST', 'firme', 97.1, { sobrecargaSostenida: true }),  // como Mamonal: cifra bajo 100 % con sostenida
  fila('P-120-SOST', 'provisional', 120, { sobrecargaProvisional: true }),
  fila('F-105-SOST', 'firme', 105, { sobrecargaSostenida: true }),
  fila('F-90-ANTES', 'firme', 90, { sobrecargaAnterior: { pct: 123.7 } }),
  fila('P-130-SIN', 'provisional', 130),
  fila('N-CIRC', 'nulo', null, { sobrecarga: { tipo: 'circuito' } }),
  fila('N-NADA', 'nulo', null)
];

describe('Orden por defecto: sobrecarga sostenida primero (`99 §250`)', () => {
  test('arriba todos los de sostenida (firmes, luego provisionales, luego sin cifra); abajo el resto con su orden de siempre', () => {
    assert.deepEqual(ordenarFilas(FILAS).map((x) => x.matricula),
      ['F-105-SOST', 'F-97-SOST', 'F-90-ANTES', 'P-120-SOST', 'N-CIRC', 'F-110-SIN', 'P-130-SIN', 'N-NADA']);
  });
  test('otra columna elegida manda sola (no agrupa por sostenida)', () => {
    assert.deepEqual(ordenarFilas(FILAS, 'matricula', 'asc').map((x) => x.matricula).slice(0, 3), ['F-105-SOST', 'F-110-SIN', 'F-90-ANTES']);
  });
  test('sin ninguna sostenida queda idéntico al orden de antes (firmes > provisionales > nulos, cifra desc)', () => {
    const sin = [fila('A', 'provisional', 99), fila('B', 'firme', 80), fila('C', 'nulo', null), fila('D', 'firme', 95)];
    assert.deepEqual(ordenarFilas(sin).map((x) => x.matricula), ['D', 'B', 'A', 'C']);
  });
  test('copia nueva: no reordena la lista original', () => {
    const copia = [...FILAS]; ordenarFilas(FILAS); assert.deepEqual(FILAS, copia);
  });
});
