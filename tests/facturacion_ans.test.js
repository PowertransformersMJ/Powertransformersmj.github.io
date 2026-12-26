// Facturación · ANS por contratista y mes (99 §283): el lector del Word, el cuadro contratista × mes y que la regla, la
// página y el dominio digan lo mismo. Datos INVENTADOS: ningún nombre, subestación ni trabajo real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COMBINACIONES_ANS, CONTRATO_MOTO_ANTERIOR, TOPES_ANS, parrafosDeXml, leerParrafosAns, leerAns, idAns, documentoAns, cuadroDelAnio, mesesSinAns, agruparAns, aniosDe
} from '../assets/js/domain/facturacion_ans.js';

const leer = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const PARRAFOS = [
  'ACTA DE ACUERDOS ANS CONTRATO No. 4124000155 G2 MES DE ABRIL', 'Entre los suscritos: Persona Ficticia, quienes han evaluado ANS mes de abril',
  'Entrega de documentos, mes de abril del 2031.', 'Cumplimiento durante el mes de abril del 2031.', 'Aspectos para evaluar:', 'Oportunidad de respuesta:', 'R/: Evaluación: No aplica',
  'Calidad del servicio:', 'R/: Evaluación: 100%', 'R/: Evaluación: Soportes al 100%', 'Que acuerdan facturación mes de abril del 2031 en la siguiente subestación:',
  'S/E FICTICIA: TRABAJO UNO', 'S/E INVENTADA: TRABAJO DOS', '_______________________', 'Persona Ficticia', 'Por CARIBEMAR DE LA COSTA'
];

describe('99 §283 · el lector del Word de ANS', () => {
  test('contrato, mes, evaluación por aspecto y trabajos; corta en las firmas', () => {
    const r = leerParrafosAns(PARRAFOS, 'ACTA ANS MES DE ABRIL CONTRATO 4124000155 G2.docx');
    assert.equal(r.contrato, '4124000155'); assert.equal(r.periodo, '2031-04'); assert.deepEqual(r.avisos, []);
    assert.deepEqual(r.evaluaciones, [{ aspecto: 'Oportunidad de respuesta', evaluacion: 'No aplica' }, { aspecto: 'Calidad del servicio', evaluacion: '100%' }, { aspecto: 'Calidad del servicio', evaluacion: 'Soportes al 100%' }]);
    assert.deepEqual(r.trabajos, ['S/E FICTICIA: TRABAJO UNO', 'S/E INVENTADA: TRABAJO DOS']);
    assert.doesNotMatch(JSON.stringify(r), /Persona Ficticia/, 'quien firma no sale del Word');
  });
  test('manda el título; lo que el Word o el archivo dicen distinto queda como aviso', () => {
    const ps = PARRAFOS.map((p, i) => (i === 1 ? p.replace('abril', 'marzo') : i === 10 ? p.replace('2031', '2030') : p));
    const r = leerParrafosAns(ps, 'ACTA MES DE MAYO CONTRATO 4122000999.docx');
    assert.equal(r.periodo, '2031-04');
    for (const re of [/también dice «mes de marzo»/, /más de un año para abril: 2031 y 2030/, /archivo dice contrato 4122000999/, /archivo dice mayo/]) assert.ok(r.avisos.some((a) => re.test(a)), String(re));
  });
  test('sin año o con un contrato ajeno no se inventa: queda vacío y avisado', () => {
    const r = leerParrafosAns(['ACTA DE ACUERDOS ANS CONTRATO No. 9999999999 MES DE ABRIL'], '');
    assert.equal(r.contrato, ''); assert.equal(r.periodo, '');
    assert.throws(() => documentoAns({ ...r, nombre: 'X' }, {}), /Elija el contratista/);
  });
  test('los cuadros de texto no se leen dos veces y las entidades se traducen', () => {
    assert.deepEqual(parrafosDeXml('<w:p><w:r><w:t>A &amp; B</w:t></w:r><mc:Fallback><w:t>A &amp; B</w:t></mc:Fallback></w:p><w:p></w:p><w:p><w:t xml:space="preserve">C </w:t><w:tab/><w:t>D</w:t></w:p>'), ['A & B', 'C D']);
  });
  test('lo que no es un Word se rechaza', async () => {
    await assert.rejects(leerAns({ nombre: 'a.docx', bytes: new Uint8Array([1, 2, 3, 4]) }), /No es un Word/);
    await assert.rejects(leerAns({ nombre: 'a.pdf', bytes: new Uint8Array([0x50, 0x4b, 3, 4]) }), /No es un Word/);
  });
});

describe('99 §283 · el cuadro y los grupos', () => {
  const x = (id, contrato, periodo, estado = 'vigente') => ({ id, contrato, periodo, estado });
  const L = [x('a', '4124000155', '2030-11'), x('b', '4124000155', '2031-02'), x('c', '4124000155', '2031-01', 'anulada'), x('d', CONTRATO_MOTO_ANTERIOR, '2031-02')];
  test('una fila por contrato con ANS; falta solo entre la primera y la última; la anulada no cuenta', () => {
    const c = cuadroDelAnio(L, '2031');
    assert.deepEqual(c.map((f) => f.etiqueta), ['TYS G2', 'Mototransportamos']);
    assert.equal(c[0].meses[0].falta, true); assert.equal(c[0].meses[1].ans.id, 'b'); assert.equal(c[0].meses[2].falta, false);
    assert.deepEqual(mesesSinAns(L), [{ contrato: '4124000155', etiqueta: 'TYS G2', periodos: ['2030-12', '2031-01'] }]);
  });
  test('por mes, el más reciente primero; vacío sin fallar', () => {
    assert.deepEqual(agruparAns(L).map((g) => [g.mes, g.ans.map((a) => a.id)]), [['Febrero 2031', ['b', 'd']], ['Enero 2031', ['c']], ['Noviembre 2030', ['a']]]);
    assert.deepEqual(aniosDe(L), ['2031', '2030']);
    assert.deepEqual([cuadroDelAnio([], '2031'), mesesSinAns([]), agruparAns([])], [[], [], []]);
  });
  test('el id depende del contrato, del mes y del Word', async () => {
    const a = { contrato: '4124000155', periodo: '2031-04', huella: 'f'.repeat(64) };
    const ids = await Promise.all([a, { ...a }, { ...a, periodo: '2031-05' }, { ...a, contrato: '4124000156' }].map(idAns));
    assert.match(ids[0], /^[0-9a-f]{64}$/); assert.equal(ids[0], ids[1]); assert.equal(new Set(ids).size, 3);
  });
});

describe('99 §283 · la regla, la página y la pantalla', () => {
  const reglas = leer('firestore.rules');
  const bloque = reglas.slice(reglas.indexOf('// Facturación · ANS por contratista y mes'), reglas.indexOf('// Facturación · Actas por mes de los aliados'));
  test('la lista de contratos de la regla es la del dominio, y sus topes también', () => {
    const lista = /d\.aliado \+ '\|' \+ d\.contrato in \[([^\]]+)\]/.exec(bloque)[1];
    assert.deepEqual([...lista.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), [...COMBINACIONES_ANS].sort());
    for (const k of ['evaluaciones', 'trabajos', 'avisos']) assert.match(bloque, new RegExp('d\\.' + k + '\\.size\\(\\) <= ' + TOPES_ANS[k] + '\\b'));
    assert.equal(bloque.match(/allow delete: if false/g).length, 1);
  });
  test('la pestaña se monta por import() al abrirla', () => {
    const html = leer('pages/facturacion.html');
    assert.match(html, /data-tab="actas-mes"[\s\S]*data-tab="ans" id="facTabAns">ANS<\/button>/);
    assert.match(html, /data-tab-panel="ans"[^>]*hidden>\s*<div id="facAns" class="fac-raiz">/);
    assert.match(html, /await import\('\.\.\/assets\/js\/ui\/facturacion\/ans\.js'\)/);
  });
  test('la pantalla: nada como HTML y sin administrador no crea el repositorio', () => {
    const ui = leer('assets/js/ui/facturacion/ans.js');
    assert.doesNotMatch(ui, /innerHTML|insertAdjacentHTML|outerHTML|onSnapshot|confirm\(/);
    assert.ok(ui.indexOf('if (bloqueo)') > 0 && ui.indexOf('if (bloqueo)') < ui.indexOf('crearRepositorioAns()'));
  });
});
