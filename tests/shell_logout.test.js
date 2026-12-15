// «Cerrar sesión» (99 §269): aqua-shell.js es un script CLÁSICO y, dentro de él, import('x') se resuelve contra la
// dirección del propio script (/assets/js/aqua-shell.js), no la de la página. Con import(u(...)) pedía
// /assets/assets/js/admin/admin-auth.js (y, desde /home.html, /assets/js/assets/js/…): 404 en producción, la sesión
// seguía abierta y el inicio devolvía a la persona adentro. Esta prueba evalúa las líneas REALES de aqua-shell.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHELL = readFileSync(resolve(raiz, 'assets/js/aqua-shell.js'), 'utf8');
const SITIO = 'https://powertransformersmj.github.io';
const SCRIPT = SITIO + '/assets/js/aqua-shell.js';

/** Extrae del texto real las líneas que calculan base, u y uAbs, y las evalúa con una `location` y un data-aqua-base falsos. */
function armar(pathname, explicit = null) {
  const desde = SHELL.indexOf("  let base = '';");
  const hasta = SHELL.indexOf('\n', SHELL.indexOf('const explicit = document.documentElement'));
  assert.ok(desde > 0 && hasta > desde, 'cálculo de base');
  const lineaU = /^ {2}const u = \(p\) => .*$/m.exec(SHELL);
  const lineaAbs = /^ {2}const uAbs = \(p\) => .*$/m.exec(SHELL);
  assert.ok(lineaU && lineaAbs, 'u y uAbs');
  const cuerpo = SHELL.slice(desde, hasta) + '\n  if (explicit !== null) base = explicit;\n' + lineaU[0] + '\n' + lineaAbs[0] + '\n  return { u, uAbs };';
  const location = { pathname, href: SITIO + pathname };
  const document = { documentElement: { getAttribute: () => explicit } };
  // eslint-disable-next-line no-new-func
  return new Function('path', 'location', 'document', cuerpo)(pathname, location, document);
}

describe('«Cerrar sesión»: los import() dinámicos de aqua-shell.js piden la dirección correcta', () => {
  for (const pagina of ['/home.html', '/pages/inventario.html', '/admin/usuarios.html']) {
    test('desde ' + pagina + ': admin-auth.js y firebase-init.js en /assets/js/ (no /assets/assets/js/)', () => {
      const { u, uAbs } = armar(pagina);
      assert.equal(uAbs('assets/js/admin/admin-auth.js'), SITIO + '/assets/js/admin/admin-auth.js');
      assert.equal(uAbs('assets/js/firebase-init.js'), SITIO + '/assets/js/firebase-init.js');
      // Control: así resolvía antes import(u(...)) dentro del script clásico (el error de producción).
      assert.notEqual(new URL(u('assets/js/admin/admin-auth.js'), SCRIPT).href, SITIO + '/assets/js/admin/admin-auth.js');
    });
  }
  test('con data-aqua-base (vistas previas en _dev/) también resuelve contra la página', () => {
    const { uAbs } = armar('/_dev/zz-preview.html', '../');
    assert.equal(uAbs('assets/js/firebase-init.js'), SITIO + '/assets/js/firebase-init.js');
  });
  test('ningún import() dinámico de aqua-shell.js usa u(...) a secas', () => {
    assert.deepEqual([...SHELL.matchAll(/import\(\s*u\(/g)].length, 0);
    assert.match(SHELL, /await import\(uAbs\('assets\/js\/admin\/admin-auth\.js'\)\)/);
    assert.match(SHELL, /await import\(uAbs\('assets\/js\/firebase-init\.js'\)\)/);
  });
});
