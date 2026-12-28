// PRUEBAS ELÉCTRICAS 2027: lectura del tablero, aislamiento y menú. Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COL_PLAN_PE2027, MAX_BYTES, leerPlan, prepararParaMostrar, altoPedido } from '../assets/js/domain/plan_pruebas_2027.js';

const kpi = (t, v, s) => `<div class="kpi"><div class="kt">${t}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`;
const tablero = (extra = '') => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Plan Predictivo 2027 — FICTICIO</title></head><body>
<section class="panel" id="p0"><div class="kpis">${kpi('Plan base', '$1,5 M', 'x')}${kpi('Plan completo', '$2,5 M', 'y')}${kpi('Pruebas eléctricas', '3 <small>obligatorias</small>', '4 en total · $1,0 M')}${kpi('Termografías', '7', '5 anuales')}</div></section>${extra}</body></html>`;

describe('PRUEBAS ELÉCTRICAS 2027 · lectura', () => {
  test('saca los totales de la pestaña General y guarda el HTML tal cual', () => {
    const p = leerPlan(tablero());
    assert.deepEqual(p.resumen, { base: '$1,5 M', completo: '$2,5 M', pruebas: 4, termografias: 7 });
    assert.equal(p.html, tablero()); assert.equal(p.version, 1);
  });
  test('rechaza otro HTML, uno sin totales y uno que no cabe en Firestore', () => {
    assert.throws(() => leerPlan('<title>Otra cosa</title>'), /no es el tablero/);
    assert.throws(() => leerPlan('<title>Plan Predictivo 2027</title><section id="p0"></section>'), /totales/);
    assert.throws(() => leerPlan(tablero('ñ'.repeat(MAX_BYTES / 2))), /tope/);
  });
});

describe('PRUEBAS ELÉCTRICAS 2027 · aislamiento', () => {
  test('la política sin red va antes que todo y el guion del alto al final', () => {
    const h = prepararParaMostrar(tablero('<script>1</script>'));
    assert.match(h, /<head><meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
    assert.ok(h.indexOf('sgmPlanAlto') > h.indexOf('<script>1</script>')); assert.equal((h.match(/sgmPlanAlto/g) || []).length, 1);
  });
  test('el iframe NO lleva allow-same-origin y solo oye a su propia ventana', () => {
    const t = readFileSync('assets/js/ui/pruebas-2027/app.js', 'utf8');
    assert.match(t, /setAttribute\('sandbox', 'allow-scripts'\)/);
    assert.match(t, /e\.source !== marco\.contentWindow/);
  });
  test('el alto pedido se acota y lo raro se ignora', () => {
    assert.equal(altoPedido({ sgmPlanAlto: 1200.2 }), 1201); assert.equal(altoPedido({ sgmPlanAlto: 1e9 }), 60000);
    assert.equal(altoPedido({ sgmPlanAlto: 'x' }), 0); assert.equal(altoPedido(null), 0);
  });
});

describe('PRUEBAS ELÉCTRICAS 2027 · menú, reglas y repositorio público', () => {
  test('el menú lo llama por su nombre y las reglas cubren la colección', () => {
    assert.match(readFileSync('assets/js/aqua-shell.js', 'utf8'), /pages\/pruebas-electricas-2027\.html[^\n]*PRUEBAS ELÉCTRICAS 2027<\/a>/);
    assert.ok(readFileSync('firestore.rules', 'utf8').includes(`match /${COL_PLAN_PE2027}/{id}`));
  });
  test('ni la página ni el código traen datos del plan', () => {
    for (const f of ['pages/pruebas-electricas-2027.html', 'assets/js/ui/pruebas-2027/app.js', 'assets/js/domain/plan_pruebas_2027.js']) {
      assert.doesNotMatch(readFileSync(f, 'utf8'), /T\d[A-Z]?-[AM]\/[AM]-[A-Z]{3}|\$\s?\d+,\d M|41\d{8}/, f);
    }
  });
});
