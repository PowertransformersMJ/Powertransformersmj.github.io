// Toda pantalla publicada se puede CARGAR: sintaxis, imports y rutas (scripts/revisa-pantallas.mjs).
// El 2026-12-26 la Bitácora estuvo ~50 min sin abrir con la CI en verde (SGM 99 §281.9): ninguna prueba cargaba su app.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const revisar = (que, input) => spawnSync(process.execPath,
  ['--experimental-vm-modules', '--no-warnings', join(REPO, 'scripts/revisa-pantallas.mjs'), que], { encoding: 'utf8', input });

test('todas las pantallas publicadas se pueden cargar', () => {
  const r = revisar(REPO);
  assert.equal(r.status, 0, `\n${r.stdout}${r.stderr}`);
  // Si la revisión dejara de encontrar los archivos, también daría verde: se exige que haya mirado la plataforma entera.
  const [, paginas, archivos] = /(\d+) páginas · (\d+) archivos/.exec(r.stdout);
  assert.ok(Number(paginas) >= 70 && Number(archivos) >= 450, r.stdout);
});

describe('la revisión detecta lo que tumba una página', () => {
  const BIEN = {
    'pages/p.html': '<script src="../js/clasico.js"></script>\n<script type="module">\n  const { a } = await import(\'../js/app.js\'); a();\n</script>',
    'js/clasico.js': 'var x = 1;',
    'js/app.js': "import { b } from './dom.js';\nimport { getDoc } from 'https://ejemplo.test/sdk.js';\nexport const a = () => b(getDoc);\n",
    'js/dom.js': "import { a } from './app.js';\nexport const b = (f) => [f, a];\n",
  };
  const con = (cambios) => revisar('--memoria', JSON.stringify({ ...BIEN, ...cambios }));
  test('una página sana pasa (con imports en círculo y uno de la red)', () => { const r = con({}); assert.equal(r.status, 0, r.stdout + r.stderr); });
  for (const [nombre, cambios, espera] of [
    ['cadena partida en un archivo', { 'js/app.js': "export const a = 1;\nconst t = 'x\ny';\n" }, /js\/app\.js:2 · Invalid/],
    ['error en el script de la página', { 'pages/p.html': '<p></p>\n<script type="module">\n  const = 1;\n</script>' }, /pages\/p\.html:3 · Unexpected/],
    ['error en un script clásico', { 'js/clasico.js': 'var = 1;' }, /js\/clasico\.js:1 · Unexpected/],
    ['nombre que el otro archivo no exporta', { 'js/dom.js': 'export const c = 1;' }, /js\/app\.js · .*export named 'b'/],
    ['import a un archivo que no existe', { 'js/dom.js': "import './nada.js';\nexport const b = 1;" }, /el import no existe: \.\/nada\.js/],
    ['import() a un archivo que no existe', { 'pages/p.html': "<script type=\"module\">await import('../js/nada.js');</script>" }, /p\.html:1 · la ruta no existe/],
    ['<script src> que no existe', { 'pages/p.html': '<script src="../js/nada.js"></script>' }, /p\.html:1 · el <script src> no existe/],
  ]) test(nombre, () => { const r = con(cambios); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, espera); });
});
