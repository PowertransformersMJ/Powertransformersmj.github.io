// Informe Brigada · ARCHIVOS GUARDADOS (99 §272) · revisión ESTÁTICA: lo que el texto del código y de las reglas
// promete y una prueba de ejecución no ve.
//   · importaciones EXACTAS de los tres archivos nuevos; el dominio es puro; el repositorio local no trae Firebase;
//   · la nube: toda consulta con tope, sin escuchas, sin enlaces con token, sin borrar; subir siempre como
//     octet-stream con su huella; bajar con getBytes y tope; descargar vuelve a comprobar huella y tipo;
//     crear y retirar por transacción;
//   · repo PÚBLICO: ningún apellido del equipo, número largo ni correo;
//   · PRESUPUESTO de documentos por evaluación con el contador TRANSITIVO de tests/mensajes_reglas_estatico.test.js
//     (copiado: importar un `.test.js` registraría sus pruebas): Storage ≤ 2 (L-144, el emulador no lo aplica) y
//     Firestore ≤ 10, con sus mutaciones;
//   · la fecha de la regla es la de Bogotá (sin `timestamp.date`).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
/** El código sin comentarios (para no confundir lo que se explica con lo que se ejecuta). */
const codigo = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

const DOMINIO = leer('assets/js/domain/informe_brigada_guardados.js');
const NUBE = leer('assets/js/data/informes_brigada_guardados.js');
const LOCAL = leer('assets/js/data/informes_brigada_guardados_local.js');
const REGLAS = leer('firestore.rules');
const REGLAS_ST = leer('storage.rules');
const ENCABEZADO = 'Archivos guardados del Informe Brigada';

function bloqueDe(texto, fin) {
  const i = texto.indexOf(ENCABEZADO);
  const j = texto.indexOf(fin, i);
  assert.ok(i > 0 && j > i, 'no encontré el bloque «' + ENCABEZADO + '»');
  // Desde el inicio de la línea del encabezado (con su «// ──»).
  return texto.slice(texto.lastIndexOf('\n', i) + 1, j);
}
const BLOQUE = bloqueDe(REGLAS, 'match /informes_brigada_bin');
const BLOQUE_ST = bloqueDe(REGLAS_ST, '// ── Resto: cerrado por defecto ──');

/** Importaciones estáticas: [{ nombres, desde }]. */
const importaciones = (t) => [...codigo(t).matchAll(/^import\s+(?:\{([^}]*)\}|\* as \w+)\s+from\s+'([^']+)';/gm)]
  .map((m) => ({ nombres: (m[1] || '').split(',').map((x) => x.trim()).filter(Boolean).sort(), desde: m[2] }));

describe('1 · importaciones exactas; dominio puro; el local sin Firebase', () => {
  test('dominio: las cuatro importaciones de la especificación, ni una más', () => {
    assert.deepEqual(importaciones(DOMINIO), [
      { nombres: ['ErrorIBR', 'aIso', 'esHuella', 'esIdInforme', 'idAleatorio', 'normalizarEquipoRef'], desde: './informe_brigada_rutas.js' },
      { nombres: ['errorActividad', 'normalizarActividad'], desde: './informe_brigada_actividad.js' },
      { nombres: ['etiquetaEstado', 'plano'], desde: './informe_brigada_listado.js' },
      { nombres: ['matriculaArchivo'], desde: './informe_brigada_formato.js' }
    ]);
    assert.equal((DOMINIO.match(/^import /gm) || []).length, 4);
    const c = codigo(DOMINIO);
    assert.ok(!/(?<![\w/.])document\.|(?<![\w.])window\.|localStorage|fetch\(|XMLHttpRequest|firebasejs|gstatic|import\(/.test(c), 'sin DOM, red ni carga dinámica');
    assert.ok(!/\basync\b|\bawait\b|Promise/.test(c), 'síncrono');
  });

  test('nube: rutas, el dominio nuevo, la huella y la sesión publicada; el SDK por CDN y por import()', () => {
    const imp = importaciones(NUBE);
    assert.deepEqual(imp.map((x) => x.desde), ['../domain/informe_brigada_rutas.js', '../domain/informe_brigada_guardados.js', '../domain/fichas_adjunto.js', './informes_brigada.js']);
    assert.deepEqual(imp[0].nombres, ['ErrorIBR', 'documentoAInforme', 'errorDesdeFirebase', 'esEditorDe', 'esHuella', 'esIdInforme', 'esSinPermiso', 'topeConsulta'].sort());
    assert.deepEqual(imp[2].nombres, ['huellaHex']);
    assert.deepEqual(imp[3].nombres, ['sesionGlobal']);
    const c = codigo(NUBE);
    assert.match(c, /const CDN_FIRESTORE = 'https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/firebase-firestore\.js';/);
    assert.match(c, /const CDN_STORAGE = 'https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/firebase-storage\.js';/);
    const dinamicos = [...c.matchAll(/import\(([^)]*)\)/g)].map((m) => m[1]).sort();
    assert.deepEqual(dinamicos, ["'../firebase-init.js'", "'../firebase-init.js'", 'CDN_FIRESTORE', 'CDN_STORAGE']);
    assert.match(c, /const leerSesion = typeof opciones\.sesion === 'function' \? opciones\.sesion : sesionGlobal;/);
  });

  test('local: solo dominio y huella; cero Firebase (ni firebasejs, ni gstatic, ni firebase-init)', () => {
    assert.deepEqual(importaciones(LOCAL).map((x) => x.desde), ['../domain/informe_brigada_rutas.js', '../domain/informe_brigada_guardados.js', '../domain/fichas_adjunto.js']);
    assert.ok(!/firebasejs|gstatic|firebase-init|session-guard|import\(/.test(codigo(LOCAL)));
    assert.ok(!/informes_brigada_guardados\.js'/.test(codigo(LOCAL)), 'no importa el módulo de la nube');
    assert.match(codigo(LOCAL), /const leerSesion = typeof sesion === 'function' \? sesion : sesionGlobal;/);
    assert.match(codigo(LOCAL), /function sesionGlobal\(\) \{\s*const s = globalThis\.__sgmSession;/);
  });

  test('los dos repositorios exportan lo del contrato (§2.1)', () => {
    const exporta = (t) => [...t.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]).sort();
    assert.deepEqual(exporta(NUBE), ['crearRepositorioGuardados', 'huellaDe', 'prepararArchivo']);
    assert.deepEqual(exporta(LOCAL), ['crearRepositorioGuardadosLocal', 'prepararArchivo']);
    for (const t of [NUBE, LOCAL]) assert.ok(!/^export \{/m.test(t));
  });
});

/** Las llamadas `F.query(…)` con sus paréntesis balanceados. */
function llamadasA(t, nombre) {
  const out = [];
  let i = t.indexOf(nombre + '(');
  while (i !== -1) {
    let prof = 0; let k = i + nombre.length;
    for (; k < t.length; k++) { if (t[k] === '(') prof++; else if (t[k] === ')' && --prof === 0) break; }
    out.push(t.slice(i, k + 1));
    i = t.indexOf(nombre + '(', k);
  }
  return out;
}
/** El cuerpo de un método `async nombre(…) {…}` del objeto que devuelve el repositorio. */
function metodo(t, nombre) {
  const m = new RegExp('async ' + nombre + '\\([^)]*\\) \\{').exec(t);
  assert.ok(m, 'no encontré ' + nombre);
  let prof = 0; let k = m.index + m[0].length - 1;
  for (; k < t.length; k++) { if (t[k] === '{') prof++; else if (t[k] === '}' && --prof === 0) break; }
  return t.slice(m.index, k + 1);
}

describe('2 · la nube: consultas con tope, nada de enlaces con token ni de borrar, subir y bajar como se debe', () => {
  const C = codigo(NUBE);
  test('cada F.query( lleva F.limit( (antes de cualquier startAfter); ninguna escucha', () => {
    const qs = llamadasA(C, 'F.query');
    assert.ok(qs.length >= 5, 'consultas: ' + qs.length);
    for (const q of qs) {
      assert.match(q, /F\.limit\(/, q.slice(0, 80));
      if (q.includes('startAfter')) assert.ok(q.indexOf('F.limit(') < q.indexOf('F.startAfter('), q.slice(0, 80));
    }
    assert.ok(!/onSnapshot/.test(C));
    // Todo tope pasa por topeConsulta, salvo el de la huella (10 fijo: A3) y el de la ventana del equipo: sin orderBy,
    // Firestore entrega por ID de documento, así que se piden los 200 que deja la regla y se recortan aquí los más
    // nuevos (DAT-3). Los dos son constantes del dominio, nunca un número suelto.
    const limites = [...C.matchAll(/F\.limit\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(limites.filter((x) => !/^topeConsulta\(|^n$/.test(x)).sort(), ['TOPES_GUARDADOS.lista', 'TOPES_GUARDADOS.porHuella']);
    const equipo = metodo(C, 'listarDeEquipo');
    assert.match(equipo, /F\.limit\(TOPES_GUARDADOS\.lista\)/);
    assert.match(equipo, /ordenarGuardados\([\s\S]*\)\s*\.slice\(0, topeConsulta\(limite, TOPES_GUARDADOS\.deEquipo, TOPES_GUARDADOS\.lista\)\)/, 'ordena y DESPUÉS recorta');
    assert.equal((C.match(/const n = topeConsulta\(/g) || []).length, 2);
  });

  test('PAN-7: nada de Object.hasOwn (pide Safari 15.4) en el código nuevo que sube y baja', () => {
    for (const [nombre, t] of [['dominio', DOMINIO], ['nube', NUBE], ['local', LOCAL]]) assert.ok(!/Object\.hasOwn\(/.test(codigo(t)), nombre);
  });

  test('prohibidos: getDownloadURL, getBlob, listAll, deleteObject, deleteDoc, updateMetadata, onSnapshot', () => {
    for (const t of [NUBE, LOCAL]) assert.ok(!/getDownloadURL|getBlob|listAll|deleteObject|deleteDoc|updateMetadata|onSnapshot/.test(codigo(t)));
  });

  test('toda subida va como octet-stream con su huella; bajar con getBytes y el tope de 50 MB', () => {
    const subidas = [...llamadasA(C, 'S.uploadBytesResumable'), ...llamadasA(C, 'S.uploadBytes')];
    assert.equal(subidas.length, 2);
    for (const s of subidas) {
      assert.ok(s.includes('contentType: TIPO_SUBIDA'), s);
      assert.ok(s.includes('customMetadata: { huella'), s);
    }
    const bajadas = llamadasA(C, 'S.getBytes');
    assert.equal(bajadas.length, 1);
    assert.ok(bajadas[0].includes('TOPES_GUARDADOS.archivo'), bajadas[0]);
  });

  test('descargar vuelve a comprobar tamaño, huella y tipo (nube y local)', () => {
    for (const t of [NUBE, LOCAL]) {
      const d = metodo(codigo(t), 'descargar');
      assert.match(d, /exigirDescarga\(\);/);
      assert.match(d, /bytes\.length !== meta\.tamano/);
      assert.match(d, /\(await huellaHex\(bytes\)\) !== meta\.huella/);
      assert.match(d, /tipoPorBytes\(bytes\) !== meta\.tipo/);
      assert.match(d, /esRutaGuardado\(meta\.ruta, meta\.id\)/);
    }
  });

  test('crear (subido y generado) y retirar van por transacción; el generado no compara la huella', () => {
    assert.match(metodo(C, 'crearSubido'), /return crearMeta\(plan, 'subido'\);/);
    assert.match(metodo(C, 'crearGenerado'), /return crearMeta\(plan, 'generado'\);/);
    const cm = /async function crearMeta\(plan, origen\) \{([\s\S]*?)\n {2}\}\n/.exec(C);
    assert.ok(cm);
    assert.match(cm[1], /F\.runTransaction\(/);
    assert.match(cm[1], /tx\.get\(ref\)/);
    assert.match(cm[1], /if \(origen === 'subido' && meta\.huella !== datos\.huella\)/);
    assert.match(cm[1], /validarMeta\(datos, \{ gid: p\.gid \}\)/);
    assert.match(metodo(C, 'retirar'), /F\.runTransaction\(/);
    assert.match(metodo(C, 'retirar'), /planRetiro\(meta, motivo\)/);
    assert.match(metodo(C, 'retirar'), /tx\.update\(ref, \{ estado: 'retirado', retiro: \{ motivo: p\.motivo, por: a, en: F\.serverTimestamp\(\) \} \}\)/);
  });

  test('permisos antes de tocar la plataforma', () => {
    for (const t of [NUBE, LOCAL]) {
      const c = codigo(t);
      assert.match(metodo(c, 'subirBytes'), /^async subirBytes\([^)]*\) \{\s*exigirEditor\(\);/);
      assert.match(metodo(c, 'retirar'), /^async retirar\([^)]*\) \{\s*const a = exigirAdmin\(\);/);
      assert.match(c, /const esAdminActivo = \(s\) => !!s && s\.rol === 'admin' && s\.activo !== false;/);
      assert.match(c, /if \(!s \|\| !s\.uid \|\| s\.activo === false\) return false;/);
    }
  });
});

describe('3 · repo PÚBLICO: ningún apellido, número largo ni correo', () => {
  // Los apellidos se leen de scripts/guardia-firmas.mjs (SOSPECHOSO): esta prueba no escribe ninguno.
  const fuente = /const SOSPECHOSO = \/\(([^)]*)\)\/i;/.exec(leer('scripts/guardia-firmas.mjs'));
  const GENERICAS = new Set(['firma', 'signature', '\\bsign', 'firmas-equipo']);
  const apellidos = fuente ? fuente[1].split('|').filter((x) => !GENERICAS.has(x)) : [];
  const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  test('la lista de apellidos se pudo leer de la guardia', () => { assert.ok(apellidos.length >= 4, apellidos.join(',')); });
  for (const [nombre, texto] of [['dominio', DOMINIO], ['nube', NUBE], ['local', LOCAL], ['bloque de Firestore', BLOQUE], ['bloque de Storage', BLOQUE_ST],
    ['batería del contrato', leer('tests/informe_brigada_guardados_contrato.js')]]) {
    test(nombre + ': sin apellidos, sin números de 8 a 10 dígitos, sin correos', () => {
      assert.ok(!apellidos.some((x) => sinTildes(texto).includes(x)), 'apellido');
      assert.ok(!/(?<![\d.])\d{8,10}(?![\d.])/.test(texto), 'número largo');
      assert.ok(!/[\w.+-]+@[\w-]+\.[A-Za-z]{2,}/.test(texto), 'correo');
    });
  }
});

/* ═════════════════════════════════════════════════════════════════════════════
   El contador TRANSITIVO de tests/mensajes_reglas_estatico.test.js (copiado tal cual: cierre, partir, sustituir,
   expresionDe, funcionesDe, allowsDe, norm), con `documentos` para Storage y su versión para Firestore.
   ═════════════════════════════════════════════════════════════════════════════ */
/** Sin comentarios de línea (en las reglas ninguna cadena lleva «//»). */
const sinComentarios = (t) => t.replace(/\/\/.*$/gm, '');
/** Índice del cierre que balancea la apertura en `i`, saltando cadenas '…'. */
function cierre(t, i, abre, cierra) {
  let prof = 0;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
    if (c === abre) prof++;
    else if (c === cierra && --prof === 0) return k;
  }
  throw new Error('sin cierre desde ' + t.slice(i, i + 40));
}
/** Parte en trozos de primer nivel por `sep` (fuera de paréntesis, corchetes, llaves y cadenas). */
function partir(t, sep) {
  const out = []; let prof = 0; let ini = 0;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
    if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c)) prof--;
    else if (c === sep && prof === 0) { out.push(t.slice(ini, k).trim()); ini = k + 1; }
  }
  if (t.slice(ini).trim()) out.push(t.slice(ini).trim());
  return out;
}
/** Reemplaza identificadores sueltos (no propiedades, no dentro de cadenas) según `mapa`. */
function sustituir(t, mapa) {
  if (!Object.keys(mapa).length) return t;
  let out = ''; let k = 0;
  while (k < t.length) {
    const c = t[k];
    if (c === "'") { let f = k + 1; while (f < t.length && t[f] !== "'") { if (t[f] === '\\') f++; f++; } out += t.slice(k, f + 1); k = f + 1; continue; }
    const m = /^[A-Za-z_]\w*/.exec(t.slice(k));
    if (m && !/[\w.$]/.test(t[k - 1] || '')) {
      out += Object.hasOwn(mapa, m[0]) ? '(' + mapa[m[0]] + ')' : m[0];
      k += m[0].length; continue;
    }
    if (m) { out += m[0]; k += m[0].length; continue; }
    out += c; k++;
  }
  return out;
}
/** El cuerpo de una función como UNA expresión: los `let` se sustituyen en el `return` (y también se cuentan solos). */
function expresionDe(cuerpo) {
  const lets = {}; let ret = '';
  for (const s of partir(cuerpo, ';')) {
    const m = /^let\s+(\w+)\s*=\s*([\s\S]+)$/.exec(s);
    if (m) lets[m[1]] = sustituir(m[2], lets);
    else if (/^return\b/.test(s)) ret = sustituir(s.replace(/^return\s*/, ''), lets);
  }
  return [ret, ...Object.values(lets)].join(' && ');
}
/** Todas las funciones del archivo: nombre → { params, cuerpo } (cuerpo ya como expresión). */
function funcionesDe(texto) {
  const t = sinComentarios(texto); const mapa = new Map();
  const re = /function\s+(\w+)\s*\(([^)]*)\)\s*\{/g; let m;
  while ((m = re.exec(t))) {
    const ab = re.lastIndex - 1; const ce = cierre(t, ab, '{', '}');
    mapa.set(m[1], { params: m[2].split(',').map((s) => s.trim()).filter(Boolean), cuerpo: expresionDe(t.slice(ab + 1, ce)) });
  }
  return mapa;
}
const norm = (s) => s.replace(/\s+/g, '');
/** Los `allow` de un bloque: [{ ops, expr }]. */
const allowsDe = (bloque) => [...sinComentarios(bloque).matchAll(/allow\s+([\w, ]+):\s*if\s+([\s\S]*?);/g)].map((m) => ({ ops: m[1].trim(), expr: m[2].trim() }));

/**
 * Documentos que puede leer `expr` (peor caso), como «coleccion/id» por su texto. Storage: `firestore.get|exists`
 * con `/databases/(default)/documents/`. Firestore: `get|exists|getAfter|existsAfter` con
 * `/databases/$(database)/documents/`, y las funciones que solo arman una ruta (ibrRutaInforme, ibrRutaVersion,
 * ibgRuta, ibrRutaConfig…) se expanden para que el mismo documento cuente una vez.
 */
function documentosCon({ acceso, prefijo }) {
  return function documentos(expr, fns, prof = 0) {
    assert.ok(prof < 40, 'recursión demasiado profunda');
    const ruta = (arg) => {
      let a = arg.trim();
      for (let n = 0; n < 20; n++) {
        const m = /^([A-Za-z_]\w*)\s*\(/.exec(a);
        if (!m || !fns.has(m[1])) break;
        const ab = m[0].length - 1; const ce = cierre(a, ab, '(', ')');
        if (ce !== a.length - 1) break;
        const f = fns.get(m[1]);
        const args = partir(a.slice(ab + 1, ce), ',');
        a = sustituir(f.cuerpo, Object.fromEntries(f.params.map((p, i) => [p, args[i]]))).trim();
      }
      return norm(a).replace(prefijo, '');
    };
    const out = new Set();
    const t = expr;
    for (let k = 0; k < t.length; k++) {
      const c = t[k];
      if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
      const fs = acceso.exec(t.slice(k));
      if (fs && !/[\w.$]/.test(t[k - 1] || '')) {
        const ab = k + fs[0].length - 1; const ce = cierre(t, ab, '(', ')');
        out.add(ruta(t.slice(ab + 1, ce)));
        k = ce; continue;
      }
      const m = /^([A-Za-z_]\w*)\s*\(/.exec(t.slice(k));
      if (!m || /[\w.$]/.test(t[k - 1] || '')) { if (m) k += m[1].length - 1; continue; }
      const ab = k + m[0].length - 1; const ce = cierre(t, ab, '(', ')');
      const args = partir(t.slice(ab + 1, ce), ',');
      if (fns.has(m[1])) {
        const f = fns.get(m[1]);
        for (const x of documentos(sustituir(f.cuerpo, Object.fromEntries(f.params.map((p, i) => [p, args[i]]))), fns, prof + 1)) out.add(x);
      }
      for (const a of args) for (const x of documentos(a, fns, prof + 1)) out.add(x);
      k = ce;
    }
    return out;
  };
}
const documentosSt = documentosCon({ acceso: /^firestore\.(get|exists)\s*\(/, prefijo: '/databases/(default)/documents/' });
const documentosFs = documentosCon({ acceso: /^(getAfter|existsAfter|get|exists)\s*\(/, prefijo: '/databases/$(database)/documents/' });

describe('4 · presupuesto de documentos por evaluación (contador transitivo, peor caso)', () => {
  const FNS_ST = funcionesDe(REGLAS_ST);
  const FNS = funcionesDe(REGLAS);
  const docsSt = (expr, fns = FNS_ST) => [...documentosSt(expr, fns)].sort();
  const docsFs = (expr, fns = FNS) => [...documentosFs(expr, fns)].sort();
  const PERFIL = 'usuarios/$(request.auth.uid)';
  const ARRANQUE = 'admins/$(request.auth.uid)';
  const CONFIG = 'informes_brigada_config/general';

  test('Storage: el contador lee bien los ayudantes de afuera (ibrEditor, hasProfile, profile, isTeamMember)', () => {
    assert.deepEqual(docsSt('ibrEditor()'), [CONFIG, PERFIL]);
    assert.deepEqual(docsSt('hasProfile()'), [PERFIL]);
    assert.deepEqual(docsSt('profile()'), [PERFIL]);
    assert.deepEqual(docsSt('isTeamMember()'), [ARRANQUE, PERFIL]);
  });

  test('Storage, bloque nuevo: bajar y subir leen 2 (perfil y configuración); listar, cambiar y borrar: nunca', () => {
    const A = allowsDe(BLOQUE_ST);
    assert.deepEqual(A.map((a) => a.ops), ['get', 'create', 'list, update, delete']);
    assert.deepEqual(docsSt(A[0].expr), [CONFIG, PERFIL]);
    assert.deepEqual(docsSt(A[1].expr), [CONFIG, PERFIL]);
    assert.equal(A[2].expr, 'false');
    // Ni isAdmin() ni isTeamMember(): sumarían /admins (3 documentos).
    assert.ok(!/\b(isAdmin|isTeamMember|adminsBootstrapValido)\s*\(/.test(sinComentarios(BLOQUE_ST)));
    assert.ok(!/firestore\.(get|exists)\(/.test(sinComentarios(BLOQUE_ST)), 'el bloque no lee Firestore por su cuenta');
  });

  test('Storage, mutación: meter isTeamMember() en la regla nueva da 3 documentos y el contador lo ve', () => {
    const ancla = "        || (hasProfile() && profile().rol == 'admin' && profile().activo == true);";
    assert.equal(REGLAS_ST.split(ancla).length, 2, 'el ancla cambió: ajuste esta prueba');
    const mut = REGLAS_ST.replace(ancla, ancla.slice(0, -1) + ' && isTeamMember();');
    const A = allowsDe(bloqueDe(mut, '// ── Resto: cerrado por defecto ──'));
    const d = docsSt(A[0].expr, funcionesDe(mut));
    assert.equal(d.length, 3, d.join(' | '));
    assert.ok(d.includes(ARRANQUE));
  });

  test('Firestore: el contador lee bien las rutas armadas por función y la base de sesión', () => {
    assert.ok(FNS.has('ibgDeVersion') && FNS.has('ibgRuta') && FNS.has('ibrRutaInforme') && FNS.has('ibrRutaVersion'));
    assert.deepEqual(docsFs('ibrEditor()'), [CONFIG, PERFIL]);
    assert.deepEqual(docsFs('isTeamMember()'), [ARRANQUE, PERFIL]);
    assert.deepEqual(docsFs('hasProfile() && isAdmin()'), [ARRANQUE, PERFIL]);
    assert.deepEqual(docsFs("get(ibrRutaInforme('x')).data.a == exists(/databases/$(database)/documents/informes_brigada/$(('x')))"), ["informes_brigada/$(('x'))"]);
  });

  test('Firestore, bloque nuevo: crear ≤ 6 (tope 10), leer ≤ 2, retirar ≤ 2, borrar 0', () => {
    const A = allowsDe(BLOQUE);
    assert.deepEqual(A.map((a) => a.ops), ['get', 'list', 'create', 'update', 'delete']);
    const cuesta = A.map((a) => docsFs(a.expr));
    assert.deepEqual(cuesta[0], [ARRANQUE, PERFIL]);
    assert.deepEqual(cuesta[1], [ARRANQUE, PERFIL]);
    assert.deepEqual(cuesta[3], [ARRANQUE, PERFIL], 'retirar: perfil (y /admins en la cuenta estática de isAdmin)');
    assert.equal(A[4].expr, 'false');
    const crear = cuesta[2];
    assert.ok(crear.length <= 6 && crear.length <= 10, crear.join(' | '));
    assert.equal(crear.length, 6, crear.join(' | '));
    for (const d of [PERFIL, ARRANQUE, CONFIG]) assert.ok(crear.includes(d), d);
    assert.ok(crear.some((d) => /^informes_brigada\/\$\(.*informeId\)+$/.test(d)), 'el informe: ' + crear.join(' | '));
    assert.ok(crear.some((d) => /^informes_brigada\/\$\(.*informeId\)+\/versiones\//.test(d)), 'su versión (get y exists cuentan una)');
    assert.ok(crear.some((d) => d.startsWith('informes_brigada_guardados/')), 'el PDF anterior (reemplazo)');
  });

  test('Firestore, mutación: una lectura de más en ibgDeVersion da 7 y la prueba la nombra', () => {
    const ancla = '        && d.titulo == inf.actividad\n';
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla cambió: ajuste esta prueba');
    const mut = REGLAS.replace(ancla, ancla + '        && exists(/databases/$(database)/documents/odt_afinia/x)\n');
    const A = allowsDe(bloqueDe(mut, 'match /informes_brigada_bin'));
    const crear = docsFs(A.find((a) => a.ops === 'create').expr, funcionesDe(mut));
    assert.equal(crear.length, 7, crear.join(' | '));
    assert.ok(crear.includes('odt_afinia/x'), 'el documento de más aparece con su nombre');
    // Y una lectura del MISMO informe con otra forma de escribirlo sigue contando una.
    const mut2 = REGLAS.replace(ancla, ancla + '        && exists(ibrRutaInforme(d.informeId))\n');
    const A2 = allowsDe(bloqueDe(mut2, 'match /informes_brigada_bin'));
    assert.equal(docsFs(A2.find((a) => a.ops === 'create').expr, funcionesDe(mut2)).length, 6);
  });
});

describe('5 · la fecha de la regla es la de Bogotá (como odtHoyBogota, ya en producción)', () => {
  test('sin timestamp.date; ibgFecha con duration.value(5, \'h\') y la tabla de 12 días', () => {
    const C = sinComentarios(BLOQUE);
    assert.ok(!/timestamp\.date/.test(C));
    const f = /function ibgFecha\(f\) \{([\s\S]*?)\n {4}\}/.exec(C);
    assert.ok(f);
    assert.match(f[1], /let t = request\.time - duration\.value\(5, 'h'\);/);
    assert.match(f[1], /\[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31\]\[int\(f\[5:7\]\) - 1\]/);
    assert.match(f[1], /<= t\.year\(\) \* 10000 \+ t\.month\(\) \* 100 \+ t\.day\(\);/);
    assert.match(C, /&& ibgFecha\(d\.fecha\)/);
    // El mismo cálculo que ya corre en producción.
    assert.match(REGLAS, /function odtHoyBogota\(\) \{\s*let t = request\.time - duration\.value\(5, 'h'\);/);
  });

  test('ibgNombre con (?s): sin él, RE2 no cruza saltos de línea con «.»', () => {
    assert.match(sinComentarios(BLOQUE), /!n\.matches\('\(\?s\)\.\*\[/);
  });
});
