// ¿Se puede CARGAR cada pantalla? Revisa, sin abrir navegador ni red, lo que haría que una página no arranque:
//   1. la sintaxis de cada .js de pantalla y de cada <script> escrito dentro de un .html;
//   2. que cada import apunte a un archivo que existe y a un nombre que ese archivo exporta;
//   3. que cada <script src> y cada ruta fija a un .js (import('…'), tablas de rutas) apunte a un archivo que existe.
// Origen: SGM 99 §281.9 (2026-12-26). Un salto de línea dentro de una cadena dejó la Bitácora sin abrir ~50 min con la CI
// en verde: las pantallas importan Firebase por red y ninguna prueba las carga. NO ejecuta el código: un error que
// aparece solo al correr (una variable sin definir, un dato raro) no lo ve.
// Uso: node --experimental-vm-modules --no-warnings scripts/revisa-pantallas.mjs [carpeta-raíz]
//   con --memoria revisa los archivos que lleguen por la entrada, como JSON { ruta: contenido } (lo usa su prueba).
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const MEMORIA = process.argv[2] === '--memoria' ? JSON.parse(readFileSync(0, 'utf8')) : null;
const RAIZ = resolve(MEMORIA ? '/memoria' : process.argv[2] || '.');
const SALTAR = new Set(['node_modules', '.git', '_dev', 'Debug', 'functions', 'scripts', 'tests', 'tests-rules', 'api']);
const fallos = new Set();
const rel = (p) => relative(RAIZ, p);

const listar = (dir, ext) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return SALTAR.has(e.name) || e.name.startsWith('.') ? [] : listar(join(dir, e.name), ext);
  return e.name.endsWith(ext) ? [join(dir, e.name)] : [];
});
const todos = (ext) => (MEMORIA ? Object.keys(MEMORIA).filter((f) => f.endsWith(ext)).map((f) => join(RAIZ, f)) : listar(RAIZ, ext));
const leer = (f) => (MEMORIA ? MEMORIA[rel(f)] : readFileSync(f, 'utf8'));
const existe = (f) => (MEMORIA ? rel(f) in MEMORIA : existsSync(f));
const esRemoto = (s) => /^(https?:)?\/\//.test(s);
const destino = (spec, desde) => {
  const limpio = spec.split(/[?#]/)[0];
  return limpio.startsWith('/') ? join(RAIZ, limpio) : resolve(dirname(desde), limpio);
};
const lineaDe = (texto, i) => texto.slice(0, i).split('\n').length;
const anotar = (err, donde) => {
  const lugar = String(err.stack || '').split('\n')[0];
  fallos.add(`${lugar.startsWith(donde) ? lugar : donde} · ${err.message}`);
};

// El error de sintaxis de un módulo llega sin número de línea; Node sí lo escribe cuando nadie lo atrapa. Se le pregunta
// a un proceso aparte, que solo analiza el texto (no lo ejecuta), y únicamente cuando ya falló.
const lineaDelError = (u) => {
  const r = spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '--input-type=module', '-e',
    "import vm from 'node:vm'; import fs from 'node:fs'; new vm.SourceTextModule(fs.readFileSync(0, 'utf8'), { identifier: 'UNIDAD' });"],
  { input: u.codigo, encoding: 'utf8' });
  const n = /^UNIDAD:(\d+)/m.exec(r.stderr);
  return n ? `:${Number(n[1]) + u.linea - 1}` : '';
};

// ── Qué se carga: módulos, scripts clásicos y scripts dentro de las páginas ─────────────────────────────────────────
const paginas = todos('.html');
const clasicos = new Set();
const unidades = [];       // { id, archivo, codigo, linea }  módulos (archivo entero o <script type="module">)
const sueltos = [];        // igual, scripts clásicos dentro de una página
for (const pagina of paginas) {
  const html = leer(pagina).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1];
    const tipo = /\btype\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1] || '';
    const linea = lineaDe(html, m.index + m[0].indexOf('>') + 1);
    if (src) {
      if (esRemoto(src)) continue;
      const f = destino(src, pagina);
      if (!existe(f)) fallos.add(`${rel(pagina)}:${linea} · el <script src> no existe: ${src}`);
      else if (tipo !== 'module') clasicos.add(f);
    } else if (tipo === 'module') unidades.push({ id: rel(pagina), archivo: pagina, codigo: m[2], linea });
    else if (!tipo || /javascript/i.test(tipo)) sueltos.push({ id: rel(pagina), archivo: pagina, codigo: m[2], linea });
  }
}
const archivos = todos('.js').filter((f) => rel(f) !== 'eslint.config.js');
for (const f of archivos) {
  const codigo = leer(f);
  const u = { id: rel(f), archivo: f, codigo, linea: 1 };
  // Los que cargan otros con importScripts (service worker y workers) son clásicos aunque ninguna página los nombre.
  if (clasicos.has(f) || /\bimportScripts\s*\(/.test(codigo) || rel(f) === 'sw.js') sueltos.push(u); else unidades.push(u);
}

// ── Sintaxis ────────────────────────────────────────────────────────────────────────────────────────────────────────
const opciones = (u) => ({ identifier: u.id, lineOffset: u.linea - 1 });
for (const u of sueltos) {
  try { new vm.Script(u.codigo, { filename: u.id, lineOffset: u.linea - 1 }); } catch (e) { anotar(e, u.id); }
}
const porArchivo = new Map();
const modulos = [];
for (const u of unidades) {
  try {
    u.modulo = new vm.SourceTextModule(u.codigo, opciones(u));
    modulos.push(u);
    if (u.archivo.endsWith('.js')) porArchivo.set(u.archivo, u);
  } catch (e) {
    fallos.add(`${u.id}${lineaDelError(u)} · ${e.message}`);
    if (u.archivo.endsWith('.js')) porArchivo.set(u.archivo, null);
  }
}

// ── Enlaces ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Lo que viene de la red (Firebase, ExcelJS…) no se descarga: se da por bueno con los nombres que el código le pide.
const remotos = new Map();
for (const u of modulos) {
  for (const m of u.codigo.matchAll(/\b(?:import|export)\s+([^'";]*?)\s*from\s*["']((?:https?:)?\/\/[^"']+)["']/g)) {
    const nombres = remotos.get(m[2]) || remotos.set(m[2], new Set(['default'])).get(m[2]);
    for (const n of (/\{([\s\S]*)\}/.exec(m[1])?.[1] || '').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').split(',')) {
      const nombre = n.trim().split(/\s+as\s+/)[0]; if (nombre) nombres.add(nombre);
    }
  }
  // import('./x.js'), import(uAbs('assets/…')) y las tablas de rutas ('./x.js' guardado en una variable).
  for (const m of u.codigo.matchAll(/(\bimport\(\s*|\buAbs\(\s*|)(["'])([^"'\n]+\.m?js(?:\?[^"'\n]*)?)\2/g)) {
    const inicio = u.codigo.lastIndexOf('\n', m.index) + 1;
    if (/^\s*(\/\/|\*|\/\*)/.test(u.codigo.slice(inicio, m.index))) continue;   // ejemplo dentro de un comentario
    const desdeRaiz = m[1].startsWith('uAbs');
    if (esRemoto(m[3]) || !(desdeRaiz || /^\.{0,2}\//.test(m[3]))) continue;
    if (!existe(destino(desdeRaiz ? `/${m[3]}` : m[3], u.archivo))) {
      fallos.add(`${u.id}:${lineaDe(u.codigo, m.index) + u.linea - 1} · la ruta no existe: ${m[3]}`);
    }
  }
}
const falsos = new Map();
const falso = (spec) => falsos.get(spec) || falsos.set(spec,
  new vm.SyntheticModule([...(remotos.get(spec) || ['default'])], () => {}, { identifier: spec })).get(spec);
const rotos = new Set([...porArchivo].filter(([, v]) => !v).map(([k]) => k));
const enlazar = (spec, desde) => {
  if (esRemoto(spec)) return falso(spec);
  const f = destino(spec, desde.archivoReal);
  if (rotos.has(f)) throw Object.assign(new Error('depende de un archivo con error'), { heredado: true });
  const u = porArchivo.get(f);
  if (!u) throw new Error(`el import no existe: ${spec}`);
  return u.modulo;
};
for (const u of modulos) u.modulo.archivoReal = u.archivo;
for (const u of modulos) {
  if (u.modulo.status !== 'unlinked') continue;
  try { await u.modulo.link(enlazar); } catch (e) { if (!e.heredado) anotar(e, u.id); }
}

for (const f of fallos) console.log(`✖ ${f}`);
console.log(`${paginas.length} páginas · ${archivos.length} archivos · ${modulos.length} módulos enlazados · ${sueltos.length} clásicos · ${fallos.size} fallos`);
process.exit(fallos.size ? 1 : 0);
