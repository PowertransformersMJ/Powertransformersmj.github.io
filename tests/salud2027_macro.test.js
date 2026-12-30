// Salud de Activos 2027 · macroactividades (`ADR-268`). Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { macroactividades, SEGUIMIENTO } from '../assets/js/domain/salud2027_macro.js';

const uno = { DGA: 1, ADFQ: 1, EDAD: 1, FUR: 1, CRG: 1, PYT: 1, HER: 1 };
const por = (a) => a.map((x) => x.por);

describe('Salud 2027 · macroactividades', () => {
  test('sin condición no hay macroactividades', () => {
    assert.deepEqual(macroactividades(uno, {}), []);
    assert.deepEqual(macroactividades(uno, { condicion: null }), []);
  });
  test('condición 1: solo seguimiento PSM', () => {
    assert.deepEqual(macroactividades(uno, { condicion: 1 }), [SEGUIMIENTO[1]]);
  });
  test('condición 2 sin disparadores: solo seguimiento trimestral', () => {
    assert.deepEqual(macroactividades({ ...uno, EDAD: 5 }, { condicion: 2 }), [SEGUIMIENTO[2]]);
  });
  test('cada variable dispara lo suyo y dice por qué', () => {
    const a = macroactividades({ DGA: 5, ADFQ: 2, EDAD: 2, FUR: 4, CRG: 5, PYT: 1, HER: 3 },
      { condicion: 4, c2h2: 5, crgPct: 105.039, hallazgo: 'válvula con fuga' });
    assert.deepEqual(por(a), ['Seguimiento trimestral (condición 2 a 5)', 'C2H2 en 5', 'DGA 5', 'ADFQ 2', 'FUR 4', 'CRG 5 (105,0 %)', 'HER 3', 'Condición 4']);
    assert.match(a.find((x) => x.por === 'HER 3').que, /hallazgo: «válvula con fuga»/);
    assert.doesNotMatch(a.find((x) => x.por.startsWith('CRG')).que, /Aumento de capacidad/);
  });
  test('DGA 3 → muestreo trimestral; ADFQ 5 → regeneración; CRG 4 → refrigeración', () => {
    const a = macroactividades({ ...uno, DGA: 3, ADFQ: 5, CRG: 4 }, { condicion: 3, crgPct: 80 });
    assert.match(a.find((x) => x.por === 'DGA 3').que, /trimestral/);
    assert.match(a.find((x) => x.por === 'ADFQ 5').que, /Regeneración de aceite/);
    assert.match(a.find((x) => x.por === 'CRG 4 (80,0 %)').que, /refrigeración/);
    assert.equal(a.at(-1).por, 'Condición 3');
  });
  test('CRG sobre 110 % suma aumento de capacidad', () => {
    const a = macroactividades({ ...uno, CRG: 5 }, { condicion: 4, crgPct: 118.2 });
    assert.match(a.find((x) => x.por.startsWith('CRG 5')).que, /Aumento de capacidad/);
  });
  test('nota con decimales dispara por su entero más cercano y el porqué la dice entera (ADR-301)', () => {
    assert.deepEqual(por(macroactividades({ ...uno, ADFQ: 1.2, DGA: 1.45 }, { condicion: 1 })), ['Seguimiento PSM (condición 1)']);
    assert.ok(por(macroactividades({ ...uno, ADFQ: 4.2 }, { condicion: 2 })).includes('ADFQ 4'));
  });
  test('hallazgo con HER 1 → reparación de componentes', () => {
    const a = macroactividades(uno, { condicion: 2, hallazgo: 'Buchholz con óxido' });
    assert.equal(a[1].por, 'Hallazgo en fotos (HER 1)');
    assert.match(a[1].que, /Reemplazo o reparación de componentes defectuosos — «Buchholz con óxido»/);
  });
  test('PYT y condición 5', () => {
    assert.match(macroactividades({ ...uno, PYT: 4 }, { condicion: 5 }).find((x) => x.por === 'PYT 4').que, /Retrofit/);
    assert.match(macroactividades({ ...uno, PYT: 2 }, { condicion: 2 }).find((x) => x.por === 'PYT 2').que, /Actualización de tablero/);
    assert.match(macroactividades(uno, { condicion: 5 }).at(-1).que, /Propuesta a Plan de inversión/);
  });
});
