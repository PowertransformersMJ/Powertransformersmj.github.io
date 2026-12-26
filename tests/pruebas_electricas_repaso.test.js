// Casos del último repaso independiente (99 §285): rótulos que los informes traen de otra
// manera, correcciones a mano que no deben tapar otra fila, y el lector local sin IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { completarInforme, unirTand, medirBloque } from '../assets/js/domain/pruebas_electricas_medicion.js';
import { esIP, tensionesKv, noSonDeHoy } from '../assets/js/domain/pruebas_electricas_rotulos.js';
import { pruebasEditadas, marcaNucleo, leidoSinConfirmar } from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { conCriterios } from '../assets/js/domain/pruebas_electricas_criterios.js';
import { informeVigente, sanitizarBloques } from '../assets/js/domain/pruebas_electricas_bloques.js';
import { analisisTendencia, anotarCambios, bloquesTendencia } from '../assets/js/domain/pruebas_electricas_tendencia.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';
import { minNetaGohm } from '../assets/js/domain/pruebas_electricas_schema.js';
import { extraerMediciones, medicionesDelLector } from '../assets/js/domain/pruebas_electricas_extraccion.js';
import { calificarPrueba, estadoVigente } from '../assets/js/ui/pruebas/semaforo.js';
import { filaDe, gruposDe } from '../assets/js/ui/pruebas/tablas-pruebas-panel.js';

const { VERDE, AMBAR, NARANJA, ROJO } = ESTADOS;
const pts = (o) => Object.entries(o).map(([x, y]) => (y && typeof y === 'object' ? { x, ...y } : { x, y }));
const serie = (nombre, o) => ({ nombre, puntos: pts(o) });
const bloque = (prueba, titulo, unidad, ...series) => ({ prueba, titulo, unidad, series });
const TRES = [110, 34.5, 13.8], DOS = [110, 13.8];
const tarjeta = (key, bloques, inf = {}, kvs = TRES) => calificarPrueba(key, completarInforme({ ano: 2024, ...inf }, bloques, kvs), { minNeta: minNetaGohm(kvs[0]), kvs });
const da = (key, bloques, estado, inf, kvs, m) => assert.equal(tarjeta(key, bloques, inf, kvs).estado, estado, m);

describe('tan δ: el valor de otro ensayo no corrige al de hoy', () => {
  const hoy = bloque('tand', 'Factor de potencia por sección', '%', serie('Tan δ @ 10 kV', { CH: 1.3, CHL: 0.25, CL: 0.3 }));
  const guardado = { tand: [{ code: 'CH', valor_pct: 1.3 }] };
  test('fábrica, ensayo anterior o un año viejo, aunque digan «a 20 °C»', () => {
    for (const [titulo, nombre] of [['Factor de potencia – protocolo de fábrica', 'Tan δ a 20 °C (%)'], ['Tan δ', 'Fábrica (corregido a 20 °C)'],
      ['Comparación con ensayo anterior 2019', 'FP corregido 20 °C (%)'], ['Histórico', 'FP 2019 a 20 °C (%)'], ['Tan δ', 'FP 2019 a 20 °C (%)']]) {
      const b = bloque('tand', titulo, '%', serie(nombre, { CH: 0.3, CHL: 0.25, CL: 0.3 }));
      da('tand', [hoy, b], ROJO, guardado, TRES, `${titulo} / ${nombre}`);
      assert.ok(unirTand([hoy, b], 2024).series.some((s) => s.nombre === 'Tan δ @ 10 kV' && s.puntos.some((p) => p.y === 1.3)), 'la lectura de hoy se dibuja');
      const inf = { ano: 2024, label: '2024', id: 'a', kvs: TRES, minNeta: 5, bloques: [hoy, b] };
      const panel = [...gruposDe('tand', [inf]).values()].flat().map((e) => filaDe('tand', inf, e.a, e.bloque).ev.consolidado);
      const detalle = conCriterios({ bloques: [hoy, b] }, TRES, { ano: 2024 }).bloques.map((x) => medirBloque(x).mn.consolidado);
      assert.ok(panel.includes(ROJO) && detalle.includes(ROJO), `${nombre}: «Valores por prueba» y el detalle también lo dicen`);
      const enUno = { ...hoy, series: [...hoy.series, ...b.series] };
      if (!/anterior|Hist/.test(titulo) && !/protocolo/.test(titulo)) da('tand', [enUno], ROJO, guardado, TRES, 'en el mismo bloque: ' + nombre);
    }
  });
  test('la corrección de hoy sí manda, aunque cite una norma con su año', () => {
    for (const nombre of ['FP corregido a 20 °C', 'FP a 20 °C (IEEE C57.152-2013)', 'FP 2024 a 20 °C', 'FP corregido (curva del fabricante)']) {
      da('tand', [hoy, bloque('tand', 'Tan δ corregida', '%', serie(nombre, { CH: 0.4, CHL: 0.2, CL: 0.3 }))], VERDE, guardado, TRES, nombre);
    }
  });
});

describe('tan δ: qué lectura es de hoy y de qué sección', () => {
  const FP = 'Factor de potencia por sección';
  test('el valor de fábrica o de otro año en una columna del mismo punto tampoco corrige', () => {
    for (const k of ['FP de fábrica a 20 °C (%)', 'Fábrica (20 °C)', 'FP 2019 a 20 °C', 'FP previo a 20 °C']) {
      da('tand', [bloque('tand', FP, '%', serie('Tan δ @ 10 kV', { CH: { y: 1.3, extra: { [k]: 0.3 } }, CL: 0.3 }))], ROJO, { tand: [{ code: 'CH', valor_pct: 1.3 }] }, TRES, k);
    }
    da('tand', [bloque('tand', FP, '%', serie('Tan δ @ 10 kV', { CH: { y: 1.3, extra: { 'FP corregido 20 °C 2024': 0.3 } }, CL: 0.3 }))], VERDE);
  });
  test('un título de «comparación con fábrica» no descarta la corrección de hoy', () => {
    const caliente = bloque('tand', 'Factor de potencia medido a 45 °C', '%', serie('FP 10 kV', { CH: 0.72, CHL: 0.6, CL: 0.62 })), hoy = { CH: 0.38, CHL: 0.3, CL: 0.33 }, antes = { CH: 0.3, CHL: 0.3, CL: 0.3 };
    for (const [titulo, ...series] of [['FP corregido a 20 °C – comparación con fábrica', serie('FP a 20 °C (2024)', hoy), serie('Fábrica a 20 °C', antes)], ['Factor de potencia a 20 °C: comparación con el ensayo anterior', serie('FP a 20 °C (2024)', hoy), serie('FP a 20 °C (2019)', antes)],
      ['Factor de potencia corregido a 20 °C – pruebas previas a la energización', serie('FP a 20 °C', hoy)], ['FP corregido', serie('FP a 20 °C (curva de fábrica)', hoy)]]) da('tand', [caliente, bloque('tand', titulo, '%', ...series)], VERDE, {}, TRES, titulo);
  });
  test('un título que nombra todas las secciones no dice de cuál es cada fila', () => {
    const b = (h, l) => [bloque('tand', FP + ' (CH, CHL, CL)', '%', serie('Tan δ @ 10 kV', { 'AT–T': h, 'AT–MT': 0.25, 'MT–T': l }))];
    da('tand', b(1.4, 1.2), ROJO, { tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.45 }], editados: ['tand:CH'] });
    da('tand', b(0.3, 3.1), VERDE, { tand: [{ code: 'CL', valor_pct: 0.31 }], editados: ['tand:CL'] });
    da('tand', [bloque('tand', 'Factor de potencia CL', '%', serie('FP', { '10 kV': 3.1 }))], VERDE, { tand: [{ code: 'CL', valor_pct: 0.31 }], editados: ['tand:CL'] });
  });
});

// Lo que un laboratorio escribe al lado de su lectura no puede aprobarla ni condenarla: el
// factor de corrección, el límite de la norma, el valor de fábrica y el del ensayo anterior.
describe('solo califica la medida de HOY, en todas las pruebas', () => {
  const P20 = [34.5, 13.8];
  const FACTOR = ['Factor de corrección', 'Coeficiente de corrección', 'Coef. corrección', 'Corr Fctr', 'Corr. Factor', 'Factor a 20 °C', 'Factor K (20 °C)', 'K corrección', 'F.C. 20 °C', 'Corrección'];
  const VIEJO = ['Fábrica a 20 °C', 'Valor de fábrica corregido', 'Ensayo 2019 a 20 °C', 'Anterior a 20 °C', 'Corr. 20 °C 2019', 'Protocolo a 20 °C'];
  const LIMITE = ['Mínimo NETA a 20 °C', 'Límite NETA a 20 °C', 'Máx. a 20 °C', 'Criterio IEEE a 20 °C', 'Máx. admisible (20 °C)'];
  // Cada prueba con una lectura mala y una sana, y el valor «bonito» que traería la otra columna.
  const PRUEBAS = {
    tand: { mala: 1.3, sana: 0.3, bonito: 0.45, feo: 1.6, estado: ROJO, b: (y, extra, ...s) => bloque('tand', 'Factor de potencia por sección', '%', serie('FP medido (%)', { CH: { y, extra }, CHL: 0.25, CL: 0.3 }), ...s.map(([n, v]) => serie(n, { CH: v, CHL: 0.25, CL: 0.3 }))) },
    aislamiento: { mala: 2.1, sana: 20, bonito: 40, feo: 1.2, estado: NARANJA, b: (y, extra, ...s) => bloque('aislamiento', 'Resistencia de aislamiento (1 min)', 'GΩ', serie('Aislamiento (GΩ)', { 'AT–T': { y, extra }, 'BT–T': 18 }), ...s.map(([n, v]) => serie(n, { 'AT–T': v, 'BT–T': 18 }))) },
    nucleo: { mala: 90, sana: 800, bonito: 1800, feo: 40, estado: NARANJA, b: (y, extra, ...s) => bloque('nucleo', 'Aislamiento del núcleo (500 V CC)', 'MΩ', serie('Aislamiento (MΩ)', { 'Núcleo–Tierra': { y, extra } }), ...s.map(([n, v]) => serie(n, { 'Núcleo–Tierra': v }))) }
  };
  test('una columna o una serie de al lado no tapa la falla de hoy', () => {
    for (const [key, p] of Object.entries(PRUEBAS)) {
      da(key, [p.b(p.mala)], p.estado, {}, P20, key + ' sola');
      for (const k of [...FACTOR, ...VIEJO, ...LIMITE]) da(key, [p.b(p.mala, { [k]: p.bonito })], p.estado, {}, P20, `${key} · columna «${k}»`);
      for (const k of [...VIEJO, 'Fábrica', 'Ensayo anterior', '2019']) da(key, [p.b(p.mala, undefined, [k, p.bonito])], p.estado, {}, P20, `${key} · serie «${k}»`);
    }
  });
  test('ni condena una medida sana', () => {
    for (const [key, p] of Object.entries(PRUEBAS)) {
      for (const k of [...FACTOR, ...VIEJO, ...LIMITE]) da(key, [p.b(p.sana, { [k]: p.feo })], VERDE, {}, P20, `${key} · columna «${k}»`);
      for (const k of [...VIEJO, 'Fábrica', 'Ensayo anterior', '2019']) da(key, [p.b(p.sana, undefined, [k, p.feo])], VERDE, {}, P20, `${key} · serie «${k}»`);
    }
  });
  test('la corrección de hoy sigue mandando, y si solo hay lecturas viejas, cuentan', () => {
    da('tand', [PRUEBAS.tand.b(0.7, { 'Corr Fctr': 0.5, 'FP corregido a 20 °C (%)': 0.35 })], VERDE);
    da('tand', [PRUEBAS.tand.b(1.33, { 'Coeficiente de corrección': 0.45, 'FP corregido a 20 °C (%)': 0.6 })], NARANJA);
    da('aislamiento', [PRUEBAS.aislamiento.b(2.1, { 'Coeficiente de corrección': 5.7, 'R corregida 20 °C (GΩ)': 12 })], VERDE, {}, P20);
    da('tand', [bloque('tand', 'Factor de potencia', '%', serie('FP 2019 (%)', { CH: 1.3 }))], ROJO);
    // «Prueba a 2000 V» no es del año 2000, y «FP máximo» puede ser la única lectura.
    da('tand', [bloque('tand', 'Factor de potencia', '%', serie('FP a 2000 V', { CH: 1.3 }), serie('FP a 10000 V', { CH: 0.3 }))], ROJO);
    da('tand', [bloque('tand', 'Factor de potencia', '%', serie('FP máximo (%)', { CH: 1.3 }))], ROJO);
  });
  test('bujes: ni el ensayo anterior ni el límite reemplazan a la lectura', () => {
    const b = (h1, extra, cap = 400) => [bloque('bushing', 'Factor de potencia de bujes', '%', serie('Tan δ medida (%)', { H1: { y: h1, extra: { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 400, ...extra, 'Cap. medida (pF)': cap } }, H2: { y: 0.31, extra: { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 } } }))];
    for (const k of ['Tan δ 2019 a 20 °C (%)', 'Tan δ corregido 2019 (%)', 'Tan δ 2019 (%)', 'Corr Fctr']) da('bushing', b(0.95, { [k]: 0.31 }), ROJO, {}, DOS, k);
    for (const k of ['Límite FP (%)', 'Tan δ máx. (%)', 'FP máx. admisible (%)', 'Criterio FP (%)']) da('bushing', b(0.31, { [k]: 0.7 }), VERDE, {}, DOS, k);
    da('bushing', b(0.31, { 'Cap. máx. (pF)': 420 }, 454), NARANJA, {}, DOS, 'la capacitancia medida, no el máximo');
    da('bushing', [bloque('bushing', 'Factor de potencia de bujes', '%', serie('Tan δ máx. (%)', { H1: { y: 0.95, extra: { 'Tan δ placa (%)': 0.3 } } }))], ROJO, {}, DOS, 'si es la única lectura, cuenta');
  });
  // Excitación, resistencia y relación: por fase y por año.
  const F = ['A', 'B', 'C'], toma = (vs) => Object.fromEntries(vs.map((v, i) => [i + 1, v]));
  const malas = { excitacion: [20, 7, 15], resistencia: [100, 100.3, 108], relacion: [3, 3, 3.06] }, sanas = { excitacion: [20, 7, 19.8], resistencia: [100, 100.3, 100.6], relacion: [3, 3, 3.003] };
  const TIT = { excitacion: ['Corriente de excitación AT', 'mA'], resistencia: ['Resistencia de devanados AT', 'mΩ'], relacion: ['Relación de transformación AT/BT', ''] };
  test('excitación, resistencia y relación: el ensayo de otro año, dibujado al lado', () => {
    for (const k of Object.keys(TIT)) for (const [hoy, antes] of [['2024', '2020'], ['', '2020'], ['', '(ensayo anterior)'], ['', '(fábrica)']]) {
      const b = (de, vieja) => [bloque(k, ...TIT[k], ...F.map((f, i) => serie(`Fase ${f} ${hoy}`.trim(), toma([de[i]]))), ...F.map((f, i) => serie(`Fase ${f} ${antes}`, toma([vieja[i]]))))];
      assert.ok(tarjeta(k, b(malas[k], sanas[k]), {}, DOS).estado.nivel >= NARANJA.nivel, `${k} ${antes}: la falla de hoy se ve`);
      da(k, b(sanas[k], malas[k]), VERDE, {}, DOS, `${k} ${antes}: la de antes no condena`);
    }
  });
  test('una gráfica por fase con los años como series no se toma por tres fases', () => {
    const b = (k) => F.map((f, i) => bloque(k, `${TIT[k][0]} – fase ${f}`, TIT[k][1], serie('2020', toma([sanas[k][i], sanas[k][i]])), serie('2024', toma([sanas[k][i] * 1.01, sanas[k][i] * 1.01]))));
    da('excitacion', b('excitacion'), NARANJA, { excitacion: { devanado: 'AT', delta_ext_pct: 20 } }, DOS);
    da('resistencia', b('resistencia'), ROJO, { resistencia: [{ devanado: 'AT', delta_max_pct: 8 }] }, DOS);
  });
  test('el año en el eje: solo el último', () => {
    const b = (x1, x2) => [{ ...bloque('tand', 'Factor de potencia por año', '%', serie('CH', { 2020: x1, 2024: x2 })), eje_x: 'Año' }];
    da('tand', b(1.6, 0.3), VERDE, {}, DOS);
    da('tand', b(0.3, 1.6), ROJO, {}, DOS);
  });
  test('collar y reactancia tampoco se juzgan con el ensayo anterior', () => {
    for (const [a, h] of [['2020', '2024'], ['Ensayo anterior', 'Ensayo actual']]) {
      const b = (x, y) => [bloque('collar', 'Collar caliente', 'mW', serie(a, { H1: x }), serie(h, { H1: y }))];
      da('collar', b(160, 40), VERDE, {}, DOS); da('collar', b(40, 160), NARANJA, {}, DOS);
      const z = (x, y) => [bloque('reactancia', 'Impedancia de cortocircuito', '%', serie(a, { 'AT–BT': x }), serie(h, { 'AT–BT': y }), serie('Placa', { 'AT–BT': 10 }))];
      da('reactancia', z(10.6, 10.05), VERDE, {}, DOS); da('reactancia', z(10.05, 10.6), NARANJA, {}, DOS);
    }
  });
  test('«AB», «BC», «CA» pegados son las tres fases de un devanado en delta', () => {
    for (const ns of [['AB', 'BC', 'CA'], ['Fase AB', 'Fase BC', 'Fase CA'], ['R AB (Ω)', 'R BC (Ω)', 'R CA (Ω)'], ['AT AB', 'AT BC', 'AT AC'], ['A-B', 'B-C', 'C-A']]) {
      for (const k of ['resistencia', 'excitacion']) assert.ok(tarjeta(k, [bloque(k, ...TIT[k], ...ns.map((n, i) => serie(n, toma([malas[k][i], malas[k][i]]))))], {}, DOS).estado.nivel >= NARANJA.nivel, `${k} ${ns[0]}`);
    }
    da('resistencia', [bloque('resistencia', ...TIT.resistencia, serie('Resistencia', { AB: 100, BC: 100.3, CA: 108 }))], ROJO, {}, DOS);
  });
  test('lo que NO es otro ensayo ni un límite sigue contando', () => {
    const falla = (key, b, m, inf = {}, kvs = P20) => assert.ok(tarjeta(key, b, inf, kvs).estado.nivel >= NARANJA.nivel, `${key}: ${m}`);
    // El punto inicial del cambiador, la prueba de aceptación, la tensión escrita «2000 Vac» y
    // el criterio citado en el encabezado: todas son la lectura de hoy.
    const FASES = (a, b, c) => ({ 'Fase A': a, 'Fase B': b, 'Fase C': c });
    for (const [i, n, f] of [['TAP inicial', 'TAP nominal', 'TAP final'], ['Toma inicial (1)', 'Toma nominal (9)', 'Toma final (17)'], ['Tap 1 (inicial)', 'Tap 9 (nominal)', 'Tap 17 (final)'], ['Posición inicial', 'Posición nominal', 'Posición final'], ['Inicial', 'Nominal', 'Final']]) {
      falla('resistencia', [bloque('resistencia', ...TIT.resistencia, serie(i, FASES(900, 903, 975)), serie(n, FASES(800, 802, 803)), serie(f, FASES(700, 702, 703)))], i);
      falla('excitacion', [bloque('excitacion', ...TIT.excitacion, serie(i, FASES(12, 8, 20)), serie(n, FASES(12, 8, 12.1)), serie(f, FASES(12, 8, 12.1)))], i);
    }
    const LECTURA = { tand: ['Prueba de aceptación 2024', 'Pruebas de aceptación en sitio (%)', 'FP a 2000 Vac', 'FP a 2000 VCA', 'Tan δ 2000 voltios', 'Tan δ 10 kV (criterio ≤ 0.5 %)', 'FP % (criterio IEEE C57.152)', 'Tan δ tensión inicial 2 kV', 'FP previo a energización (%)'],
      aislamiento: ['Prueba de aceptación 2024 (GΩ)', 'R 1 min (GΩ) (criterio ≥ 5 GΩ)', 'Aislamiento a 1 min (GΩ) – límite 5 GΩ', 'Aislamiento previo a energización (GΩ)', '2000 VDC (GΩ)'],
      nucleo: ['Prueba de aceptación en sitio (MΩ)', 'Núcleo–Tierra (MΩ) – límite 500 MΩ'] };
    for (const [key, p] of Object.entries(PRUEBAS)) for (const k of LECTURA[key]) {
      const [b] = p.b(p.mala) && [p.b(p.mala)]; b.series[0].nombre = k;
      falla(key, [b], `única serie «${k}»`);
      if (key !== 'nucleo') continue;
      b.series.push(serie('Fábrica (MΩ)', { 'Núcleo–Tierra': 2000 }));
      falla(key, [b], `«${k}» junto a la de fábrica`);
    }
    for (const k of ['Tan δ C1 (%) – límite 0.5 %', 'Tan δ aceptación 2024 (%)', 'Tan δ (%) (criterio NETA ±50 %)']) falla('bushing', [bloque('bushing', 'Factor de potencia de bujes', '%', serie(k, { H1: { y: 0.95, extra: { 'Tan δ placa (%)': 0.3 } } }))], k, {}, DOS);
    // Pero un límite sigue siendo un límite.
    for (const k of ['Límite NETA', 'Criterio de aceptación', 'Valor de aceptación (%)', 'Valor aceptable', 'Límite (0.5 %)']) da('tand', [PRUEBAS.tand.b(0.3, undefined, [k, 1.6])], VERDE, {}, P20, k);
  });
  test('el IP y el DAR no son otra lectura de aislamiento: si solo hay la de fábrica, cuenta', () => {
    for (const k of ['Aislamiento FAT (GΩ)', 'Aislamiento dic-2023 (GΩ)', 'Aislamiento en fábrica (GΩ)']) {
      da('aislamiento', [bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie(k, { 'AT–T': 2.1, 'BT–T': 18 }), serie('DAR', { 'AT–T': 1.4, 'BT–T': 1.4 }), serie('IP', { 'AT–T': 1.6, 'BT–T': 1.6 }))], NARANJA, {}, P20, k);
    }
    da('collar', [bloque('collar', 'Collar caliente', 'mW', serie('Pérdidas dic-2023 (mW)', { H1: 160 }), serie('Límite NETA (mW)', { H1: 100 }))], NARANJA, {}, DOS);
    da('relacion', [bloque('relacion', 'Desviación de la relación (%)', '%', serie('Error vs. fábrica (%)', { 1: 0.9, 2: 0.85 }), serie('Límite (%)', { 1: 0.5, 2: 0.5 }))], ROJO, {}, DOS);
  });
  test('el factor, la temperatura y el límite como serie aparte no son lecturas', () => {
    const buje = (y, ...s) => [bloque('bushing', 'Factor de potencia de bujes C1', '%', serie('Tan δ medida (%)', { H1: { y, extra: { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 } } }), ...s)];
    for (const [k, v] of [['Corr Fctr', 0.31], ['Factor de corrección', 0.92], ['Factor a 20 °C', 0.31], ['Temperatura (°C)', 30], ['Criterio NETA', 0.5]]) {
      da('bushing', buje(0.95, serie(k, { H1: v })), ROJO, {}, DOS, 'buje malo + ' + k);
      da('bushing', buje(0.31, serie(k, { H1: v })), VERDE, {}, DOS, 'buje sano + ' + k);
    }
    for (const k of ['2019', 'FAT', 'Ensayo dic-2023']) {
      da('bushing', buje(0.31, serie(k, { H1: 1.2 })), VERDE, {}, DOS, k);
      da('bushing', buje(0.95, serie(k, { H1: 0.3 })), ROJO, {}, DOS, k);
      da('bushing', [bloque('bushing', 'Factor de potencia de bujes C1', '%', serie(k, { H1: { y: 0.95, extra: { 'Tan δ placa (%)': 0.3 } } }))], ROJO, {}, DOS, k + ' sola');
    }
    da('aislamiento', [PRUEBAS.aislamiento.b(20, undefined, ['Factor de corrección', 1.2])], VERDE, {}, P20);
    da('nucleo', [PRUEBAS.nucleo.b(800, undefined, ['Factor de corrección', 1.2])], VERDE, {}, P20);
    const collar = (y, k, v) => [bloque('collar', 'Collar caliente', 'mW', serie('Pérdidas (mW)', { H1: y }), serie(k, { H1: v }))];
    da('collar', collar(40, 'Tensión (V)', 10000), VERDE, {}, DOS); da('collar', collar(160, 'Temperatura (°C)', 30), NARANJA, {}, DOS);
    const z = (y, ...s) => [bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Tensión de cortocircuito (%)', { 'AT–BT': y }), serie('Placa (%)', { 'AT–BT': 10 }), ...s)];
    da('reactancia', z(10.05, serie('Límite (%)', { 'AT–BT': 3 })), VERDE, {}, DOS); da('reactancia', z(10.6, serie('Tensión (V)', { 'AT–BT': 380 })), NARANJA, {}, DOS);
    for (const k of ['FP (%) – límite 0.5 %', 'Tan δ 10 kV (límite 0.5 %)']) {
      da('tand', [bloque('tand', 'Factor de potencia', '%', serie(k, { CH: 1.3 }))], ROJO, {}, P20, k);
      da('tand', [bloque('tand', 'Factor de potencia', '%', serie(k, { CH: 1.3 }), serie('Fábrica (%)', { CH: 0.3 }))], ROJO, {}, P20, k);
    }
  });
  test('una lectura entre dos fases no se compara con la de fase a neutro', () => {
    for (const [ab, an] of [[['AB', 'BC', 'CA'], ['a-n', 'b-n', 'c-n']], [['AB', 'BC', 'CA'], ['Fase A', 'Fase B', 'Fase C']], [['A-B', 'B-C', 'C-A'], ['A-N', 'B-N', 'C-N']]]) {
      const b = (x, y) => [bloque('resistencia', 'Resistencia de devanados', 'mΩ', serie('Resistencia', Object.fromEntries([...ab.map((n, i) => [n, x[i]]), ...an.map((n, i) => [n, y[i]])])))];
      da('resistencia', b([812.4, 815.1, 813.6], [2.41, 2.42, 2.43]), VERDE, {}, DOS, ab + ' + ' + an);
      da('resistencia', b([812.4, 815.1, 880], [2.41, 2.42, 2.43]), ROJO, {}, DOS, ab + ' mala + ' + an);
    }
  });
  test('la corrección a 20 °C manda aunque su encabezado cite el límite', () => {
    for (const k of ['FP corregido a 20 °C (máx. 0.5 %)', '% FP corregido 20°C (NETA máx 0.5%)', 'FP a 20 °C (criterio ≤ 0.5 %)']) {
      da('tand', [PRUEBAS.tand.b(0.7, { [k]: 0.3 })], VERDE, {}, P20, k);
      da('tand', [PRUEBAS.tand.b(0.4, { [k]: 0.8 })], NARANJA, {}, P20, k);
    }
  });
  test('la tarjeta nombra lo que no tomó como medida de hoy', () => {
    const con = (...ns) => ({ ...bloque('tand', 'FP', '%', ...ns.map((n) => serie(n, { CH: { y: 0.3, extra: { 'Temp. (°C)': 30 } } }))), informe: { ano: 2024 } });
    assert.deepEqual(noSonDeHoy(con('FP medido (%)', 'FP 2019 (%)', 'Fábrica')), ['FP 2019 (%)', 'Fábrica']);
    assert.deepEqual(noSonDeHoy(con('FP 2019 (%)')), [], 'si es la única, cuenta');
    assert.deepEqual(noSonDeHoy(con('FP medido (%)', 'Límite NETA', 'Prueba de aceptación')), []);
    assert.deepEqual(noSonDeHoy(con('FP medido (%)', 'Protocolo', 'Factor a 20 °C', 'FP máx. corregido a 20 °C (%)', 'Factor de corrección')), ['Protocolo', 'Factor a 20 °C', 'FP máx. corregido a 20 °C (%)'], 'los dudosos se nombran');
    assert.deepEqual(noSonDeHoy(null), []);
  });
  test('el límite de la norma nunca reemplaza a la lectura, sea de cuando sea', () => {
    const LIM = ['(límite NETA)', '– límite NETA', ', criterio IEEE', '(máx. NETA)', '– aceptación NETA'];
    for (const h of ['FP medido (%)', 'FP dic-2023 (%)', 'FP FAT (%)', 'FP 2024 (%)', 'Final']) for (const l of [...LIM.map((x) => 'FP (%) ' + x), 'Aceptación (%)', 'Aceptación (IEEE)', 'Umbral de aceptación', 'Máx. de aceptación (%)', 'Aceptación en servicio (%)', 'Protocolo', 'Valor NETA (máx. 0.5 % a 20 °C)', 'Tan δ (límite 0.5 %)']) {
      const b = (y) => [bloque('tand', 'FP por sección', '%', serie(h, { CH: y, CL: 0.3 }), serie(l, { CH: 0.5, CL: 0.5 }))];
      da('tand', b(1.3), ROJO, {}, P20, `${h} + ${l}`); da('tand', b(0.3), VERDE, {}, P20, `${h} + ${l}`);
    }
    for (const h of ['Aislamiento 1 min (GΩ)', 'Aislamiento dic-2023 (GΩ)', 'R FAT (GΩ)', '2023']) for (const [l, v] of [['Mín. (criterio NETA)', 5], ['Aislamiento – límite NETA', 5], ['Mín. de aceptación (GΩ)', 1], ['Protocolo', 25], ['Referencia (mín. 5 GΩ)', 5]]) {
      const b = (y) => [bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie(h, { 'AT–T': y, 'BT–T': 18 }), serie(l, { 'AT–T': v, 'BT–T': v }))];
      da('aislamiento', b(2.1), NARANJA, {}, DOS, `${h} + ${l}`); da('aislamiento', b(20), VERDE, {}, DOS, `${h} + ${l}`);
    }
    // El desempate son los valores: si repiten la cifra que cita el rótulo, es el límite; si no, la lectura.
    const fp = (y, ...s) => [bloque('tand', 'FP', '%', serie('FP 10 kV – límite 0.5 %', { CH: y }), ...s)];
    da('tand', fp(1.3, serie('Fábrica', { CH: 0.3 })), ROJO, {}, P20); da('tand', fp(0.5, serie('FP dic-2023 (%)', { CH: 1.3 })), ROJO, {}, P20);
    for (const k of ['Referencia NETA a 20 °C (mín. 5 GΩ)', 'Valor a 20 °C (mín. NETA 5 GΩ)']) da('aislamiento', [bloque('aislamiento', 'Aislamiento', 'GΩ', serie('R 1 min (GΩ)', { 'AT–T': { y: 2.1, extra: { [k]: 5 } } }))], NARANJA, {}, P20, k);
  });
  test('bujes: ni el límite tapa la medida, ni la placa envejece, ni la fecha con puntos se pierde', () => {
    const PL = { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 }, bu = (...s) => [bloque('bushing', 'Factor de potencia de bujes C1', '%', ...s)];
    for (const h of ['Tan δ 2024 (%)', 'Tan δ medida (%)', 'Tan δ C1 (%) – límite 0.7 %', 'Tan δ C1 12.08.2024 (%)']) for (const l of ['Tan δ (límite NETA) (%)', 'Tan δ (%) – límite', 'Aceptación (%)', 'Referencia NETA', 'Factor', 'Tensión (V)', 'FAT', '15.03.2019']) {
      da('bushing', bu(serie(h, { H1: { y: 0.95, extra: PL } }), serie(l, { H1: 0.5 })), ROJO, {}, DOS, `${h} + ${l}`);
      // «Factor», a secas, puede ser el factor de potencia: ahí se queda con el peor.
      da('bushing', bu(serie(h, { H1: { y: 0.31, extra: PL } }), serie(l, { H1: 0.5 })), l === 'Factor' ? NARANJA : VERDE, {}, DOS, `${h} + ${l}`);
    }
    da('bushing', bu(serie('FAT', { H1: { y: 0.3, extra: PL } }), serie('Actual', { H1: 0.95 })), ROJO, {}, DOS, 'la placa que venía en la serie de fábrica');
    const con = (y, x) => bu(serie('Tan δ medida (%)', { H1: { y, extra: x } }));
    da('bushing', con(0.31, { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 400, 'Cap. C1 15.03.2019 (pF)': 401, 'Cap. C1 12.08.2024 (pF)': 460 }), NARANJA, {}, DOS, 'ΔC1 15 %');
    da('bushing', con(0.95, { 'Tan δ (límite de fábrica) (%)': 0.7, ...PL }), ROJO, {}, DOS, 'el límite de fábrica no es la placa');
    da('bushing', con(0.95, { ...PL, 'Tan δ placa (%)': 0.4, 'Tan δ (máx. 0.5 % a 20 °C)': 0.5 }), NARANJA, {}, DOS); da('bushing', con(0.31, { ...PL, 'Tan δ (límite 0.5 %)': 0.5 }), VERDE, {}, DOS);
    da('bushing', con(0.31, { 'Tan δ placa (%)': 0.3, 'Cap. C1 (límite ±5 % placa) (pF)': 420, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 }), VERDE, {}, DOS);
  });
  test('antes, placa y después no son tomas; y la lectura con nombre raro no se pierde', () => {
    const z = (...s) => [bloque('reactancia', 'Impedancia de cortocircuito', '%', ...s.map(([n, y]) => serie(n, { 'AT–BT': y })))];
    da('reactancia', z(['Zcc inicial (%)', 10.9], ['Zcc nominal (%)', 10], ['Zcc final (%)', 10.05]), VERDE, {}, DOS);
    da('reactancia', z(['Tensión de impedancia', 10.9], ['Placa (%)', 10]), NARANJA, {}, DOS);
    da('collar', [bloque('collar', 'Collar caliente', 'mW', serie('Tensión 10 kV', { H1: 160, H2: 40 }))], NARANJA, {}, DOS);
    da('collar', [bloque('collar', 'Collar caliente', 'mW', serie('Pérdidas (mW) – límite 100 mW', { H1: 160 }), serie('Referencia NETA', { H1: 100 }))], NARANJA, {}, DOS);
    da('relacion', [{ ...bloque('relacion', 'Relación de transformación', '', serie('Relación inicial', { 1: 8.1, 2: 7.9 }), serie('Relación nominal', { 1: 8, 2: 7.8 }), serie('Relación final', { 1: 8.005, 2: 7.801 })), eje_x: 'TAP' }], VERDE, {}, DOS);
    da('relacion', [bloque('relacion', 'Desviación de la relación (%)', '%', serie('% Error lím. 0.5', { 1: 0.9, 2: 0.85 }))], ROJO, {}, DOS);
    da('aislamiento', [bloque('aislamiento', 'Aislamiento', 'GΩ', serie('R corregida con factor de temp. (GΩ)', { 'AT–T': 2.1 }))], NARANJA, {}, P20);
    da('tand', [bloque('tand', 'FP', '%', serie('Corr. factor de pérdidas (%)', { CH: 1.3 }))], ROJO, {}, P20);
    da('tand', [bloque('tand', 'FP', '%', serie('FP 2019 voltaje 10 kV (%)', { CH: 1.3 }), serie('FP 2024 voltaje 10 kV (%)', { CH: 0.3 }))], VERDE, {}, P20);
    da('tand', [bloque('tand', 'FP', '%', serie('FP dic-2023 (%)', { CH: 1.3 }), serie('FP nominal (%)', { CH: 0.3 }))], ROJO, {}, P20, 'la nominal es la placa');
  });
  test('la desviación o el promedio de hoy no ceden ante la de fábrica', () => {
    const f = (...ys) => Object.fromEntries(['AT-A', 'AT-B', 'AT-C'].map((x, i) => [x, ys[i]]));
    da('resistencia', [bloque('resistencia', 'Desbalance de resistencia de devanados', '%', serie('Desviación', { AT: 6, BT: 0.4 }), serie('Fábrica', { AT: 0.5, BT: 0.4 }))], ROJO, {}, DOS);
    for (const h of ['R calculada a 75 °C (mΩ)', 'Resistencia promedio']) da('resistencia', [bloque('resistencia', 'Resistencia de devanados', 'mΩ', serie(h, f(800, 802, 880)), serie('R de fábrica a 75 °C (mΩ)', f(800, 802, 803)))], ROJO, {}, DOS, h);
    da('excitacion', [bloque('excitacion', 'Corriente de excitación', '%', serie('Diferencia', { 1: 26 }), serie('Ensayo anterior', { 1: 2 }))], NARANJA, {}, DOS);
  });
  test('el aviso no nombra lo que sí se calificó', () => {
    const n = (p, u, ...s) => noSonDeHoy({ ...bloque(p, 'x', u, ...s.map((k) => serie(k, { CH: 1 }))), informe: { ano: 2024 } });
    for (const c of ['Criterio NETA (%)', 'Corriente (mA)', 'Temperatura (°C)', 'FP nominal (%)', 'Pérdidas (W)']) assert.deepEqual(n('tand', '%', 'FP dic-2023 (%)', c), [], c);
    assert.deepEqual(n('aislamiento', 'GΩ', 'Aislamiento 2019', 'R 10 min (GΩ)'), []); assert.deepEqual(n('collar', 'mW', 'Pérdidas FAT', 'Tensión (kV)'), []);
    assert.deepEqual(n('reactancia', '%', 'Zcc FAT (%)', 'Zcc placa (%)'), []);
    assert.deepEqual(n('collar', 'mW', 'Pérdida tolerancia'), ['Pérdida tolerancia'], 'si solo viene el límite, queda sin dato y se dice');
    // Dos bloques con la misma serie: el título añadido no la vuelve de fábrica.
    const u = unirTand([bloque('tand', 'FP 2 kV', '%', serie('FP (%)', { CH: 0.3 })), bloque('tand', 'FP 10 kV – comparación con fábrica', '%', serie('FP (%)', { CH: 1.3 }), serie('Fábrica (%)', { CH: 0.3 }))], 2024);
    assert.deepEqual(u.series.filter((s) => s.puntos.some((p) => p.deOtro)).map((s) => s.nombre), ['Fábrica (%)']);
  });
  test('tomas con letra (A, B, C, D, E): la letra del eje no es la fase', () => {
    const T = ['A', 'B', 'C', 'D', 'E'], o = (ys, pre = '') => Object.fromEntries(T.map((x, i) => [pre + x, ys[i]]));
    const tres = (p, u, a, b, c, pre) => [{ ...bloque(p, 'Ensayo por toma', u, serie('Fase A', o(a, pre)), serie('Fase B', o(b, pre)), serie('Fase C', o(c, pre))), eje_x: 'Posición del TAP' }];
    for (const pre of ['', 'Tap ']) {
      const exc = (c0) => tres('excitacion', 'mA', [17.9, 18.4, 18.9, 19.4, 20], [11.6, 12, 12.3, 12.6, 13], [c0, 18.7, 19.2, 19.7, 20.3], pre);
      da('excitacion', exc(22.9), NARANJA, {}, P20, 'falla en la toma A'); da('excitacion', exc(18.1), VERDE, {}, P20);
      da('relacion', tres('relacion', '', [2.625, 2.5625, 2.5, 2.4375, 2.375], [2.6258, 2.5633, 2.5008, 2.4382, 2.3757], [2.6266, 2.564, 2.5015, 2.439, 2.3764], pre), VERDE, {}, P20);
      da('resistencia', tres('resistencia', 'Ω', [1.42, 1.38, 1.34, 1.3, 1.26], [1.424, 1.384, 1.344, 1.304, 1.264], [1.422, 1.382, 1.342, 1.302, 1.262], pre), VERDE, {}, P20);
    }
    const una = Object.fromEntries(T.map((x, i) => [x, { y: [63, 61.5, 60, 58.5, 57][i] + 0.02, extra: { 'Calc. ratio': [63, 61.5, 60, 58.5, 57][i] } }]));
    da('relacion', [{ ...bloque('relacion', 'Turns ratio', '', serie('Measured ratio', una)), eje_x: 'TAP' }], VERDE, {}, P20, 'monofásico');
  });
  test('los bornes de baja en minúscula o pegados son fases', () => {
    const at = { ...bloque('resistencia', 'Resistencia de devanados AT', 'Ω', serie('Fase A', { 3: 1.4 }), serie('Fase B', { 3: 1.401 }), serie('Fase C', { 3: 1.402 })), eje_x: 'TAP' };
    for (const x of [['BT-a', 'BT-b', 'BT-c'], ['an', 'bn', 'cn'], ['ab', 'bc', 'ca']]) for (const [b, e] of [[21, ROJO], [19.31, VERDE]]) {
      da('resistencia', [at, bloque('resistencia', 'Resistencia de devanados BT', 'mΩ', serie('R medida (mΩ)', { [x[0]]: 19.3, [x[1]]: b, [x[2]]: 19.32 }))], e, {}, P20, x[0]);
    }
  });
  test('relación: el error permitido, el de otro año o el del equipo no es la desviación de hoy', () => {
    const r = (ex, y = 8.066) => [bloque('relacion', 'Relación de transformación AT/BT', '', ...['A', 'B', 'C'].map((x) => serie('Fase ' + x, { 1: { y, extra: ex } })))];
    for (const [k, v] of [['Error máx. permitido (%)', 0.5], ['Diferencia entre fases (%)', 0.02], ['Error de medición (%)', 0.05], ['Desviación NETA (%)', 0.5], ['%DIF 2021', 0.1]]) {
      da('relacion', r({ 'Relación teórica': 7.97, [k]: v }), ROJO, {}, DOS, k); da('relacion', r({ [k]: v, 'Relación teórica': 7.97 }, 7.975), VERDE, {}, DOS, k);
    }
    da('relacion', r({ '%DIF 2021': 0.1, '%DIF 2024': 1.2 }), ROJO, {}, DOS);
    da('relacion', r({ 'Desviación máx. (%)': 1.2 }), ROJO, {}, DOS, 'si es la única desviación, cuenta');
    da('relacion', [bloque('relacion', 'Relación', '', serie('Fase A', { 1: 8 }), serie('Fase B', { 1: 8 }), serie('Fase C', { 1: 8 }), serie('Desviación máx. (%)', { 1: 1.2 }))], ROJO, {}, DOS);
    for (const k of ['Relación nom.', 'Nominal TTR', 'Valor nominal', 'Nom. ratio', 'Relación ideal']) { da('relacion', r({ [k]: 7.97 }), ROJO, {}, DOS, k); da('relacion', r({ [k]: 7.97 }, 7.975), VERDE, {}, DOS, k); }
  });
  test('relación: la «diferencia entre fases» publicada cuenta como tal, y la teórica sola no es una lectura', () => {
    const r = (ex, y = 7.975) => [bloque('relacion', 'Relación de transformación AT/BT', '', ...['A', 'B', 'C'].map((x) => serie('Fase ' + x, { 1: { y, extra: ex } })))];
    da('relacion', r({ 'Relación teórica': 7.97, 'Diferencia entre fases (%)': 1.2 }), ROJO, {}, DOS); da('relacion', r({ 'Relación teórica': 7.97, 'Diferencia entre fases (%)': 0.02 }), VERDE, {}, DOS);
    da('relacion', r({ 'Relación teórica': 7.97, 'Diferencia máx. permitida entre fases (%)': 1.2 }), VERDE, {}, DOS, 'un límite no es una lectura');
    for (const k of ['Relación teórica', 'Nominal TTR', 'Error máx. permitido (%)']) assert.equal(tarjeta('relacion', [bloque('relacion', 'Turns ratio', '', serie(k, { A: 7.97, B: 8.1 }))], {}, DOS).estado.nivel, -1, k);
    da('relacion', [bloque('relacion', 'Turns ratio', '', serie('Nominal TTR', { 1: { y: 7.97, extra: { '%DIF': 1.2 } } }))], ROJO, {}, DOS, 'el %DIF publicado cuenta aunque falte la medida');
  });
  test('el rótulo no se corta antes de leerlo, ni se pierden columnas del punto', () => {
    // Como llegan de la IA: pasan primero por el saneador, que es quien cortaba.
    const L = 'Factor de potencia corregido a 20 °C', da2 = (k, bs, ...r) => da(k, sanitizarBloques(bs).bloques, ...r);
    da2('tand', [bloque('tand', 'FP', '%', serie('FP medido a 10 kV (%)', { CH: { y: 1.4, extra: { [L + ' – fábrica (%)']: 0.22 } }, CL: 0.3 }))], ROJO, {}, P20);
    da2('tand', [bloque('tand', 'FP', '%', serie('FP medido (%)', { CH: { y: 1.5, extra: { [L + ' (%)']: 1.1, [L + ' (%) – fábrica']: 0.3 } } }))], ROJO, {}, P20);
    da2('tand', [bloque('tand', 'FP', '%', serie('FP medido (%)', { CH: 1.3 }), serie('Factor de potencia de devanados corregido a 20 °C (%) – valor de fábrica', { CH: 0.3 }))], ROJO, {}, P20);
    const megger = { '15 s': 5.1, '30 s': 5.9, '45 s': 6.3, '2 min': 6.6, '3 min': 6.4, '4 min': 6.1, '5 min': 5.9, '10 min': 5.2, DAR: 1.1, IP: 0.8 };
    da2('aislamiento', [bloque('aislamiento', 'Resistencia de aislamiento a 5 kV', 'GΩ', serie('Aislamiento (GΩ)', { 'AT–BT+T': { y: 6.5, extra: megger } }))], ROJO, {}, P20, 'el IP viene en la columna 10');
  });
  test('lo garantizado, lo típico o la puesta en servicio no corrigen la lectura de hoy', () => {
    for (const k of ['FP a 20 °C puesta en servicio (%)', 'Tan δ garantizada a 20 °C (%)', 'FP de referencia a 20 °C (%)', 'FP a 20 °C recepción (%)']) da('tand', [bloque('tand', 'FP', '%', serie('FP medido (%)', { CH: { y: 1.4, extra: { [k]: 0.2 } } }))], ROJO, {}, P20, k);
    da('aislamiento', [bloque('aislamiento', 'Aislamiento', 'GΩ', serie('R 1 min (GΩ)', { 'AT–T': { y: 2.1, extra: { 'R de referencia a 20 °C (GΩ)': 30 } } }))], NARANJA, {}, P20);
  });
  test('tan δ: corregida solo en la tabla, sin unidad, y de otro ensayo en su propio bloque', () => {
    const doble = (y, c) => [{ ...bloque('tand', 'Overall power factor', '%', serie('% PF Meas.', { CH: y, CL: 0.3 })), tabla: { columnas: ['Sección', '% PF Meas.', '% PF Corr.', 'Corr Fctr'], filas: [['CH', y, c, 1.2], ['CL', 0.3, 0.3, 1]] } }];
    da('tand', doble(0.46, 0.63), NARANJA, {}, P20); da('tand', doble(0.6, 0.41), VERDE, {}, P20);
    for (const u of ['', '-']) assert.equal(tarjeta('tand', [bloque('tand', 'Tan δ de devanados', u, serie('tan δ', { CH: 0.013, CL: 0.0029 }))], {}, P20).estado.nivel, -1, 'no se adivina si es 1.3 %');
    const viejo = (ch, cl = 0.4) => [bloque('tand', 'Factor de potencia – ensayo 2024', '%', serie('FP 2024 (%)', { CH: ch, CL: 0.3 })), bloque('tand', 'Factor de potencia – ensayo 2019', '%', serie('FP 2019 (%)', { CH: 1.4, CL: cl }))];
    da('tand', viejo(0.3), VERDE, {}, P20); da('tand', viejo(1.3), ROJO, {}, P20); da('tand', viejo(0.3).slice(1), ROJO, {}, P20, 'si es el único, cuenta');
    const filas = (bs) => [...gruposDe('tand', [{ ano: 2024, label: '2024', bloques: bs, kvs: P20, minNeta: 5 }]).values()].flat().map((e) => filaDe('tand', e.inf, e.a, e.bloque));
    assert.deepEqual(filas(viejo(0.3)).map((q) => [q.estado, q.deOtro]), [['ok', false], ['na', true]], 'la tabla dice lo mismo que la tarjeta');
    const parcial = [bloque('tand', 'FP', '%', serie('Tan δ @ 2 kV', { CL: 0.3 })), bloque('tand', 'FP – 2019', '%', serie('2019', { CH: 0.6, CL: 1.4 }))];
    da('tand', parcial, NARANJA, {}, P20, 'la CH de 2019 es la única'); assert.deepEqual(filas(parcial).map((q) => q.estado), ['ok', 'inv']);
  });
  test('bujes: varios bloques, varias capacitancias y la placa con otros nombres', () => {
    const b = (t, u, ...s) => bloque('bushing', t, u, ...s), cap = b('Capacitancia de bujes C1', 'pF', serie('Cap. medida (pF)', { H1: 401 }), serie('Cap. placa (pF)', { H1: 400 }));
    for (const [y, e] of [[0.95, ROJO], [0.31, VERDE]]) da('bushing', [cap, b('Factor de potencia de bujes C1', '%', serie('Tan δ medida (%)', { H1: y }), serie('Tan δ placa (%)', { H1: 0.3 }))], e, {}, DOS, 'capacitancia primero');
    const lado = (t, c) => b(t, '%', serie('Tan δ a 20 °C (%)', { 'Fase A': { y: 0.35, extra: { 'Tan δ placa (%)': 0.35, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': c } } }));
    da('bushing', [lado('Bujes lado 110 kV (C1)', 401), lado('Bujes lado 13.8 kV (C1)', 560)], NARANJA, {}, DOS); da('bushing', [lado('Bujes lado 110 kV (C1)', 401), lado('Bujes lado 13.8 kV (C1)', 402)], VERDE, {}, DOS);
    for (const k of ['Cap. puesta en servicio (pF)', 'Cap. recepción (pF)', 'Cap. línea base (pF)']) da('bushing', [b('Bujes AT (C1)', '%', serie('Tan δ (%)', { H1: { y: 0.35, extra: { 'Tan δ placa (%)': 0.35, 'Cap. placa (pF)': 400, [k]: 401, 'Cap. medida (pF)': 520 } } }))], NARANJA, {}, DOS, k);
    const C = { 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 };
    for (const k of ['TAN Δ PLACA (%)', 'tg δ placa (%)', 'FP nom. (%)', 'Rated PF (%)']) da('bushing', [b('Bujes C1', '%', serie('Medido', { H1: { y: 0.95, extra: { [k]: 0.3, ...C } } }))], ROJO, {}, DOS, k);
    da('bushing', [b('Bushing C1 power factor', '%', serie('Measured', { H1: 0.95 }), serie('Nameplate', { H1: 0.3 }))], ROJO, {}, DOS);
  });
  test('desbalance ya en %, y GΩ dicho solo en el nombre de la serie', () => {
    for (const k of ['Criterio NETA', 'IEEE C57.152', 'Tolerancia', '2021', 'FAT', 'Máx. admisible']) da('resistencia', [bloque('resistencia', 'Desbalance de resistencia de devanados AT', '%', serie('Desbalance (%)', { 1: 7 }), serie(k, { 1: 2 }))], ROJO, {}, DOS, k);
    for (const u of ['', 'Aislamiento (GΩ)', 'valor']) da('aislamiento', [bloque('aislamiento', 'Resistencia de aislamiento', u, serie('Aislamiento (GΩ)', { 'AT–T': 1.2 }), serie('IP', { 'AT–T': 1.8 }))], NARANJA, {}, DOS, u);
  });
  test('tan δ: «AT–Tierra (CH)» corregida es la CH guardada en caliente', () => {
    const med = [0.62, 0.55, 0.58], cor = [0.41, 0.36, 0.38], inf = { tand: ['CH', 'CHL', 'CL'].map((code, i) => ({ code, valor_pct: med[i] })) };
    for (const xs of [['AT–Tierra (CH)', 'AT–BT (CHL)', 'BT–Tierra (CL)'], ['AT–T', 'AT–BT', 'BT–T'], ['ICH', 'ICHL', 'ICL'], ['CH', 'CHL', 'CL']]) {
      da('tand', [bloque('tand', 'Factor de potencia', '%', serie('FP medido', Object.fromEntries(xs.map((x, i) => [x, { y: med[i], extra: { 'FP a 20 °C': cor[i] } }]))))], VERDE, inf, P20, xs[0]);
    }
    // Una sección que nadie corrigió sigue contando con su valor.
    da('tand', [bloque('tand', 'Factor de potencia', '%', serie('FP medido', { 'AT–T': 0.62, 'BT–T': { y: 0.58, extra: { 'FP a 20 °C': 0.38 } } }))], NARANJA, inf, P20);
  });
});

describe('rótulos', () => {
  test('el índice de polarización se reconoce en plural y pegado', () => {
    for (const r of ['Índices de polarización', 'Índice de polarización', 'indicePolarizacion', 'IP', 'P.I.']) assert.ok(esIP(r), r);
    for (const r of ['Corriente de polarización', 'Inductancia de polarización', 'Descripción']) assert.ok(!esIP(r), r);
    const gohm = bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie('1 min', { 'AT–T': 20, 'BT–T': 18 }));
    const t = tarjeta('aislamiento', [gohm, bloque('aislamiento', 'Índices de polarización (R10 min / R1 min)', '', serie('Valor', { 'AT–T': 0.85, 'BT–T': 1.6 }))], {}, DOS);
    assert.deepEqual([t.estado, /IP 0\.85/.test(t.texto)], [ROJO, true]);
  });
  test('los bornes de la placa no son tensiones', () => {
    for (const p of ['H1-H3 110 kV / X1-X0 13.8 kV', 'H1-H2-H3: 110 kV / X0-X1-X2-X3: 13.8 kV', 'H1, H2, H3: 110 kV / X1, X2, X3: 13.8 kV', 'H1: 110 kV / X1: 13.8 kV', '1U-1V-1W 110 kV / 2U-2V-2W 13.8 kV', '110/13.8 kV']) assert.deepEqual(tensionesKv(p), DOS, p);
    assert.deepEqual(tensionesKv('H1-H0: 110 kV'), [110]);
  });
});

describe('corregir una fila: quita esa lectura y ninguna otra', () => {
  const fases = (dev, ...v) => ['A', 'B', 'C'].map((f, i) => serie(`${dev}Fase ${f}`, v[i]));
  const mal = (x) => [{ [x]: 19.28 }, { [x]: 19.3 }, { [x]: 21.9 }];
  test('la lectura corregida no vuelve aunque el bloque la llame por su tensión o su borne', () => {
    const inf = { resistencia: [{ devanado: 'BT', delta_max_pct: 0.3 }], editados: ['resistencia:BT'] };
    for (const x of ['13.8 kV', 'Y', 'BT', 'Y1-Y0']) da('resistencia', [bloque('resistencia', 'Resistencia de devanados MT y BT (R medida)', 'mΩ', ...fases('', ...mal(x)))], VERDE, inf, TRES, x);
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados BT', 'mΩ', ...fases('', ...mal('X1-X0')))], VERDE, { ...inf, resistencia: [{ devanado: 'AT', delta_max_pct: 0.2 }, ...inf.resistencia] }, []);
    const ais = { aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 35 }], editados: ['aislamiento:AT'] };
    for (const x of ['AT vs BT+Tierra', 'AT contra BT y tierra', 'AT–(BT+T)', 'AT–T']) da('aislamiento', [bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie('1 min', { [x]: 0.35 }))], VERDE, ais, DOS, x);
  });
  test('una fila guardada como «MT y BT» cubre los dos devanados', () => {
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados MT y BT', 'mΩ', ...fases('BT - ', ...mal('BT')))], VERDE,
      { resistencia: [{ devanado: 'MT y BT', delta_max_pct: 0.3 }], editados: ['resistencia:MT/BT'] });
  });
  test('con tres devanados, corregir MT no tapa la falla de BT', () => {
    const inf = { resistencia: [{ devanado: 'AT', delta_max_pct: 0.2 }, { devanado: 'MT', delta_max_pct: 0.4 }], editados: ['resistencia:MT'] };
    const b = bloque('resistencia', 'Resistencia de devanados MT y BT', 'mΩ', ...fases('MT - ', { 'MT-A': 161 }, { 'MT-B': 161 }, { 'MT-C': 190 }), ...fases('BT - ', { 'BT-A': 19.28 }, { 'BT-B': 19.3 }, { 'BT-C': 21 }));
    for (const tensiones of ['110/34.5/13.8 kV', '110/34.5-13.8 kV', '110/34.5 kV']) da('resistencia', [b], ROJO, { ...inf, identidad: { tensiones } }, TRES, tensiones);
    const ais = bloque('aislamiento', 'Aislamiento', 'GΩ', serie('1 min', { 'AT–T': 20, 'MT–T': 0.12, 'BT–T': 0.8 }));
    da('aislamiento', [ais], NARANJA, { identidad: { tensiones: '110/34.5-13.8 kV' }, aislamiento: [{ devanado: 'MT', asociado: 'Tierra', gohm: 12 }], editados: ['aislamiento:MT'] });
  });
  test('sin tensiones de placa, MT y BT en bloques separados siguen siendo dos devanados', () => {
    const rel = (t, d) => bloque('relacion', 'Relación de transformación ' + t, '', ...['A', 'B', 'C'].map((f) => serie('Fase ' + f, { 1: { y: 3, extra: { '%DIF': d } } })));
    da('relacion', [rel('AT/MT', 2.5), rel('AT/BT', 1.4)], ROJO, { relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.1 }], editados: ['relacion:AT/MT'] }, []);
    const res = (d, c) => bloque('resistencia', 'Resistencia de devanados ' + d, 'mΩ', serie('Fase A', { 1: 100 }), serie('Fase B', { 1: 100.1 }), serie('Fase C', { 1: c }));
    da('resistencia', [res('AT', 100.2), res('MT', 120), res('BT', 113)], ROJO, { resistencia: [{ devanado: 'MT', delta_max_pct: 0.4 }], editados: ['resistencia:MT'] }, []);
  });
  test('en dos devanados «X», «MT» y «BT» siguen siendo el mismo', () => {
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados', 'mΩ', ...fases('AT - ', { 1: 100 }, { 1: 100.1 }, { 1: 100.2 }), ...fases('X - ', ...mal('X1-X0')))], VERDE,
      { resistencia: [{ devanado: 'BT', delta_max_pct: 0.3 }], editados: ['resistencia:BT'] }, [34.5, 0.48]);
  });
  test('corregir AT/MT no quita la relación AT/BT aunque las series se llamen por el borne', () => {
    const r = (titulo, dif, n) => bloque('relacion', titulo, '', ...n.map((nombre) => serie(nombre, { 3: { y: 8.08, extra: { '%DIF': dif } } })));
    const inf = { relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.06 }, { devanado: 'AT', asociado: 'BT' }], editados: ['relacion:AT/MT'] };
    for (const [a, b] of [['Relación de transformación AT/MT', 'Relación de transformación AT/BT'], ['Relación 110/34.5 kV', 'Relación 110/13.8 kV'], ['Relación H-X', 'Relación H-Y']]) {
      for (const n of [['Fase A (H1-H3)', 'Fase B (H2-H1)', 'Fase C (H3-H2)'], ['AT - Fase A', 'AT - Fase B', 'AT - Fase C'], ['Fase A', 'Fase B', 'Fase C']]) {
        da('relacion', [r(a, 2.5, n), r(b, 1.4, n)], ROJO, inf, TRES, `${b} · ${n[0]}`);
        da('relacion', [r(a, 2.5, n), r(b, 0.1, n)], VERDE, inf, TRES, `${b} · ${n[0]} sana`);
      }
    }
  });
  test('tan δ de tres devanados: corregir CL no tapa CT, se escriba como se escriba', () => {
    const inf = { tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.32 }, { code: 'CT', valor_pct: 0.45 }], editados: ['tand:CL'] };
    for (const [h, l, t] of [['CH', 'CL', 'CT'], ['AT–T', 'MT–T', 'BT–T'], ['AT-Tierra (CH)', 'MT-Tierra (CL)', 'BT-Tierra (CT)'], ['ICH', 'ICL', 'ICT']]) {
      const b = bloque('tand', 'Factor de potencia', '%', serie('FP medido', { [h]: 0.31, [l]: 3.2, [t]: 0.45 }), serie('FP corregido a 20 °C', { [h]: 0.3, [l]: 3.1, [t]: 0.56 }));
      da('tand', [b], NARANJA, inf, TRES, t);
    }
  });
  test('núcleo, herrajes y yugo son lecturas distintas', () => {
    assert.deepEqual(['Núcleo–Tierra', 'Core-Gnd', 'Herrajes–Tierra', 'Yugo–Tierra', 'Núcleo–Herrajes', ''].map(marcaNucleo), ['nucleo', 'nucleo', 'nucleo:herrajes', 'nucleo:yugo', 'nucleo:núcleo–herrajes', 'nucleo']);
    const b = bloque('aislamiento', 'Aislamiento del núcleo a 500 V CC', 'MΩ', serie('1 min', { 'Núcleo-Tierra': 65, 'Herrajes-Tierra': 4 }));
    const inf = { aislamiento: [{ devanado: 'Núcleo', asociado: 'Tierra', gohm: 0.65 }], editados: ['nucleo'] };
    da('nucleo', [b], NARANJA, inf);
    da('nucleo', [{ ...b, series: [serie('1 min', { 'Núcleo-Tierra': 65 })] }], VERDE, inf);
    for (const t of ['Aislamiento del núcleo y herrajes (500 V CC)', 'Resistencia de aislamiento núcleo–herrajes–tanque (500 V)']) da('nucleo', [bloque('nucleo', t, 'MΩ', serie('Aislamiento (MΩ)', { '1 min': 4 }))], VERDE, inf, TRES, t);
    da('nucleo', [b], VERDE, { aislamiento: [...inf.aislamiento, { devanado: 'Herrajes', asociado: 'Tierra', gohm: 0.7 }], editados: ['nucleo', 'nucleo:herrajes'] });
  });
});

describe('qué marca «Editar datos»', () => {
  const m = (mas) => ({ tand: {}, excitacion_delta: '', relacion: [], resistencia: [], aislamiento: [], collar_mw: '', drmOn: false, drm_min: '', drm_max: '', ...mas });
  const ais = (devanado, asociado, gohm) => m({ aislamiento: [{ devanado, asociado, gohm }] });
  const rel = (devanado, asociado, desviacion_pct) => m({ relacion: [{ i: 0, devanado, asociado, desviacion_pct }] });
  test('«P – Tierra» es el devanado de alta, no todo el aislamiento', () => {
    assert.deepEqual(pruebasEditadas({}, m(), ais('P', 'Tierra', '35')), ['aislamiento:AT']);
    assert.deepEqual(pruebasEditadas({}, m(), ais('T', 'T', '35')), ['aislamiento:BT']);
    assert.deepEqual(pruebasEditadas({}, m(), ais('AT', 'T', '35')), ['aislamiento:AT']);
  });
  test('el par escrito con letras es ese par, no «AT» a secas', () => {
    for (const [d, a] of [['P', 'S'], ['H', 'X'], ['P', 'Sec.'], ['AT', 'MT']]) {
      assert.deepEqual(pruebasEditadas({}, m(), ais(d, a, '40')), ['aislamiento:AT/MT'], `${d}–${a}`);
      assert.deepEqual(pruebasEditadas({}, m(), rel(d, a, '0.2')), ['relacion:AT/MT'], `${d}–${a}`);
    }
    const pdf = [bloque('aislamiento', 'Aislamiento', 'GΩ', serie('1 min', { 'AT-MT': 30, 'AT-T': 0.4, 'MT-T': 30 }))];
    da('aislamiento', pdf, NARANJA, { aislamiento: [{ devanado: 'P', asociado: 'S', gohm: 30 }], editados: pruebasEditadas({}, m(), ais('P', 'S', '30')) }, [110, 34.5]);
  });
  test('completar el otro devanado de una relación no marca todas las de AT', () => {
    assert.deepEqual(pruebasEditadas({}, rel('AT', '', '1.9'), rel('AT', 'MT', '0.19')), ['relacion:AT/MT']);
    assert.deepEqual(pruebasEditadas({}, rel('AT', '', '1.9'), rel('AT', 'MT', '1.9')), []);
    assert.deepEqual(pruebasEditadas({ editados: ['relacion:AT'] }, rel('AT', '', '1.9'), rel('AT', 'MT', '1.9')), ['relacion:AT/MT']);
  });
  test('cambiar solo el rótulo no es corregir el valor; pasarla a otro devanado, sí', () => {
    assert.deepEqual(pruebasEditadas({}, rel('AT', 'MT', '0.2'), rel('AT', 'MT (YNyn0)', '0.2')), []);
    assert.deepEqual(pruebasEditadas({}, rel('AT', 'MT', '0.2'), rel('AT', 'BT', '0.2')).sort(), ['relacion:AT/BT', 'relacion:AT/MT']);
  });
});

describe('reactancia: el cambio frente al ensayo anterior es un criterio de IEEE (p. 44)', () => {
  const z = (y, placa) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { 'AT-BT': placa ? { y, extra: { 'Placa (%)': placa } } : y }));
  const juntos = (...pares) => { const infs = pares.map(([ano, bs, mas]) => completarInforme({ ano, ...mas }, bs, DOS)); anotarCambios(infs); return infs; };
  const reactancia = (inf) => calificarPrueba('reactancia', inf, { kvs: DOS });
  test('la tarjeta, el estado vigente y la tendencia dicen lo mismo', () => {
    for (const mas of [{}, { tand: [{ code: 'CH', valor_pct: 0.3 }] }]) {
      const infs = juntos([2022, [z(10.1, 10)]], [2024, [z(10.6)], mas]), t = reactancia(infs[1]);
      assert.equal(t.estado, NARANJA); assert.match(t.texto, /cambió \+4\.95% desde el ensayo anterior/);
      assert.equal(informeVigente(infs).ano, 2024);
      assert.equal(estadoVigente(infs, { kvs: DOS }), NARANJA);
      assert.equal(analisisTendencia(infs, { kvs: DOS }).find((x) => x.key === 'reactancia').estado, NARANJA);
      assert.deepEqual(t.cuerpos.map((c) => [c.id, c.estado.nivel]), [['NETA', -1], ['IEEE', 2]]);
    }
  });
  test('hasta 2 % no es significativo, de 2 a 3 % se vigila, y dentro de placa también cuenta', () => {
    assert.equal(reactancia(juntos([2022, [z(10)]], [2024, [z(10.15)]])[1]).estado, VERDE);
    assert.equal(reactancia(juntos([2022, [z(10)]], [2024, [z(10.25)]])[1]).estado, AMBAR);
    assert.equal(reactancia(juntos([2022, [z(9.8, 10)]], [2024, [z(10.29, 10)]])[1]).estado, NARANJA);
    assert.match(reactancia(juntos([2022, [z(10, 10)]], [2024, [z(9, 10)]])[1]).texto, /^10% · cambió -10%/);
  });
  test('sin un ensayo anterior comparable no cambia nada', () => {
    const [a] = juntos([2024, [z(10.1, 10)]]);
    assert.equal(reactancia(a).estado, VERDE);
    const infs = juntos([2022, [z(10)]], [2024, [z(10.6)]]);
    infs.shift(); anotarCambios(infs); // borraron el informe anterior
    assert.ok(reactancia(infs[0]).estado.nivel < 0);
  });
  test('se compara con el último ensayo de la MISMA conexión, no con el inmediatamente anterior', () => {
    const zp = (y, placa, x) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { [x]: { y, extra: { 'Placa (%)': placa } } }));
    const movil = juntos([2023, [zp(10.52, 10.5, 'AT–MT')], { identidad: { tensiones: '110 / 34.5 / 13.8 kV' } }], [2024, [zp(11.6, 11.55, 'AT–MT')], { identidad: { tensiones: '66 / 34.5 / 13.8 kV' } }]);
    assert.equal(reactancia(movil[1]).estado, VERDE, 'el móvil a 110 kV y a 66 kV no se comparan');
    const infs = juntos([2020, [zp(9.75, 10, 'AT–MT')]], [2022, [zp(6, 6, 'AT–BT')]], [2024, [zp(10.25, 10, 'AT–MT')]]);
    assert.match(reactancia(infs[2]).texto, /cambió \+5\.13% desde el ensayo anterior/);
    const t = analisisTendencia(infs, { kvs: DOS }).find((x) => x.key === 'reactancia');
    assert.deepEqual([t.estado, t.cambios.at(-1).delta], [NARANJA, 5.13]);
  });
  test('el detalle del bloque usa el cambio de SUS tomas', () => {
    const otro = { ...z(8.1, 8), titulo: 'Impedancia de cortocircuito AT/MT', series: [serie('Impedancia', { 'AT-MT': { y: 8.1, extra: { 'Placa (%)': 8 } } })] };
    const infs = juntos([2022, [z(10, 10), otro]], [2024, [z(9.71, 9.7), otro]]);
    const cambios = infs[1].medido.reactancia.cambios, bs = conCriterios({ bloques: [z(9.6, 9.7), otro] }, DOS, { ano: 2024, cambios: { ...cambios, ...Object.fromEntries(Object.keys(cambios).filter((k) => /at-bt/.test(k)).map((k) => [k, -4])) } }).bloques;
    assert.deepEqual(bs.map((b) => medirBloque(b).mn.consolidado), [NARANJA, VERDE]);
  });
});

describe('el informe vigente es el último que dice algo de la unidad', () => {
  const viejo = [2022, [], { tand: [{ code: 'CH', valor_pct: 0.3 }] }];
  const junta = (...pares) => { const infs = pares.map(([ano, bs, mas]) => completarInforme({ ano, ...mas }, bs, DOS)); anotarCambios(infs); return infs; };
  const z = (y) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { 'AT-BT': y }));
  test('aunque solo traiga el IP, la capacitancia de un buje o una reactancia que cambió', () => {
    for (const [infs, estado] of [
      [junta([2022, [z(10)], viejo[2]], [2024, [z(10.25)]]), AMBAR],
      [junta(viejo, [2024, [bloque('aislamiento', 'Índice de polarización', '', serie('IP', { 'AT-T': 0.8 }))]]), ROJO],
      [junta(viejo, [2024, [bloque('bushing', 'Capacitancia C1 de bujes', 'pF', serie('C1', { H1: { y: 448, extra: { 'C1 placa (pF)': 400 } } }))]]), NARANJA]]) {
      assert.equal(informeVigente(infs).ano, 2024);
      assert.equal(estadoVigente(infs, { kvs: DOS }), estado);
      assert.ok(analisisTendencia(infs, { kvs: DOS }).some((x) => x.estado === estado), 'Tendencia también lo dice');
    }
    // Una reactancia que apenas cambió no tapa el tan δ malo del informe anterior.
    const infs = junta([2022, [z(10)], { tand: [{ code: 'CH', valor_pct: 1.35 }] }], [2024, [z(10.05)]]);
    assert.equal(estadoVigente(infs, { kvs: DOS }), ROJO);
  });
});

describe('lo que se lee sin IA', () => {
  const lee = (t) => medicionesDelLector(extraerMediciones(t));
  const tand = (t) => Object.fromEntries(lee(t).tand.map((x) => [x.code, x.valor_pct]));
  const suelto = (t) => lee(t).sin_confirmar || {};
  const FP = 'CH 0.32 % CHL 0.30 % CL 0.35 %. ';
  test('el límite de la norma no es la tan δ ni la excitación medida', () => {
    assert.deepEqual(tand('Factor de potencia del aislamiento a 10 kV, corregido a 20 °C. CH (≤ 0.5 %) 0.82 %. CHL (≤ 0.5 %) 0.31 %. CL (≤ 0.5 %) 1.35 %.'), { CH: 0.82, CHL: 0.31, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. Criterio NETA para CH, CHL y CL: ≤ 0.5 %. Resultados: CH 0.82 % CHL 0.31 % CL 1.35 %'), { CH: 0.82, CHL: 0.31, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. ' + FP), { CH: 0.32, CHL: 0.3, CL: 0.35 });
    for (const t of ['Corriente de excitación AT a 10 kV. Criterio IEEE C57.152: diferencia ≤ 10 %. H1 12.1 mA H2 8.3 mA H3 19.4 mA', 'Corriente de excitación AT. H1 12.1 mA H2 8.3 mA H3 19.4 mA. Diferencia máxima permitida 10 %']) {
      const d = lee(t).excitacion; assert.ok(d && d.delta_pct > 30, `${t}: ${JSON.stringify(d)}`);
    }
  });
  test('el veredicto o la norma delante del número no lo convierten en límite', () => {
    assert.deepEqual(tand('Factor de potencia del aislamiento a 10 kV. CH: Aceptable (0.32 %). CHL: Aceptable (0.30 %). CL: No aceptable (1.35 %).'), { CH: 0.32, CHL: 0.3, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. CH dentro de norma 0.32 % CHL dentro de norma 0.30 % CL fuera de norma 1.35 %'), { CH: 0.32, CHL: 0.3, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia de CH según IEEE: 0.32 %, de CL según IEEE: 1.35 %'), { CH: 0.32, CL: 1.35 });
    assert.equal(tand('Conclusiones: el factor de potencia CL supera el límite, 1.35 %, y se recomienda secado. CH 0.32 % CHL 0.30 %').CL, 1.35);
    assert.equal(tand('Factor de potencia. CH Aceptable 0.32 % Humedad relativa 6 %').CH, 0.32);
    const exc = (t) => lee(t).excitacion.delta_pct;
    assert.equal(exc('Corriente de excitación AT a 10 kV. Desbalance fuera de norma 14 %.'), 14);
    assert.equal(exc('Corriente de excitación. Diferencia máxima permitida 10 %. Diferencia medida 14 %'), 14);
    for (const c of ['La diferencia no debe exceder 10 %.', 'Criterio: diferencia menor al 10 %.', 'Diferencia máxima 10 %.']) assert.equal(exc(`Corriente de excitación. ${c} H1 12.1 mA H2 8.3 mA H3 19.4 mA`), 37.63, c);
  });
  test('«máx.», «lím.», «menor a» y «normativo» son el límite, y cada sección lee la suya', () => {
    for (const l of ['máx.', 'lím.', 'menor a', '≤']) assert.deepEqual(tand(`Factor de potencia. CH (${l} 0.5 %) 0.82 % CHL (${l} 0.5 %) 0.31 % CL (${l} 0.5 %) 1.35 %`), { CH: 0.82, CHL: 0.31, CL: 1.35 }, l);
    assert.deepEqual(tand('Factor de potencia. Criterio: el FP de AT-Tierra, AT-BT y BT-Tierra debe ser ≤ 0.5 %. Resultados: AT-Tierra 0.32 %, AT-BT 0.30 %, BT-Tierra 1.35 %'), { CH: 0.32, CHT: 0.3, CT: 1.35 });
    for (const [t, k, v] of [['Relación de transformación. Desviación máxima normativa 0.5 %. Desviación obtenida 0.82 %', 'relacion', 0.82], ['Resistencia de devanados. Desbalance normativo 2 %. Desbalance medido 5.6 %', 'resistencia', 5.6],
      ['Resistencia de aislamiento. Valor normativo 5 GΩ. AT-T 15 GΩ BT-T 12 GΩ', 'aislamiento', 12], ['Relación de transformación Toma Medida Calculada % Dif Límite: -0.5 % a +0.5 % 1 3.112 3.110 0.06 2 3.055 3.053 0.07', 'relacion', 0.07],
      ['Relación de transformación. Desviación máxima permitida: 0.5 %. Desviación medida: 0.72', 'relacion', 0.72], ['Relación de transformación. Desviación (%) (límite ± 0.5 %): 0.72', 'relacion', 0.72],
      ['Resistencia de devanados. Desbalance (%), límite 2 %: AT 5.6 BT 1.1', 'resistencia', 5.6], ['Resistencia de devanados. El desbalance no debe exceder 2 %. Desbalance obtenido 5.6 %', 'resistencia', 5.6]]) assert.equal(suelto(t)[k], v, t);
  });
  test('el «50 mA» del criterio no es la corriente de una fase', () => {
    const exc = (t) => lee(t).excitacion;
    for (const c of ['Diferencia de 10 % para corrientes menores de 50 mA.', 'Si I < 50 mA, 10 %; si I > 50 mA, 5 %.', 'Hasta 50 mA se admite 10 %.']) {
      const { corriente_ma, delta_pct } = exc(`Corriente de excitación. ${c} Fase A 15.2 mA Fase B 12.1 mA Fase C 15.0 mA`);
      assert.equal(corriente_ma, 15.2, c);
      assert.ok(delta_pct <= 10, `${c}: ${delta_pct}`);
    }
  });
  test('los miles de MΩ se leen enteros y no tapan la lectura baja', () => {
    for (const [t, v] of [['12000 MΩ', 12], ['12.000 MΩ', 12], ['12,000 MΩ', 12], ['9500 MΩ', 9.5], ['12000 MΩ BT-Tierra 350 MΩ', 0.35], ['12000 MΩ ≥ 5000 MΩ', 12], ['0.350 MΩ', 0.00035]]) assert.equal(suelto('Resistencia de aislamiento AT-Tierra ' + t).aislamiento, v, t);
  });
  test('la prueba nombrada antes en el índice no esconde su medida', () => {
    assert.equal(suelto(FP + 'Resistencia de devanados: se compara el valor máximo y el mínimo de las tres fases en cada posición. Desbalance 6.4 %').resistencia, 6.4);
    assert.equal(suelto('Contenido: relación de transformación y su desviación frente a la placa, conclusiones del ensayo. ' + FP + 'Relación de transformación AT/BT: desviación 0.72 %').relacion, 0.72);
  });
  test('el aislamiento en MΩ: vale el «mínimo medido», no el mínimo que pide la norma', () => {
    for (const [t, v] of [['Resistencia de aislamiento: valor mínimo medido 350 MΩ (BT a tierra)', 0.35], ['Resistencia de aislamiento (mínimo según NETA 5000 MΩ). Aislamiento AT-Tierra 12500 MΩ, aislamiento BT-Tierra 350 MΩ', 0.35],
      ['Resistencia de aislamiento mínima obtenida: 420 MΩ', 0.42], ['Resistencia de aislamiento: valor mínimo medido 0.35 GΩ', 0.35]]) assert.equal(suelto(FP + t).aislamiento, v, t);
  });
  test('en una tabla, el límite o el veredicto de una fila no borra la lectura de la siguiente', () => {
    for (const t of ['AT-T 15 GΩ ≥ 5 GΩ BT-T 0.4 GΩ ≥ 5 GΩ', 'AT-T 15 GΩ Aceptable BT-T 0.4 GΩ Deficiente', 'AT-T 15 GΩ Cumple norma BT-T 0.4 GΩ No cumple', 'AT-T 15 GΩ Normal BT-T 0.4 GΩ Bajo']) assert.equal(suelto(FP + 'Resistencia de aislamiento ' + t).aislamiento, 0.4, t);
    for (const [t, v] of [['% Dif (límite ±0.5%) 1 3.188 3.212 0.75 2 3.110 3.112 0.06', 0.75], ['Toma Medida Calculada % Dif Límite 1 3.212 3.188 0.75 ±0.5 2 3.112 3.110 0.06 ±0.5 3 3.055 3.036 0.62 ±0.5', 0.75],
      ['desviación máxima admisible 0.5 %. Toma 5: medida 3.188, calculada 3.190, desviación 0.06 %', 0.06]]) assert.equal(suelto(FP + 'Relación de transformación ' + t).relacion, v, t);
  });
  test('no aprueba la prueba hasta que alguien lo confirme, sección por sección', () => {
    const inf = { ano: 2024, tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.35 }], excitacion: { delta_ext_pct: 4 }, sin_confirmar: { resistencia: 6.2 }, resistencia: [{ devanado: 'BT', delta_max_pct: 0.5 }], pdf: { estado: 'extraido' } };
    for (const k of ['tand', 'excitacion', 'resistencia']) assert.equal(calificarPrueba(k, inf, {}).estado, AMBAR, k);
    assert.equal(leidoSinConfirmar({ ...inf, editados: ['tand:CH'] }, 'tand'), 0.35);
    assert.equal(calificarPrueba('tand', { ...inf, editados: ['tand:CH', 'tand:CL'] }, {}).estado, VERDE);
    assert.equal(calificarPrueba('tand', { ...inf, tand: [{ code: 'CH', valor_pct: 1.4 }] }, {}).estado, ROJO, 'la duda no tapa un fuera de norma');
    for (const x of [inf, { ano: 2024, resistencia: [{ devanado: 'AT', delta_max_pct: 1.2, verificar: true }] }]) for (const g of bloquesTendencia([x])) assert.equal(medirBloque(g).mn.consolidado, AMBAR, 'la gráfica de Tendencia: ' + g.titulo);
    assert.equal(analisisTendencia([inf], {}).find((x) => x.key === 'tand').estado, AMBAR);
    // Lo sano de antes ya no vale si el último trae una lectura sin confirmar.
    const nuevo = { ano: 2024, sin_confirmar: { resistencia: 6.4 }, pdf: { estado: 'extraido' } };
    assert.equal(analisisTendencia([{ ano: 2022, resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }] }, nuevo], {}).find((x) => x.key === 'resistencia').estado, AMBAR);
    for (const k of ['tand', 'excitacion']) assert.equal(calificarPrueba(k, { ...inf, sin_confirmar: {}, pdf: { estado: 'procesado' }, editados: [] }, {}).estado, VERDE, k);
  });
});

describe('la tabla de tan δ sin corregir dice por qué no califica', () => {
  test('cuenta las lecturas excluidas', () => {
    const b = (titulo, nombre, o) => bloque('tand', titulo, '%', serie(nombre, o));
    const bloques = conCriterios({ bloques: [b('FP a 10 kV corregido', 'FP 10 kV a 20 °C', { CH: 0.42, CHL: 0.31, CL: 0.38 }), b('FP a 2 kV', 'FP 2 kV', { CH: 1.3, CHL: 0.6, CL: 0.7 })] }, TRES, { ano: 2024 }).bloques;
    const inf = { ano: 2024, label: '2024', id: 'a', kvs: TRES, minNeta: 5, bloques };
    const filas = [...gruposDe('tand', [inf]).values()].flat().map((e) => filaDe('tand', inf, e.a, e.bloque));
    assert.deepEqual(filas.map((f) => [f.metrica, f.sinCorregir]).sort(), [[0.42, 0], [null, 3]].sort());
  });
});
