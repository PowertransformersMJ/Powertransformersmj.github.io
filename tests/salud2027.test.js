// Salud de Activos 2027 (`99 §248`) · dominio puro: CSV, bandas hacia arriba, alcance y alertas. Datos INVENTADOS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  leerCSV, normalizarMuestra, banda, enAlcance, enAlerta, idMuestra, ordenPeorPrimero, COL_MUESTRAS,
  COL_EQUIPOS, esLoteEquipos, variableLoteEquipos, normalizarEquipo, idEquipo, FALTAN,
  VARIABLES_FILTRO, pasaFiltroNotas, notaFiltro, indiceSalud, PESOS, condicionCercana, gasesCombustibles, ppm, textoNota
} from '../assets/js/domain/salud2027.js';

describe('Salud 2027 · CSV', () => {
  test('lee comillas, comas y saltos dentro de un campo', () => {
    const t = 'reporte,dudas,DGA\r\n1,"a, b ""c""",2.5\n2,"línea\nnueva",\n';
    const f = leerCSV(t);
    assert.equal(f.length, 2);
    assert.equal(f[0].dudas, 'a, b "c"');
    assert.equal(f[1].dudas, 'línea\nnueva');
    assert.equal(f[1].DGA, '');
  });
  test('vacío no revienta', () => { assert.deepEqual(leerCSV(''), []); });
  test('normaliza números y zona; vacío = null (sin dato, nunca 0)', () => {
    const m = normalizarMuestra({ DGA: '2.75', ADFQ: '', xl_zona: 'bolivar', recepcion: '9', reporte: '8' });
    assert.equal(m.DGA, 2.75); assert.equal(m.ADFQ, null); assert.equal(m.zona, 'BOLIVAR');
    assert.equal(idMuestra(m), '9_8');
  });
});

describe('Salud 2027 · banda al entero más cercano (Ed. 03, ADR-301)', () => {
  test('2,00 → 2; 2,49 → 2; 2,50 → 3; 1 → 1; 5 → 5', () => {
    assert.equal(banda(2), 2); assert.equal(banda(2.49), 2); assert.equal(banda(2.5), 3); assert.equal(banda(1), 1); assert.equal(banda(5), 5);
  });
  test('sin dato → null', () => { assert.equal(banda(null), null); assert.equal(banda(NaN), null); });
});

describe('Salud 2027 · alcance y alerta', () => {
  test('Occidente y Bolívar sí; Oriente no; sin zona se muestra', () => {
    assert.ok(enAlcance({ zona: 'OCCIDENTE' })); assert.ok(enAlcance({ zona: 'BOLIVAR' }));
    assert.ok(!enAlcance({ zona: 'ORIENTE' })); assert.ok(enAlcance({ zona: '' }));
  });
  test('alerta con banda 4–5 en DGA o ADFQ, o C2H2 en 5', () => {
    assert.ok(enAlerta({ DGA: 3.5 })); // banda 4
    assert.ok(!enAlerta({ DGA: 3.4, ADFQ: 1 }));
    assert.ok(enAlerta({ ADFQ: 4.2 }));
    assert.ok(enAlerta({ DGA: 1, n_c2h2: 5 }));
  });
  test('peor primero', () => {
    const l = [{ DGA: 1, ADFQ: 1 }, { DGA: 5, ADFQ: 4 }, { DGA: null, ADFQ: null }].sort(ordenPeorPrimero);
    assert.equal(l[0].DGA, 5);
  });
});

describe('Salud 2027 · no se mezcla con el motor de salud de SGM', () => {
  test('ni el dominio ni la pantalla importan el motor de SGM; solo su colección propia', () => {
    for (const f of ['assets/js/domain/salud2027.js', 'assets/js/ui/salud2027/app.js']) {
      const t = readFileSync(f, 'utf8');
      assert.ok(!/from '[^']*salud_activos\.js'/.test(t), f);
      assert.ok(!/collection\(db, '(?!salud2027_)/.test(t), f);
    }
    assert.ok(COL_MUESTRAS.startsWith('salud2027_'));
  });
});

describe('Salud 2027 · los recuadros llevan al detalle con un clic (`99 §248.8`)', () => {
  test('cada recuadro es un botón que filtra la tabla, con «Ver todas» para volver', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    for (const k of ['todas', 'equipo', 'alerta', 'obs']) assert.match(t, new RegExp(`${k}: \\{ txt:`), k);
    assert.match(t, /<button type="button" class="s27-kpi/);
    assert.match(t, /data-s27-kpi="\$\{k\}"/);
    assert.match(t, /aria-pressed=/);
    assert.match(t, /Ver todas/);
    assert.match(t, /VISTAS\[vista\]\.ok\(m\)/);
  });
});

describe('Salud 2027 · notas ENTERAS en pantalla; el decimal, solo en el detalle (ADR-303)', () => {
  test('la pantalla muestra la nota entera, nunca toFixed ni textoNota', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.ok(!/toFixed\(/.test(t), 'no debe haber toFixed en la pantalla');
    assert.match(t, /s27-c\$\{b\}">\$\{b\}</);
    assert.ok(!t.includes('textoNota'));
  });
  test('1,45 → «1,45»; 3 → «3»; 4,2 → «4,2»; sin dato → vacío', () => {
    assert.equal(textoNota(1.45), '1,45'); assert.equal(textoNota(3), '3'); assert.equal(textoNota(4.2), '4,2'); assert.equal(textoNota(null), '');
  });
});

describe('Salud 2027 · CRG por equipo desde Cargabilidad SCADA (`99 §252`)', () => {
  const csv = 'matricula,zona,crg_pct,crg_clase,CRG,crg_scada\nT1-A/M-FIC,bolivar,92.5,firme,5,5\nT2-M/M-FIC,OCCIDENTE,79.8,provisional,,4\n';
  test('reconoce el lote de equipos y no lo confunde con muestras', () => {
    assert.ok(esLoteEquipos(leerCSV(csv)));
    assert.ok(!esLoteEquipos(leerCSV('recepcion,reporte,DGA\n1,2,3\n')));
    assert.ok(!esLoteEquipos([]));
  });
  test('provisional → CRG null («sin dato», nunca 0); firme → entero; zona en mayúsculas', () => {
    const [a, b] = leerCSV(csv).map(normalizarEquipo);
    assert.equal(a.CRG, 5); assert.equal(a.crg_pct, 92.5); assert.equal(a.zona, 'BOLIVAR');
    assert.equal(b.CRG, null);
  });
  test('id sin «/» (Firestore no lo admite) y estable', () => {
    assert.equal(idEquipo({ matricula: 'T1-A/M-FIC' }), 'T1-A_M-FIC');
    assert.equal(idEquipo({ matricula: ' T1-A/M-FIC ' }), 'T1-A_M-FIC');
  });
  test('colección propia y CRG ya no figura entre las que faltan', () => {
    assert.ok(COL_EQUIPOS.startsWith('salud2027_'));
    assert.ok(!/CRG/.test(FALTAN));
  });
});

describe('Salud 2027 · EDAD por equipo desde la placa (`99 §255`)', () => {
  const csv = 'matricula,zona,ano_fab,edad_anos,EDAD,edad_corte,edad_fuente,edad_nota\n' +
    'T1-A/M-FIC,bolivar,1990,37,5,2027,placa,\nT2-M/M-FIC,OCCIDENTE,,,,2027,,fuera de servicio\n';
  test('reconoce el lote de EDAD como de equipos, distinto del de CRG', () => {
    assert.equal(variableLoteEquipos(leerCSV(csv)), 'EDAD');
    assert.equal(variableLoteEquipos(leerCSV('matricula,CRG\nX,1\n')), 'CRG');
    assert.equal(variableLoteEquipos(leerCSV('recepcion,reporte,DGA\n1,2,3\n')), null);
    assert.ok(esLoteEquipos(leerCSV(csv)));
  });
  test('EDAD entera o null; un lote de EDAD NO trae CRG y no la pisa (se guarda con merge)', () => {
    const [a, b] = leerCSV(csv).map(normalizarEquipo);
    assert.equal(a.EDAD, 5); assert.equal(a.edad_anos, 37); assert.equal(a.ano_fab, 1990); assert.equal(a.zona, 'BOLIVAR');
    assert.equal(b.EDAD, null);
    assert.ok(!('CRG' in a), 'un lote de EDAD no debe traer CRG: con merge la dejaría en null');
    const c = normalizarEquipo({ matricula: 'X', CRG: '2' });
    assert.ok(!('EDAD' in c), 'un lote de CRG no debe traer EDAD');
  });
  test('la pantalla guarda los equipos con merge y muestra la columna EDAD', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, /\{ merge: true \}/);
    assert.match(t, />EDAD<\/th>/);
    assert.ok(!/EDAD/.test(FALTAN));
  });
});

describe('Salud 2027 · PYT por equipo desde el Excel (`99 §256`)', () => {
  test('reconoce el lote de PYT; nota entera o null; no trae CRG ni EDAD', () => {
    const f = leerCSV('matricula,zona,PYT,pyt_fuente,pyt_nota\nT1-A/M-FIC,occidente,5,Excel,\nT2-A/M-FIC,BOLIVAR,,,fuera\n');
    assert.equal(variableLoteEquipos(f), 'PYT');
    const [a, b] = f.map(normalizarEquipo);
    assert.equal(a.PYT, 5); assert.equal(b.PYT, null);
    assert.ok(!('CRG' in a) && !('EDAD' in a));
  });
  test('la pantalla muestra la columna PYT y PYT ya no falta', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, />PYT<\/th>/);
    assert.ok(!/PYT/.test(FALTAN));
  });
});

describe('Salud 2027 · FUR por equipo: Excel + 2-FAL nuevo acumulado (`99 §257`)', () => {
  test('reconoce el lote de FUR; nota entera o null; acumulado numérico; no trae otras variables', () => {
    const f = leerCSV('matricula,zona,fur_excel_ppb,fur_nuevo_ppb,fur_acumulado_ppb,FUR\nT1-A/M-FIC,bolivar,5779,455,6234.0,5\nT2-A/M-FIC,BOLIVAR,,,,\n');
    assert.equal(variableLoteEquipos(f), 'FUR');
    const [a, b] = f.map(normalizarEquipo);
    assert.equal(a.FUR, 5); assert.equal(a.fur_acumulado_ppb, 6234); assert.equal(b.FUR, null);
    assert.ok(!('CRG' in a) && !('EDAD' in a) && !('PYT' in a));
  });
  test('la pantalla muestra FUR', () => {
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, />FUR<\/th>/);
  });
});

describe('Salud 2027 · filtros por tipo y por nota de cada variable (`99 §258`)', () => {
  test('sin opciones marcadas no filtra; varias notas a la vez; «sin dato» es una opción', () => {
    const n = { DGA: 3.5, ADFQ: 1, EDAD: 5, FUR: null, CRG: 2, PYT: 1 };
    assert.ok(pasaFiltroNotas(n, {}));
    assert.ok(pasaFiltroNotas(n, { DGA: new Set(['4', '5']) }), 'DGA 3,5 cae en la banda 4');
    assert.ok(!pasaFiltroNotas(n, { DGA: new Set(['3']) }));
    assert.ok(pasaFiltroNotas(n, { FUR: new Set(['sin']) }));
    assert.ok(!pasaFiltroNotas(n, { FUR: new Set(['1']) }));
    assert.ok(pasaFiltroNotas(n, { EDAD: new Set(['5']), CRG: new Set(['1', '2']) }), 'se combinan');
    assert.ok(!pasaFiltroNotas(n, { EDAD: new Set(['5']), CRG: new Set(['3']) }));
  });
  test('las seis variables y la pantalla con botones de tipo, de nota y «Quitar filtros»', () => {
    assert.deepEqual([...VARIABLES_FILTRO], ['DGA', 'ADFQ', 'EDAD', 'FUR', 'CRG', 'PYT', 'HER', 'Salud']);
    assert.equal(notaFiltro(null), 'sin'); assert.equal(notaFiltro(2.01), '2');
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, /data-s27-filtro=/);
    assert.match(t, /Quitar filtros/);
    assert.match(t, /pasaFiltroNotas\(notasDe\(m\), filtroNotas\)/);
    assert.ok(!/data-s27="hoja"/.test(t), 'el desplegable de tipo se reemplaza por botones');
  });
});

describe('Salud 2027 · HER e índice de salud con las 7 variables (`99 §259`)', () => {
  const todas = { DGA: 3, ADFQ: 1, EDAD: 5, FUR: 1, CRG: 2, PYT: 1, HER: 2 };
  test('los pesos de la Tabla 10 suman 100 %', () => {
    assert.equal(Math.round(Object.values(PESOS).reduce((a, b) => a + b, 0) * 1000), 1000);
  });
  test('pesos AHP de la Ed. 03 (D-09): DGA 26 · FUR 26 · ADFQ 14 · CRG 14 · EDAD 8 · HER 7 · PYT 5', () => {
    assert.deepEqual({ ...PESOS }, { DGA: 0.26, FUR: 0.26, ADFQ: 0.14, CRG: 0.14, EDAD: 0.08, HER: 0.07, PYT: 0.05 });
  });
  test('HI = Σ peso × nota y la condición va al entero MÁS CERCANO (D-09)', () => {
    const r = indiceSalud(todas); // .26*3 + .14*1 + .08*5 + .26*1 + .14*2 + .05*1 + .07*2 = 2,05
    assert.equal(Math.round(r.hi * 100), 205);
    assert.equal(r.condicion, 2, '2,05 va a 2');
    assert.equal(condicionCercana(1.49), 1); assert.equal(condicionCercana(1.5), 2);
    assert.equal(condicionCercana(4.49), 4); assert.equal(condicionCercana(4.5), 5);
    const uno = indiceSalud({ DGA: 1, ADFQ: 1, EDAD: 1, FUR: 1, CRG: 1, PYT: 1, HER: 1 });
    assert.equal(uno.condicion, 1, 'con la Ed. 03 un equipo puede llegar a 1');
  });
  test('piso D-14: TDGC + CO + C2H2 > 4 630 ppm ⇒ mínimo 4; solo eleva', () => {
    // Datos INVENTADOS (repo público): TDGC 5000,5 · CO 120 · C2H2 «1,5»
    const g = gasesCombustibles({ TDGC: 5000.5, CO: '120', C2H2: '1,5' });
    assert.equal(g, 5122);
    const n = { DGA: 3, ADFQ: 5, EDAD: 4, FUR: 2, CRG: 1, PYT: 1, HER: 1 }; // HI 2,58 → 3
    assert.equal(indiceSalud(n).condicion, 3);
    const r = indiceSalud(n, { gases: g });
    assert.equal(r.porPesos, 3); assert.equal(r.condicion, 4); assert.match(r.reclasificacion, /Gases combustibles .* > 4\.630 ⇒ mínimo 4/);
    assert.equal(indiceSalud(n, { gases: 4630 }).condicion, 3, 'en 4 630 justo no aplica (es «por encima de»)');
    assert.equal(ppm('<0,1'), 0); assert.equal(ppm(''), null);
    assert.equal(gasesCombustibles({ TDGC: 10, CO: '', C2H2: '0' }), null, 'sin un gas no hay piso');
  });
  test('sin las 7 variables no hay índice y dice cuál falta', () => {
    const r = indiceSalud({ ...todas, HER: null, PYT: undefined });
    assert.equal(r.condicion, null); assert.deepEqual(r.faltan, ['PYT', 'HER']);
  });
  test('DGA y ADFQ se redondean al más cercano ANTES del índice (ADR-303)', () => {
    const r = indiceSalud({ DGA: 1.45, ADFQ: 1.8, EDAD: 1, FUR: 1, CRG: 3, PYT: 1, HER: 1 });
    assert.equal(Math.round(r.hi * 1000) / 1000, 1.42); assert.equal(r.condicion, 1, 'con decimales daba 1,509 → 2');
    const s = indiceSalud({ DGA: 1.7, ADFQ: 1, EDAD: 2, FUR: 1, CRG: 2, PYT: 1, HER: 1 });
    assert.equal(Math.round(s.hi * 1000) / 1000, 1.48); assert.equal(indiceSalud({ DGA: 3.5, ADFQ: 1, EDAD: 1, FUR: 1, CRG: 1, PYT: 1, HER: 1 }).hi.toFixed(2), '1.78');
  });
  test('reclasificaciones de la Ed. 03: CRG 5, FUR 4 y 5, C2H2 5 y carga > 110 % (ADR-301)', () => {
    const uno = { DGA: 1, ADFQ: 1, EDAD: 1, FUR: 1, CRG: 1, PYT: 1, HER: 1 };
    const c = (n, o) => indiceSalud({ ...uno, ...n }, o);
    assert.equal(c({ CRG: 5 }, { crgPct: 105 }).condicion, 4); assert.match(c({ CRG: 5 }).reclasificacion, /CRG en 5 ⇒ mínimo 4 \(por pesos: 2\)/);
    assert.equal(c({ CRG: 5 }, { crgPct: 110 }).condicion, 4, 'en 110 justo no');
    const s = c({ CRG: 5 }, { crgPct: 118.2 }); assert.equal(s.condicion, 5); assert.match(s.reclasificacion, /Carga 118,2 % > 110 % ⇒ condición 5/);
    assert.equal(c({ FUR: 4 }).condicion, 4); assert.equal(c({ FUR: 5 }).condicion, 5);
    const g = c({}, { c2h2: 5 }); assert.equal(g.condicion, 4); assert.equal(g.avisos.length, 1);
    assert.equal(c({ CRG: 4 }, { crgPct: 98 }).condicion, 1, 'carga 95–100 no reclasifica: el Anexo tal como está');
  });
  test('un lote de HER se reconoce y la pantalla muestra HER e índice', () => {
    assert.equal(variableLoteEquipos(leerCSV('matricula,zona,HER\nX,BOLIVAR,3\n')), 'HER');
    const t = readFileSync('assets/js/ui/salud2027/app.js', 'utf8');
    assert.match(t, />HER<\/th>/);
    assert.match(t, /indiceSalud\(/);
    assert.equal(FALTAN, '');
  });
});

describe('Salud 2027 · corrección de experto del Ingeniero (`99 §260`)', () => {
  test('fija la condición, y la justificación queda visible', () => {
    const n = { DGA: 3, ADFQ: 1, EDAD: 5, FUR: 5, CRG: 1, PYT: 1, HER: 1 }; // HI 2,92 → 3
    const sin = indiceSalud(n);
    assert.equal(sin.porPesos, 3); assert.equal(sin.condicion, 5, 'FUR en 5 lleva a 5');
    const con = indiceSalud(n, { correccion: { condicion: '4', justificacion: 'criterio' } });
    assert.equal(con.condicion, 4); assert.match(con.reclasificacion, /Corrección del Ingeniero: 5 → 4\. criterio/);
    assert.equal(con.avisos.length, 0);
    assert.equal(variableLoteEquipos(leerCSV('matricula,correccion_condicion,correccion_justificacion\nX,5,y\n')), 'correccion_condicion');
  });
});
