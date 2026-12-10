// Cargabilidad SCADA · horas POR LLEGAR (`99 §251`, pedido del Ingeniero 2026-12-09: «cada vez que hay un nuevo mes los datos
// que se corroboran pasan a ser provisionales… simplemente es anexar un mes más»). Un mes a medias ya no hunde la cobertura:
// los días del final que aún no se exportan no cuentan como horas en servicio. Un hueco en MEDIO sigue contando. Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resumenFisico, horasPorLlegar } from '../assets/js/domain/scada_carga_kpis.js';
import { CODIGO, CALCULO } from '../assets/js/domain/scada_carga_config.js';

const H = 744; // un mes de 31 días
/** Tres fases de corriente: válidas en [0, validas), sin archivo en `huecos` y desde `validas` hasta el final. */
function fam(validas, huecos = []) {
  const mk = () => {
    const v = new Float32Array(H).fill(NaN); const m = new Uint8Array(H).fill(CODIGO.SIN_ARCHIVO); const b = new Uint8Array(H);
    for (let h = 0; h < validas; h++) if (!huecos.includes(h)) { v[h] = 100 + (h % 24); m[h] = CODIGO.VALIDO; }
    return { v, m, b };
  };
  return { IR: mk(), IS: mk(), IT: mk() };
}

describe('Horas por llegar: el mes en curso no se castiga por los días que aún no llegan', () => {
  test('8 de 31 días cargados: 552 h por llegar y cobertura 100 % (antes 192/744 ≈ 26 % → provisional)', () => {
    const f = fam(192);
    assert.equal(horasPorLlegar(f), 552);
    const r = resumenFisico(f, 13.8);
    assert.equal(r.servicio, 192);
    assert.equal(r.cobertura, 1);
    assert.ok(r.cobertura >= CALCULO.coberturaMinFirme);
    assert.equal(r.horas, H, 'el largo del mes no cambia');
  });
  test('un hueco en MEDIO (un día que no vino) sigue contando como hueco', () => {
    const dia2 = Array.from({ length: 24 }, (_, i) => 24 + i);
    const r = resumenFisico(fam(192, dia2), 13.8);
    assert.equal(r.servicio, 192);
    assert.equal(r.cobertura, 168 / 192);
  });
  test('mes completo: idéntico a antes (nada por llegar)', () => {
    const r = resumenFisico(fam(H), 13.8);
    assert.equal(horasPorLlegar(fam(H)), 0);
    assert.equal(r.servicio, H); assert.equal(r.cobertura, 1);
  });
  test('mes sin ningún dato: no se descuenta nada (cobertura 0, como antes)', () => {
    const r = resumenFisico(fam(0), 13.8);
    assert.equal(horasPorLlegar(fam(0)), 0);
    assert.equal(r.servicio, H); assert.equal(r.cobertura, 0);
  });
  test('basta UNA fase con archivo para que la hora no sea «por llegar»', () => {
    const f = fam(192); f.IR.m[700] = CODIGO.VALIDO; f.IR.v[700] = 50;
    assert.equal(horasPorLlegar(f), H - 701);
  });
});
