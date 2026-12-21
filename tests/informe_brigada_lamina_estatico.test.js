// Informe Brigada · PDF guardado (99 §271) · EXTRACTOR de la Lámina (ui/informe-brigada/lamina.js), por el TEXTO
// del código: en node no hay maquetado (sin cajas ni fuentes), así que se fija su forma y su amarre con papel.js y
// su CSS. Lo que hace de verdad en Chrome lo mide el banco de fidelidad (fuera del repo).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PENDIENTE, FAMILIAS, DIFUMINADO } from '../assets/js/domain/informe_brigada_pdf.js';
import { urlSegura } from '../assets/js/ui/informe-brigada/papel.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUTA = 'assets/js/ui/informe-brigada/lamina.js';
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
const FUENTE = leer(RUTA);
/** El código sin comentarios (no confundir lo que se explica con lo que se ejecuta). */
const CODIGO = FUENTE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '');
const PAPEL = leer('assets/js/ui/informe-brigada/papel.js');
const CSS = leer('assets/css/informe-brigada-papel.css');

describe('forma del módulo', () => {
  test('compila', () => {
    const r = spawnSync(process.execPath, ['--check', resolve(RAIZ, RUTA)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
  test('importaciones EXACTAS (papel.js solo se lee; el dominio del PDF)', () => {
    const imports = [...FUENTE.matchAll(/^import\s[^;]*;/gm)].map((m) => m[0]);
    assert.deepEqual(imports, [
      "import { renderizarPapel, fuentesDisponibles } from './papel.js';",
      "import { ESQUEMA_LAMINA, PAGINA, DIFUMINADO, FAMILIAS, ErrorPdf } from '../../domain/informe_brigada_pdf.js';"
    ]);
    assert.ok(!/import\(/.test(CODIGO), 'sin importaciones dinámicas');
  });
  test('exporta solo extraerLamina y extraerDeHojas (y no toca el DOM al importarse)', async () => {
    const m = await import('../assets/js/ui/informe-brigada/lamina.js');
    assert.deepEqual(Object.keys(m).sort(), ['extraerDeHojas', 'extraerLamina']);
    assert.deepEqual([...CODIGO.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)].map((x) => x[1]).sort(), ['extraerDeHojas', 'extraerLamina']);
  });
});

describe('no rasteriza ni descarga: solo mide', () => {
  test('prohibidos toDataURL, getImageData, toBlob, drawImage, fetch(, XMLHttpRequest, getDownloadURL (también en comentarios)', () => {
    for (const re of [/toDataURL/, /getImageData/, /toBlob/, /drawImage/, /fetch\(/, /XMLHttpRequest/, /getDownloadURL/, /getBytes/]) {
      assert.ok(!re.test(FUENTE), re.source);
    }
  });
  test('imagen de RELLENO: PNG 1×1 en data: que papel.js acepta (urlSegura)', () => {
    const m = /const PIXEL = '([^']+)';/.exec(FUENTE);
    assert.ok(m, 'falta PIXEL');
    assert.ok(m[1].startsWith('data:image/png;base64,'));
    const b = Buffer.from(m[1].slice('data:image/png;base64,'.length), 'base64');
    assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(b.subarray(12, 16).toString('latin1'), 'IHDR');
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1, 1]);
    assert.equal(urlSegura(m[1]), m[1]);
    assert.match(CODIGO, /const urlDe = \(ref\) => \(conRelleno\.has\(ref\) \? PIXEL : null\);/);
  });
  test('escenario propio fuera de pantalla, oculto y retirado en el finally', () => {
    assert.match(FUENTE, /position:absolute;left:-30000px;top:0;width:612pt;visibility:hidden;pointer-events:none/);
    assert.match(CODIGO, /setAttribute\('aria-hidden', 'true'\)/);
    assert.match(CODIGO, /finally \{\s*escenario\.remove\(\);\s*\}/);
    assert.match(CODIGO, /lam\.hojas\.length !== r\.hojas/);
  });
});

describe('línea base y letra', () => {
  test('la fuente del lienzo se ARMA con fontStyle, fontWeight, fontSize y fontFamily (nunca cs.font) y se compara con «10px sans-serif»', () => {
    assert.match(CODIGO, /cs\.fontStyle \+ ' ' \+ cs\.fontWeight \+ ' ' \+ cs\.fontSize \+ ' ' \+ cs\.fontFamily/);
    assert.ok(!/\.font\s*=\s*\w+\.font\b/.test(CODIGO), 'no se copia el atajo font del estilo calculado');
    assert.ok(!/\bcs\.font\b(?!Style|Weight|Size|Family)/.test(CODIGO));
    assert.ok((CODIGO.match(/'10px sans-serif'/g) || []).length >= 2, 'se repone y se compara con «10px sans-serif»');
  });
  test('usa fontBoundingBoxDescent y, si no, la tabla de respaldo (an/ar 0,2119; ta 0,2065)', () => {
    assert.match(CODIGO, /fontBoundingBoxDescent/);
    assert.match(CODIGO, /DESCENSO = Object\.freeze\(\{ an: 0\.2119, ar: 0\.2119, ta: 0\.2065 \}\)/);
    assert.match(CODIGO, /\(bottom - R\.top - desc \* zoom\) \* ky/);
    assert.match(CODIGO, /const PX_HOJA = 1056;/);
  });
  test('la guarda de fuente solo mira nodos con algo visible (/\\S/) y lee letterSpacing', () => {
    assert.match(CODIGO, /if \(!\/\\S\/\.test\(texto\)\) continue;/);
    assert.match(CODIGO, /letterSpacing/);
    assert.match(CODIGO, /FAMILIAS/);
  });
  test('las familias que exige son las del CSS del papel', () => {
    for (const f of Object.keys(FAMILIAS)) assert.ok(CSS.includes(f), f);
  });
});

describe('amarre con papel.js y su CSS', () => {
  test('las clases y atributos que lee existen en papel.js o en el CSS', () => {
    for (const c of ['ibr-hoja', 'ibr-capa', 'ibr-cuad', 'ibr-foto', 'ibr-dif', 'ibr-ovalo', 'ibr-pendiente', 'ibr-agua', 'ibr-esc', 'ibr-ni']) {
      assert.ok(CODIGO.includes(c), 'lamina.js no lee ' + c);
      assert.ok(PAPEL.includes(c) || CSS.includes(c), c + ' ya no existe en el papel');
    }
    for (const a of ['data-ref', 'data-max']) {
      assert.ok(CODIGO.includes(a), 'lamina.js no lee ' + a);
      assert.ok(PAPEL.includes(a), a + ' ya no existe en papel.js');
    }
  });
  test('toda etiqueta que dibuja papel.js está en las que el extractor reconoce', () => {
    const html = new Set(JSON.parse(/const ETIQUETAS_HTML = new Set\((\[[^\]]*\])\)/.exec(CODIGO)[1].replace(/'/g, '"')));
    const svg = new Set(JSON.parse(/const ETIQUETAS_SVG = new Set\((\[[^\]]*\])\)/.exec(CODIGO)[1].replace(/'/g, '"')));
    const enPapel = new Set([...PAPEL.matchAll(/<([a-z]+)[\s>/]/g)].map((m) => m[1]));
    assert.ok(enPapel.size >= 8, [...enPapel].join(','));
    for (const t of enPapel) assert.ok(html.has(t.toUpperCase()) || svg.has(t), '<' + t + '> no lo reconoce lamina.js');
  });
  test('guarda de cobertura: fondos con imagen solo .ibr-dif / .ibr-pendiente; bordes solo .ibr-ovalo / .ibr-pendiente; transform solo escalas y agua', () => {
    assert.match(CODIGO, /s\.backgroundImage !== 'none' && !el\.classList\.contains\('ibr-dif'\) && !el\.classList\.contains\('ibr-pendiente'\)/);
    assert.match(CODIGO, /bordeVisible\(s\) && !el\.classList\.contains\('ibr-ovalo'\) && !el\.classList\.contains\('ibr-pendiente'\)/);
    assert.match(CODIGO, /el\.classList\.contains\('ibr-esc'\) \|\| el\.hasAttribute\('data-max'\) \|\| el\.classList\.contains\('ibr-ni'\)/);
    assert.match(CODIGO, /el\.parentElement\.classList\.contains\('ibr-agua'\)/);
    assert.match(CODIGO, /tag === 'svg' && !el\.classList\.contains\('ibr-capa'\)/);
    assert.match(CODIGO, /throw falla\(/);
    assert.match(CODIGO, /new ErrorPdf\('lamina'/);
  });
  test('«pendiente»: relleno y guion = PENDIENTE del pintor; difuminado = DIFUMINADO.ancho', () => {
    assert.equal(/const RELLENO_PENDIENTE = '([^']+)';/.exec(CODIGO)[1], PENDIENTE.relleno);
    assert.deepEqual(JSON.parse(/const GUION_PENDIENTE = Object\.freeze\((\[[^\]]*\])\);/.exec(CODIGO)[1]), [...PENDIENTE.guion]);
    assert.match(CODIGO, /difuminado: foto\.querySelector\('\.ibr-dif'\) \? DIFUMINADO\.ancho : 0/);
    assert.equal(DIFUMINADO.ancho, 15.8);
  });
  test('rejilla = los rect de los SVG dentro de .ibr-cuad; ajuste «contain» por object-fit', () => {
    assert.match(CODIGO, /el\.closest\('\.ibr-cuad'\)/);
    assert.match(CODIGO, /salida\.rejilla\.push/);
    assert.match(CODIGO, /objectFit/);
    assert.match(CSS, /\.ibr-firma \{[^}]*object-fit: contain/);
  });
  test('palabras por Range.getClientRects (ancho > 0) y corte dentro de una palabra agrupado por renglón', () => {
    assert.match(CODIGO, /createTreeWalker\(hoja, NodeFilter\.SHOW_TEXT\)/);
    assert.match(CODIGO, /el\.closest\('\.ibr-agua'\)/);
    assert.match(CODIGO, /getClientRects\(\)\]\.filter\(\(q\) => q\.width > 0\)/);
    assert.match(CODIGO, /0\.5 \* tamPx/);
    assert.match(CODIGO, /const GUION_SUAVE = String\.fromCharCode\(0xAD\);/);
  });
});
