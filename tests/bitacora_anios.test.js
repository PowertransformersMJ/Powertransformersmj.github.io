// Bitácora · años (2025, 2026…). Datos INVENTADOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anioDe, cuentaPorAnio, ultimaPorAnio, unirPorAnio, aniosDe, anioInicial } from '../assets/js/domain/bitacora_anios.js';
import { unirCargasIzaje } from '../assets/js/domain/bitacora_izaje.js';
import { avisosDe, pendienteDe } from '../assets/js/domain/bitacora.js';

const esp = (id, ...fechas) => ({ id, registros: fechas.map((fecha) => ({ fecha })) });

test('el año sale de la mayoría de las fechas; las filas sin fecha no cuentan', () => {
  assert.equal(anioDe(esp('a', '2025-01-02', '2025-12-30', '2026-01-01', null)), 2025);
  assert.deepEqual(cuentaPorAnio(esp('a', '2025-01-02', '2026-01-01', null)), { 2025: 1, 2026: 1 });
  assert.equal(anioDe({ pruebas: [{ fecha: '2026-03-01' }], termografias: [{ fecha: '2026-04-01' }] }), 2026);
  assert.equal(anioDe(esp('a', null)), null);
  assert.equal(anioDe({}), null);
});

test('subir un año no tapa el otro, en cualquier orden, y manda la carga más nueva de cada año', () => {
  const nueva25 = esp('25b', '2025-05-01'); const vieja25 = esp('25a', '2025-05-01'); const de26 = esp('26a', '2026-05-01');
  const m = ultimaPorAnio([nueva25, de26, vieja25]);
  assert.equal(m[2025].id, '25b'); assert.equal(m[2026].id, '26a');
  assert.equal(ultimaPorAnio([vieja25], m)[2025].id, '25b', 'una tanda más vieja no reemplaza lo ya encontrado');
});

test('izaje: un archivo que cruza de año se reparte, y cada año une lo suyo', () => {
  const r = (odt, fecha) => ({ odt, fecha, empresa: 'IZAJES FICTICIOS' });
  const m = unirPorAnio([{ archivo: 'x', odtSinFila: ['9'], registros: [r('1', '2025-12-30'), r('2', '2026-01-03'), r('3', '2026-02-01')] }], unirCargasIzaje);
  assert.deepEqual(m[2025].registros.map((x) => x.odt), ['1']);
  assert.deepEqual(m[2026].registros.map((x) => x.odt), ['2', '3']);
  assert.deepEqual([m[2025].odtSinFila, m[2026].odtSinFila], [[], ['9']]);
});

test('botones: 2025 y 2026 siempre, más los que tengan datos; abre en el más reciente con datos', () => {
  assert.deepEqual(aniosDe([{}, {}]), [2025, 2026]);
  assert.deepEqual(aniosDe([{ 2027: {} }, { 2025: {} }]), [2025, 2026, 2027]);
  assert.equal(anioInicial([{ 2025: {} }, {}]), 2025);
  assert.equal(anioInicial([{ 2025: {}, 2026: {} }]), 2026);
  assert.equal(anioInicial([]), 2026);
});

test('avisos y pendientes que estrena el libro de 2025', () => {
  const b = { fecha: '2025-02-01', mes: 1, mesTexto: 'FEBRERO', matricula: 'T9-X/Y-AAA', actividad: 'X', grupo: 'BT', numero: '1', valor: 5, tipo: 'OTD', reemplazo: 'SI' };
  const av = avisosDe({ registros: [{ ...b, fila: 2 }] }).join('\n');
  assert.match(av, /Fila 2 \(T9-X\/Y-AAA\): CON\/ODT\/EME = «OTD»/);
  assert.match(av, /REEMPLAZO dice «SI»/);
  assert.match(av, /VALOR: llena en 1 de 1 registros \(en los de brigada BT, 1 de 1\)/);
  assert.equal(pendienteDe({ backlog: 'N/A' }), ''); assert.equal(pendienteDe({ backlog: ' CAMBIAR  X ' }), 'CAMBIAR X'); assert.equal(pendienteDe({}), '');
});
