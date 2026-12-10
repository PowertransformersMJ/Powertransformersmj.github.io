// Cargabilidad SCADA · horas que el PARQUE aún no cargó (`99 §254`, corrige `§251`). Pedido del Ingeniero (2026-12-09):
// «cada vez que hay un nuevo mes los datos que se corroboran pasan a ser provisionales». Un mes a medias ya no se castiga por
// los días que el SCADA aún no exporta; pero el hueco de un punto que DEJÓ de exportarse en un mes completo (Oriente →
// ENERGUA, sep-2026) sigue contando: eso fue lo que `§251` cambió de más. Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resumenFisico } from '../assets/js/domain/scada_carga_kpis.js';
import { CODIGO } from '../assets/js/domain/scada_carga_config.js';
import { coberturaSinNoCargadas, horasNoCargadasEnVentana } from '../assets/js/domain/scada_carga_no_cargadas.js';
import { ventanaDeMes } from '../assets/js/domain/scada_carga_series.js';
import { filasLista } from '../assets/js/domain/scada_carga_vista.js';
import { fusionarHomologacion, leerFilasHomologacion } from '../assets/js/domain/scada_carga_homologacion.js';
import { claveId } from '../assets/js/domain/scada_carga_csv.js';

const H = 744;
/** Tres fases de corriente: válidas en [0, validas) salvo `huecos`; el resto, sin archivo. */
function fam(validas, huecos = []) {
  const mk = () => {
    const v = new Float32Array(H).fill(NaN); const m = new Uint8Array(H).fill(CODIGO.SIN_ARCHIVO); const b = new Uint8Array(H);
    for (let h = 0; h < validas; h++) if (!huecos.includes(h)) { v[h] = 100 + (h % 24); m[h] = CODIGO.VALIDO; }
    return { v, m, b };
  };
  return { IR: mk(), IS: mk(), IT: mk() };
}
const DIC = '11111111' + '0'.repeat(23);

describe('el resumen guardado cuenta el mes entero (se retira la regla por punto de §251)', () => {
  test('un punto que deja de exportarse el día 2 de un mes COMPLETO: su hueco pesa (como antes de §251)', () => {
    const r = resumenFisico(fam(48), 13.8);
    assert.equal(r.servicio, H);
    assert.equal(r.cobertura, 48 / H);
  });
  test('mes completo y sin huecos: igual que siempre', () => {
    const r = resumenFisico(fam(H), 13.8);
    assert.equal(r.servicio, H); assert.equal(r.cobertura, 1);
  });
});

describe('coberturaSinNoCargadas: la vista descuenta las horas que el PARQUE no cargó', () => {
  test('diciembre con 8 de 31 días: 192 medidas de 744 → 100 % (antes 26 % → provisional)', () => {
    assert.equal(coberturaSinNoCargadas({ cob: 192 / H, servicio: H, i: { n: 192 } }, 552), 1);
  });
  test('un hueco en MEDIO de esos 8 días sigue contando', () => {
    assert.equal(coberturaSinNoCargadas({ cob: 168 / H, servicio: H, i: { n: 168 } }, 552), 168 / 192);
  });
  test('mes completo (nada sin cargar): la cobertura guardada tal cual', () => {
    assert.equal(coberturaSinNoCargadas({ cob: 0.42, servicio: H, i: { n: 312 } }, 0), 0.42);
  });
  test('un resumen guardado con la regla de §251 (servicio ya recortado) no pasa de 100 % ni se rompe', () => {
    assert.equal(coberturaSinNoCargadas({ cob: 1, servicio: 192, i: { n: 192 } }, 552), 1);
  });
  test('sin resumen o sin datos: null / lo guardado', () => {
    assert.equal(coberturaSinNoCargadas(null, 552), null);
    assert.equal(coberturaSinNoCargadas({ cob: 0.3 }, 552), 0.3);
  });
});

describe('horasNoCargadasEnVentana (detalle de un equipo)', () => {
  const cat = { meses: { '2026-11': { dias: '1'.repeat(30), completo: true }, '2026-12': { dias: DIC, completo: false } } };
  test('el mes de diciembre entero: 23 días × 24 h', () => {
    const w = ventanaDeMes('2026-12');
    assert.equal(horasNoCargadasEnVentana(cat, w.desde, w.hasta), 552);
  });
  test('la primera semana de diciembre: 0; un mes completo: 0; sin catálogo: 0', () => {
    const w = ventanaDeMes('2026-12');
    assert.equal(horasNoCargadasEnVentana(cat, w.desde, w.desde + 7 * 24 * 3600e3), 0);
    const n = ventanaDeMes('2026-11');
    assert.equal(horasNoCargadasEnVentana(cat, n.desde, n.hasta), 0);
    assert.equal(horasNoCargadasEnVentana(null, w.desde, w.hasta), 0);
  });
  test('noviembre + diciembre: solo los días de diciembre que faltan', () => {
    assert.equal(horasNoCargadasEnVentana(cat, ventanaDeMes('2026-11').desde, ventanaDeMes('2026-12').hasta), 552);
  });
});

describe('la lista de UN mes usa la regla del parque', () => {
  const txs = [{ id: 'a', identificacion: { matricula: 'T1-X/X-DM1' }, ubicacion: { subestacion_nombre: 'DEMO UNO', zona: 'BOLIVAR' },
    electrico: { tension_primaria_kv: 34.5, tension_secundaria_kv: 13.8, corriente_nominal_primaria_a: 335, corriente_nominal_secundaria_a: 837 } }];
  const aoa = [['SUBESTACION', 'MATRICULA', 'swTrafo'], ['DEMO UNO', 'T1-X/X-DM1', '/EstDemo1/swTrafo1']];
  const homologacion = { filas: fusionarHomologacion(leerFilasHomologacion(aoa).filas, null).filas };
  const c1 = claveId('EstDemo1', 'swTrafo1');
  const r = { i: { n: 192, p50: 400, p95: 500, p99: 520, max: 540 }, sost: { v: 510 }, cob: 192 / H, servicio: H, horas: H, rUI: 1 };
  const resumenMes = { mes: '2026-12', claves: { [c1]: { N13_8: r } } };
  const cat = (dias, completo) => ({ meses: { '2026-12': { dias, completo } }, puntos: { [c1]: { niveles: { N13_8: {} } } } });
  test('diciembre a medias (8 días): firme; si esos días faltaran de verdad en un mes «completo», provisional', () => {
    const a = filasLista({ parque: txs, homologacion, catalogo: cat(DIC, false), resumenMes })[0];
    assert.equal(a.clase, 'firme');
    const b = filasLista({ parque: txs, homologacion, catalogo: cat('1'.repeat(31), true), resumenMes })[0];
    assert.equal(b.clase, 'provisional');
  });
  test('la vista y el detalle llaman a la regla del parque', () => {
    assert.match(readFileSync('assets/js/domain/scada_carga_vista.js', 'utf8'), /cobertura: r \? coberturaSinNoCargadas\(r, fueraMes\) : null/);
    assert.match(readFileSync('assets/js/ui/cargabilidad-scada/detalle.js', 'utf8'), /horasNoCargadasEnVentana\(ctx\.catalogo, desde, hasta\)/);
    assert.doesNotMatch(readFileSync('assets/js/domain/scada_carga_kpis.js', 'utf8'), /horasPorLlegar/);
  });
});
