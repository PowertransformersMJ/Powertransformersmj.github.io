// Informe Brigada · PDF guardado (99 §272) · el PINTOR del dominio (domain/informe_brigada_pdf.js).
// Con el pdf-lib VENDORIZADO (el que corre en el navegador) y con el de node_modules (1.17.1): los dos
// deben dar los MISMOS bytes. Láminas y bytes de imagen SINTÉTICOS (tests/informe_brigada_lamina_fixture.js);
// nada se escribe en disco.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as PDFLib from '../assets/vendor/pdf-lib-1.17.1.esm.min.js';
import {
  laminaEjemplo, imagenesEjemplo, jpegRelleno, laminaPesada, laminaConFotos, palabra, anchoHelvetica,
  PALABRAS_AN, AGUA_TEXTO, RAZON_AN
} from './informe_brigada_lamina_fixture.js';
import * as P from '../assets/js/domain/informe_brigada_pdf.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PDFLibNpm = createRequire(import.meta.url)('pdf-lib');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
/** El código sin comentarios (no confundir lo que se explica con lo que se ejecuta). */
const codigo = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '');
const C = (cp) => String.fromCodePoint(cp);

/**
 * HUELLA DE ORO: SHA-256 de pintarLamina(laminaEjemplo(), imagenesEjemplo()) con pdf-lib 1.17.1.
 * Si cambia, cambió CÓMO se pinta: se sube COMPOSITOR_PDF y esta huella en el MISMO commit (nunca solo la huella).
 */
const ORO = Object.freeze({ compositor: 'ibr-pdf@3', ejemplo: '7761ca37e0e3c60e5c72f0771d5b43f9f1698553c0215718224a6b475f2ab3b3' });

/* ── lectura del PDF ─────────────────────────────────────────────────────── */
async function operadores(bytes, pagina = 0) {
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const Cn = doc.getPage(pagina).node.Contents();
  const arr = Cn.asArray ? Cn.asArray() : [Cn];
  const txt = arr.map((r) => Buffer.from(PDFLib.decodePDFRawStream(doc.context.lookup(r)).decode()).toString('latin1')).join('\n');
  const toks = txt.match(/<[0-9A-Fa-f]*>|\/[^\s/<>[\]()]+|\[[^\]]*\]|[^\s<>[\]()/]+/g) || [];
  const ops = [];
  let args = [];
  for (const t of toks) {
    if (/^-?[0-9.]+$/.test(t) || t.startsWith('/') || t.startsWith('<') || t.startsWith('[')) args.push(t);
    else { ops.push({ op: t, args }); args = []; }
  }
  return { ops, doc, txt };
}
const hexATexto = (h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1');
/** Cada BT … ET con su estado (Tz, Tc, Tm, Tj, Tf) y si va envuelto en su propio q … Q. */
function bloquesTexto(ops) {
  const out = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].op !== 'BT') continue;
    const b = { tz: null, tc: 0, tm: null, tj: null, tf: null, rg: null, gs: null };
    let j = i + 1;
    for (; j < ops.length && ops[j].op !== 'ET'; j++) {
      const { op, args } = ops[j];
      if (op === 'Tz') b.tz = Number(args[0]);
      if (op === 'Tc') b.tc = Number(args[0]);
      if (op === 'Tm') b.tm = args.map(Number);
      if (op === 'Tj') b.tj = hexATexto(args[0]);
      if (op === 'Tf') b.tf = { nombre: args[0], tam: Number(args[1]) };
      if (op === 'rg') b.rg = args.map(Number);
    }
    const conGs = ops[i - 1] && ops[i - 1].op === 'gs';
    if (conGs) b.gs = ops[i - 1].args[0];
    const antes = conGs ? ops[i - 2] : ops[i - 1];
    b.envuelto = !!antes && antes.op === 'q' && !!ops[j + 1] && ops[j + 1].op === 'Q';
    out.push(b);
  }
  return out;
}
const pintar = (lam = laminaEjemplo(), imgs = imagenesEjemplo(), L = PDFLib) => P.pintarLamina(lam, imgs, { PDFLib: L });
/** Lámina mínima de una hoja con estas palabras. */
const laminaCon = (textos, extra = {}) => ({
  esquema: 'lamina@1', titulo: 'INFORME T9-Z_Z-PRU', pagina: { ancho: 612, alto: 792 },
  fuentes: { arialNarrow: true, tahoma: true, arial: true }, pendientes: 0, avisos: [],
  hojas: [{ n: 1, fondos: [], textos, trazos: [], imagenes: [], fotos: [], rejilla: [], agua: null, ...extra }]
});
const veinteAn = (razon, opciones = {}) => PALABRAS_AN.slice(0, 25).map((t, i) => palabra(t, 85, 100 + i * 12.5, { razon, ...opciones }));

/* ── 1. determinismo ─────────────────────────────────────────────────────── */
describe('1. determinismo y huella de oro', () => {
  test('dos corridas → misma SHA-256; vendorizado y npm → MISMOS bytes; huella de oro fija', async () => {
    const a = await pintar();
    const b = await pintar();
    assert.equal(sha(a.bytes), sha(b.bytes));
    const npm = await pintar(laminaEjemplo(), imagenesEjemplo(), PDFLibNpm);
    assert.ok(Buffer.from(a.bytes).equals(Buffer.from(npm.bytes)), 'el pdf-lib vendorizado y el de npm dan bytes distintos');
    assert.equal(P.COMPOSITOR_PDF, ORO.compositor);
    assert.equal(sha(a.bytes), ORO.ejemplo, 'cambió cómo se pinta: suba COMPOSITOR_PDF y la huella de oro en el mismo commit');
  });
  test('en OTRO proceso de Node sale la misma huella', async () => {
    const aqui = sha((await pintar()).bytes);
    const guion = `
      const F = await import(${JSON.stringify(resolve(RAIZ, 'tests/informe_brigada_lamina_fixture.js'))});
      const P = await import(${JSON.stringify(resolve(RAIZ, 'assets/js/domain/informe_brigada_pdf.js'))});
      const r = await P.pintarConHuella(F.laminaEjemplo(), F.imagenesEjemplo(), { PDFLib: F.PDFLib });
      process.stdout.write(r.huella);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', guion], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, aqui);
  });
  test('pintarConHuella: la huella es la de los bytes entregados; 2 páginas carta', async () => {
    const r = await P.pintarConHuella(laminaEjemplo(), imagenesEjemplo(), { PDFLib });
    assert.equal(r.huella, sha(r.bytes));
    assert.equal(r.paginas, 2);
    const doc = await PDFLib.PDFDocument.load(r.bytes, { updateMetadata: false });
    assert.equal(doc.getPageCount(), 2);
    for (const p of doc.getPages()) assert.deepEqual([p.getWidth(), p.getHeight()], [612, 792]);
  });
  test('metadatos: título y compositor; sin fechas ni «Producer»', async () => {
    const { bytes } = await pintar();
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    assert.equal(doc.getTitle(), 'INFORME T9-Z_Z-PRU');
    assert.equal(doc.getCreator(), P.COMPOSITOR_PDF);
    assert.equal(doc.getProducer(), undefined);
    assert.equal(doc.getCreationDate(), undefined);
    assert.equal(doc.getModificationDate(), undefined);
  });
  test('la marca de agua cambia la huella; quitar una palabra también', async () => {
    const base = sha((await pintar()).bytes);
    assert.notEqual(sha((await pintar(laminaEjemplo({ agua: true }))).bytes), base);
    const l = laminaEjemplo(); l.hojas[0].textos.pop();
    assert.notEqual(sha((await pintar(l)).bytes), base);
  });
});

/* ── 2. contenido de la página ──────────────────────────────────────────── */
describe('2. cada palabra: su propio q … BT … Tz … Tm … Tj ET … Q y el ancho medido', () => {
  test('posición (1 0 0 1 x 792−base Tm) y ancho: Tz/100 × esperado + n × Tc × Tz/100 = ancho (±0,01 pt)', async () => {
    const lam = laminaEjemplo();
    const { ops } = await operadores((await pintar(lam)).bytes, 0);
    const bloques = bloquesTexto(ops);
    const textos = lam.hojas[0].textos;
    assert.equal(bloques.length, textos.length, 'una entrada BT … ET por palabra (sin marca de agua)');
    textos.forEach((w, k) => {
      const b = bloques[k];
      const dibujado = P.sustituirWinAnsi(w.t).texto;
      assert.ok(b.envuelto, 'palabra ' + k + ' sin su propio q … Q');
      assert.equal(b.tj, dibujado);
      assert.equal(b.tm.length, 6);
      assert.deepEqual(b.tm.slice(0, 4), [1, 0, 0, 1]);
      assert.ok(Math.abs(b.tm[4] - w.x) <= 0.001, 'x de ' + w.t);
      assert.ok(Math.abs(b.tm[5] - (792 - w.base)) <= 0.001, 'y de ' + w.t);
      assert.equal(b.tf.tam, w.tam);
      // Ancho esperado calculado APARTE (embebedor de la prueba, carácter por carácter, sin kerning).
      const esperado = anchoHelvetica(dibujado, w.tam, w.negrita, w.cursiva);
      const n = [...dibujado].length;
      const total = (b.tz / 100) * esperado + n * b.tc * (b.tz / 100);
      assert.ok(Math.abs(total - w.ancho) <= 0.01, `ancho de «${dibujado}»: ${total} frente a ${w.ancho}`);
    });
  });
  test('«Tabla» y «Transformador» (pares con kerning): el Tz del pintor NO es el que daría widthOfTextAtSize de la palabra entera', async () => {
    const lam = laminaEjemplo();
    const { ops } = await operadores((await pintar(lam)).bytes, 0);
    const bloques = bloquesTexto(ops);
    const doc = await PDFLib.PDFDocument.create();
    const H = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    for (const t of ['Tabla', 'Transformador']) {
      const k = lam.hojas[0].textos.findIndex((w) => w.t === t);
      const w = lam.hojas[0].textos[k];
      const conKerning = 100 * w.ancho / H.widthOfTextAtSize(t, w.tam);
      assert.ok(Math.abs(bloques[k].tz - conKerning) > 1, t + ': ' + bloques[k].tz + ' frente a ' + conKerning);
      assert.ok(Math.abs(bloques[k].tz - 100 * RAZON_AN) < 0.05, t + ': Tz ≈ 82,2');
    }
    // control: la medida con kerning SÍ es distinta (si pdf-lib dejara de sumar kerning, esta prueba ya no probaría nada)
    assert.ok(H.widthOfTextAtSize('Transformador', 11) < anchoHelvetica('Transformador', 11) - 1);
    assert.ok(Math.abs(P.anchoSinKerning(H, 'Transformador', 11) - anchoHelvetica('Transformador', 11)) < 1e-9);
  });
  test('palabra con espaciado (rótulo de la Tabla 1): lleva Tc y el ancho total cuadra', async () => {
    const lam = laminaEjemplo();
    const { ops } = await operadores((await pintar(lam)).bytes, 0);
    const bloques = bloquesTexto(ops);
    const k = lam.hojas[0].textos.findIndex((w) => w.espaciado > 0);
    const w = lam.hojas[0].textos[k];
    const b = bloques[k];
    assert.ok(b.tc > 0, 'sin Tc');
    assert.ok(Math.abs(b.tc * b.tz / 100 - w.espaciado) <= 0.001, 'Tc × Tz/100 = espaciado');
    const n = [...w.t].length;
    assert.ok(Math.abs((b.tz / 100) * anchoHelvetica(w.t, w.tam, w.negrita, w.cursiva) + n * b.tc * b.tz / 100 - w.ancho) <= 0.01);
    assert.ok(bloques.filter((x) => x.tc).length === 1, 'solo esa palabra lleva Tc');
  });
  test('color y opacidad del texto: rg del color; translúcido con su gs dentro del q … Q', async () => {
    const w1 = palabra('mantenimiento', 85, 100, { color: '#808080' });
    const w2 = palabra('mantenimiento', 85, 120, { opacidad: 0.5 });
    const { ops } = await operadores((await pintar(laminaCon([w1, w2, ...veinteAn(RAZON_AN)]), new Map())).bytes, 0);
    const [b1, b2] = bloquesTexto(ops);
    assert.deepEqual(b1.rg, [0.502, 0.502, 0.502]);
    assert.equal(b1.gs, null);
    assert.ok(b2.gs && b2.envuelto, 'la palabra translúcida usa un estado gráfico');
  });
});

/* ── 3. imágenes ─────────────────────────────────────────────────────────── */
describe('3. una sola incrustación por ref', () => {
  test('cuenta de imágenes (sin las máscaras de transparencia) = refs distintas; el logo de las 2 hojas es el MISMO objeto', async () => {
    const lam = laminaEjemplo();
    const { bytes } = await pintar(lam);
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const imagenes = []; const mascaras = new Set();
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      const d = obj && obj.dict;
      if (!d || d.get(PDFLib.PDFName.of('Subtype')) !== PDFLib.PDFName.of('Image')) continue;
      imagenes.push(ref.toString());
      const sm = d.get(PDFLib.PDFName.of('SMask'));
      if (sm) mascaras.add(sm.toString());
    }
    const refs = new Set(lam.hojas.flatMap((h) => [...h.imagenes, ...h.fotos].map((m) => m.ref)));
    assert.equal(imagenes.filter((r) => !mascaras.has(r)).length, refs.size);
    const xobj = (i) => {
      const X = doc.getPage(i).node.Resources().lookup(PDFLib.PDFName.of('XObject'));
      return X.keys().map((k) => X.get(k).toString());
    };
    const comunes = xobj(0).filter((r) => xobj(1).includes(r));
    assert.equal(comunes.length, 1, 'el logo de la hoja 2 reusa el objeto de la hoja 1');
  });
  test('firma «contain»: centrada y sin deformar dentro de su caja', async () => {
    const lam = laminaEjemplo();
    const { ops } = await operadores((await pintar(lam)).bytes, 0);
    const caja = lam.hojas[0].imagenes.find((m) => m.ajuste === 'contain');
    const c = P.encajar(caja, 6, 2, 'contain');
    const cms = ops.filter((o) => o.op === 'cm').map((o) => o.args.map(Number));
    assert.ok(cms.some((m) => Math.abs(m[0] - c.w) < 0.001 && Math.abs(m[3] - c.h) < 0.001), 'escala de la firma');
    assert.ok(cms.some((m) => Math.abs(m[4] - c.x) < 0.001 && Math.abs(m[5] - (792 - (c.y + c.h))) < 0.001), 'posición de la firma');
  });
});

/* ── 4. WinAnsi ──────────────────────────────────────────────────────────── */
describe('4. caracteres que Helvetica no escribe', () => {
  test('«≥ 2 MΩ» no revienta: sale «>= 2 Mohm» y un aviso', async () => {
    const r = await pintar();
    const textos = bloquesTexto((await operadores(r.bytes, 0)).ops).map((b) => b.tj);
    const i = textos.indexOf('>=');
    assert.ok(i >= 0);
    assert.deepEqual(textos.slice(i, i + 3), ['>=', '2', 'Mohm']);
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /se cambiaron 2 caracteres/);
    assert.ok(r.avisos[0].includes(C(0x2265) + ' → >=') && r.avisos[0].includes(C(0x03A9) + ' → ohm'), r.avisos[0]);
    assert.match(r.avisos[0], /el informe en SGM sigue igual/);
  });
  test('el conjunto esWinAnsi es EXACTAMENTE lo que codifica la Helvetica de pdf-lib (salvo el guion suave, que se quita)', async () => {
    const doc = await PDFLib.PDFDocument.create();
    const H = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const codifica = (cp) => { try { H.encodeText(C(cp)); return true; } catch (_) { return false; } };
    const distintos = [];
    for (let cp = 0; cp <= 0xFFFF; cp++) {
      if (cp >= 0xD800 && cp <= 0xDFFF) continue;
      if (P.esWinAnsi(cp) !== (codifica(cp) && cp !== 0xAD)) distintos.push(cp.toString(16));
    }
    assert.deepEqual(distintos, []);
    assert.equal(P.esWinAnsi(0xAD), false);
    assert.ok(codifica(0xAD), 'pdf-lib sí codifica U+00AD (lo quitamos a propósito)');
    assert.throws(() => H.encodeText(C(0x2265)), /WinAnsi cannot encode/);
  });
  test('SUSTITUCIONES: cada clave está FUERA de WinAnsi y cada reemplazo se puede escribir', () => {
    for (const [k, v] of Object.entries(P.SUSTITUCIONES)) {
      assert.equal([...k].length, 1, 'clave de un carácter');
      assert.ok(!P.esWinAnsi(k.codePointAt(0)), 'U+' + k.codePointAt(0).toString(16) + ' ya es WinAnsi');
      for (const ch of v) assert.ok(P.esWinAnsi(ch.codePointAt(0)), 'reemplazo no escribible de U+' + k.codePointAt(0).toString(16));
    }
  });
  test('sustituirWinAnsi: tabla, invisibles fuera, «?» para lo desconocido, español intacto', () => {
    assert.deepEqual(P.sustituirWinAnsi(C(0x2265) + '2'), { texto: '>=2', cambios: [[C(0x2265), '>=']] });
    assert.equal(P.sustituirWinAnsi('10' + C(0x2126)).texto, '10ohm');
    assert.equal(P.sustituirWinAnsi('5' + C(0x03BC) + 'A').texto, '5' + C(0xB5) + 'A');
    assert.equal(P.sustituirWinAnsi(C(0x221A) + '3').texto, 'raiz 3');
    assert.equal(P.sustituirWinAnsi('90' + C(0x2103)).texto, '90' + C(0xB0) + 'C');
    const r = P.sustituirWinAnsi('man' + C(0xAD) + 'te' + C(0x200B) + 'ni' + C(0xFEFF) + 'miento');
    assert.equal(r.texto, 'mantenimiento');
    assert.equal(r.cambios.length, 3);
    assert.deepEqual(P.sustituirWinAnsi('avi' + C(0x2708) + 'n'), { texto: 'avi?n', cambios: [[C(0x2708), '?']] });
    const es = 'Ñandú: tensión 13,8 kV · 2,5 € «cotización» — “ok” • …';
    assert.deepEqual(P.sustituirWinAnsi(es), { texto: es, cambios: [] });
  });
  // PDF-1: lo que no se ve en pantalla (texto pegado de un chat o de un correo, o escrito en el celular) no sale «?».
  test('invisibles de formato, selectores de variante, «keycap» y tonos de piel se QUITAN (no salen «?»)', () => {
    const quitados = (t) => { const r = P.sustituirWinAnsi(t); return { texto: r.texto, visibles: r.cambios.filter(([, n]) => n !== '') }; };
    // Marcas y aislamientos de dirección (LRM, RLM, LRE…PDF, RLO, U+2066–2069) y el «️» de los emojis.
    assert.deepEqual(quitados('12' + C(0x200E) + '/03' + C(0x200F) + '/2026'), { texto: '12/03/2026', visibles: [] });
    assert.deepEqual(quitados(C(0x202A) + '45 °C' + C(0x202C) + C(0x202E) + C(0x2066) + 'A' + C(0x2069)), { texto: '45 °CA', visibles: [] });
    assert.deepEqual(quitados('©' + C(0xFE0F)), { texto: '©', visibles: [] });
    assert.deepEqual(quitados(C(0x2714) + C(0xFE0F) + ' listo'), { texto: 'v listo', visibles: [[C(0x2714), 'v']] });
    assert.deepEqual(quitados('1' + C(0x20E3)), { texto: '1', visibles: [] }, 'el «keycap» U+20E3');
    assert.equal(P.sustituirWinAnsi(C(0x26A0) + C(0xFE0F)).texto, '?', '⚠️ es UN «?», no dos');
    assert.equal(P.sustituirWinAnsi(C(0x1F44D) + C(0x1F3FD)).texto, '?', 'el tono de piel no suma otro «?»');
  });
  test('el aviso nombra por su código lo que no se ve (no deja un hueco); lo visible va tal cual', async () => {
    const w = palabra('AB', 85, 300);
    w.t = 'A' + C(0x0332) + 'B' + C(0xE000);   // una marca suelta (subrayado combinante) y uno de uso privado
    const r = await pintar(laminaCon([w, ...veinteAn(RAZON_AN)]), new Map());
    assert.equal(r.avisos.length, 1);
    assert.ok(r.avisos[0].includes('U+0332 → ?') && r.avisos[0].includes('U+E000 → ?'), r.avisos[0]);
    assert.ok(!r.avisos[0].includes(C(0x0332)) && !r.avisos[0].includes(C(0xE000)), 'sin el carácter pegado');
    const conLrm = palabra('12/03', 85, 320);
    conLrm.t = '12' + C(0x200E) + '/03';
    const r2 = await pintar(laminaCon([conLrm, ...veinteAn(RAZON_AN)]), new Map());
    assert.deepEqual(r2.avisos, [], 'quitar un invisible no es una sustitución que avisar');
    assert.equal(bloquesTexto((await operadores(r2.bytes, 0)).ops)[0].tj, '12/03');
  });
  // PDF-2: símbolos que se escriben en informes de transformadores (gases disueltos, ∆T, diámetros…).
  test('símbolos de ingeniería: ∆, ∑, subíndices y superíndices, diámetro, punto de producto, ≅, ∼, № y ●', () => {
    const t = (s) => P.sustituirWinAnsi(s).texto;
    assert.equal(t('El ' + C(0x2206) + 'T fue de 12 °C'), 'El DeltaT fue de 12 °C', '∆ de Opción+J, como la Δ griega');
    assert.equal(t(C(0x2211) + 'I'), 'SigmaI');
    assert.equal(t('C' + C(0x2082) + 'H' + C(0x2082) + ' y SF' + C(0x2086)), 'C2H2 y SF6');
    // Separados por espacios: la guardia del repo público no deja escribir números de 8 a 10 cifras seguidas.
    assert.equal(t([0x2080, 0x2081, 0x2082, 0x2083, 0x2084, 0x2085, 0x2086, 0x2087, 0x2088, 0x2089].map(C).join(' ')), '0 1 2 3 4 5 6 7 8 9');
    // Superíndices: un tramo con alguno que WinAnsi no tiene pasa entero a «^…»; «106» por «10⁶» cambiaba el número.
    assert.equal(t([0x2070, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079].map(C).join(' ')), '^0 ^4 ^5 ^6 ^7 ^8 ^9');
    assert.equal(t('m' + C(0x2074) + ' x' + C(0x207F)), 'm^4 x^n');
    assert.equal(t('10' + C(0x2076) + ' ohm'), '10^6 ohm', '10⁶ no puede quedar 106');
    assert.equal(t('10' + C(0x00B9) + C(0x2076)), '10^16', 'el tramo va ENTERO, también el ¹ que WinAnsi sí tiene');
    assert.equal(t('10' + C(0x207B) + C(0x2076)), '10^-6');
    const m2 = P.sustituirWinAnsi('m' + C(0x00B2) + ' y m' + C(0x00B3));
    assert.equal(m2.texto, 'm' + C(0x00B2) + ' y m' + C(0x00B3), '¹ ² ³ solos quedan como están');
    assert.deepEqual(m2.cambios, []);
    assert.deepEqual(P.sustituirWinAnsi('10' + C(0x2076)).cambios, [[C(0x2076), '^6']], 'el aviso dice cómo quedó');
    assert.equal(t(C(0x2300) + ' 1/2" ' + C(0x2205)), 'Ø 1/2" Ø');
    assert.equal(t('3' + C(0x22C5) + 'I ' + C(0x2219)), '3·I ·');
    assert.equal(t(C(0x2245) + ' ' + C(0x223C) + ' ' + C(0x2116) + ' 5 ' + C(0x25CF)), '~= ~ No. 5 •');
    for (const s of [C(0x2206), C(0x2211), C(0x2082), C(0x2074), C(0x2300), C(0x2205), C(0x22C5), C(0x2219), C(0x2245), C(0x223C), C(0x2116), C(0x25CF)]) {
      assert.ok(!P.sustituirWinAnsi(s).texto.includes('?'), 'U+' + s.codePointAt(0).toString(16) + ' salía «?»');
    }
  });
});

/* ── 5. guarda de fuente ─────────────────────────────────────────────────── */
describe('5. guarda de fuente (Arial Narrow ≈ Helvetica × 0,822)', () => {
  test('razón 0,822 → ok; 1,00 (el computador cayó a Arial) → ErrorPdf «fuente» con el texto de §4.4.3', async () => {
    const ok = await P.revisarFuenteConPdfLib(laminaEjemplo(), { PDFLib });
    assert.equal(ok.ok, true);
    assert.ok(ok.n >= 20);
    assert.ok(Math.abs(ok.mediana - 0.822) < 0.001);
    const arial = laminaCon(veinteAn(1));
    const r = await P.revisarFuenteConPdfLib(arial, { PDFLib });
    assert.equal(r.ok, false);
    assert.ok(Math.abs(r.mediana - 1) < 0.001);
    await assert.rejects(pintar(arial, new Map()), (e) => e instanceof P.ErrorPdf && e.codigo === 'fuente' && e.message === P.MENSAJE_FUENTE);
    assert.match(P.MENSAJE_FUENTE, /no tiene la letra Arial Narrow/);
    assert.match(P.MENSAJE_FUENTE, /«Versiones» → «Guardar PDF en la plataforma»/);
  });
  test('bordes: 0,801 y 0,844 pasan; 0,79 y 0,86 no', async () => {
    for (const [razon, esperado] of [[0.801, true], [0.844, true], [0.79, false], [0.86, false]]) {
      assert.equal((await P.revisarFuenteConPdfLib(laminaCon(veinteAn(razon)), { PDFLib })).ok, esperado, String(razon));
    }
  });
  test('con menos de 20 palabras decide fuentes.arialNarrow', async () => {
    const pocas = PALABRAS_AN.slice(0, 10).map((t, i) => palabra(t, 85, 100 + i * 12.5, { razon: 1 }));
    const si = laminaCon(pocas);
    const no = laminaCon(pocas); no.fuentes.arialNarrow = false;
    const a = await P.revisarFuenteConPdfLib(si, { PDFLib });
    const b = await P.revisarFuenteConPdfLib(no, { PDFLib });
    assert.deepEqual([a.ok, a.n, b.ok, b.n], [true, 10, false, 10]);
    await assert.rejects(pintar(no, new Map()), (e) => e.codigo === 'fuente');
  });
  test('no cuentan: otra fuente, escala ≠ 1, espaciado, menos de 4 letras, con sustituciones', () => {
    const doc = PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.Helvetica);
    const anchoDe = (t, tam) => P.anchoSinKerning(doc, t, tam);
    const lam = laminaCon([
      ...veinteAn(RAZON_AN),
      ...PALABRAS_AN.slice(0, 25).map((t) => palabra(t, 85, 100, { razon: 1, fuente: 'ar' })),
      palabra('mantenimiento', 85, 100, { razon: 1, esc: 0.9 }),
      palabra('mantenimiento', 85, 100, { razon: 1, espaciado: 0.15 }),
      palabra('del', 85, 100, { razon: 1 }),
      palabra('resistencia' + C(0x03A9), 85, 100, { ancho: 50 })
    ]);
    const r = P.revisarFuente(lam, anchoDe);
    assert.equal(r.n, 25);
    assert.ok(r.ok);
  });
});

/* ── 6. errores ──────────────────────────────────────────────────────────── */
describe('6. lo que no se puede pintar se frena', () => {
  test('ref sin bytes → ErrorPdf «imagenes» (con la ref en el detalle)', async () => {
    const imgs = imagenesEjemplo(); imgs.delete('ib_foto_1');
    await assert.rejects(pintar(laminaEjemplo(), imgs), (e) => e instanceof P.ErrorPdf && e.codigo === 'imagenes' && e.detalle.faltan.includes('ib_foto_1'));
    const nula = imagenesEjemplo(); nula.set('ib_logo', null);
    await assert.rejects(pintar(laminaEjemplo(), nula), (e) => e.codigo === 'imagenes' && e.detalle.faltan.includes('ib_logo'));
  });
  test('bytes que no son JPEG ni PNG, o un JPEG dañado → ErrorPdf «imagenes»', async () => {
    const gif = imagenesEjemplo(); gif.set('ib_firma', { bytes: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]) });
    await assert.rejects(pintar(laminaEjemplo(), gif), (e) => e.codigo === 'imagenes' && e.detalle.malas.includes('ib_firma'));
    const danado = imagenesEjemplo(); danado.set('ib_foto_1', { bytes: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 2, 0xFF, 0xD9]) });
    await assert.rejects(pintar(laminaEjemplo(), danado), (e) => e.codigo === 'imagenes');
  });
  test('Lámina mal formada → ErrorPdf «lamina»', async () => {
    const casos = [
      (l) => { l.esquema = 'lamina@0'; },
      (l) => { l.hojas = []; },
      (l) => { l.hojas = Array.from({ length: 201 }, () => l.hojas[1]); },
      (l) => { l.pagina = { ancho: 595, alto: 842 }; },
      (l) => { l.hojas[0].textos[0].tam = 100; },
      (l) => { l.hojas[0].textos[0].ancho = 0; },
      (l) => { l.hojas[0].textos[0].espaciado = 11; },
      (l) => { l.hojas[0].textos[0].color = 'red'; },
      (l) => { l.hojas[0].textos[0].fuente = 'times'; },
      (l) => { l.hojas[0].textos[0].x = Number.NaN; },
      (l) => { l.hojas[0].fondos[0].opacidad = 2; },
      (l) => { l.hojas[0].fondos[0].tipo = 'circulo'; },
      (l) => { l.hojas[0].imagenes[0].ajuste = 'cover'; },
      (l) => { l.hojas[0].imagenes[0].ref = ''; },
      (l) => { l.hojas[0].fotos[0].difuminado = 10; },
      (l) => { l.hojas[0].fotos[0].ovalos[0].grosor = 0; },
      (l) => { l.hojas[0].agua = { texto: 'BORRADOR' }; },
      (l) => { delete l.hojas[0].rejilla; }
    ];
    for (const [i, cambiar] of casos.entries()) {
      const l = laminaEjemplo();
      cambiar(l);
      assert.ok(P.validarLamina(l).length > 0, 'caso ' + i);
      await assert.rejects(pintar(l), (e) => e instanceof P.ErrorPdf && e.codigo === 'lamina', 'caso ' + i);
    }
    assert.deepEqual(P.validarLamina(laminaEjemplo()), []);
    assert.deepEqual(P.validarLamina(laminaEjemplo({ agua: true })), []);
    assert.ok(P.validarLamina(null).length > 0);
  });
  test('sin pdf-lib → ErrorPdf «pintor»; ErrorPdf con código, nombre y mensaje', async () => {
    await assert.rejects(P.pintarLamina(laminaEjemplo(), imagenesEjemplo(), {}), (e) => e.codigo === 'pintor');
    await assert.rejects(P.revisarFuenteConPdfLib(laminaEjemplo(), {}), (e) => e.codigo === 'pintor');
    const e = new P.ErrorPdf('imagenes');
    assert.ok(e instanceof Error);
    assert.equal(e.name, 'ErrorPdf');
    assert.equal(e.codigo, 'imagenes');
    assert.ok(e.message.length > 10);
  });
});

/* ── 7. geometría pura ──────────────────────────────────────────────────── */
describe('7. encajar, difuminado y rectángulos redondeados', () => {
  test('encajar: fill = la caja; contain centrado (manda el ancho o manda el alto)', () => {
    const caja = { x: 10, y: 20, w: 60, h: 22 };
    assert.deepEqual(P.encajar(caja, 300, 100, 'fill'), caja);
    const mandaAncho = P.encajar(caja, 300, 100, 'contain');     // 3:1 en 60×22: con alto 22 mediría 66 > 60 → manda el ancho
    assert.deepEqual(mandaAncho, { x: 10, y: 21, w: 60, h: 20 });
    const mandaAlto = P.encajar(caja, 100, 100, 'contain');      // 1:1 → manda el alto (22), centrado a lo ancho
    assert.deepEqual(mandaAlto, { x: 29, y: 20, w: 22, h: 22 });
    assert.deepEqual(P.encajar(caja, 0, 100, 'contain'), caja, 'sin medidas: la caja');
  });
  test('interpolarDifuminado: las 15 paradas exactas del CSS; 0 fuera de 0..15,8', () => {
    for (const [d, o] of P.DIFUMINADO.paradas) assert.equal(P.interpolarDifuminado(d), o, 'parada ' + d);
    assert.equal(P.interpolarDifuminado(-0.1), 0);
    assert.equal(P.interpolarDifuminado(15.9), 0);
    assert.equal(P.interpolarDifuminado(Number.NaN), 0);
    assert.ok(Math.abs(P.interpolarDifuminado(0.55) - 0.995) < 1e-12);
  });
  test('franjasDifuminado: 4 lados × 32 franjas de 15,8/32 pt que cubren 15,8 pt exactos; ~1 junto al borde, 0 al final', () => {
    const caja = { x: 100, y: 200, w: 215, h: 161 };
    const f = P.franjasDifuminado(caja);
    const s = P.DIFUMINADO.ancho / P.DIFUMINADO.franjas;
    assert.equal(P.DIFUMINADO.franjas, 32);
    assert.ok(Math.abs(32 * s - 15.8) < 1e-12);
    // la franja 32 (centro a 15,55 pt: 0,002) se omite por < 0,005 → 31 por lado
    assert.equal(f.length, 4 * 31);
    const izq = f.slice(0, 31);
    assert.equal(izq[0].x, 100);
    assert.ok(izq[0].opacidad >= 0.995, 'junto al borde ~1: ' + izq[0].opacidad);
    assert.ok(izq[30].opacidad < 0.01 && izq[30].opacidad >= 0.005, 'al final ~0');
    for (let k = 1; k < 31; k++) {
      assert.ok(Math.abs(izq[k].x - (izq[k - 1].x + izq[k - 1].w)) < 1e-9, 'franjas contiguas');
      assert.ok(izq[k].opacidad <= izq[k - 1].opacidad, 'decrecientes');
      assert.ok(Math.abs(izq[k].w - s) <= 0.001);
    }
    assert.ok(Math.abs(izq[30].x + izq[30].w + s - (100 + 15.8)) <= 0.001, 'con la 32 llegan a 15,8 pt');
    const der = f.slice(31, 62);
    assert.ok(Math.abs(der[0].x + der[0].w - (caja.x + caja.w)) <= 0.001, 'la derecha arranca en el borde derecho');
    const arr = f.slice(62, 93);
    assert.equal(arr[0].y, 200);
    assert.ok(arr.every((x) => x.w === 215 && x.x === 100));
    const aba = f.slice(93);
    assert.ok(Math.abs(aba[0].y + aba[0].h - (200 + 161)) <= 0.001);
    assert.equal(new Set(f.map((x) => x.opacidad)).size, 31, 'las 4 capas comparten perfil (31 opacidades)');
  });
  test('rectRedondeado: camino SVG con arcos; radios topados a la mitad', () => {
    assert.equal(P.rectRedondeado(20, 21, 4.5, 4.5), 'M4.5,0 H15.5 A4.5,4.5 0 0 1 20,4.5 V16.5 A4.5,4.5 0 0 1 15.5,21 H4.5 A4.5,4.5 0 0 1 0,16.5 V4.5 A4.5,4.5 0 0 1 4.5,0 Z');
    assert.equal(P.rectRedondeado(10, 4, 0, 0), 'M0,0 H10 V4 H0 Z');
    assert.match(P.rectRedondeado(10, 4, 9, 9), /^M5,0 H5 A5,2 /);
  });
});

/* ── 8–9. óvalos y marca de agua ────────────────────────────────────────── */
describe('8. óvalos recortados a la foto', () => {
  test('por óvalo: q, rectángulo de la foto, W n, la elipse (S) y Q', async () => {
    const lam = laminaEjemplo();
    const { ops } = await operadores((await pintar(lam)).bytes, 0);
    const f = lam.hojas[0].fotos[0];
    const idx = [];
    for (let i = 0; i < ops.length; i++) if (ops[i].op === 'W' && ops[i + 1] && ops[i + 1].op === 'n') idx.push(i);
    assert.equal(idx.length, f.ovalos.length);
    for (const i of idx) {
      const re = ops[i - 1];
      assert.equal(re.op, 're');
      assert.deepEqual(re.args.map(Number), [f.x, 792 - (f.y + f.h), f.w, f.h]);
      assert.equal(ops[i - 2].op, 'q');
      const s = ops.findIndex((o, k) => k > i && o.op === 'S');
      assert.ok(s > i, 'el trazo de la elipse va después del recorte');
      assert.ok(ops.slice(i, s).some((o) => o.op === 'RG' && o.args.map(Number).join(' ') === '0.9333 0 0'), 'color #EE0000');
      assert.ok(ops.slice(i, s).some((o) => o.op === 'w' && Number(o.args[0]) === 1.5), 'grosor 1,5');
      assert.equal(ops[s + 1].op, 'Q', 'Q de la elipse');
      assert.equal(ops[s + 2].op, 'Q', 'Q del recorte');
    }
  });
});

describe('9. marca de agua', () => {
  test('presente: Tm con cos/sin de 52°, en su propio q … Q con su gs, «100 Tz» y «2 Tc»; ausente: ninguna', async () => {
    const lam = laminaEjemplo({ agua: true });
    const { ops, doc } = await operadores((await pintar(lam)).bytes, 0);
    const bloques = bloquesTexto(ops);
    const b = bloques[bloques.length - 1];
    assert.equal(b.tj, AGUA_TEXTO);
    assert.equal(b.tz, 100);
    assert.equal(b.tc, 2);
    assert.equal(b.tf.tam, 54);
    assert.ok(b.envuelto && b.gs, 'en su propio q … Q con estado gráfico');
    const rad = 52 * Math.PI / 180;
    assert.ok(Math.abs(b.tm[0] - Math.cos(rad)) < 1e-9 && Math.abs(b.tm[1] - Math.sin(rad)) < 1e-9);
    assert.ok(Math.abs(b.tm[2] + Math.sin(rad)) < 1e-9 && Math.abs(b.tm[3] - Math.cos(rad)) < 1e-9);
    const H = PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.HelveticaBold);
    const W = P.anchoSinKerning(H, AGUA_TEXTO, 54) + 2 * [...AGUA_TEXTO].length;
    const p = P.posicionAgua(lam.hojas[0].agua, W);
    assert.deepEqual([b.tm[4], b.tm[5]], [p.x, p.y]);
    // el centro de la línea base, 0,3465 × 54 bajo el centro de la hoja
    const u = [Math.cos(rad), Math.sin(rad)]; const v = [-Math.sin(rad), Math.cos(rad)];
    const cx = p.x + (W / 2) * u[0] + 0.3465 * 54 * v[0];
    const cy = p.y + (W / 2) * u[1] + 0.3465 * 54 * v[1];
    assert.ok(Math.abs(cx - 306) < 0.01 && Math.abs(cy - 396) < 0.01);
    const gs = doc.getPage(0).node.Resources().lookup(PDFLib.PDFName.of('ExtGState')).lookup(PDFLib.PDFName.of(b.gs.slice(1)));
    assert.equal(gs.get(PDFLib.PDFName.of('ca')).asNumber(), 0.14);
    // ninguna palabra hereda el Tz/Tc de la marca (todas van antes y en su propio q … Q)
    assert.ok(bloques.slice(0, -1).every((x) => x.envuelto));
    const sin = bloquesTexto((await operadores((await pintar()).bytes, 0)).ops);
    assert.ok(sin.every((x) => x.tm[1] === 0 && x.tm[2] === 0), 'sin marca: ningún texto girado');
  });
  test('posicionAgua: CSS −52° = +52° en PDF', () => {
    const p = P.posicionAgua({ tam: 54, angulo: -52, cx: 306, cy: 396 }, 600);
    assert.equal(p.grados, 52);
    assert.ok(p.x < 306 && p.y < 396, 'arranca abajo a la izquierda del centro');
  });
});

/* ── 10. peso ────────────────────────────────────────────────────────────── */
describe('10. peso del PDF', () => {
  test('12 JPEG de 160 KB → PDF ≤ suma + 150 KB', async () => {
    const refs = Array.from({ length: 12 }, (_, i) => 'ib_foto_' + i);
    const imgs = new Map(refs.map((r, i) => [r, { bytes: jpegRelleno(160 * 1024, i), mime: 'image/jpeg' }]));
    const suma = [...imgs.values()].reduce((s, x) => s + x.bytes.length, 0);
    const { bytes } = await pintar(laminaConFotos(refs), imgs);
    assert.ok(bytes.length <= suma + 150 * 1024, bytes.length + ' > ' + (suma + 150 * 1024));
  });
  test('8 hojas × 600 palabras (normal y negrita) + 2 fotos con difuminado → ≤ suma + 150 KB; ≤ 4 /Font y ≤ 33 /ExtGState por hoja', async () => {
    const imgs = new Map([['ib_f1', { bytes: jpegRelleno(200000, 1) }], ['ib_f2', { bytes: jpegRelleno(200000, 2) }]]);
    const { bytes } = await pintar(laminaPesada({ fotos: ['ib_f1', 'ib_f2'] }), imgs);
    assert.ok(bytes.length <= 400000 + 150 * 1024, String(bytes.length));
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    assert.equal(doc.getPageCount(), 8);
    for (const p of doc.getPages()) {
      const R = p.node.Resources();
      const F = R.lookup(PDFLib.PDFName.of('Font'));
      const G = R.lookup(PDFLib.PDFName.of('ExtGState'));
      assert.ok(F.keys().length <= 4, 'fuentes por hoja: ' + F.keys().length);
      assert.ok(!G || G.keys().length <= 33, 'estados por hoja: ' + (G ? G.keys().length : 0));
    }
  });
  test('solo las fuentes usadas, en orden fijo (sin Helvetica-Oblique en el ejemplo)', async () => {
    const doc = await PDFLib.PDFDocument.load((await pintar()).bytes, { updateMetadata: false });
    const fuentes = [];
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFLib.PDFDict && obj.get(PDFLib.PDFName.of('Type')) === PDFLib.PDFName.of('Font')) fuentes.push([ref.objectNumber, obj.get(PDFLib.PDFName.of('BaseFont')).decodeText()]);
    }
    fuentes.sort((a, b) => a[0] - b[0]);
    assert.deepEqual(fuentes.map((f) => f[1]), ['Helvetica', 'Helvetica-Bold', 'Helvetica-BoldOblique']);
  });
});

describe('10b. NFC', () => {
  test('«e» + U+0301 se dibuja como «é» (sin «?» ni aviso de sustitución)', async () => {
    const t = 'e' + C(0x301) + 'xito';
    const w = palabra('éxito', 85, 300);
    w.t = t;
    const r = await pintar(laminaCon([w, ...veinteAn(RAZON_AN)]), new Map());
    const b = bloquesTexto((await operadores(r.bytes, 0)).ops)[0];
    assert.equal(b.tj, 'éxito');
    assert.ok(!b.tj.includes('?'));
    assert.deepEqual(r.avisos, []);
  });
});

/* ── 11. amarre con el CSS del papel ─────────────────────────────────────── */
describe('11. amarre con informe-brigada-papel.css (si cambia el papel, revisar lamina.js)', () => {
  const css = leer('assets/css/informe-brigada-papel.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const reglas = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), cuerpo: m[2] }));
  const regla = (sel) => reglas.find((r) => r.sel.split(',').map((s) => s.trim()).includes(sel));
  test('difuminado: paradas y 15,8 pt de .ibr-dif-l = DIFUMINADO', () => {
    const r = regla('.ibr-papel .ibr-dif-l');
    const g = reglas.find((x) => x.sel === '.ibr-papel .ibr-dif-l' && /gradient/.test(x.cuerpo));
    const paradas = [...g.cuerpo.matchAll(/rgba\(255,255,255,([\d.]+)\)\s+([\d.]+)pt/g)].map((m) => [Number(m[2]), Number(m[1])]);
    assert.deepEqual(paradas, P.DIFUMINADO.paradas.map((p) => [...p]));
    assert.ok(r);
    const ancho = reglas.find((x) => x.sel.includes('.ibr-papel .ibr-dif-l') && /width:/.test(x.cuerpo));
    assert.match(ancho.cuerpo, new RegExp('width:\\s*' + P.DIFUMINADO.ancho + 'pt'));
    for (const lado of ['r', 't', 'b']) {
      const o = reglas.find((x) => x.sel === '.ibr-papel .ibr-dif-' + lado && /gradient/.test(x.cuerpo));
      assert.equal(o.cuerpo.replace(/to (left|top|bottom)/, 'to right'), g.cuerpo.replace(/to (left|top|bottom)/, 'to right'), 'las 4 capas, el mismo perfil');
    }
  });
  test('óvalo, marca de agua y «pendiente»', () => {
    assert.match(regla('.ibr-papel .ibr-ovalo').cuerpo, new RegExp('border:\\s*' + P.OVALO.grosor + 'pt solid ' + P.OVALO.color));
    const agua = regla('.ibr-papel .ibr-agua span').cuerpo;
    assert.match(agua, new RegExp('rotate\\(' + P.AGUA.angulo + 'deg\\)'));
    assert.match(agua, new RegExp('bold ' + P.AGUA.tam + 'pt/1'));
    assert.match(agua, /color:\s*rgba\(200, 0, 0, \.14\)/);
    assert.equal(P.AGUA.color, '#C80000');
    assert.equal(P.AGUA.opacidad, 0.14);
    assert.match(agua, new RegExp('letter-spacing:\\s*' + P.AGUA.espaciado + 'pt'));
    assert.match(regla('.ibr-papel .ibr-pendiente').cuerpo, new RegExp('border:\\s*' + P.PENDIENTE.borde + 'pt dashed ' + P.PENDIENTE.color));
  });
  test('primeras familias de --ibr-an, --ibr-ar y --ibr-ta = claves de FAMILIAS', () => {
    const papel = regla('.ibr-papel').cuerpo;
    const primeras = ['an', 'ar', 'ta'].map((k) => {
      const m = new RegExp('--ibr-' + k + ':\\s*("([^"]+)"|([^,;]+))').exec(papel);
      return (m[2] || m[3]).trim();
    });
    assert.deepEqual(primeras, Object.keys(P.FAMILIAS));
    assert.deepEqual(primeras.map((f) => P.FAMILIAS[f]), ['an', 'ar', 'ta']);
    // ninguna otra familia de letra en el papel: todo font usa las tres variables
    for (const r of reglas) {
      for (const m of r.cuerpo.matchAll(/font(?:-family)?:\s*([^;]+)/g)) {
        assert.match(m[1], /var\(--ibr-(an|ar|ta)\)/, r.sel + ' usa otra letra');
      }
    }
  });
  test('sin ::before, ::after ni content:', () => {
    assert.ok(!/::?before|::?after|(^|[;{\s])content\s*:/.test(css));
    assert.ok(/justify-content:/.test(css), 'control: la prueba no confunde justify-content con content');
  });
  test('fondos con degradado solo en .ibr-dif-* y .ibr-pendiente; transform solo en .ibr-esc, .ibr-ni y .ibr-agua span', () => {
    for (const r of reglas.filter((x) => /gradient\(/.test(x.cuerpo))) {
      for (const s of r.sel.split(',').map((x) => x.trim())) assert.match(s, /\.ibr-dif-[lrtb]$|\.ibr-pendiente$/, s);
    }
    const conTransform = reglas.filter((x) => /(^|[\s;])transform(-origin)?\s*:/.test(x.cuerpo)).flatMap((x) => x.sel.split(',').map((s) => s.trim()));
    assert.deepEqual([...new Set(conTransform)].sort(), ['.ibr-papel .ibr-agua span', '.ibr-papel .ibr-esc', '.ibr-papel .ibr-por-indice .ibr-ni'].sort());
  });
});

/* ── 12. el dominio es puro ──────────────────────────────────────────────── */
describe('12. dominio puro', () => {
  const fuente = leer('assets/js/domain/informe_brigada_pdf.js');
  test('solo importa ./fichas_adjunto.js; sin DOM ni red; pdf-lib inyectado', () => {
    const imports = [...fuente.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gm)].map((m) => m[1]);
    assert.deepEqual(imports, ['./fichas_adjunto.js']);
    const c = codigo(fuente);
    assert.ok(!/\bdocument\.|\bwindow\.|\bfetch\(|localStorage|XMLHttpRequest|import\(/.test(c));
    assert.ok(!/pdf-lib|vendor\//.test(imports.join(' ')));
    assert.ok(!/Date\.now|new Date|Math\.random/.test(c), 'determinista');
  });
  test('nunca pasa `opacity` a una función de dibujo de pdf-lib (cada llamada crearía un ExtGState)', () => {
    assert.ok(!/\bopacity\s*:/.test(codigo(fuente)));
    assert.match(fuente, /updateMetadata: false/);
  });
  test('repo público: sin apellidos, sin N.º de 8 dígitos y sin correos en los archivos del grupo PDF', () => {
    const sospechoso = /const SOSPECHOSO = \/\(([^)]*)\)\/i;/.exec(leer('scripts/guardia-firmas.mjs'));
    const GENERICAS = new Set(['firma', 'signature', '\\bsign', 'firmas-equipo']);
    const apellidos = sospechoso ? sospechoso[1].split('|').filter((x) => !GENERICAS.has(x)) : [];
    assert.ok(apellidos.length >= 4);
    const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const p of ['assets/js/domain/informe_brigada_pdf.js', 'assets/js/ui/informe-brigada/lamina.js', 'assets/js/ui/informe-brigada/cargador-pdf.js',
      'tests/informe_brigada_lamina_fixture.js', 'tests/informe_brigada_pdf.test.js', 'tests/informe_brigada_lamina_estatico.test.js', 'tests/informe_brigada_cargador_pdf.test.js']) {
      const t = leer(p);
      assert.ok(!apellidos.some((x) => sinTildes(t).includes(x)), p + ': apellido');
      assert.ok(!/\b\d{8,10}\b/.test(t), p + ': número de 8 a 10 dígitos');
      assert.ok(!/[\w.-]+@[\w-]+\.[a-z]{2,}/i.test(t), p + ': correo');
    }
  });
});
