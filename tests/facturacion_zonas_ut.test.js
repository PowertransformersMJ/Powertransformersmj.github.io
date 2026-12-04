// Facturación · zonas de la UT CIDET-CDM, etiquetas de lugar y catálogo del valor estimado SIN ODT (revisión de 99 §244.10):
// domain/facturacion_zonas_ut.js es una COPIA a propósito de lo que la pestaña «Actas y pendientes» tomaba de
// domain/facturacion_pendientes.js (que importa el módulo de ODT y se conserva sin tocar). Aquí se fija que las dos dan
// EXACTAMENTE lo mismo con cualquier entrada: si una cambia, esta prueba falla. Y textoLugar, el lugar con el mismo orden
// en la pantalla y en el Excel. Datos INVENTADOS (repo público).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as Z from '../assets/js/domain/facturacion_zonas_ut.js';
import * as P from '../assets/js/domain/facturacion_pendientes.js';
import { ZONAS, DEPARTAMENTOS } from '../assets/js/domain/schema.js';

/** Muchas formas de escribir zonas y departamentos: las del esquema, en minúsculas, sin tilde, con espacios, varias, vacías. */
const ENTRADAS = [
  ...ZONAS.flatMap((z) => [z.value, z.label, z.label.toLowerCase(), ` ${z.value} `, z.label.normalize('NFD').replace(/[̀-ͯ]/g, '')]),
  ...DEPARTAMENTOS.flatMap((d) => [d.value, d.label, d.label.toUpperCase(), d.label.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()]),
  ZONAS.map((z) => z.value).join(' / '), `${ZONAS[0].label}/${ZONAS[2].value}`, 'ZONA INVENTADA', 'DEP RARO', '', '   ', null, undefined, 0, 7
];

describe('facturacion_zonas_ut.js da lo mismo que facturacion_pendientes.js (sin importar el módulo de ODT)', () => {
  test('ZONAS_UT y ITEMS_ESTIMADO: iguales (la zona sin UT es la segunda del esquema)', () => {
    assert.deepEqual(Z.ZONAS_UT, P.ZONAS_UT);
    assert.deepEqual(Z.ZONAS_UT.map((z) => z.value), ZONAS.filter((_, i) => i !== 1).map((z) => z.value));
    assert.ok(Object.isFrozen(Z.ZONAS_UT) && Z.ZONAS_UT.every((z) => Object.isFrozen(z) && Object.isFrozen(z.departamentos)));
    assert.deepEqual(Z.ITEMS_ESTIMADO, P.ITEMS_ESTIMADO);
    assert.ok(Object.isFrozen(Z.ITEMS_ESTIMADO));
  });
  test('esZonaUt, etiquetaZona y etiquetaDepartamento: iguales con cualquier forma de escribirlas; textoZonasUt, igual', () => {
    for (const v of ENTRADAS) {
      assert.equal(Z.esZonaUt(v), P.esZonaUt(v), `esZonaUt(${v})`);
      assert.equal(Z.etiquetaZona(v), P.etiquetaZona(v), `etiquetaZona(${v})`);
      assert.equal(Z.etiquetaDepartamento(v), P.etiquetaDepartamento(v), `etiquetaDepartamento(${v})`);
    }
    assert.equal(Z.textoZonasUt(), P.textoZonasUt());
  });
  test('preciosDe y valorPorEquipo: iguales con catálogos completos, incompletos, con decimales y dañados', () => {
    const catalogos = [
      [{ id: 1, precio: 100 }, { id: 2, precio: 50.5 }, { id: 9, precio: 10.25 }, { id: 10, precio: 5 }, { id: 11, precio: 1000 }, { id: 13, precio: 20 }],
      [{ id: 1, precio: 100 }, { id: 2, precio: 50 }, { id: 9, precio: 10 }, { id: 13, precio: 20 }],
      [{ id: '1', precio: '100' }, { id: 2, precio: -1 }, { id: 2.5, precio: 3 }, null, { id: 9 }, { id: 10, precio: 'x' }],
      [], null, 'no', undefined
    ];
    for (const c of catalogos) {
      const a = Z.preciosDe(c); const b = P.preciosDe(c);
      assert.deepEqual([...a], [...b], JSON.stringify(c));
      assert.equal(Z.valorPorEquipo(a), P.valorPorEquipo(b), JSON.stringify(c));
    }
  });
});

describe('textoLugar: «<Departamento> · Zona <Zona>», el mismo orden en la pantalla y en el Excel', () => {
  test('con las etiquetas del esquema; sin departamento o sin zona, lo dice', () => {
    const d = DEPARTAMENTOS.find((x) => x.zona === ZONAS[2].value);
    assert.equal(Z.textoLugar(d.value.toUpperCase(), ZONAS[2].value), `${d.label} · Zona ${ZONAS[2].label}`);
    assert.equal(Z.textoLugar('DEP RARO', ZONAS[0].value), `DEP RARO · Zona ${ZONAS[0].label}`);
    assert.equal(Z.textoLugar('', ZONAS[0].value), `Sin departamento · Zona ${ZONAS[0].label}`);
    assert.equal(Z.textoLugar(d.label, ''), `${d.label} · Sin zona`);
    assert.equal(Z.textoLugar(null, null), 'Sin departamento · Sin zona');
  });
});
