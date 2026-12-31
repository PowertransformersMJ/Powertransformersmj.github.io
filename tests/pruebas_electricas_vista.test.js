// Lo que enseña la pestaña Tendencia (99 §305): la curva por conexión, el umbral, la acción
// en una línea, las secciones de tan δ y la fila del parque. Datos inventados.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { analisisTendencia } from '../assets/js/domain/pruebas_electricas_tendencia.js';
import { tiempo, lineasDe, cambiosDe, barrasUmbral, accionCorta, planDeAccion, evolucionSecciones, completarTodos, filaParque, ordenParque } from '../assets/js/domain/pruebas_electricas_vista.js';
import { rangoDe, curvaSvg, tarjetaHtml, parqueHtml, umbralesHtml, planHtml, seccionesHtml, cronologiaHtml } from '../assets/js/ui/pruebas/tendencia-vista.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';

const BASE = { kvs: [110, 34.5, 13.8], anoUnidad: null };
const inf = (id, fecha, mas = {}) => ({ id, fecha, ano: Number(fecha.slice(-4)), ...mas });
const de = (l, key, base = BASE) => analisisTendencia(l, base).find((m) => m.key === key);
const tand = (v) => ({ tand: [{ code: 'CH', valor_pct: v }] });

describe('la curva en su fecha real', () => {
  test('el tiempo respeta el mes, y sin día o sin mes queda en el centro', () => {
    assert.ok(tiempo(20220118) < tiempo(20220502));
    assert.equal(tiempo(20240000), 2024.5);
    assert.equal(Math.floor(tiempo(20231231)), 2023);
    assert.equal(tiempo(0), null);
  });
  test('estrella y delta van en líneas separadas solo donde la conexión importa', () => {
    const r = (id, f, config, d) => inf(id, f, { config, relacion: [{ desviacion_pct: d }], ...tand(0.3) });
    const l = [r('a', '01/02/2021', 'delta', 0.1), r('b', '01/02/2022', 'estrella', 0.2), r('c', '01/02/2023', 'delta', 0.15)];
    assert.deepEqual(lineasDe(de(l, 'relacion')).map((s) => [s.id, s.puntos.length]), [['delta', 2], ['estrella', 1]]);
    assert.deepEqual(lineasDe(de(l, 'tand')).map((s) => s.id), ['valor']);
  });
  test('el cambio se mide contra el último ensayo de la MISMA conexión, no contra el de la otra', () => {
    const r = (id, f, config, d) => inf(id, f, { config, resistencia: [{ devanado: 'AT', delta_max_pct: d }] });
    const l = [r('a', '01/02/2021', 'estrella', 1), r('b', '01/02/2022', 'delta', 0.1), r('c', '01/02/2023', 'estrella', 1)];
    const m = de(l, 'resistencia');
    assert.deepEqual([m.previo, m.tendencia], [1, 'estable']);
    assert.deepEqual(cambiosDe(m, lineasDe(m)).map((x) => [x.nombre, x.cambios.length]), [['estrella', 1]]);
    // Sin saber la conexión se compara como siempre: no se pierde un aviso por un dato que falta.
    assert.equal(de([r('a', '01/02/2021', '', 0.5), r('b', '01/02/2022', 'delta', 1)], 'resistencia').tendencia, 'empeora');
  });
  test('dos informes del mismo día dejan un solo punto: el peor', () => {
    const l = [inf('a', '01/02/2024', tand(0.3)), inf('b', '01/02/2024', tand(0.6))];
    assert.deepEqual(lineasDe(de(l, 'tand'))[0].puntos.map((p) => p.y), [0.6]);
  });
});

describe('el valor frente a su umbral', () => {
  const zonaDe = (b) => b.zonas.find((z) => b.valor >= z.desde && b.valor <= z.hasta).nivel;
  test('la zona donde cae el valor es la de su calificación', () => {
    const casos = [
      [tand(0.3), 'tand', 'g'], [tand(0.7), 'tand', 'o'], [tand(1.4), 'tand', 'r'],
      [{ resistencia: [{ devanado: 'AT', delta_max_pct: 3 }] }, 'resistencia', 'o'], [{ resistencia: [{ devanado: 'AT', delta_max_pct: 6 }] }, 'resistencia', 'r'],
      [{ relacion: [{ desviacion_pct: 0.8 }] }, 'relacion', 'r'], [{ excitacion: { delta_ext_pct: 14 } }, 'excitacion', 'o'],
      [{ aislamiento: [{ gohm: 3 }] }, 'aislamiento', 'o'], [{ aislamiento: [{ gohm: 30 }] }, 'aislamiento', 'g'], [{ collar: { max_mw: 130 } }, 'collar', 'o']
    ];
    for (const [datos, key, nivel] of casos) {
      const m = de([inf('a', '01/02/2024', datos)], key), [b] = barrasUmbral(m);
      assert.equal(zonaDe(b), nivel, key);
      assert.equal(m.estado.dot, nivel, key);
      assert.ok(b.tope >= b.valor);
    }
  });
  test('desde 230 kV la tan δ se investiga desde 0.4 %', () => {
    const [b] = barrasUmbral(de([inf('a', '01/02/2024', tand(0.45))], 'tand', { kvs: [230, 110] }));
    assert.equal(zonaDe(b), 'o');
  });
  test('un buje sin placa no tiene barra: no hay con qué compararlo', () => {
    assert.deepEqual(barrasUmbral(de([inf('a', '01/02/2024', { bushing: { fp_max_pct: 0.4, bujes_sin_fp_placa: 3, bujes_sin_c1_placa: 3 } })], 'bushing')), []);
  });
});

describe('la acción en una línea', () => {
  test('sale del tipo que da el motor, y dice qué norma lo pide', () => {
    const a = accionCorta(de([inf('a', '01/02/2024', tand(0.7))], 'tand'));
    assert.deepEqual([a.tipo, a.por], ['predictiva', 'NETA e IEEE: investigar']);
    assert.equal(accionCorta(de([inf('a', '01/02/2024', tand(1.4))], 'tand')).tipo, 'correctiva');
  });
  test('si solo empeoró, se dice que es aviso del tablero y no de la norma', () => {
    const c = (id, f, v) => inf(id, f, { collar: { max_mw: v } });
    const a = accionCorta(de([c('a', '01/02/2021', 70), c('b', '01/02/2022', 82)], 'collar'));
    assert.equal(a.tipo, 'predictiva');
    assert.match(a.por, /Aviso del tablero, no de la norma.*82% del valor de investigar/);
  });
  test('una lectura vieja fuera de norma que después cumplió pide confirmarla, sin tocar el veredicto', () => {
    const r = (id, f, v) => inf(id, f, { relacion: [{ desviacion_pct: v }] });
    const m = de([r('a', '01/02/2022', 0.2), r('b', '01/02/2023', 1.26), r('c', '01/02/2024', 0.2)], 'relacion'), a = accionCorta(m);
    assert.equal(m.estado, ESTADOS.VERDE);
    assert.equal(a.tipo, 'diagnostica');
    assert.match(`${a.que} ${a.por}`, /lectura de 2023.*Dio 1\.26% \(fuera de norma\)/);
  });
  test('el plan va de lo urgente a la rutina, y la rutina en una sola fila', () => {
    const l = [inf('a', '01/02/2024', { ...tand(1.4), collar: { max_mw: 130 }, excitacion: { delta_ext_pct: 2 }, resistencia: [{ devanado: 'AT', delta_max_pct: 1 }] })];
    const plan = planDeAccion(analisisTendencia(l, BASE));
    assert.deepEqual(plan.map((a) => a.tipo), ['correctiva', 'predictiva', 'preventiva']);
    assert.match(plan[2].prueba, /excitación · .*resistencia/);
    assert.ok(plan.every((a) => a.que && a.por));
  });
});

describe('tangente δ por sección', () => {
  const b = (nombre, p) => ({ prueba: 'tand', titulo: 'Tan δ', unidad: '%', eje_x: 'Sección', grafica: 'barra', series: [{ nombre, puntos: p.map(([x, y]) => ({ x, y })) }] });
  test('toma la mayor tensión de ensayo, deja fuera las sumas y nombra el lado', () => {
    const l = [inf('a', '01/02/2022', tand(0.9)), inf('b', '01/02/2024', tand(0.9))];
    const bl = { a: [b('Tan δ @ 2 kV', [['CH', 0.3], ['CL', 0.4]]), b('Tan δ @ 10 kV', [['CH', 0.2], ['CL', 0.35], ['CH+CHL', 0.8]])], b: [b('Tan δ @ 10 kV', [['CH', 0.25], ['CL', 0.5], ['CT', 0.1]])] };
    const s = evolucionSecciones(l, (i) => bl[i.id]);
    assert.deepEqual(s.map((x) => [x.code, x.nombre, x.puntos.map((p) => p.y)]), [['CL', 'media contra tierra', [0.35, 0.5]], ['CH', 'alta contra tierra', [0.2, 0.25]], ['CT', 'terciario contra tierra', [0.1]]]);
  });
  test('CLH es CHL medido desde el otro lado: una sola curva, con el más alto de cada fecha', () => {
    const s = evolucionSecciones([inf('a', '01/02/2022', tand(0.9))], () => [b('Tan δ @ 10 kV', [['CHL', 0.12], ['CLH', 0.15]])]);
    assert.deepEqual(s.map((x) => [x.code, x.puntos.map((p) => p.y)]), [['CHL', [0.15]]]);
  });
  test('sin el detalle usa el resumen, y lo corregido a mano manda', () => {
    assert.equal(evolucionSecciones([inf('a', '01/02/2022', tand(0.3))], () => [])[0].puntos[0].y, 0.3);
    const e = inf('a', '01/02/2022', { ...tand(0.32), editados: ['tand:CH'] });
    assert.equal(evolucionSecciones([e], () => [b('Tan δ @ 10 kV', [['CH', 3.2]])])[0].puntos[0].y, 0.32);
  });
});

describe('el parque', () => {
  test('un informe cuyo detalle no se pudo leer queda marcado, y no se tocan los que entran', () => {
    const l = [inf('a', '01/02/2024', tand(0.3)), inf('b', '01/02/2023', tand(0.3))];
    const docs = completarTodos(l, new Map([['b', null]]), BASE.kvs);
    assert.deepEqual(docs.map((d) => d.sin_detalle), [true, false]);
    assert.equal(l[0].sin_detalle, undefined);
  });
  test('ordena por lo más comprometido y filtra por subestación, prueba y resultado', () => {
    const u = (serie, sub, v, estado) => ({ serie, subestacion: sub, carga: 'lista', fila: filaParque([inf('a', '01/02/2024', tand(v))], BASE, estado) });
    const todas = [u('S1', 'Norte', 0.3, ESTADOS.VERDE), u('S2', 'Sur', 1.4, ESTADOS.ROJO), u('S3', 'Norte', 0.7, ESTADOS.NARANJA)]
      .sort((a, b) => ordenParque({ serie: a.serie, ...a.fila }, { serie: b.serie, ...b.fila }));
    assert.deepEqual(todas.map((x) => x.serie), ['S2', 'S3', 'S1']);
    const series = (f) => [...parqueHtml(todas, { sub: '', prueba: '', res: '', ...f }, 'S1').matchAll(/data-tv-serie="([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(series({}), ['S2', 'S3', 'S1']);
    assert.deepEqual(series({ sub: 'Norte' }), ['S3', 'S1']);
    assert.deepEqual(series({ prueba: 'tand', res: '3' }), ['S2']);
    assert.deepEqual(series({ prueba: 'collar' }), []);
  });
  test('sin informes, leyendo y con fallo se dicen, y nada de eso sale en verde', () => {
    const h = parqueHtml([{ serie: 'S0', subestacion: '', carga: 'lista', fila: filaParque([], BASE, ESTADOS.NEUTRAL) }, { serie: 'S1', subestacion: '', carga: 'leyendo' }, { serie: 'S2', subestacion: '', carga: 'fallo' }], { sub: '', prueba: '', res: '' }, null);
    assert.match(h, /sin informes/); assert.match(h, /Leyendo 1 de 3/); assert.match(h, /No se pudo leer: S2/);
    assert.doesNotMatch(h.split('tv-leyp')[0], /tv-ic-g/);
  });
});

describe('lo que se dibuja', () => {
  const l = [inf('a', '01/02/2021', { ...tand(0.3), relacion: [{ desviacion_pct: 0.1 }] }), inf('b', '01/02/2024', { ...tand(0.6), relacion: [{ desviacion_pct: 0.2 }] })];
  test('ninguna pieza sale con un número roto', () => {
    const a = analisisTendencia(l, BASE), rango = rangoDe(a.flatMap(lineasDe));
    const uno = analisisTendencia([l[0]], BASE), r1 = rangoDe(uno.flatMap(lineasDe));
    const h = [...a.map((m) => tarjetaHtml(m, rango)), ...uno.map((m) => tarjetaHtml(m, r1)), planHtml(planDeAccion(a)), umbralesHtml(), seccionesHtml(evolucionSecciones(l, () => []), rango, 0.5),
      cronologiaHtml([{ t: 2021.1, rotulo: '01/02/2021', estado: ESTADOS.VERDE }, { t: 2024.1, rotulo: '01/02/2024', estado: ESTADOS.NARANJA, vigente: true }], rango)].join('');
    assert.doesNotMatch(h, /NaN|undefined|Infinity|\bnull\b/);
    assert.match(h, /investigar desde 0\.5/);
  });
  test('una prueba en cero o sin puntos no rompe la curva', () => {
    assert.equal(curvaSvg([], { rango: [2020, 2021], unidad: '%' }), '');
    assert.doesNotMatch(curvaSvg([{ id: 'valor', nombre: 'x', puntos: [{ t: 2020, x: 2020, y: 0 }] }], { rango: [2019, 2021], unidad: '%' }), /NaN|Infinity/);
  });
  test('lo que viene del informe se escribe sin interpretar como código', () => {
    const h = parqueHtml([{ serie: '<b>x', subestacion: '"><img src=x>', carga: 'lista', fila: filaParque([], BASE, ESTADOS.NEUTRAL) }], { sub: '', prueba: '', res: '' }, null);
    assert.doesNotMatch(h, /<img|<b>x/);
  });
});
