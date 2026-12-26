// IDS · lector e indicadores. Datos INVENTADOS (ningún PDF real entra al repositorio público).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  leerIds, frenteDe, trimestreDeTexto, trimestreDeFecha, minutosDe, vigentes, indicadores, avisos, pct, GRUPOS, FRENTES,
  TOTAL_PREGUNTAS, trimestresExigibles, contar,
} from '../assets/js/domain/ids_inspecciones.js';

const HOY = '2026-12-26';
/** Texto posicionado de una IDS ficticia. `cal(n)` = 'Sí' | 'No' | 'No Aplica' | ''. */
function pdf({ cal = () => 'Sí', titulo = 'PRIMERA IDS TRIMESTRAL A CONTRATISTA CDM G1', extra = [], omitir = 0 } = {}) {
  const t = []; const pon = (p, x, y, s, w = 8) => t.push({ p, x, y, w, s });
  pon(1, 154, 718, 'INSPECCION DOCUMENTADA DE CONDCIONES DE'); pon(1, 269, 645, 'OBSERVACIÓN'); pon(1, 22, 629, titulo, 300);
  const ficha = [['N° IDS:', '3'], ['FECHA:', '2026-02-10'], ['CEDULA:', '99999999'], ['CONTRATO N°:', '4000000001'], ['HORA INICIAL:', '07:00 AM'],
    ['HORA FINAL:', '05:00 PM'], ['N° DEL TIPO DE ACTIVIDAD:', '26000001'], ['NOMBRE DE AZT:', 'PERSONA FICTICIA']];
  ficha.forEach(([a, b], i) => { pon(1, 22, 608 - i * 25, a, 90); pon(1, 254, 608 - i * 25, b, 40); });
  pon(2, 22, 680, 'DIRECCION DEL TRABAJO A REALIZAR:', 190); pon(2, 254, 686, 'SSEE'); pon(2, 290, 686, 'DEMO'); pon(2, 254, 674, 'NORTE');
  pon(2, 22, 650, 'N° PERSONAS:', 80); pon(2, 254, 650, '4'); pon(2, 22, 625, 'Responder SI o NO', 90);
  let p = 2; let y = 600;
  for (let n = 1; n <= TOTAL_PREGUNTAS; n += 1) {
    if (n === omitir) continue;
    pon(p, 29, y, String(n)); pon(p, 52, y, `${n} PREGUNTA`, 120); if (cal(n)) pon(p, 240, y, cal(n), 20);
    for (const e of extra) if (e.n === n) pon(p, e.x, y + (e.dy || 0), e.s, 60);
    y -= 30; if (y < 100) { p += 1; y = 670; }
  }
  pon(p, 61, y, 'Cumplimiento grupo o categoría', 150); pon(p, 362, y, 'Calificación', 56); pon(p, 434, y, '8.00');
  pon(p + 1, 60, 600, 'Categoría', 50); pon(p + 1, 29, 580, '1'); pon(p + 1, 240, 580, 'INMEDIATA', 50);
  return t;
}
const reg = (o = {}) => ({ frente: 'CDM_G1', trimestre: 1, anio: 2026, fecha: '2026-02-10', contrato: '1', orden: '', lugar: 'SSEE A', horaInicial: '07:00 AM',
  horaFinal: '05:00 PM', respuestas: `N${'S'.repeat(84)}`, soportes: 0, cargadoEn: 1, ...o });

describe('IDS · lector', () => {
  test('lee ficha y respuestas, sin datos personales', () => {
    const r = leerIds(pdf({ cal: (n) => (n === 1 ? 'No' : n === 5 ? 'No Aplica' : n === 9 ? '' : 'Sí') }));
    assert.equal(r.frente, 'CDM_G1'); assert.equal(r.trimestre, 1); assert.equal(r.fecha, '2026-02-10'); assert.equal(r.lugar, 'SSEE DEMO NORTE');
    assert.equal(r.contrato, '4000000001'); assert.equal(r.orden, '26000001'); assert.equal(r.personas, 4); assert.equal(r.horaFinal, '05:00 PM');
    assert.equal(r.respuestas.length, 85); assert.deepEqual([0, 1, 4, 8].map((i) => r.respuestas[i]), ['N', 'S', 'A', '_']); assert.equal(r.soportes, 0);
    assert.ok(!/99999999|FICTICIA/.test(JSON.stringify(r)));
  });
  test('cuenta una vez cada pregunta con observación, aunque tenga varias líneas', () => {
    assert.equal(leerIds(pdf({ extra: [{ n: 7, x: 350, s: 'hay desorden' }, { n: 7, x: 350, dy: -10, s: 'en la zona' }, { n: 30, x: 295, s: 'G' }] })).soportes, 2);
  });
  test('rechaza lo que no es una IDS, lo incompleto y lo que no reconoce', () => {
    assert.throws(() => leerIds([{ p: 1, x: 20, y: 700, w: 9, s: 'Otra cosa' }]), /No es una IDS/);
    assert.throws(() => leerIds(pdf({ omitir: 40 })), /primera: 40/);
    assert.throws(() => leerIds(pdf({ cal: (n) => (n === 3 ? 'Tal vez' : 'Sí') })), /Pregunta 3/);
  });
  test('contratista y trimestre salen del título', () => {
    assert.equal(frenteDe('A UNION TEMPORAL CIDET - CDM'), 'UT_CIDET_CDM'); assert.equal(frenteDe('G3 CONSORCIO TYS'), 'TYS_G3');
    assert.equal(frenteDe('APPLUS PREDICTIVO'), 'APPLUS_PREDICTIVO'); assert.equal(frenteDe('otro'), '');
    assert.equal(trimestreDeTexto('TERCER TRIMESTRE'), 3); assert.equal(trimestreDeTexto('CUARTA IDS'), 4); assert.equal(trimestreDeFecha('2026-07-01'), 3);
    assert.equal(minutosDe('12:30 AM'), 30); assert.equal(minutosDe('12:00 PM'), 720); assert.equal(minutosDe('x'), null);
  });
});

describe('IDS · indicadores', () => {
  test('los grupos cubren las preguntas 2 a 85 sin huecos', () => {
    let n = 2; for (const g of GRUPOS) { assert.equal(g.de, n); n = g.a + 1; } assert.equal(n, 86);
  });
  test('conformidad sin «No aplica» ni blancos ni la pregunta 1', () => {
    const k = indicadores([reg({ respuestas: `NSN${'A'.repeat(80)}__` })], { anio: 2026, hoy: HOY });
    assert.deepEqual([k.si, k.no, k.respondidas, k.preguntas, k.cubiertas, k.programadas], [1, 1, 83, 85, 1, 28]);
  });
  test('la última carga del mismo contratista y trimestre reemplaza a la anterior', () => {
    const v = vigentes([reg({ cargadoEn: 5, lugar: 'nueva' }), reg({ cargadoEn: 2 })]); assert.equal(v.length, 1); assert.equal(v[0].lugar, 'nueva');
  });
  test('en el año en curso solo se exigen los trimestres que ya empezaron', () => {
    assert.equal(trimestresExigibles(2027, '2027-02-01'), 1); assert.equal(trimestresExigibles(2026, '2027-02-01'), 4);
    assert.equal(indicadores([], { anio: 2027, hoy: '2027-02-01' }).programadas, FRENTES.length);
  });
  test('el porcentaje no se redondea a 100 si falta algo', () => {
    assert.equal(pct(1999, 2000), '99,9 %'); assert.equal(pct(5, 5), '100 %'); assert.equal(pct(0, 0), '—');
  });
  test('contar', () => assert.deepEqual(contar(`N${'S'.repeat(84)}`), { S: 84, N: 0, A: 0, _: 0 }));
});

describe('IDS · avisos', () => {
  const txt = (l) => avisos(l, { anio: 2026, hoy: HOY }).map((a) => `${a.titulo}: ${a.texto}`).join('\n');
  test('faltantes, contrato, fecha, horas, «No», orden repetida y horario cruzado', () => {
    const s = txt([
      reg({ orden: '7', respuestas: `NN${'S'.repeat(83)}` }), reg({ frente: 'TYS_G2', orden: '7', lugar: 'SSEE B', contrato: '' }),
      reg({ trimestre: 2, fecha: '2026-07-21', contrato: '2', horaInicial: '08:00 PM' }),
    ]);
    for (const r of [/CDM G1: falta la IDS del trimestre 3 y 4/, /contrato distintos: T1 1, T2 2/, /TYS G2 T1: sin número de contrato/, /CDM G1 T2: la fecha \(21\/07\) es del trimestre 3/,
      /horas que no cuadran/, /1 «No» \(pregunta 2\), sin observación/, /Orden 7: repetida/, /horario cruzado/]) assert.match(s, r);
  });
  test('sin problemas, solo quedan los faltantes de los demás', () => {
    const l = FRENTES.flatMap((f, i) => [1, 2, 3, 4].map((q) => reg({ frente: f.id, trimestre: q, fecha: `2026-${String(q * 3).padStart(2, '0')}-0${i + 1}` })));
    assert.equal(txt(l), '');
  });
});

test('las reglas y la página usan los mismos contratistas y la pestaña existe', () => {
  const reglas = readFileSync('firestore.rules', 'utf8'); for (const f of FRENTES) assert.ok(reglas.includes(`'${f.id}'`));
  assert.match(readFileSync('pages/analisis.html', 'utf8'), /data-src="ids\.html"/);
  assert.doesNotMatch(readFileSync('assets/js/ui/ids-inspecciones.js', 'utf8'), /getDownloadURL\(/);
});
