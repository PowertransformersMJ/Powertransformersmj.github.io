// Firma de ODT Afinia · ACOMODAR una orden exportada en otro tamaño o corrida (99 §279). PDF sintéticos, datos inventados.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { armarOdt, pngFirma, PDFLib } from './odt_afinia_fixture.js';
import { calcularAcomodo, aplicarAcomodo, textoAcomodo, RESIDUO_MAX_PT } from '../assets/js/domain/odt_afinia_acomodar.js';
import { ANCLAS_ESPERADAS as A, ZONAS_MEDIDAS as Z, ETIQUETAS, zonasDesdeEtiquetas } from '../assets/js/domain/odt_afinia_zonas.js';
import { revisarEstructura } from '../assets/js/domain/odt_afinia_estructura.js';
import { estructuraConPdfLib } from '../assets/js/domain/odt_afinia_formato.js';

const base = [...Object.entries(ETIQUETAS).map(([k, str]) => ({ str, x: A[k].x, y: A[k].y, w: 20, h: 6 })), { str: 'SITIO', x: 300, y: 400, w: 20, h: 6 }];
/** Las etiquetas del formato como quedarían en una hoja con esa escala y corrimiento (lo inverso de acomodar). */
const mal = (s, dx, dy, extra = []) => [...base, ...extra].map((i) => ({ ...i, x: (i.x - dx) / s, y: (i.y - dy) / s, w: i.w / s, h: i.h / s }));
const hojas = (items, ancho = 612, alto = 792) => [{ ancho, alto, items: [] }, { ancho, alto, items }];
const acomodados = (items, t) => items.map((i) => ({ ...i, x: t.escala * i.x + t.dx, y: t.escala * i.y + t.dy }));

describe('calcularAcomodo', () => {
  test('la orden que ya está en su sitio no se toca (ni con 2 pt de diferencia)', () => {
    assert.deepEqual(calcularAcomodo(hojas(base)), { necesario: false });
    assert.deepEqual(calcularAcomodo(hojas(mal(1, 2, -2))), { necesario: false });
  });
  test('corrida en Carta: solo se mueve, sin cambiar de tamaño', () => {
    const it = mal(1, 0.3, 10.4); const r = calcularAcomodo(hojas(it));
    assert.equal(r.ok, true); assert.equal(r.acomodo.escala, 1); assert.ok(Math.abs(r.acomodo.dy - 10.4) < 0.01);
    assert.equal(zonasDesdeEtiquetas(it).ok, false); assert.equal(zonasDesdeEtiquetas(acomodados(it, r.acomodo)).ok, true);
    assert.equal(textoAcomodo(r.acomodo), 'venía corrida y se movió 3,7 mm');
  });
  test('hoja más grande: escala única', () => {
    const it = mal(0.673, -5, 12); const r = calcularAcomodo(hojas(it, 901, 1276));
    assert.equal(r.ok, true); assert.ok(Math.abs(r.acomodo.escala - 0.673) < 0.001 && r.residuo < 0.01);
    assert.match(textoAcomodo(r.acomodo), /otro tamaño y se llevó a Carta \(al 67,3 %\)/);
  });
  test('otra disposición, falta una etiqueta, estirada o texto fuera de la hoja: no se acomoda', () => {
    const movida = mal(1, 0, 10).map((i) => (i.str === ETIQUETAS.fecha ? { ...i, x: i.x + 4 * RESIDUO_MAX_PT } : i));
    assert.equal(calcularAcomodo(hojas(movida)).ok, false);
    assert.match(calcularAcomodo(hojas(base.filter((i) => i.str !== ETIQUETAS.azt))).motivo, /No aparece la etiqueta/);
    assert.equal(calcularAcomodo(hojas(base.map((i) => ({ ...i, x: i.x * 1.4, y: i.y * 1.8 })), 857, 1426)).ok, false, 'más alta que ancha');
    assert.match(calcularAcomodo(hojas(mal(1, 0, 10.4, [{ str: 'arriba', x: 60, y: 795, w: 30, h: 6 }]))).motivo, /fuera de la hoja/);
  });
});

describe('aplicarAcomodo', () => {
  const HX = 'ab'.repeat(32);
  /** La ODT sintética dibujada en otra hoja. */
  async function mover(s, dx, dy, conFirma = false) {
    const { bytes } = await armarOdt(); const d = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    if (conFirma) { const png = await d.embedPng(pngFirma(120, 40, 1)); d.getPage(1).drawImage(png, { x: Z.azt.x + 20, y: Z.azt.y + 5, width: 80, height: 25 }); }
    for (const p of d.getPages()) { p.scaleContent(1 / s, 1 / s); p.translateContent(-dx / s, -dy / s); p.setMediaBox(0, 0, 612 / s, 792 / s); }
    return new Uint8Array(await d.save());
  }
  test('queda en Carta con las casillas vacías en su sitio; no toca los bytes recibidos y anota la huella original', async () => {
    const b = await mover(0.7, 4, -6); const copia = b.slice();
    const out = await aplicarAcomodo(b, { escala: 0.7, dx: 4, dy: -6 }, { PDFLib, huellaOriginal: HX });
    assert.deepEqual(b, copia);
    const e = await estructuraConPdfLib(out, PDFLib);
    assert.deepEqual(e.paginas.map((p) => p.caja), [[0, 0, 612, 792], [0, 0, 612, 792]]);
    assert.equal((await revisarEstructura(out, Z, PDFLib)).ok, true);
    assert.ok((await PDFLib.PDFDocument.load(out)).getKeywords().includes(HX));
  });
  test('una firma ya puesta en la casilla viaja con la hoja y se sigue detectando', async () => {
    const out = await aplicarAcomodo(await mover(0.7, 4, -6, true), { escala: 0.7, dx: 4, dy: -6 }, { PDFLib, huellaOriginal: HX });
    const r = await revisarEstructura(out, Z, PDFLib);
    assert.deepEqual([r.ok, r.ocupadas.map((o) => o.clave)], [false, ['azt']]);
  });
  test('con anotaciones o rotada, no', async () => {
    const d = await PDFLib.PDFDocument.load((await armarOdt()).bytes); d.getPage(0).setRotation(PDFLib.degrees(90));
    await assert.rejects(aplicarAcomodo(await d.save(), { escala: 1, dx: 0, dy: 5 }, { PDFLib, huellaOriginal: HX }), /rotada/);
    const a = await PDFLib.PDFDocument.load((await armarOdt()).bytes); const p = a.getPage(1);
    p.node.set(PDFLib.PDFName.of('Annots'), a.context.obj([a.context.register(a.context.obj({ Type: 'Annot', Subtype: 'Ink', Rect: [1, 1, 9, 9] }))]));
    await assert.rejects(aplicarAcomodo(await a.save(), { escala: 1, dx: 0, dy: 5 }, { PDFLib, huellaOriginal: HX }), /anotaciones/);
  });
});
