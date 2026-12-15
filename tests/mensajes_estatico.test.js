// Mensajes (chat directo de SGM, `99 §266`) · revisión ESTÁTICA de la página, la pantalla y su CSS:
//   · L-102: cada archivo es NUEVO (lo dice su cabecera) y a los módulos ya publicados solo se les piden por nombre
//     exportaciones que YA existían (y que existían en el commit de partida b6475a4);
//   · sin innerHTML ni sus parientes, sin getDownloadURL (L-76), sin window.open, sin confirm()/alert() nativos (L-152),
//     sin print; createObjectURL en UNA sola función que exige el tipo validado por bytes (comité §266);
//   · el SDK es el MISMO CDN que firebase-init.js; ninguna escucha sin limit; pagehide/pageshow;
//   · la página copia la estructura de firma-odt-afinia.html (page-guard, AQUA + mensajes.css?v=269, import() con
//     try/catch y «Cmd + Shift + R», lucide/aqua/aqua-shell con defer), pasa html-validate y, publicada (99 §269), se
//     entra por el botón de abajo a la derecha (aqua-shell.js carga SOLO ui/mensajes/burbuja.js); dentro de esa
//     ventana (?embebido=1 en un iframe) va sin cabecera ni franja;
//   · CSS solo con el prefijo .msj-, la vista del celular cambia con una clase del contenedor (nunca <body>);
//   · repo público: sin apellidos del equipo, sin correos reales, sin números de 8 a 10 cifras; texto en NFC.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative, posix } from 'node:path';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
/**
 * El código sin comentarios (no confundir lo que se explica con lo que se ejecuta). Recorre el texto
 * respetando las cadenas ('…', "…", `…`) y las expresiones regulares (/…/), para que un 'image/*' o un
 * 'https://' dentro de una cadena no se tomen por el comienzo de un comentario.
 */
function codigo(t) {
  let out = '';
  let i = 0;
  let previo = '';   // el último carácter significativo (decide si «/» abre una expresión regular)
  const n = t.length;
  while (i < n) {
    const c = t[i]; const d = t[i + 1];
    if (c === '/' && d === '/') { while (i < n && t[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const f = t.indexOf('*/', i + 2); i = f < 0 ? n : f + 2; out += ' '; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && t[j] !== c) { if (t[j] === '\\') j++; j++; }
      out += t.slice(i, j + 1); i = j + 1; previo = c; continue;
    }
    if (c === '/' && (previo === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(previo))) {
      let j = i + 1; let clase = false;
      while (j < n && (clase || t[j] !== '/') && t[j] !== '\n') { if (t[j] === '\\') j++; else if (t[j] === '[') clase = true; else if (t[j] === ']') clase = false; j++; }
      out += t.slice(i, j + 1); i = j + 1; previo = '/'; continue;
    }
    out += c;
    if (!/\s/.test(c)) previo = c;
    i++;
  }
  return out;
}

const UI_DIR = 'assets/js/ui/mensajes';
const UI = Object.fromEntries(readdirSync(join(RAIZ, UI_DIR)).filter((n) => n.endsWith('.js')).sort()
  .map((n) => [UI_DIR + '/' + n, leer(UI_DIR + '/' + n)]));
const DATOS = {
  'assets/js/data/mensajes.js': leer('assets/js/data/mensajes.js'),
  'assets/js/domain/mensajes.js': leer('assets/js/domain/mensajes.js'),
  'assets/js/domain/mensajes_textos.js': leer('assets/js/domain/mensajes_textos.js')
};
const JS = { ...UI, ...DATOS };
const PAGINA = leer('pages/mensajes.html');
const CSS = leer('assets/css/mensajes.css');
const CSS_SIN = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
// La hoja del botón de abajo a la derecha (99 §269): también entra en las revisiones de L-102 y de repo público.
const CSS_BURBUJA = leer('assets/css/mensajes-burbuja.css');
const MIS_PRUEBAS = ['tests/mensajes_ui.test.js', 'tests/mensajes_estatico.test.js', 'tests/mensajes_burbuja.test.js'];

/** Imports estáticos de un texto: [{nombres:[...], desde, todo:boolean}] (también `export … from`). */
function importsDe(texto) {
  const c = codigo(texto);
  const out = [];
  for (const m of c.matchAll(/(?:^|\n)\s*import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    out.push({ nombres: m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean), desde: m[2], todo: false });
  }
  for (const m of c.matchAll(/(?:^|\n)\s*import\s*\*\s*as\s+\w+\s+from\s*['"]([^'"]+)['"]/g)) out.push({ nombres: [], desde: m[1], todo: true });
  for (const m of c.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) out.push({ nombres: [], desde: m[1], todo: false });
  return out;
}
/** Nombres que exporta un módulo (por texto). */
function exportsDe(texto) {
  const out = new Set([...texto.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
  for (const m of texto.matchAll(/^export\s*\{([^}]*)\}/gm)) m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean).forEach((n) => out.add(n));
  return out;
}
const resolverDesde = (archivo, desde) => posix.normalize(posix.join(posix.dirname(archivo), desde));
const esNuevo = (ruta) => ruta.startsWith(UI_DIR + '/') || Object.prototype.hasOwnProperty.call(DATOS, ruta);

/** El texto de un archivo en el commit de partida (b6475a4), o null si git no está o no lo tiene. */
function enPartida(ruta) {
  try { return execFileSync('git', ['show', 'b6475a4:' + ruta], { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; }
}

describe('el lector de código (control)', () => {
  test('quita comentarios y respeta cadenas y expresiones regulares', () => {
    const t = "const a = 'image/*,video/*'; // fuera\nconst u = 'https://x.test/a'; /* bloque\n */ const r = /a\\/b/g; const k = x / 2 / y; // innerHTML";
    const c = codigo(t);
    assert.ok(c.includes("'image/*,video/*'") && c.includes("'https://x.test/a'") && c.includes('/a\\/b/g') && c.includes('x / 2 / y'));
    assert.ok(!/fuera|bloque|innerHTML/.test(c));
  });
});

describe('L-102: archivos NUEVOS y lo que se pide a los publicados', () => {
  test('están las piezas de la pantalla (app, lista, conversación, adjuntos, nueva, aviso de la campana, botón de abajo a la derecha)', () => {
    for (const n of ['app.js', 'lista.js', 'conversacion.js', 'adjuntos.js', 'nueva.js', 'aviso-campana.js', 'envios.js', 'burbuja.js']) {
      assert.ok(UI[UI_DIR + '/' + n], n);
    }
  });
  test('cada archivo del módulo lo dice en su cabecera: «Archivo NUEVO a propósito (L-102)»', () => {
    const todos = { ...JS, 'pages/mensajes.html': PAGINA, 'assets/css/mensajes.css': CSS, 'assets/css/mensajes-burbuja.css': CSS_BURBUJA };
    for (const [n, t] of Object.entries(todos)) {
      assert.ok(t.slice(0, 2500).includes('Archivo NUEVO a propósito (L-102)'), n);
    }
  });
  test('ninguno de esos archivos estaba en el commit de partida (son nuevos de verdad)', (t) => {
    if (enPartida('assets/js/firebase-init.js') === null) { t.skip('sin git o sin el commit de partida'); return; }
    for (const n of [...Object.keys(JS), 'pages/mensajes.html', 'assets/css/mensajes.css', 'assets/css/mensajes-burbuja.css']) assert.equal(enPartida(n), null, n);
  });
  test('la pantalla solo importa (estático) archivos del propio módulo, y los nombres existen', () => {
    for (const [n, t] of Object.entries(UI)) {
      for (const imp of importsDe(t)) {
        assert.ok(imp.desde.startsWith('.'), n + ': import fuera del sitio: ' + imp.desde);
        const ruta = resolverDesde(n, imp.desde);
        assert.ok(esNuevo(ruta), n + ' importa un módulo publicado de forma estática: ' + ruta);
        assert.ok(existsSync(join(RAIZ, ruta)), n + ': no existe ' + ruta);
        const exp = exportsDe(leer(ruta));
        for (const nombre of imp.nombres) assert.ok(exp.has(nombre), n + ' pide «' + nombre + '» a ' + ruta + ', que no lo exporta');
      }
    }
  });
  test('los import() dinámicos de la pantalla: solo el CDN fijado y firebase-init.js (getDbSafe, que ya existía)', () => {
    for (const [n, t] of Object.entries(UI)) {
      for (const m of codigo(t).matchAll(/import\(\s*([^)]+?)\s*\)/g)) {
        assert.ok(['CDN_FIRESTORE', "'../../firebase-init.js'"].includes(m[1]), n + ': import() inesperado ' + m[1]);
      }
    }
    assert.ok(exportsDe(leer('assets/js/firebase-init.js')).has('getDbSafe'));
    assert.match(codigo(UI[UI_DIR + '/aviso-campana.js']), /fb\.getDbSafe\(\)/);
    assert.match(codigo(UI[UI_DIR + '/burbuja.js']), /fb\.getDbSafe\(\)/);
  });
  test('la capa de datos y el dominio piden a los publicados SOLO nombres que ya existían (en b6475a4)', (t) => {
    const esperado = {
      'assets/js/data/mensajes.js': {
        'assets/js/data/odt_afinia_lotes.js': ['sesionGlobal'],
        'assets/js/domain/informe_brigada_fotos.js': ['metadatosEn'],
        'assets/js/domain/acceso_por_rol.js': ['esRolVisitante']
      },
      'assets/js/domain/mensajes.js': { 'assets/js/domain/ordenes_items.js': ['pareceDocumento'] },
      'assets/js/domain/mensajes_textos.js': {}
    };
    const conGit = enPartida('assets/js/firebase-init.js') !== null;
    for (const [n, txt] of Object.entries(DATOS)) {
      const externos = {};
      for (const imp of importsDe(txt)) {
        const ruta = resolverDesde(n, imp.desde);
        if (esNuevo(ruta)) continue;
        assert.ok(!imp.todo, n + ': import * de un publicado');
        externos[ruta] = [...(externos[ruta] || []), ...imp.nombres].sort();
      }
      assert.deepEqual(externos, esperado[n], n + ': imports de módulos publicados');
      for (const [ruta, nombres] of Object.entries(externos)) {
        const hoy = exportsDe(leer(ruta));
        const antes = conGit ? exportsDe(enPartida(ruta) || '') : hoy;
        for (const nombre of nombres) {
          assert.ok(hoy.has(nombre), ruta + ' ya no exporta ' + nombre);
          assert.ok(antes.has(nombre), ruta + ' no exportaba ' + nombre + ' en el commit de partida');
        }
      }
    }
    if (!conGit) t.diagnostic('sin git: solo se comprobó lo que exportan hoy');
  });
});

describe('sin HTML con datos, sin URL públicas ni ventanas nativas', () => {
  test('ningún archivo del módulo usa innerHTML, insertAdjacentHTML, outerHTML, getDownloadURL, window.open, confirm(), alert() ni print()', () => {
    for (const [n, t] of Object.entries(JS)) {
      const c = codigo(t);
      assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(c), n + ': HTML');
      assert.ok(!/getDownloadURL/.test(c), n + ': getDownloadURL');
      assert.ok(!/window\.open\s*\(/.test(c), n + ': window.open');
      assert.ok(!/\bconfirm\s*\(/.test(c), n + ': confirm()');
      assert.ok(!/\balert\s*\(/.test(c), n + ': alert()');
      assert.ok(!/\bprint\s*\(/.test(c), n + ': print()');
    }
    const script = /<script type="module">([\s\S]*?)<\/script>/.exec(PAGINA)[1];
    assert.ok(!/innerHTML|window\.open|getDownloadURL/.test(codigo(script)));
    // Control (L-144): el lector sí ve un innerHTML escrito en el código.
    assert.ok(/innerHTML/.test(codigo('el.innerHTML = x; // nada')));
  });
  test('createObjectURL en UNA sola función (urlValidada de adjuntos.js) que exige el tipo validado ANTES de llamarlo', () => {
    const usos = Object.entries(JS).filter(([, t]) => /createObjectURL/.test(codigo(t))).map(([n]) => n);
    assert.deepEqual(usos, [UI_DIR + '/adjuntos.js']);
    const c = codigo(UI[UI_DIR + '/adjuntos.js']);
    assert.equal((c.match(/createObjectURL\s*\(/g) || []).length, 1, 'una sola llamada');
    const m = /export function urlValidada\(blob, tipoValidado\) \{([\s\S]*?)\n\}/.exec(c);
    assert.ok(m, 'la función urlValidada');
    const cuerpo = m[1];
    const i = cuerpo.indexOf('URL.createObjectURL(blob)');
    assert.ok(i > 0, 'la llamada está DENTRO de urlValidada');
    const antes = cuerpo.slice(0, i);
    assert.match(antes, /tipoValidado === TIPO_DESCARGA \|\| TIPOS_EN_LINEA\.includes\(tipoValidado\)/, 'tipo permitido');
    assert.match(antes, /blob\.type !== tipoValidado/, 'el Blob trae EXACTAMENTE el tipo validado');
    assert.match(antes, /throw new Error/, 'si no, no hay URL');
    assert.match(c, /export const TIPOS_EN_LINEA = Object\.freeze\(\['image\/jpeg', 'image\/png', 'image\/gif', 'image\/webp', 'video\/mp4', 'video\/quicktime', 'video\/webm'\]\)/);
    assert.ok(!/svg|text\/html/.test(/TIPOS_EN_LINEA = [^\n]*/.exec(c)[0]), 'ni SVG ni HTML en línea');
    // Las descargas: Blob application/octet-stream + a.download, sin abrir pestañas.
    assert.match(c, /new Blob\(\[blob\], \{ type: TIPO_DESCARGA \}\)/);
    assert.match(c, /a\.download = /);
    assert.ok(!/target\s*=|_blank/.test(c), 'sin otra pestaña');
  });
  test('la miniatura y la imagen completa se muestran solo con lo que dijeron los BYTES (bajarArchivo)', () => {
    const c = codigo(UI[UI_DIR + '/adjuntos.js']);
    assert.match(c, /r\.clase !== 'imagen' \|\| r\.mime !== 'image\/jpeg'/, 'miniatura: solo JPEG por bytes');
    assert.match(c, /if \(r\.clase === 'video'\) mostrarVideo\(r\)/);
    assert.match(c, /if \(r\.clase === 'imagen'\) abrirVisor\(r, adj\)/);
    assert.match(c, /addEventListener\('error', \(\) => soloDescargar\(TEXTOS_CHAT\.videoNoSeVe\)\)/, 'si el video falla, Descargar');
  });
});

describe('SDK, escuchas y ciclo de vida', () => {
  test('el CDN de Firestore y Storage es el MISMO que el de firebase-init.js', () => {
    const init = leer('assets/js/firebase-init.js');
    const fs = /'(https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/firebase-firestore\.js)'/.exec(init)[1];
    const st = /'(https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/firebase-storage\.js)'/.exec(init)[1];
    for (const [n, t] of Object.entries(JS)) {
      for (const m of t.matchAll(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/firebase-[a-z]+\.js/g)) {
        assert.ok([fs, st].includes(m[0]), n + ': ' + m[0]);
      }
    }
    assert.ok(codigo(DATOS['assets/js/data/mensajes.js']).includes("'" + fs + "'"));
    assert.ok(codigo(DATOS['assets/js/data/mensajes.js']).includes("'" + st + "'"));
    assert.ok(codigo(UI[UI_DIR + '/aviso-campana.js']).includes("'" + fs + "'"));
    assert.ok(codigo(UI[UI_DIR + '/burbuja.js']).includes("'" + fs + "'"));
  });
  test('ninguna escucha ni conteo sin limit; la pantalla no escucha por su cuenta (todo pasa por el repositorio)', () => {
    /** Cada onSnapshot/getCountFromServer: su consulta (el F.query más cercano antes) lleva F.limit(. */
    const sinLimite = (t) => {
      const c = codigo(t);
      const malos = [];
      for (const m of c.matchAll(/\b(onSnapshot|getCountFromServer)\s*\(/g)) {
        const antes = c.slice(0, m.index);
        const q = antes.lastIndexOf('F.query(');
        if (q < 0 || !/F\.limit\(/.test(c.slice(q, m.index))) malos.push(m[1] + ' en ' + m.index);
      }
      return malos;
    };
    for (const [n, t] of Object.entries(JS)) assert.deepEqual(sinLimite(t), [], n);
    const datos = codigo(DATOS['assets/js/data/mensajes.js']);
    assert.equal((datos.match(/F\.onSnapshot\(/g) || []).length, 2, 'dos escuchas: la lista y los mensajes');
    assert.match(codigo(UI[UI_DIR + '/aviso-campana.js']), /F\.getCountFromServer\(q\)/);
    // «¿Tiene alguna conversación?» (burbuja.js, 99 §269): conteo con limit 1.
    assert.match(codigo(UI[UI_DIR + '/burbuja.js']), /F\.where\('miembros', 'array-contains', s\.uid\), F\.limit\(1\)\);[\s\S]*?F\.getCountFromServer\(q\)/);
    for (const [n, t] of Object.entries(UI)) assert.ok(!/onSnapshot/.test(codigo(t)), n + ': escucha directa');
    // Mutación (L-144): una escucha sin limit se ve.
    assert.deepEqual(sinLimite("const q = F.query(F.collection(d, 'x'), F.where('a', '==', 1));\nF.onSnapshot(q, () => {});").length, 1);
  });
  test('pagehide desuscribe y pageshow con persisted vuelve a suscribir; la vista no toca <body>', () => {
    const app = codigo(UI[UI_DIR + '/app.js']);
    assert.match(app, /addEventListener\('pagehide', \(\) => \{ dejarLista\(\); if \(vista\) vista\.pausar\(\); \}\)/);
    // 99 §269: con la ventana de abajo a la derecha CERRADA, volver de la caché no vuelve a escuchar (ventanaVisible()
    // es siempre true fuera de la ventana).
    assert.match(app, /addEventListener\('pageshow', \(e\) => \{ if \(e && e\.persisted && ventanaVisible\(\)\) \{ escucharLista\(\); if \(vista\) vista\.reanudar\(\); \} \}\)/);
    assert.match(app, /const ventanaVisible = \(\) => \{\s*if \(!embebida\) return true;/);
    assert.match(app, /ponerClase\(app, 'msj-app--lista', cual === 'lista'\)/);
    assert.match(app, /ponerClase\(app, 'msj-app--conv', cual === 'conv'\)/);
    for (const [n, t] of Object.entries(UI)) assert.ok(!/document\.body\.(classList|className)|body\.classList/.test(codigo(t)), n + ': clase en <body>');
  });
  test('no se expone nada en window (ni repositorio ni cuenta)', () => {
    const script = codigo(/<script type="module">([\s\S]*?)<\/script>/.exec(PAGINA)[1]);
    assert.ok(!/window\.\w+\s*=|globalThis\.\w+\s*=/.test(script));
    for (const [n, t] of Object.entries(UI)) assert.ok(!/(window|globalThis)\.__\w+\s*=/.test(codigo(t)), n);
  });
  test('99 §269: aqua-shell.js carga SOLO ui/mensajes/burbuja.js (dirección absoluta con uAbs, ?v=269, import() con catch); home.html no nombra nada de Mensajes', () => {
    const shell = codigo(leer('assets/js/aqua-shell.js'));
    assert.deepEqual([...new Set([...shell.matchAll(/ui\/mensajes\/[\w.-]+/g)].map((m) => m[0]))], ['ui/mensajes/burbuja.js']);
    assert.match(shell, /const uAbs = \(p\) => new URL\(u\(p\), location\.href\)\.href;/);
    assert.match(shell, /import\(uAbs\('assets\/js\/ui\/mensajes\/burbuja\.js\?v=269'\)\)\.then\(\(m\) => m\.montarBurbuja\(sess\)\)\.catch\(\(e\) => console\.warn\('\[SGM\] mensajes', e\)\);/);
    assert.ok(!/aviso-campana|ui\/mensajes\/app\.js|pages\/mensajes\.html/.test(shell), 'ni la campana ni la pantalla ni la página');
    assert.ok(!/aviso-campana|pages\/mensajes\.html|ui\/mensajes\//.test(leer('home.html')), 'home.html');
    // Control (L-144): el import() con u() (relativo: se resuelve contra aqua-shell.js) no pasaría.
    assert.ok(!/import\(uAbs\('assets\/js\/ui\/mensajes\/burbuja\.js\?v=269'\)\)/.test("import(u('assets/js/ui/mensajes/burbuja.js?v=269'))"));
  });
});

describe('página (molde firma-odt-afinia.html)', () => {
  test('guard, estilos AQUA y del módulo (con ?v=269), noindex', () => {
    assert.match(PAGINA, /<script type="module" src="\.\.\/assets\/js\/auth\/page-guard\.js"><\/script>/);
    for (const css of ['aqua-tokens.css', 'aqua-components.css']) assert.ok(PAGINA.includes('../assets/css/' + css), css);
    assert.ok(PAGINA.includes('<link rel="stylesheet" href="../assets/css/mensajes.css?v=269"/>'));
    assert.match(PAGINA, /<meta name="robots" content="noindex, nofollow"\/>/);
  });
  test('el módulo entra por import() dentro de try/catch y, si falla, pide recargar con Cmd + Shift + R', () => {
    const m = /<script type="module">([\s\S]*?)<\/script>/.exec(PAGINA);
    assert.ok(m);
    assert.match(m[1], /try\s*\{[\s\S]*await import\('\.\.\/assets\/js\/ui\/mensajes\/app\.js\?v=\d+'\)[\s\S]*montarMensajes\(raiz, embebida \? \{ embebida \} : \{ franja: document\.getElementById\('msjFranja'\) \}\)[\s\S]*\}\s*catch\s*\(err\)\s*\{[\s\S]*Cmd \+ Shift \+ R/);
    // 99 §269: en la ventana de abajo a la derecha (?embebido=1 y SOLO dentro de un iframe) se QUITAN la cabecera y la
    // franja (`hidden` no basta: su clase fija display) y la raíz lleva msj-raiz--embebida.
    assert.match(m[1], /const embebida = new URLSearchParams\(location\.search\)\.get\('embebido'\) === '1' && window\.self !== window\.top;/);
    assert.match(m[1], /if \(embebida\) \{\s*document\.querySelector\('\.page-header'\)\?\.remove\(\);\s*document\.getElementById\('msjFranja'\)\?\.remove\(\);\s*raiz\.classList\.add\('msj-raiz--embebida'\);\s*\}/);
    assert.ok(m[1].indexOf('if (embebida)') < m[1].indexOf('await import('), 'se quitan ANTES de montar');
    assert.match(m[1], /raiz\.textContent = /, 'el aviso de recarga va con textContent');
  });
  test('franja de estado y raíz .msj-raiz; lucide, aqua y aqua-shell con defer al final', () => {
    assert.match(PAGINA, /<div id="msjFranja" class="msj-franja" role="status" aria-live="polite"><\/div>/);
    assert.match(PAGINA, /<div id="msjApp" class="msj-raiz">/);
    const finModulo = PAGINA.lastIndexOf('</script>', PAGINA.indexOf('lucide.min.js'));
    for (const s of ['../assets/vendor/lucide/lucide.min.js', '../assets/js/aqua.js', '../assets/js/aqua-shell.js']) {
      const i = PAGINA.indexOf('<script src="' + s + '" defer></script>');
      assert.ok(i > 0 && i > PAGINA.indexOf('<script type="module">\n'), s);
    }
    assert.ok(finModulo > 0);
  });
  test('ESTADO_PAGINA: publicado (99 §269: se entra por el botón de abajo a la derecha, sin franja); exige los textos aprobados', async () => {
    const t = await import('../assets/js/domain/mensajes_textos.js');
    assert.ok(['vista_previa', 'publicado'].includes(t.ESTADO_PAGINA));
    if (t.ESTADO_PAGINA === 'publicado') assert.equal(t.TEXTOS_CHAT_APROBADOS, true, 'publicado exige TEXTOS_CHAT_APROBADOS = true');
    assert.equal(t.ESTADO_PAGINA, 'publicado', '99 §269: publicada');
    assert.match(codigo(UI[UI_DIR + '/app.js']), /if \(ESTADO_PAGINA === 'vista_previa'\) \{[\s\S]*?TEXTOS_CHAT\.franjaVistaPrevia/);
    // Mientras no estén aprobados, el acuerdo y el aviso fijo llevan el rótulo de borrador.
    assert.match(codigo(UI[UI_DIR + '/app.js']), /TEXTOS_CHAT_APROBADOS \? null : h\('p', \{ class: 'msj-borrador', text: ROTULO_BORRADOR_CHAT \}\)/);
    assert.match(codigo(UI[UI_DIR + '/conversacion.js']), /TEXTOS_CHAT_APROBADOS \? null : h\('b', \{ class: 'msj-borrador', text: ROTULO_BORRADOR_CHAT \}\)/);
  });
  test('pasa html-validate con la configuración del repo (lo mismo que npm run lint:html)', async () => {
    const { HtmlValidate, FileSystemConfigLoader } = await import('html-validate');
    const hv = new HtmlValidate(new FileSystemConfigLoader());
    const r = await hv.validateFile(join(RAIZ, 'pages/mensajes.html'));
    const errores = (r.results || []).flatMap((x) => x.messages).filter((m) => m.severity === 2).map((m) => m.ruleId + ': ' + m.message);
    assert.deepEqual(errores, []);
    assert.equal(r.valid, true);
    // Control: el validador sí ve un error.
    const malo = await hv.validateString('<!DOCTYPE html><html lang="es"><head><title>x</title></head><body><div><p></div></body></html>', join(RAIZ, 'pages/x.html'));
    assert.equal(malo.valid, false);
  });
});

describe('CSS (prefijo .msj-, celular, rendimiento)', () => {
  const bloques = [...CSS_SIN.matchAll(/(@?[^{}@]+)\{/g)].map((m) => m[1].trim());
  const selectores = bloques.filter((s) => s && !s.startsWith('@') && !/^(from|to|\d+%)$/.test(s));
  test('cada selector lleva el prefijo .msj- (nada sobre body, *, h1 ni las clases de AQUA)', () => {
    assert.ok(bloques.filter((s) => s.startsWith('@media')).length >= 3, 'el lector ve los @media');
    assert.ok(selectores.length > 60, 'el lector de selectores ve las reglas (' + selectores.length + ')');
    for (const s of selectores) for (const parte of s.split(',')) assert.match(parte.trim(), /\.msj-/, 'sin prefijo: ' + parte.trim());
    assert.ok(!/\bbody\b/.test(selectores.join('\n')), 'ningún selector sobre body');
    // Mutación (L-144): un selector sin prefijo se vería.
    assert.ok(![...'body { color: red }'.matchAll(/(@?[^{}@]+)\{/g)].map((m) => m[1].trim()).every((s) => /\.msj-/.test(s)));
  });
  test('sin transition: all y sin backdrop-filter', () => {
    assert.ok(!/transition\s*:[^;]*\ball\b/i.test(CSS_SIN));
    assert.ok(!/backdrop-filter/i.test(CSS_SIN));
  });
  test('375 px: una columna; la vista cambia con la clase del contenedor; la caja para escribir queda fija abajo', () => {
    const m = /@media \(max-width: 900px\) \{([\s\S]*?)\n\}/.exec(CSS_SIN);
    assert.ok(m, 'bloque del celular');
    assert.match(m[1], /\.msj-app \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(m[1], /\.msj-app--lista \.msj-col-conv \{ display: none; \}/);
    assert.match(m[1], /\.msj-app--conv \.msj-col-lista \{ display: none; \}/);
    assert.match(m[1], /\.msj-composer \{\s*position: sticky; bottom: 0;/);
  });
  test('pantalla-1, R3b y M2: la caja fija nunca pasa de ≈ 55 % del alto visible (con un error, ≤ 65 % y deja ≥ 90 px de hilo en el celular acostado); lo de arriba NO se encoge: cede la lista de elegidos (con un error, se recoge) y, si no cabe, la caja entera se desplaza por dentro', () => {
    /** El cuerpo de la PRIMERA regla cuyo selector es exactamente `sel` (fuera de @media). */
    const regla = (sel) => {
      const m = new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(CSS_SIN);
      return m ? m[1] : null;
    };
    /** Todas las reglas (también las de @media) que nombran la clase `c` en su selector. */
    const reglasDe = (c) => [...CSS_SIN.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => new RegExp('\\.' + c + '(?![\\w-])').test(m[1])).map((m) => m[2]);
    /** flex-shrink de una declaración `flex: g s base` (o de flex-shrink), o null si la regla no lo fija. */
    const encoge = (cuerpo) => {
      const f = /(?:^|;)\s*flex:\s*([\d.]+)\s+([\d.]+)/.exec(cuerpo);
      if (f) return Number(f[2]);
      const s = /flex-shrink:\s*([\d.]+)/.exec(cuerpo);
      return s ? Number(s[1]) : null;
    };
    const comp = regla('.msj-composer');
    assert.ok(comp, 'la regla de la caja');
    // Respaldo en vh ANTES de dvh (un navegador sin dvh se queda con vh).
    assert.match(comp, /max-height: 55vh; max-height: 55dvh;/);
    assert.match(comp, /display: flex; flex-direction: column;/);
    // R3b: si no cabe todo, la CAJA ENTERA se desplaza por dentro (nada se recorta ni se pinta fuera de ella).
    assert.match(comp, /overflow-y: auto;/, 'la caja fija se desplaza por dentro');
    assert.ok(!reglasDe('msj-composer').some((c) => /overflow(-y)?:\s*(visible|hidden|clip)/.test(c)), 'ninguna regla (p. ej. la del celular) le quita el desplazamiento');
    // M2: con un error a la vista, el tope sube de 55 % a lo que haga falta, ≤ 65 %, y en el celular acostado (375 px de
    // alto, barra fija de SGM de 64 px) deja ≥ 90 px del hilo. Respaldo en vh ANTES de dvh, con los mismos números.
    const alerta = regla('.msj-composer--alerta') || '';
    const RE_TOPE = /^\s*max-height: max\((\d+)vh, min\((\d+)vh, 100vh - (\d+)px\)\); max-height: max\((\d+)dvh, min\((\d+)dvh, 100dvh - (\d+)px\)\);\s*$/;
    const n = RE_TOPE.exec(alerta);
    assert.ok(n, 'el lector ve el tope con un error: ' + alerta);
    assert.deepEqual([n[1], n[2], n[3]], [n[4], n[5], n[6]], 'vh y dvh con los mismos números');
    /** El tope (px) de una regla max(a, min(b, 100 − c px)) para un alto de pantalla `alto`. */
    const tope = ([a, b, c], alto) => Math.max(a * alto / 100, Math.min(b * alto / 100, alto - c));
    const revisar = (nums) => [320, 375, 548, 768, 812].map((alto) => {
      const t = tope(nums, alto);
      return { alto, ok: t >= 0.55 * alto - 0.5 && t <= 0.65 * alto + 0.5 && (alto !== 375 || alto - t - 64 >= 90) };
    }).filter((x) => !x.ok).map((x) => x.alto);
    assert.deepEqual(revisar([Number(n[4]), Number(n[5]), Number(n[6])]), [], '≥ 55 %, ≤ 65 % y ≥ 90 px de hilo a 375 px de alto');
    // Control (L-144): el tope de antes (75 %) no pasa: a 375 px dejaba ≈ 30 px de hilo.
    assert.deepEqual(revisar([75, 75, 0]), [320, 375, 548, 768, 812]);
    // M2: con un error, la lista de elegidos se recoge (queda su línea de resumen) y la casilla comparte fila si cabe.
    assert.match(CSS_SIN, /\n\.msj-composer--recogida \.msj-elegidos \{ display: none; \}/);
    assert.match(regla('.msj-casilla'), /^ flex: 1 1 220px; min-width: 0; max-width: max-content; display: flex;/, 'la casilla junto a los botones si le quedan ≥ 220 px');
    // R3b: lo de ARRIBA (envío, cédula, errores con «Reintentar») NO se encoge por debajo de su contenido, en NINGUNA regla.
    const arriba = regla('.msj-composer-arriba');
    assert.match(arriba, /^\s*flex: 0 0 auto;\s*$/, 'arriba: no se encoge, sin tope ni desplazamiento propio');
    const arribaMal = (c) => (encoge(c) || 0) > 0 || /min-height:\s*0/.test(c) || /max-height/.test(c) || /overflow/.test(c);
    assert.deepEqual(reglasDe('msj-composer-arriba').filter(arribaMal), [], 'ninguna regla deja que lo de arriba se encoja, se recorte o se desplace aparte');
    // Control (L-144): el lector ve la regla de antes (la que encogía lo de arriba hasta 0 px).
    assert.ok(arribaMal('flex: 0 1 auto; min-height: 0; max-height: 30vh; max-height: 30dvh; overflow-y: auto;'));
    assert.ok(!arribaMal(' flex: 0 0 auto; '));
    // «abajo» NO es una caja (display: contents): así la lista de elegidos es hija flexible de la caja fija y es ella la
    // que cede alto. Si «abajo» fuera una caja con min-height: 0, se encogería entera (con la fila de botones).
    assert.match(regla('.msj-composer-abajo'), /^\s*display: contents;\s*$/, 'abajo: display: contents');
    assert.ok(![...CSS_SIN.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some((m) => /\.msj-composer-abajo\b/.test(m[1]) && /display:(?!\s*contents)/.test(m[2])),
      'ninguna otra regla vuelve a hacer de «abajo» una caja');
    // Control (L-144): el lector distingue un display que vuelve a hacer una caja de display: contents.
    assert.ok(/display:(?!\s*contents)/.test('display: flex') && !/display:(?!\s*contents)/.test('display: contents'));
    // R3b: la lista de elegidos es LA que encoge (con una línea a la vista y desplazamiento propio)…
    const eleg = regla('.msj-elegidos');
    assert.match(eleg, /flex: 0 1 auto; min-height: 40px;/, 'la lista de elegidos cede espacio y deja una línea a la vista');
    assert.match(eleg, /max-height: 30vh; overflow-y: auto;/, 'y se desplaza por dentro');
    assert.match(regla('.msj-elegido-nombre'), /text-overflow: ellipsis; white-space: nowrap;/, 'una línea por archivo: el nombre se recorta');
    // … y lo demás de la caja NO: la caja de texto con «Enviar», la fila de botones, la cuenta de elegidos y lo de arriba.
    const quienEncoge = ['msj-composer-arriba', 'msj-elegidos-cuenta', 'msj-elegidos', 'msj-composer-fila', 'msj-composer-adjuntar']
      .filter((c) => encoge(regla('.' + c)) > 0);
    assert.deepEqual(quienEncoge, ['msj-elegidos'], 'lo único que se encoge (fuera del envío) es la lista de elegidos');
    assert.match(regla('.msj-composer-fila'), /flex: 0 0 auto;/, 'la caja de texto y «Enviar» no se encogen');
    assert.match(regla('.msj-composer-adjuntar'), /flex: 0 0 auto;/, '«Foto o video», «Archivo» y la casilla no se encogen');
    assert.match(regla('.msj-elegidos-cuenta'), /flex: 0 0 auto;/);
    // Mientras se envía, el avance por archivo reemplaza a la lista y es lo que cede espacio (su resumen está arriba).
    assert.match(regla('.msj-progresos-zona'), /flex: 0 1 auto; min-height: 0; overflow-y: auto;/, 'el avance por archivo cede espacio y se desplaza por dentro');
    assert.match(CSS_SIN, /\.msj-composer--enviando \.msj-elegidos, \.msj-composer--enviando \.msj-composer-adjuntar \{ display: none; \}/);
    const cel = /@media \(max-width: 900px\) \{([\s\S]*?)\n\}/.exec(CSS_SIN)[1];
    assert.match(cel, /\.msj-elegidos \{ max-height: 22vh; max-height: 22dvh; \}/);
    // Control (L-144): el lector toma la regla general (fuera de @media), no la del celular.
    assert.ok(!/position: sticky/.test(comp), 'la regla general no es la del @media');
    assert.equal(encoge('flex: 0 1 auto; min-height: 0;'), 1);
    assert.equal(encoge('flex: 0 0 auto;'), 0);
  });
  test('M1: la pregunta de cédula es una ventana ENCIMA de toda la pantalla (no vive en la caja) y nada la lleva a la vista con scrollIntoView', () => {
    const regla = (sel) => {
      const m = new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(CSS_SIN);
      return m ? m[1] : '';
    };
    const capa = regla('.msj-pregunta-capa');
    assert.match(capa, /position: fixed; inset: 0; z-index: (\d+);/, 'tapa toda la pantalla');
    const z = Number(/z-index: (\d+)/.exec(capa)[1]);
    const zVisor = Number(/z-index: (\d+)/.exec(regla('.msj-visor'))[1]);
    assert.ok(z >= zVisor && z >= 200, 'encima de la barra fija de SGM y de la caja (' + z + ')');
    assert.match(capa, /overflow-y: auto;/, 'si no cabe, se desplaza por dentro');
    assert.ok(!/pointer-events:\s*none/.test(capa), 'la capa recibe los toques');
    assert.match(regla('.msj-pregunta-capa--abajo .msj-pregunta'), /margin-top: auto;/, 'abajo con margen automático (si no cabe, se llega a todo)');
    const conv = codigo(UI[UI_DIR + '/conversacion.js']);
    assert.match(conv, /h\('div', \{ class: 'msj-composer-arriba' \}, envioZona, problema, fallidosZona\)/, 'arriba de la caja: el envío, los errores y los fallidos (sin la pregunta)');
    assert.match(conv, /class: 'msj-pregunta', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': [^,]+, 'aria-describedby': /);
    assert.match(conv, /capa\.appendChild\(preguntaCapa\)/, 'la ventana va en la capa de la conversación (como el visor)');
    // Nada se lleva a la vista con scrollIntoView en la caja (movería «Enviar»): solo el final del hilo al bajar.
    const llamadas = [...conv.matchAll(/(\w+)\.scrollIntoView\(/g)].map((m) => m[1]);
    assert.ok(llamadas.length >= 1 && llamadas.every((x) => x === 'fin'), 'solo fin.scrollIntoView: ' + llamadas.join(', '));
    assert.ok(!/llevarALaVista|msj-composer--alerta'\s*,\s*!confirmar/.test(conv), 'sin llevarALaVista');
    // Control (L-144): el lector ve una llamada que no es al final del hilo.
    assert.deepEqual([...'problema.scrollIntoView({ block })'.matchAll(/(\w+)\.scrollIntoView\(/g)].map((m) => m[1]), ['problema']);
  });
  test('V2: la miniatura se ve ENTERA (contain, sin recortar ni deformar), con fondo neutro y tope de 240 px', () => {
    const m = /(?:^|\n)\.msj-adj-mini-img \{([^}]*)\}/.exec(CSS_SIN);
    assert.ok(m, 'la regla de la miniatura');
    assert.match(m[1], /object-fit: contain;/);
    assert.ok(!/object-fit:\s*cover/.test(m[1]), 'cover recorta la foto (una placa pierde su texto)');
    assert.match(m[1], /width: 100%; height: auto; max-height: 240px;/, 'sin deformar y con el mismo tope de alto');
    assert.match(m[1], /background: #[0-9a-f]{6};/i, 'fondo neutro detrás de lo que no llena el marco');
    assert.match(CSS_SIN, /\.msj-adj-mini-marco \{[^}]*width: min\(240px, 100%\);/, 'el marco no desborda la burbuja');
    assert.ok(![...CSS_SIN.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some((x) => /\.msj-adj-mini-img\b/.test(x[1]) && /object-fit:\s*cover/.test(x[2])),
      'ninguna otra regla (p. ej. un @media) vuelve a recortarla');
  });
  test('V1 (vista previa local, si está en este equipo): cada archivo sembrado lleva timeCreated (antes de su mensaje)', { skip: !existsSync(join(RAIZ, '_dev/zz-preview-mensajes.html')) && 'la vista previa local no está (se ignora en git)' }, () => {
    const t = codigo(leer('_dev/zz-preview-mensajes.html'));
    const siembras = [...t.matchAll(/\bst\.poner\(([^;]*)\);/g)].map((m) => m[1]);
    assert.ok(siembras.length >= 2, 'el lector ve las siembras de Storage (' + siembras.length + ')');
    for (const s of siembras) assert.match(s, /,\s*subido\s*\)?$/, 'sin timeCreated, el doble pone «ahora» y la vista previa diría «Archivo agregado después del envío»: ' + s);
    assert.match(t, /timeCreated: new Date\(tardeMs \? enMs \+ tardeMs : enMs - \(8 \+ 2 \* i\) \* 1000\)\.toISOString\(\)/, 'unos segundos ANTES de la hora del mensaje');
  });
  test('P1 (vista previa local, si está en este equipo): su barra va por DEBAJO del visor de imagen (no tapa su «Cerrar») y de lo fijo de la página', { skip: !existsSync(join(RAIZ, '_dev/zz-preview-mensajes.html')) && 'la vista previa local no está (se ignora en git)' }, () => {
    const zIndex = (texto, sel) => {
      const m = new RegExp('(?:^|\\n)\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(texto);
      const z = m && /z-index:\s*(\d+)/.exec(m[1]);
      return z ? Number(z[1]) : null;
    };
    const barra = zIndex(leer('_dev/zz-preview-mensajes.html'), '.zz-barra');
    const visor = zIndex(CSS_SIN, '.msj-visor');
    assert.ok(Number.isFinite(barra) && Number.isFinite(visor), 'el lector ve los dos z-index (' + barra + ', ' + visor + ')');
    assert.ok(barra < visor, 'la barra (' + barra + ') queda debajo del visor (' + visor + ')');
    // Y debajo de lo fijo de la página: los avisos de página y la caja para escribir del celular (la barra no es de la
    // página real: no tapa nada de ella).
    const caja = /\.msj-composer \{\s*position: sticky;[^}]*z-index:\s*(\d+)/.exec(CSS_SIN);
    assert.ok(caja, 'el lector ve el z-index de la caja fija');
    for (const [n, z] of [['avisos de página', zIndex(CSS_SIN, '.msj-avisos-pagina')], ['caja fija', Number(caja[1])], ['pregunta de cédula', zIndex(CSS_SIN, '.msj-pregunta-capa')]]) {
      assert.ok(Number.isFinite(z) && barra < z, 'la barra (' + barra + ') debajo de ' + n + ' (' + z + ')');
    }
  });
  test('99 §269: dentro de la ventana de abajo a la derecha (.msj-raiz--embebida) no está la barra de 64 px: avisos arriba del todo y el acuerdo casi pegado', () => {
    assert.match(CSS_SIN, /\n\.msj-raiz--embebida \.msj-avisos-pagina \{ top: 0; \}/);
    assert.match(CSS_SIN, /\n\.msj-raiz--embebida \.msj-acuerdo-otra-vez \{ scroll-margin-top: 8px; \}/);
    // Y fuera de la ventana sigue lo de siempre (debajo de la barra fija).
    assert.match(CSS_SIN, /\n\.msj-avisos-pagina \{ position: sticky; top: 72px;/);
    assert.match(CSS_SIN, /\n\.msj-acuerdo-otra-vez \{ scroll-margin-top: 80px; \}/);
  });
  test('pantalla-5: en el computador el hilo mide lo que cabe en la ventana (resta lo de arriba y la caja)', () => {
    assert.match(CSS_SIN, /\.msj-hilo \{\s*max-height: max\(220px, min\(62vh, 640px, calc\(100vh - 300px\)\)\);/);
  });
  test('los nombres (personas y archivos) cortan donde sea: overflow-wrap: anywhere', () => {
    for (const c of ['msj-conv-nombre', 'msj-burbuja-nombre', 'msj-adj-nombre', 'msj-persona-nombre', 'msj-elegido-nombre', 'msj-conv-titulo', 'msj-visor-nombre', 'msj-progreso-nombre']) {
      const r = new RegExp('\\.' + c + ' \\{[^}]*overflow-wrap: anywhere');
      assert.match(CSS_SIN, r, c);
    }
    assert.match(CSS_SIN, /\.msj-burbuja-texto \{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere/);
  });
  test('lo que la pantalla esconde con hidden NO fija display (si no, el navegador no lo escondería)', () => {
    const conDisplay = new Set([...CSS_SIN.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /(^|;|\s)display\s*:/.test(m[2])).flatMap((m) => [...m[1].matchAll(/\.([\w-]+)/g)].map((x) => x[1])));
    assert.ok(conDisplay.has('msj-btn') && conDisplay.has('msj-acciones'), 'control: el lector ve los display');
    // Las clases que el código crea con `hidden: true` (o esconde después) — por texto.
    const escondidas = new Set();
    for (const t of Object.values(UI)) {
      for (const m of codigo(t).matchAll(/h\('[a-z]+', \{ class: '([\w -]+)'[^}]*hidden: true/g)) m[1].split(/\s+/).forEach((x) => escondidas.add(x));
    }
    for (const c of ['msj-anteriores', 'msj-reintentar', 'msj-confirmar', 'msj-envio', 'msj-elegidos-cuenta', 'msj-ver-elegidos-paso']) assert.ok(escondidas.has(c), 'el lector ve ' + c);
    escondidas.add('msj-vacio');   // vacioHilo.hidden
    for (const c of escondidas) assert.ok(!conDisplay.has(c), c + ' fija display en mensajes.css');
    // M1 (99 §269): lo mismo con la hoja del botón de abajo a la derecha (fuera de print; display: none sí esconde).
    const hojaB = CSS_BURBUJA.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media print \{[\s\S]*?\n\}/, '');
    const conDisplayB = new Set([...hojaB.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /(^|;|\s)display\s*:(?!\s*none)/.test(m[2])).flatMap((m) => [...m[1].matchAll(/\.([\w-]+)/g)].map((x) => x[1])));
    assert.ok(conDisplayB.has('msj-flot-caja'), 'control: el lector ve los display de la hoja nueva');
    const escondidasB = [...escondidas].filter((c) => c.startsWith('msj-flot-')).concat(['msj-flot-boton', 'msj-flot-cargando', 'msj-flot-marco']);
    for (const c of ['msj-flot-cuenta', 'msj-flot-fallo', 'msj-flot-ventana']) assert.ok(escondidasB.includes(c), 'el lector ve ' + c);
    for (const c of escondidasB) assert.ok(!conDisplayB.has(c), c + ' fija display en mensajes-burbuja.css');
  });
});

describe('repo público', () => {
  const archivos = { ...JS, 'pages/mensajes.html': PAGINA, 'assets/css/mensajes.css': CSS, 'assets/css/mensajes-burbuja.css': CSS_BURBUJA, ...Object.fromEntries(MIS_PRUEBAS.map((p) => [p, leer(p)])) };
  test('sin apellidos del equipo (la lista de scripts/guardia-firmas.mjs), ni en comentarios', () => {
    const guardia = leer('scripts/guardia-firmas.mjs');
    const m = /const SOSPECHOSO = \/\(([^)]+)\)\/i;/.exec(guardia);
    assert.ok(m, 'la lista de la guardia');
    const apellidos = m[1].split('|').filter((x) => !/firma|sign/.test(x));
    assert.ok(apellidos.length >= 5, 'el lector ve los apellidos (' + apellidos.length + ')');
    const re = new RegExp('(' + apellidos.join('|') + ')', 'i');
    for (const [n, t] of Object.entries(archivos)) assert.ok(!re.test(t), n);
  });
  test('sin correos reales (solo @prueba.test) ni números de 8 a 10 cifras; texto en NFC', () => {
    for (const [n, t] of Object.entries(archivos)) {
      for (const c of t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []) assert.match(c, /@prueba\.test$/, n + ': ' + c);
      // El alfabeto de los ids ('…xyz0123456789') no es un número de nadie.
      assert.ok(!/(^|[^\d])\d{8,10}([^\d]|$)/.test(t.replaceAll('0123456789', '')), n + ': número de 8 a 10 cifras');
      assert.equal(t, t.normalize('NFC'), n + ': NFC');
    }
    assert.ok(relative(RAIZ, join(RAIZ, MIS_PRUEBAS[0])).startsWith('tests'));
  });
});

describe('Ajustes finales de la caja (escudo de toque y área de toque de «Ver archivos»)', () => {
  const regla = (sel) => {
    const m = new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(CSS_SIN);
    return m ? m[1] : '';
  };
  test('el escudo tapa toda la pantalla, transparente, a la altura de la pregunta (recibe los toques)', () => {
    const esc = regla('.msj-escudo-toque');
    assert.match(esc, /position: fixed; inset: 0; z-index: (\d+); background: transparent;/);
    const z = Number(/z-index: (\d+)/.exec(esc)[1]);
    const zPregunta = Number(/z-index: (\d+)/.exec(regla('.msj-pregunta-capa'))[1]);
    assert.ok(z >= zPregunta, 'a la altura de la pregunta (' + z + ' ≥ ' + zPregunta + ')');
    assert.ok(!/pointer-events:\s*none/.test(esc), 'recibe los toques');
  });
  test('«Ver archivos» se ve de 30 px pero se toca como uno de 44 px (::after crece 7 px arriba y abajo)', () => {
    assert.match(regla('.msj-ver-elegidos'), /position: relative; min-height: 30px;/);
    const area = regla('.msj-ver-elegidos::after');
    assert.match(area, /content: ''; position: absolute; inset: -7px -4px;/);
    assert.ok(30 + 7 + 7 >= 44, 'el área de toque llega a 44 px');
  });
});

