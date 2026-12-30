// Salud de Activos 2027 · detalle por variable (ADR-298).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlDetalle, chedong, ESCALAS, fmt, escalaLimites } from '../assets/js/ui/salud2027/detalle.js';
import { indiceSalud, gasesCombustibles } from '../assets/js/domain/salud2027.js';

// Datos INVENTADOS (el repo es público: nada de certificados reales).
const m = { reporte: '900001', fecha_muestra: '2026-01-15', H2: '1200', CH4: '800', C2H4: '3,1', C2H6: '500', TDGC: 2503.1,
  CO: '310', CO2: '2100', C2H2: '2,4', n_tdgc: 5, n_co: 3, n_co2: 2, n_c2h2: 1, DGA: 4.25, kv: '34,5',
  RD: ' 22', TI: ' 27,0', NN: '<0,02', IC: '>1350', n_rd: 5, n_ic: 2, ADFQ: 4.4 };
const e = { EDAD: 2, ano_fab: 2010, edad_anos: 17, edad_corte: 2027, FUR: 1, fur_excel_ppb: '120', fur_nuevo_ppb: '45',
  fur_reporte: '900002 (2026-01-15)', fur_acumulado_ppb: 120, fur_fuente: 'Mayor entre el Excel 2026 y el 2-FAL del certificado', CRG: 2, crg_pct: 72.5, crg_periodo: '2026-01_2026-12',
  crg_clase: 'firme', crg_leido: '2026-12-10', PYT: 1, HER: 1 };
const notas = { DGA: 4.25, ADFQ: 4.4, EDAD: 2, FUR: 1, CRG: 2, PYT: 1, HER: 1 };

describe('Salud 2027 · detalle por variable (ADR-298)', () => {
  test('cada variable con sus parámetros, su cálculo y el índice paso a paso', () => {
    const g = gasesCombustibles(m);
    const h = htmlDetalle(m, e, notas, indiceSalud(notas, { gases: g }), g);
    for (const t of ['Índice de salud (Ed. 03)', 'DGA · gases disueltos', 'ADFQ · aceite', 'FUR · furanos', 'CRG · cargabilidad',
      'EDAD', 'HER · hermeticidad', 'PYT · protecciones y telecontrol']) assert.ok(h.includes(t), t);
    assert.match(h, /1200 ppm/); assert.match(h, /2\.503,1/);
    assert.match(h, /DGA = 0,7 × 5 \+ 0,3 × 2,5 = <b>4,25<\/b>/);
    assert.match(h, /ADFQ = 0,8 × 5 \+ 0,2 × 2 = <b>4,4<\/b> · NN «<?(&lt;)?0,02»: .*se usa la nota más severa \(2\)/);
    assert.match(h, /34,5 kV \(hasta 69 kV\)/);
    assert.match(h, /Índice de salud \(entero más cercano\)<\/td><td><span class="s27-nota s27-c3">3<\/span>/); assert.ok(!/2,54/.test(h), 'el índice no se muestra con decimales (ADR-304)'); assert.match(h, /2\.816 ppm \(≤ 4\.630\)/); assert.match(h, /ninguna/);
    assert.match(h, /17 años/); assert.match(h, /72,5 %/); assert.match(h, /120 ppb/); assert.match(h, /el mayor/);
  });
  test('sin datos del equipo, cada tarjeta dice «sin dato» y no se rompe', () => {
    const h = htmlDetalle({}, undefined, {}, indiceSalud({}), null);
    assert.equal((h.match(/sin dato/g) || []).length, 8, 'las 8 tarjetas');
    assert.match(h, /incompleto: falta DGA, ADFQ, EDAD, FUR, CRG, PYT, HER/);
  });
  test('un 2-FAL que el Ingeniero dio para reemplazar al Excel no se rotula «Excel 2026» (§299)', () => {
    const r = { FUR: 1, fur_excel_ppb: '90', fur_fuente: 'Reporte entregado por el Ingeniero', fur_nota: 'reemplaza el del Excel' };
    const h = htmlDetalle({}, r, {}, indiceSalud({}), null);
    assert.match(h, /2-FAL de su reporte \(reemplaza al Excel 2026\)/); assert.match(h, /Nota de ese valor/);
    assert.ok(!/2-FAL en el Excel 2026/.test(h));
    assert.match(readFileSync('assets/js/ui/salud2027/app.js', 'utf8'), /ppb · su reporte/);
  });
  test('CO y CO2 con los límites IEEE del certificado (opción B, §34); sin límites, la escala fija y se dice', () => {
    assert.deepEqual(escalaLimites('900', '1100').map((x) => x[1]), ['> 2.200', '1.650–2.200', '1.100–1.650', '900–1.100', '≤ 900']);
    assert.equal(escalaLimites('', '1100'), null);
    const conLim = { ...m, lim_co_t1: '900', lim_co_t2: '1100', lim_co2_t1: '5000', lim_co2_t2: '7000' };
    const h = htmlDetalle(conLim, e, notas, indiceSalud(notas), 0);
    assert.match(h, /CO \(ppm\) · límites IEEE C57\.104-2019 de su certificado: Tabla 1 = 900, Tabla 2 = 1\.100/);
    assert.match(h, /CO2 \(ppm\) · límites IEEE C57\.104-2019 de su certificado: Tabla 1 = 5\.000, Tabla 2 = 7\.000/);
    assert.match(htmlDetalle(m, e, notas, indiceSalud(notas), 0), /CO \(ppm, escala fija del documento\)/);
  });
  test('equipo de más de 69 kV: su propia escala de rigidez; un aceite tratado sí suma (ADR-301)', () => {
    const h = htmlDetalle({ ...m, kv: '110' }, { ...e, fur_fuente: 'Excel 2026 + 2-FAL del certificado (suma: aceite tratado)' }, notas, indiceSalud(notas), 0);
    assert.match(h, /110 kV \(más de 69 kV\)/); assert.match(h, /≥ 52/); assert.match(h, /<b>Suma<\/b>/);
  });
  test('la tabla muestra el peso en el encabezado y el índice entero antes del estado de salud (ADR-304)', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, /peso \$\{PESO_TXT\.DGA\}/); assert.match(t, /Índice de salud: \$\{chip\(r\.porPesos\)\}/);
    assert.match(t, /Estado de salud: \$\{chip\(r\.condicion\)\}/); assert.ok(!/title="Índice \$\{hi\}/.test(t));
  });
  test('Chedong: DP y % de vida desde el 2-FAL; bajo 14 ppb no se estima', () => {
    const c = chedong(3456);
    assert.equal(Math.round(c.dp), 293); assert.equal(Math.round(c.vida), 72);
    assert.equal(chedong(13), null); assert.equal(chedong(null), null);
  });
  test('cada escala tiene sus 5 notas de 5 a 1 y los números van en formato colombiano', () => {
    for (const [k, b] of Object.entries(ESCALAS)) assert.deepEqual(b.map((x) => x[0]), [5, 4, 3, 2, 1], k);
    assert.equal(fmt(65597), '65.597'); assert.equal(fmt(2.5, 2), '2,50');
  });
  test('la tabla abre el detalle con un clic en la fila', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, /data-s27-fila=/); assert.match(t, /htmlDetalle\(/); assert.match(t, /s27-fila-det/);
  });
});
