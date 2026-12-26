// Criterios por norma (99 §285): los límites que se dibujan los pone el catálogo
// NETA/IEEE y no la IA; los cálculos entre fases y contra placa; las fichas
// publicadas coinciden con el código; y no vuelven los rótulos sin norma.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { conCriterios, criterioDe, familiaCriterio, minimoAislamiento } from '../assets/js/domain/pruebas_electricas_criterios.js';
import {
  desbalanceFases, desbalancePorDevanado, soloAislamiento, ipMinimo, contextoBloque, derivarBushing
} from '../assets/js/domain/pruebas_electricas_bloques.js';
import { CRITERIOS_MULTINORMA, evaluarMultiNorma, segmentarPorCuerpo } from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { calificarPrueba } from '../assets/js/ui/pruebas/semaforo.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';
import { criteriosPorNormaHtml, celdaCuerpoHtml, citaHtml } from '../assets/js/ui/pruebas/normas-html.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const uno = (b, kv = 110) => conCriterios({ bloques: [b] }, kv).bloques[0];
const serie = (nombre, ys) => ({ nombre, puntos: ys.map((y, i) => ({ x: i + 1, y })) });

describe('conCriterios: la norma manda sobre los límites que traiga la IA', () => {
  test('tan δ: guía 0.5 y límite 1.0', () => {
    const b = uno({ prueba: 'tan_delta', limite: 0.7, guia: 0.3, series: [serie('10 kV', [0.2])] });
    assert.deepEqual([b.guia, b.limite], [0.5, 1]);
  });
  test('bujes: sin línea absoluta, se juzgan contra su placa', () => {
    const b = uno({ prueba: 'bushing', limite: 0.7, guia: 0.5, series: [serie('FP', [0.3])] });
    assert.deepEqual([b.guia, b.limite], [null, null]);
  });
  test('resistencia: desbalance 2% aunque la IA diga 5%', () => {
    const b = uno({ prueba: 'resistencia_devanados', limite_desbalance: 5, series: [serie('Fase A', [1]), serie('Fase B', [1])] });
    assert.equal(b.limite_desbalance, 2);
  });
  test('aislamiento: 5 GΩ a 110 kV, en la unidad del bloque', () => {
    const b = (unidad, y) => uno({ prueba: 'aislamiento', unidad, limite: 30, series: [serie('1 min', [y])] });
    assert.equal(b('GΩ', 8).limite, 5);
    assert.equal(b('MΩ', 8000).limite, 5000);
    assert.equal(b('GΩ', 8).calif, undefined);
    assert.equal(b('MΩ', 4000).calif, 'investigar');
    assert.equal(b('GΩ', 8).invertir, true);
  });
  test('un bloque de índices (IP, DAR) no recibe el mínimo en GΩ', () => {
    assert.equal(uno({ prueba: 'aislamiento', unidad: '', limite: 1, series: [serie('IP', [1.4])] }).limite, null);
  });
  test('DRM y pruebas sin norma: la línea queda rotulada como del informe', () => {
    assert.equal(uno({ prueba: 'drm', limite: 70, series: [] }).limite_origen, 'informe');
    assert.equal(uno({ prueba: 'dga', limite: 100, series: [] }).limite_origen, 'informe');
    assert.equal(uno({ prueba: 'dga', series: [] }).limite_origen, undefined);
  });
  test('no toca el bloque original', () => {
    const b = { prueba: 'tand', limite: 9, series: [] };
    uno(b);
    assert.equal(b.limite, 9);
  });
  test('familias por sinónimo', () => {
    assert.equal(familiaCriterio('Relación de transformación'), 'relacion');
    assert.equal(familiaCriterio('bushing_c1'), 'bushing');
    assert.equal(familiaCriterio('dga'), null);
    assert.equal(criterioDe(null), null);
    assert.equal(minimoAislamiento(null), 5);
  });
});

describe('desbalance entre fases', () => {
  const ABC = ['Fase A', 'Fase B', 'Fase C'];
  test('excitación: solo las externas; resistencia: máximo menos mínimo', () => {
    assert.equal(desbalanceFases('excitacion', ABC, [20, 12, 18]), 10);
    assert.equal(+desbalanceFases('resistencia', ABC, [98, 100, 102]).toFixed(6), 4);
    // Relación: entre la mayor y la menor (NETA mira bobinas adyacentes), no contra el promedio.
    assert.equal(+desbalanceFases('relacion', ABC, [100, 101, 102]).toFixed(6), 2);
    assert.equal(desbalanceFases('resistencia', ABC, [1, null, null]), null);
  });
  test('en barras se compara dentro de cada devanado, nunca entre devanados', () => {
    const items = [['MT-A', 100], ['MT-B', 101], ['BT-A', 5], ['BT-B', 5.05]].map(([label, value]) => ({ label, value }));
    assert.equal(+desbalancePorDevanado('resistencia', items).toFixed(3), 0.995);
  });
});

describe('aislamiento: el GΩ no se mezcla con los índices', () => {
  const b = { prueba: 'aislamiento', unidad: 'MΩ', series: [serie('Aislamiento 1 min', [8000, 6000]), serie('IP (10/1 min)', [1.4, 1.2]), serie('DAR', [1.1])] };
  test('quita IP y DAR y pasa a GΩ', () => {
    const s = soloAislamiento(b);
    assert.deepEqual(s.series.map((x) => x.puntos.map((p) => p.y)), [[8, 6]]);
    assert.equal(s.unidad, 'GΩ');
  });
  test('el menor índice de polarización llega al contexto', () => {
    assert.equal(ipMinimo([b]), 1.2);
    assert.equal(contextoBloque('aislamiento', b, { minClase: 5 }).ipMin, 1.2);
    assert.equal(ipMinimo([]), null);
  });
  test('una serie cuyo nombre contiene «ip» dentro de otra palabra no es un índice', () => {
    assert.equal(ipMinimo([{ prueba: 'aislamiento', series: [serie('Equipo principal', [7])] }]), null);
  });
});

describe('derivarBushing: contra la placa de cada buje', () => {
  const buje = (extra, y = 0.5) => derivarBushing([{ prueba: 'bushing', unidad: '%', series: [{ nombre: 'FP', puntos: [{ x: 'H1', y, extra }] }] }]);
  test('peor FP, relación y capacitancia con signo', () => {
    const r = buje({ 'Tan δ placa (%)': 0.25, 'Cap. placa C1 (pF)': 400, 'Cap. medida C1 (pF)': 376 });
    assert.deepEqual([r.fp_max_pct, r.fp_ratio_placa_max, r.dfp_placa_max_pct, r.dc1_max_pct, r.dc1_aumento_max_pct], [0.5, 2, 100, 6, -6]);
  });
  test('sin placa no se inventan campos', () => {
    const r = buje({});
    assert.equal(r.fp_max_pct, 0.5);
    assert.equal('fp_ratio_placa_max' in r, false);
    assert.equal('dfp_placa_max_pct' in r, false);
  });
  test('una capacitancia en pF no se toma como FP', () => {
    assert.equal(derivarBushing([{ prueba: 'bushing', unidad: 'pF', series: [serie('C1', [412])] }])?.fp_max_pct ?? null, null);
  });
});

describe('la matriz y la pantalla separan NETA e IEEE', () => {
  test('calificarPrueba trae el veredicto de cada norma', () => {
    const r = calificarPrueba('resistencia', { resistencia: [{ delta_max_pct: 2.5 }] });
    assert.equal(r.estado, ESTADOS.NARANJA);
    assert.deepEqual(r.cuerpos.map((c) => [c.id, c.estado.etiqueta]), [['NETA', ESTADOS.NARANJA.etiqueta], ['IEEE', ESTADOS.AMBAR.etiqueta]]);
  });
  test('el HTML dice norma, cláusula y página de cada criterio', () => {
    const html = criteriosPorNormaHtml(segmentarPorCuerpo(evaluarMultiNorma('tand', 0.6)));
    for (const t of ['ANSI/NETA ATS-2025', 'IEEE C57.152-2013', 'p. 50 y 236', 'p. 51']) assert.ok(html.includes(t), t);
    assert.ok(html.indexOf('NETA') < html.indexOf('IEEE C57.152'));
  });
  test('los textos se escapan', () => {
    assert.doesNotMatch(citaHtml({ clausula: '<img>', pagina: 'p. 1' }), /<img>/);
    const [neta] = segmentarPorCuerpo(evaluarMultiNorma('tand', 0.6));
    assert.match(celdaCuerpoHtml(neta, true), /&gt;|≤/);
  });
});

describe('fichas docs/pruebas: dicen lo mismo que el código', () => {
  const dir = join(RAIZ, 'docs', 'pruebas');
  const fichas = readdirSync(dir).filter((f) => /^\d\d-.*\.json$/.test(f)).map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))]);
  test('hay una por prueba del catálogo', () => {
    assert.deepEqual(fichas.map(([, j]) => j.prueba).sort(), Object.keys(CRITERIOS_MULTINORMA).sort());
  });
  for (const [f, j] of fichas) {
    test(`${f}: normas y resumen salen del catálogo`, () => {
      const cuerpos = segmentarPorCuerpo(evaluarMultiNorma(j.prueba, null));
      const esperado = cuerpos.flatMap((n) => n.opticas.map((o) => ({
        norma: [o.norma, o.pagina].filter(Boolean).join(' · '), umbral: o.umbral, tipo: o.evaluable ? 'califica' : 'solo compara' })));
      assert.deepEqual(j.criterio_y_umbrales.normas_multinorma, esperado);
      assert.equal(j.criterio_y_umbrales.criterio_scorecard, cuerpos.map((n) => `${n.id}: ${n.opticas[0].umbral}`).join(' — '));
    });
  }
});

describe('no vuelven los rótulos sin norma', () => {
  const archivos = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? archivos(p) : [p]; });
  const fuentes = [
    ...archivos(join(RAIZ, 'assets/js/ui/pruebas')), ...archivos(join(RAIZ, 'docs/pruebas')),
    ...['semaforo', 'multinorma', 'schema', 'criterios', 'bloques', 'tendencia', 'recomendaciones', 'rotulos', 'fases', 'medicion'].map((n) => join(RAIZ, `assets/js/domain/pruebas_electricas_${n}.js`)),
    join(RAIZ, 'assets/js/pruebas-electricas-shell.js'), join(RAIZ, 'pages/pruebas-electricas.html')
  ];
  const sinComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  // Fuentes que no se tienen o que se citaban mal como criterio.
  const VIEJOS = /IEEE (Std )?62\b|C57\.19\.|C57\.12\.90|industria 3|TDRB|≥\s*(15|20|25|30)\s*GΩ|50 mA/;
  for (const p of fuentes) {
    test(p.slice(RAIZ.length + 1), () => assert.doesNotMatch(sinComentarios(readFileSync(p, 'utf8')), VIEJOS));
  }
});
