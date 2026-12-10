// Cargabilidad SCADA — ALIAS DE PUNTO (`99 §253`): un transformador cuyo punto homologado está muerto se mide con el
// RECONECTADOR de su circuito, que el SCADA exporta bajo el circuito y sin tensión. Datos SINTÉTICOS («EstDemo»).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { aplicarAliasPunto, validarAliasPunto } from '../assets/js/domain/scada_carga_alias_punto.js';
import { filtrarTexto, leerContenedor } from '../assets/js/domain/scada_carga_paquete.js';
import { crearAcumulador, acumularArchivo } from '../assets/js/domain/scada_carga_importacion.js';
import { objetivoImportacion, fusionarHomologacion, leerFilasHomologacion } from '../assets/js/domain/scada_carga_homologacion.js';
import { empaquetar } from '../scripts/scada-empaquetar.mjs';
import { claveId } from '../assets/js/domain/scada_carga_csv.js';

const MV = 'Mv' + 'Moment';
const cab = (d) => ',' + Array.from({ length: 24 }, (_, h) => d + '/12/26 ' + h + ':00').join(',');
const fila = (a, b, c, tok, v) => '/' + a.padEnd(8) + '/' + b.padEnd(8) + '/' + c.padEnd(8) + '/' + tok.padEnd(8) + '/' + MV + ',' + Array(24).fill(v).join(',');
// Homologación: el T2 de EstDemo1 apunta a su bahía EDM306 (muerta); el T1 a swTrafo1.
const aoa = [['SUBESTACION', 'MATRICULA', 'swTrafo'], ['DEMO UNO', 'T1-X/X-DM1', '/EstDemo1/swTrafo1'], ['DEMO UNO', 'T2-X/X-DM1', '/EstDemo1/EDM306']];
const FILAS = fusionarHomologacion(leerFilasHomologacion(aoa).filas, null).filas;
const OBJ = objetivoImportacion(FILAS);
const AP = [{ origenEst: 'EDM306', origenElem: 'R-90001', destino: '/EstDemo1/EDM306', nivel: '13.8kV', desde: '2025-01-01' }];

/** Un archivo: el T1, la bahía muerta del T2 (0 A, con P), y el reconectador del circuito con I R/S y P en cero. */
function archivo(d, tok = 'I R', conReco = true) {
  return [cab(d),
    fila('EstDemo1', '13.8kV', 'swTrafo1', tok, 500),
    fila('EstDemo1', '13.8kV', 'EDM306', tok, 0),
    fila('EstDemo1', '13.8kV', 'EDM306', 'P', 0),
    ...(conReco ? [fila('EDM306', 'EstDemo1', 'R-90001', tok, 230), fila('EDM306', 'EstDemo1', 'R-90001', 'P', 0)] : []),
    fila('EDM306', 'EstDemo1', 'R-90002', tok, 15)
  ].join('\n');
}

describe('alias de punto: validación contra la homologación', () => {
  test('lo correcto pasa limpio', () => {
    assert.deepEqual(validarAliasPunto(AP, FILAS), AP);
    assert.deepEqual(validarAliasPunto([], FILAS), []);
  });
  test('se frena lo que no casa o escondería algo', () => {
    const con = (cambio) => [{ ...AP[0], ...cambio }];
    assert.throws(() => validarAliasPunto(con({ destino: '/EstDemo1/OTRO' }), FILAS), /no es un punto vigente/);
    assert.throws(() => validarAliasPunto(con({ destino: 'EstDemo1/EDM306' }), FILAS), /«\/Estación\/Elemento»/);
    assert.throws(() => validarAliasPunto(con({ nivel: 'trece' }), FILAS), /no es una tensión/);
    assert.throws(() => validarAliasPunto(con({ desde: '2025-02-30' }), FILAS), /AAAA-MM-DD/);
    assert.throws(() => validarAliasPunto(con({ origenEst: 'EstDemo1', origenElem: 'swTrafo1' }), FILAS), /ya es un punto homologado/);
    assert.throws(() => validarAliasPunto([AP[0], AP[0]], FILAS), /dos alias de punto/);
    assert.throws(() => validarAliasPunto([AP[0], { ...AP[0], origenElem: 'R-90009' }], FILAS), /dos orígenes/);
    assert.throws(() => validarAliasPunto(con({ desde: '' }), FILAS), /faltan/);
  });
});

describe('alias de punto: reescritura', () => {
  test('la corriente del reconectador toma el lugar de la bahía muerta; P, el T1 y los otros reconectadores, intactos', () => {
    const r = aplicarAliasPunto(archivo(1), AP);
    assert.equal(r.renombradas, 1); assert.equal(r.reemplazadas, 1);
    const l = r.texto.split('\n');
    const bahiaI = l.filter((x) => /^\/EstDemo1 *\/13\.8kV *\/EDM306 *\/I R/.test(x));
    assert.equal(bahiaI.length, 1, 'una sola fila de corriente para el punto');
    assert.match(bahiaI[0], /,230,/);
    assert.ok(l.some((x) => /^\/EstDemo1 *\/13\.8kV *\/EDM306 *\/P /.test(x) && /,0,/.test(x)), 'la P de la bahía se queda');
    assert.ok(!l.some((x) => /R-90001 *\/I R/.test(x)), 'la fila original del reconectador ya no está');
    assert.ok(l.some((x) => /R-90001 *\/P /.test(x)), 'la P del reconectador no se toca (y luego el filtro la deja fuera)');
    assert.ok(l.some((x) => /swTrafo1/.test(x) && /,500,/.test(x)));
    assert.ok(l.some((x) => /R-90002/.test(x)));
  });
  test('antes de «desde» no cambia nada; sin el reconectador en el archivo, la bahía queda', () => {
    const antes = aplicarAliasPunto(archivo(1), [{ ...AP[0], desde: '2026-12-02' }]);
    assert.equal(antes.texto, archivo(1)); assert.equal(antes.renombradas, 0);
    const sinReco = aplicarAliasPunto(archivo(1, 'I R', false), AP);
    assert.equal(sinReco.texto, archivo(1, 'I R', false)); assert.equal(sinReco.reemplazadas, 0);
  });
  test('sin lista, o con encabezado ilegible, devuelve el texto igual', () => {
    assert.deepEqual(aplicarAliasPunto(archivo(1), []), { texto: archivo(1), renombradas: 0, reemplazadas: 0 });
    const malo = 'x\n' + archivo(1).split('\n').slice(1).join('\n');
    assert.equal(aplicarAliasPunto(malo, AP).texto, malo);
  });
  test('tras el filtro de estaciones, el lector acumula 230 A en el punto del T2 (antes quedaba en 0)', () => {
    const leer = (texto) => {
      const acc = crearAcumulador();
      const t = filtrarTexto(texto, new Set(OBJ.estaciones));
      acumularArchivo(acc, { nombre: 'ir_average-20261201.csv', ruta: 'Diciembre/01Diciembre/ir_average-20261201.csv', texto: t, tamano: t.length }, OBJ);
      return acc;
    };
    const cid = claveId('EstDemo1', 'EDM306');
    const con = leer(aplicarAliasPunto(archivo(1), AP).texto);
    assert.equal(con.dias.get(cid + '|N13_8|IR|2026-12-01').v[0], 230);
    assert.equal(con.conflictos, 0);
    assert.equal(leer(archivo(1)).dias.get(cid + '|N13_8|IR|2026-12-01').v[0], 0);
    assert.equal(con.dias.get(claveId('EstDemo1', 'swTrafo1') + '|N13_8|IR|2026-12-01').v[0], 500, 'el T1 no cambia');
  });
});

describe('alias de punto en el empaquetador y el manifiesto', () => {
  test('lo aplica, lo cuenta y lo anota; sin alias de punto, el manifiesto queda como antes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scada-aliaspunto-'));
    try {
      const raiz = join(dir, 'Diciembre');
      for (const d of [1, 2]) {
        mkdirSync(join(raiz, '0' + d + 'Diciembre'), { recursive: true });
        writeFileSync(join(raiz, '0' + d + 'Diciembre', `ir_average-2026120${d}.csv`), archivo(d));
      }
      const r = empaquetar({ carpeta: raiz, estaciones: OBJ.estaciones, aliasPunto: AP, creado: '2026-12-10T00:00:00Z' });
      assert.deepEqual(r.aliasPunto, { renombradas: 2, reemplazadas: 2 });
      const { manifiesto, archivos } = leerContenedor(new Uint8Array(gunzipSync(Buffer.concat(r.partes.map((p) => Buffer.from(p.bytes))))));
      assert.deepEqual(manifiesto.aliasPunto, AP);
      const t = new TextDecoder().decode(archivos[0].contenido);
      assert.match(t, /EstDemo1 *\/13\.8kV *\/EDM306 *\/I R[^\n]*,230,/);
      assert.doesNotMatch(t, /R-9000/, 'las filas del circuito no pasan el filtro');
      const sin = empaquetar({ carpeta: raiz, estaciones: OBJ.estaciones, creado: '2026-12-10T00:00:00Z' });
      assert.equal('aliasPunto' in leerContenedor(new Uint8Array(gunzipSync(Buffer.concat(sin.partes.map((p) => Buffer.from(p.bytes)))))).manifiesto, false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  test('la página lo valida con import() (L-102) contra la homologación vigente', () => {
    const src = readFileSync(new URL('../assets/js/ui/scada-datos/importar-mes.js', import.meta.url), 'utf8');
    assert.match(src, /manifiesto\.aliasPunto[\s\S]{0,200}await import\('\.\.\/\.\.\/domain\/scada_carga_alias_punto\.js'\)[\s\S]{0,120}validarAliasPunto\(manifiesto\.aliasPunto, filasHomologacion\(\)\)/);
    const dom = readFileSync(new URL('../assets/js/domain/scada_carga_alias_punto.js', import.meta.url), 'utf8');
    assert.equal((dom.match(/^import /gm) || []).length, 2);
  });
});
