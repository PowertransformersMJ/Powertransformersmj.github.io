// Facturación (99 §240): leer el HTML ORIGINAL de un generador de actas SIN ejecutarlo, reconocerlo, sacar sus datos
// privados comparándolo con el programa publicado y armar lo que se guarda. Datos INVENTADOS: ningún precio, OT,
// persona, NIT ni plantilla real (los generadores reales se prueban fuera del repo, con el arnés de fidelidad).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  GENERADORES, generadorPorId, IDS_GENERADORES, restaurarPrograma, valorSeguro, clavesDeMarcas, literalesPorForma,
  NUMEROS_TECNICOS, FECHAS_DE_NOTAS, ErrorPrograma, marca, rutasPublicadas, CDN_GENERADOR, SRI_GENERADOR, borrarAlmacenLocal, nombreGenerador
} from '../assets/js/domain/facturacion_generadores.js';
import * as dominioGeneradores from '../assets/js/domain/facturacion_generadores.js';
import { recordarPorDatos, huellaDelRecuerdo, olvidarNoRecordados, PREFIJO_RECUERDO, ORIGINAL } from '../assets/js/domain/facturacion_recuerdo.js';
import {
  extraerBloques, leerBloqueDatos, extraerDatosPrograma, extraerDatosGenerador, reconocerGenerador, generadoresPorFirma,
  prepararCarga, huellaSha256, resumenDatos, unirEstilos, ErrorCarga, TOPE_DATOS_BYTES, estadoProgramaVigente, tablaCorresponde,
  TOPE_ARCHIVO_BYTES, TOPE_ETIQUETAS
} from '../assets/js/domain/facturacion_carga.js';
import {
  CONTEXTOS, claseDe, leerTablaMarcas, tokensCss, contextosCss, mismaFormaCss, ErrorContexto, TOPE_VALOR
} from '../assets/js/domain/facturacion_marcas.js';
import { estadoGenerador, tamano, fechaHora, tituloGenerador } from '../assets/js/ui/facturacion/app.js';
import {
  valoresPublicados, numerarNuevos, mensajeSinUso, lasMarcas, comoPalabra, sanear, diffLineas, palabrasNuevas, lugaresPerdidos, decisiones
} from '../scripts/facturacion-programa.mjs';
import { descargarBabel, INTENTOS_DESCARGA, COPIA_BABEL } from '../scripts/facturacion-babel.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
/**
 * Tope de tiempo de las pruebas de «no se cuelga» (99 §240): atrapa la explosión que se quiso evitar (sin los topes, el
 * peor archivo armado tardaba 36,8 s) sin fallar porque el computador o la CI estén cargados (lo normal son décimas).
 */
const TOPE_MS = 8000;
/** Una tabla de marcas como la de marcas.json (99 §240), para un programa y unos estilos inventados. */
const tablaDe = (programa, estilos, marcasP, marcasE = {}, tipos = {}) => leerTablaMarcas({
  generador: 'x', programa: { sha256: sha(programa), marcas: marcasP }, estilos: { sha256: sha(estilos), marcas: marcasE }, tipos
});
const evaluar = (bloque) => { const window = {}; new Function('window', bloque)(window); return window.APP_DATA; };

// 99 §240 r4: como los ejemplos «Ej. …» de los campos Zona y Municipio (los 2 con los mismos 60 caracteres a cada lado;
// lo distinto, la etiqueta, está más lejos) y el de Departamento, que cierra la fila. Valores INVENTADOS.
const campo = (etiqueta, k, despues) => `      <label>${etiqueta}</label>\n      <input type="text" onChange={e => poner(e.target.value.toUpperCase())}\n`
  + `             placeholder="Ej. __SGM_DATO_${k}__..."/>\n    </div>\n${despues}`;
const SIGUE = '    <div className="campo" style={{marginBottom: 0}}>\n';
const FIN_FILA = '  </div>\n\n  <div className="fila" style={{marginBottom: 14}}>\n' + SIGUE;
const PUB_CAMPOS = '<div className="fila">\n' + SIGUE + campo('Zona', '01', SIGUE) + campo('Departamento', '02', FIN_FILA)
  + campo('Municipio', '03', SIGUE) + '      <label>Código</label>\n    </div>\n  </div>\n';
const M_CAMPOS = { '01': ['jsx-atributo'], '02': ['jsx-atributo'], '03': ['jsx-atributo'] };
const V_CAMPOS = { '01': 'NORTE FICTICIO, SUR FICTICIO', '02': 'ESTADO UNO, ESTADO DOS', '03': 'PUEBLO UNO, PUEBLO DOS' };
const ORIG_CAMPOS = restaurarPrograma(PUB_CAMPOS, V_CAMPOS, M_CAMPOS);

describe('catálogo de los 7 generadores', () => {
  test('los 7 ids pedidos, con contrato y firma; rutas públicas por id', () => {
    assert.deepEqual(IDS_GENERADORES, ['applus', 'cdm-g1', 'tys-g2', 'tys-g3', 'moto', 'pls-rco', 'aceite-cidet-cdm']);
    for (const g of GENERADORES) {
      assert.match(g.contrato, /^41\d{8}$/, g.id);
      assert.ok(g.firma.length >= 1 && g.claves.length >= 4, g.id);
      assert.ok(g.firma.some((f) => f.includes(g.contrato)), 'la firma incluye su contrato: ' + g.id);
    }
    assert.equal(generadorPorId('nada'), null);
    assert.deepEqual(rutasPublicadas('moto'), { programa: 'assets/facturacion/moto/app.jsx', estilos: 'assets/facturacion/moto/estilos.css', marcas: 'assets/facturacion/moto/marcas.json' });
    assert.equal(CDN_GENERADOR.length, 5);
    for (const u of CDN_GENERADOR) assert.match(u, /^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/[a-z-]+\/\d+\.\d+\.\d+\//);
    // Cada librería con su huella SRI (99 §240, revisión de seguridad: la página tiene la sesión del administrador).
    for (const u of CDN_GENERADOR) assert.match(SRI_GENERADOR[u] || '', /^sha(384|512)-[A-Za-z0-9+/]{60,}={0,2}$/, u);
    assert.equal(Object.keys(SRI_GENERADOR).length, 5);
  });
  test('el localStorage que usa un programa (solo Aceite) se borra; sin almacén o si lanza, no falla', () => {
    const borradas = [];
    const almacen = { removeItem: (k) => borradas.push(k) };
    borrarAlmacenLocal(almacen, 'applus');
    assert.deepEqual(borradas, []);
    borrarAlmacenLocal(almacen, 'aceite-cidet-cdm');
    assert.deepEqual(borradas, ['actaAnalisisAceite.contrato.v2']);
    borrarAlmacenLocal(almacen);
    assert.deepEqual(borradas, ['actaAnalisisAceite.contrato.v2', 'actaAnalisisAceite.contrato.v2']);
    borrarAlmacenLocal(null);
    borrarAlmacenLocal({ removeItem: () => { throw new Error('bloqueado'); } });
    const nota = generadorPorId('aceite-cidet-cdm').nota;
    assert.match(nota, /quedan guardados en este navegador desde que abre el generador/, 'dice que se guardan al abrir, aunque no se cambien');
    assert.match(nota, /después de cerrar sesión/, 'y que siguen tras cerrar sesión');
    assert.match(nota, /original con otros datos del contrato u otros textos fijos del acta, o si cambia el programa del generador, arranca con los del archivo/);
    assert.match(nota, /solo trae transformadores u OT nuevas, lo recordado se mantiene/);
    assert.match(nota, /dato que deje vacío vuelve a salir con el del archivo/);
  });
  test('cada firma reconoce a UNO solo (un programa con la firma de dos no se reconoce)', () => {
    for (const g of GENERADORES) assert.deepEqual(generadoresPorFirma('// ' + g.firma.join('\n// ')), [g.id]);
    const dos = GENERADORES[0].firma.join(' ') + GENERADORES[1].firma.join(' ');
    assert.equal(reconocerGenerador(dos), null);
  });
});

// 99 §240.10: Aceite RECUERDA los datos del contrato del paso 3 (decisión del Ingeniero), atados a los datos del contrato
// (las marcas) y al programa publicado.
describe('lo que un generador recuerda en el navegador (99 §240.10)', () => {
  const ACEITE = generadorPorId('aceite-cidet-cdm');
  const APPLUS = generadorPorId('applus');
  const CLAVE = 'actaAnalisisAceite.contrato.v2';
  // Huellas NO periódicas (sus 16 primeras cifras no son las últimas): así queda fijado qué cifras van en la clave.
  const h = (s) => createHash('sha256').update(s).digest('hex');
  const H1 = h('datos 1');
  const H2 = h('datos 2');
  const H3 = h('datos 3');
  const deDatos = (huella, id = ACEITE.id, clave = CLAVE) => `${PREFIJO_RECUERDO}${id}.${huella.slice(0, 16)}.${clave}`;
  // Un «Storage» de mentira como el del navegador: TODOS sus métodos y `length` en el prototipo; en la instancia, solo
  // el almacén. Dos páginas abiertas comparten el MISMO almacén (`mapa`), cada una con SU prototipo (cada ventana el suyo).
  const nuevoProto = () => ({
    getItem(k) { return this.mapa.has(String(k)) ? this.mapa.get(String(k)) : null; },
    setItem(k, v) { this.mapa.set(String(k), String(v)); },
    removeItem(k) { this.mapa.delete(String(k)); },
    key(i) { return [...this.mapa.keys()][i] ?? null; },
    get length() { return this.mapa.size; }
  });
  const nuevoAlmacen = (proto, mapa = new Map()) => Object.assign(Object.create(proto), { mapa });
  /** Otra apertura del generador: página nueva (prototipo nuevo) sobre el MISMO almacén. */
  const abrir = (mapa, huella, gen = ACEITE) => {
    const proto = nuevoProto();
    const almacen = nuevoAlmacen(proto, mapa);
    return { almacen, proto, desviado: recordarPorDatos({ almacen, proto, gen, huella }) };
  };

  test('solo Aceite recuerda; en todos «recuerda» es booleano', () => {
    assert.deepEqual(GENERADORES.filter((g) => g.recuerda === true).map((g) => g.id), [ACEITE.id]);
    for (const g of GENERADORES) assert.equal(typeof g.recuerda, 'boolean', g.id);
  });

  test('G-006 (3): lo nuevo vive en un archivo NUEVO; el catálogo publicado no gana exportaciones', () => {
    for (const n of ['recordarPorDatos', 'recordarPorVersion', 'huellaDelRecuerdo', 'olvidarNoRecordados', 'limpiarRecuerdo',
      'PREFIJO_RECUERDO', 'clavesConPrefijo']) {
      assert.equal(n in dominioGeneradores, false, n);
    }
  });

  test('huellaDelRecuerdo depende de los valores de las marcas y del programa; no del orden de las claves', async () => {
    const base = await huellaDelRecuerdo({ '01': 'uno', '02': 'dos' }, 'programa');
    assert.match(base, /^[0-9a-f]{64}$/);
    assert.equal(await huellaDelRecuerdo({ '02': 'dos', '01': 'uno' }, 'programa'), base, 'el orden de las claves no importa');
    assert.notEqual(await huellaDelRecuerdo({ '01': 'uno', '02': 'otro' }, 'programa'), base, 'otro dato del contrato: otra huella');
    assert.notEqual(await huellaDelRecuerdo({ '01': 'uno', '02': 'dos', '03': 'tres' }, 'programa'), base);
    assert.notEqual(await huellaDelRecuerdo({ '01': 'uno', '02': 'dos' }, 'programa corregido'), base, 'otro programa: otra huella');
    assert.notEqual(await huellaDelRecuerdo({ '01': 'uno', '02': 'dos"],["x' }, 'programa'),
      await huellaDelRecuerdo({ '01': 'uno', '02': 'dos', x: '' }, 'programa'), 'sin choques por armar el texto');
    assert.equal(await huellaDelRecuerdo(null, 'p'), await huellaDelRecuerdo({}, 'p'));
  });

  test('lo que el programa lee y escribe con su clave va a la de ESA huella; las demás claves y el sessionStorage, igual', () => {
    const proto = nuevoProto();
    const { removeItem } = proto;
    const local = nuevoAlmacen(proto);
    const sesion = nuevoAlmacen(proto);
    local.mapa.set(CLAVE, '{"nit":"de antes"}');                    // la clave propia, si quedó de algo
    local.mapa.set(deDatos(H1), '{"nit":"de otros datos"}');
    local.mapa.set(deDatos(H2, ACEITE.id, 'actaAnalisisAceite.contrato.v1'), 'de una clave que el programa ya no usa');
    local.mapa.set(deDatos(H1, 'applus', 'x'), 'de otro generador');
    local.mapa.set('otra.clave', 'de otra página');
    assert.equal(recordarPorDatos({ almacen: local, proto, gen: ACEITE, huella: H2 }), true);
    assert.equal(proto.removeItem, removeItem, 'removeItem NO se desvía');
    assert.equal(local.mapa.has(deDatos(H1)), false, 'lo de otra huella se borra');
    assert.equal(local.mapa.has(deDatos(H2, ACEITE.id, 'actaAnalisisAceite.contrato.v1')), false, 'y lo de una clave que ya no se usa, aunque sea de esta huella');
    assert.equal(local.mapa.get(deDatos(H1, 'applus', 'x')), 'de otro generador', 'lo de otro generador no se toca');
    assert.equal(local.getItem(CLAVE), null, 'ni la clave propia ni otra huella se cuelan: arranca con los datos cargados');
    local.setItem(CLAVE, '{"nit":"cambiado"}');
    assert.equal(local.mapa.get(deDatos(H2)), '{"nit":"cambiado"}', 'con las 16 PRIMERAS cifras de la huella');
    assert.equal(local.mapa.get(CLAVE), '{"nit":"de antes"}', 'la clave propia no se escribe');
    assert.equal(local.getItem(CLAVE), '{"nit":"cambiado"}');
    assert.equal(local.getItem('otra.clave'), 'de otra página');
    local.setItem('otra.clave', 'x');
    assert.equal(local.mapa.get('otra.clave'), 'x');
    sesion.setItem(CLAVE, 'de la sesión');
    assert.equal(sesion.mapa.get(CLAVE), 'de la sesión', 'otro almacén (sessionStorage) no se desvía');
    assert.equal(sesion.getItem(CLAVE), 'de la sesión');
    // Al cerrar, SGM borra la clave propia… y lo recordado se queda (por el removeItem DEL PROTOTIPO, como en el navegador).
    borrarAlmacenLocal(local, ACEITE.id);
    borrarAlmacenLocal(local);
    assert.equal(local.mapa.has(CLAVE), false);
    assert.equal(local.mapa.get(deDatos(H2)), '{"nit":"cambiado"}');
  });

  test('con la MISMA huella lo recuerda; con otra (otros datos del contrato u otro programa), arranca con los del archivo', () => {
    const mapa = new Map();
    abrir(mapa, H1).almacen.setItem(CLAVE, 'firmante cambiado');
    assert.equal(abrir(mapa, H1).almacen.getItem(CLAVE), 'firmante cambiado', 'misma huella: lo recuerda');
    assert.equal(abrir(mapa, H2).almacen.getItem(CLAVE), null, 'otra huella: arranca con los del archivo');
    assert.equal(mapa.has(deDatos(H1)), false, 'y lo de la huella vieja se borra');
  });

  test('cargar un original que solo trae OT nuevas NO olvida (la huella no mira las listas)', async () => {
    const extra = { '02': 'C.C. inventada', '03': 'Firmante inventado' };
    const programa = 'const CONTRATO_DEFAULT = { firmanteCC: "__SGM_DATO_02__" };';
    const mapa = new Map();
    abrir(mapa, await huellaDelRecuerdo(extra, programa)).almacen.setItem(CLAVE, 'firmante cambiado');
    // Un original con otras OT y otros transformadores: APP_DATA cambia (y su huella de datos), las marcas no.
    assert.equal(abrir(mapa, await huellaDelRecuerdo({ ...extra }, programa)).almacen.getItem(CLAVE), 'firmante cambiado');
    // Un original con OTRO firmante: arranca con el del archivo.
    assert.equal(abrir(mapa, await huellaDelRecuerdo({ ...extra, '03': 'Otro firmante' }, programa)).almacen.getItem(CLAVE), null);
  });

  test('una pestaña que sigue abierta con los datos viejos no tapa lo de los nuevos', () => {
    const mapa = new Map();
    const vieja = abrir(mapa, H1).almacen;
    const nueva = abrir(mapa, H2).almacen;
    nueva.setItem(CLAVE, 'de los datos nuevos');
    vieja.setItem(CLAVE, 'escrito después en la pestaña vieja');
    assert.equal(nueva.getItem(CLAVE), 'de los datos nuevos');
    assert.equal(abrir(mapa, H2).almacen.getItem(CLAVE), 'de los datos nuevos', 'la próxima apertura tampoco ve lo de la vieja');
    assert.equal(mapa.has(deDatos(H1)), false, 'y lo de la vieja se borra al abrir');
  });

  test('desviar dos veces no desvía sobre lo desviado: guarda SIEMPRE la función original', () => {
    const proto = nuevoProto();
    const { getItem, setItem } = proto;
    const local = nuevoAlmacen(proto);
    recordarPorDatos({ almacen: local, proto, gen: ACEITE, huella: H1 });
    recordarPorDatos({ almacen: local, proto, gen: ACEITE, huella: H2 });
    assert.equal(proto.getItem[ORIGINAL], getItem, 'la de getItem es la original, no la primera envoltura');
    assert.equal(proto.setItem[ORIGINAL], setItem);
    local.setItem(CLAVE, 'x');
    assert.deepEqual([...local.mapa.keys()], [deDatos(H2)]);
  });

  test('NO desvía (y olvida, como antes) si el generador no recuerda o viene de un catálogo viejo, sin almacén, con huella ilegible o si el navegador no deja; nunca lanza', () => {
    const proto = nuevoProto();
    const { getItem, setItem } = proto;
    const local = nuevoAlmacen(proto);
    assert.equal(recordarPorDatos({ almacen: local, proto, gen: APPLUS, huella: H1 }), false);
    const { recuerda: _r, ...aceiteViejo } = ACEITE;               // el catálogo de antes, en la caché: sin «recuerda»
    for (const gen of [aceiteViejo, { ...ACEITE, recuerda: 'sí' }, { ...ACEITE, recuerda: 1 }, { ...ACEITE, almacenLocal: [] }, null]) {
      assert.equal(recordarPorDatos({ almacen: local, proto, gen, huella: H1 }), false, JSON.stringify(gen && gen.recuerda));
    }
    assert.equal(recordarPorDatos({ almacen: null, proto, gen: ACEITE, huella: H1 }), false);
    assert.equal(recordarPorDatos({ almacen: local, proto: null, gen: ACEITE, huella: H1 }), false);
    assert.equal(recordarPorDatos(), false);
    for (const malo of ['abc', H1.toUpperCase(), H1 + '0', '', null, undefined, 123]) {
      assert.equal(recordarPorDatos({ almacen: local, proto, gen: ACEITE, huella: malo }), false, String(malo));
    }
    assert.equal(proto.getItem, getItem);
    assert.equal(proto.setItem, setItem);
    // El navegador no deja cambiar el prototipo: no queda nada a medias.
    const congelado = Object.freeze(nuevoProto());
    assert.equal(recordarPorDatos({ almacen: nuevoAlmacen(congelado), proto: congelado, gen: ACEITE, huella: H1 }), false);
    // Deja cambiar getItem pero no setItem: getItem vuelve a como estaba.
    const medio = nuevoProto();
    const getMedio = medio.getItem;
    Object.defineProperty(medio, 'setItem', { value: medio.setItem, writable: false });
    assert.equal(recordarPorDatos({ almacen: nuevoAlmacen(medio), proto: medio, gen: ACEITE, huella: H1 }), false);
    assert.equal(medio.getItem, getMedio, 'no queda leyendo de una clave y escribiendo en otra');
    // Un almacén que lanza al recorrerlo no impide desviar.
    const raro = nuevoProto();
    Object.defineProperty(raro, 'key', { value() { throw new Error('bloqueado'); } });
    assert.equal(recordarPorDatos({ almacen: nuevoAlmacen(raro), proto: raro, gen: ACEITE, huella: H1 }), true);
  });

  test('si un generador deja de recordar (recuerda: false), olvida todo lo suyo: al abrirlo y al entrar a Facturación', () => {
    const mapa = new Map([[deDatos(H1), 'recordado'], [deDatos(H2), 'otro'], [deDatos(H1, 'applus', 'x'), 'de applus'],
      [deDatos(H1, 'applus-otro', 'x'), 'de un id que empieza igual'], ['otra.clave', 'ajena']]);
    const { almacen, proto, desviado } = abrir(mapa, H1, { ...ACEITE, recuerda: false });
    assert.equal(desviado, false);
    assert.equal(almacen.getItem(CLAVE), null);
    assert.equal(proto.getItem[ORIGINAL], undefined, 'sin desvío');
    assert.equal(mapa.has(deDatos(H1)) || mapa.has(deDatos(H2)), false, 'al abrirlo: todo lo de Aceite se va');
    olvidarNoRecordados(nuevoAlmacen(nuevoProto(), mapa), GENERADORES);
    assert.deepEqual([...mapa.keys()].sort(), [deDatos(H1, 'applus-otro', 'x'), 'otra.clave'].sort(), 'al entrar: lo de applus (no recuerda) se va');
    // Lo de un generador que recuerda, o de uno sin «recuerda» (catálogo viejo), no se toca. Nunca lanza.
    mapa.set(deDatos(H3), 'recordado de Aceite');
    mapa.set(deDatos(H3, 'moto', 'x'), 'de moto');
    const { recuerda: _r, ...motoViejo } = generadorPorId('moto');
    olvidarNoRecordados(nuevoAlmacen(nuevoProto(), mapa), [ACEITE, motoViejo]);
    assert.equal(mapa.get(deDatos(H3)), 'recordado de Aceite');
    assert.equal(mapa.get(deDatos(H3, 'moto', 'x')), 'de moto');
    olvidarNoRecordados(null, GENERADORES);
    olvidarNoRecordados(nuevoAlmacen(nuevoProto(), mapa), null);
    const pRaro = nuevoProto();
    Object.defineProperty(pRaro, 'length', { get() { throw new Error('bloqueado'); } });
    olvidarNoRecordados(nuevoAlmacen(pRaro), GENERADORES);
  });
});

describe('leerBloqueDatos: el literal de APP_DATA sin evaluar', () => {
  const BLOQUE = String.raw`
// Auto-generado. comentario con { llaves } y "comillas"
/* bloque
   de comentario */
window.APP_DATA = {
  catalogo: [{"id": 1, "desc": "Ítem ficticio “A”", "unidad": 'UND', "precio": 2.0}, {id: 2, desc: 'con \'comilla\' y \\ barra', precio: 1e3,},],
  ots: [{matricula: "TX-1", ot: "OT-FICTICIA", mva: -3.5, sn: .5}],
  'clave con espacio': null, 3: true, vacio: {}, lista: [],
  escapes: "a\nb\tc á \x41 \u{1F600} fin\
siguiente",
  templateB64: "QUJDRA==",
};
// cola
`;
  test('lee claves sin comillas, comillas simples, escapes, comas finales y comentarios; igual que evaluarlo', () => {
    const v = leerBloqueDatos(BLOQUE);
    assert.deepEqual(v, evaluar(BLOQUE));
    assert.deepEqual(Object.keys(v), Object.keys(evaluar(BLOQUE)), 'mismo orden de claves');
    assert.equal(v.catalogo[1].desc, "con 'comilla' y \\ barra");
    assert.equal(v.escapes, 'a\nb\tc á A 😀 finsiguiente');
    assert.deepEqual(JSON.parse(JSON.stringify(v)), v, 'es JSON exacto');
  });
  test('fin de línea de Windows', () => {
    assert.deepEqual(leerBloqueDatos(BLOQUE.replace(/\n/g, '\r\n')), evaluar(BLOQUE));
  });
  const NIEGA = {
    'una llamada': 'window.APP_DATA = { a: f() };',
    'una suma': 'window.APP_DATA = { a: 1 + 2 };',
    'una plantilla': 'window.APP_DATA = { a: `x` };',
    'undefined': 'window.APP_DATA = { a: undefined };',
    'NaN': 'window.APP_DATA = { a: NaN };',
    'infinito': 'window.APP_DATA = { a: 1e999 };',
    'menos cero': 'window.APP_DATA = { a: -0 };',
    '__proto__': 'window.APP_DATA = { __proto__: { a: 1 } };',
    'lista con huecos': 'window.APP_DATA = { a: [1,,2] };',
    'otra instrucción': 'window.APP_DATA = { a: 1 }; alert(1);',
    'sin window.APP_DATA': 'var APP_DATA = { a: 1 };',
    'no es objeto': 'window.APP_DATA = [1];',
    'texto sin cerrar': 'window.APP_DATA = { a: "abc };',
    'salto en un texto': 'window.APP_DATA = { a: "a\nb" };',
    'escape octal': String.raw`window.APP_DATA = { a: "\1" };`,
    'comentario sin cerrar': 'window.APP_DATA = { a: 1 /* };',
    'número con letras': 'window.APP_DATA = { a: 12px };',
    'variable': 'window.APP_DATA = { a: b };'
  };
  for (const [que, bloque] of Object.entries(NIEGA)) {
    test('NIEGA ' + que, () => assert.throws(() => leerBloqueDatos(bloque), ErrorCarga));
  }
  test('el error dice dónde (línea y columna), sin copiar el contenido', () => {
    assert.throws(() => leerBloqueDatos('window.APP_DATA = {\n  a: f()\n};'), /línea 2, columna \d+/);
  });
});

describe('extraerBloques', () => {
  const html = (extra = '') => `<!DOCTYPE html><html><head><title>Generador de prueba</title><style>a{color:red}</style>${extra}</head><body>
<script id="app-data">window.APP_DATA = { a: 1 };</script>
<script type="text/babel" id="app-code">const x = 1;</script></body></html>`;
  test('separa datos, programa, estilos y título', () => {
    const b = extraerBloques(html('<style id="dos">b{}</style>'));
    assert.equal(b.datos, 'window.APP_DATA = { a: 1 };');
    assert.equal(b.programa, 'const x = 1;');
    assert.deepEqual(b.estilos, ['a{color:red}', 'b{}']);
    assert.equal(unirEstilos(b.estilos), 'a{color:red}\nb{}');
    assert.equal(b.titulo, 'Generador de prueba');
  });
  test('NIEGA sin bloque de datos, sin programa o con dos', () => {
    assert.throws(() => extraerBloques('<html></html>'), ErrorCarga);
    assert.throws(() => extraerBloques(html('<script id="app-data">window.APP_DATA={}</script>')), ErrorCarga);
    assert.throws(() => extraerBloques(html().replace('text/babel', 'text/javascript')), ErrorCarga);
  });
  test('99 §240: un archivo armado con muchas etiquetas sin cerrar se niega RÁPIDO (no cuelga la pestaña)', () => {
    assert.ok(TOPE_ARCHIVO_BYTES <= 4 * 1024 * 1024, 'el tope del archivo no deja pasar archivos enormes');
    const muchas = '<script id="app-data">'.repeat(Math.floor(TOPE_ARCHIVO_BYTES / 22));
    let t0 = performance.now();
    assert.throws(() => extraerBloques(muchas), ErrorCarga);
    assert.ok(performance.now() - t0 < TOPE_MS, 'muchas etiquetas: menos de 8 s');
    // Justo bajo el tope de etiquetas, repartidas en el tamaño máximo y sin cerrar ni el «>».
    const n = TOPE_ETIQUETAS - 1;
    const seg = Math.floor(TOPE_ARCHIVO_BYTES / n);
    let h = '';
    for (let i = 0; i < n; i++) h += (i % 2 ? '<script id="app-data" ' : '<style ') + 'a'.repeat(seg - 30);
    t0 = performance.now();
    assert.throws(() => extraerBloques(h), ErrorCarga);
    assert.ok(performance.now() - t0 < TOPE_MS, 'etiquetas sin cerrar repartidas: menos de 8 s');
  });
});

describe('marcas con contexto (99 §240): clases, tabla y estilos', () => {
  // Valores hostiles propios de cada contexto: cada uno cierra su lugar o lo vuelve programa.
  const HOSTILES = {
    'js-comilla-simple': ["x' + alert(1) + '", 'a\\', 'a\nb'],
    'js-comilla-doble': ['x" + alert(1) + "', 'a\\', 'a b'],
    'js-plantilla': ['a`+alert(1)+`', '${alert(1)}', 'a\\', 'a$b'],
    'jsx-texto': ['{alert(1)}', '<img src=x onerror=alert(1)>', 'a}b', 'a>b'],
    'jsx-atributo': ['x" onClick={alert}', "x' y", '{alert(1)}', 'a<b'],
    'js-comentario-bloque': ['*/alert(1)/*', 'a*b', 'a/b'],
    'js-comentario-linea': ['a\nalert(1)', 'a\ralert(1)', 'a alert(1)', 'a alert(1)'],
    'js-regex': ['1/,x(),/x', 'a(b)', 'a/b', 'a|b', 'a\\'],
    'js-nombre': ['a;alert(1);b', 'a b', 'a.b', 'a-b', '1a', 'a㈠', 'a²', '_a', '$a', '__proto__', 'a$'],
    'css-comentario': ['*/ body{display:none} /*', 'a*b', 'a<b']
  };
  test('cada contexto NIEGA lo que lo cierra (sus «cierres») y sus valores hostiles; ninguno admite saltos ni controles', () => {
    for (const [c, def] of Object.entries(CONTEXTOS)) {
      for (const ch of def.cierres) assert.equal(valorSeguro('a' + ch + 'b', [c]), false, `${c} admite ${JSON.stringify(ch)}`);
      for (const h of HOSTILES[c]) assert.equal(valorSeguro(h, [c]), false, `${c}: ${JSON.stringify(h)}`);
      for (const ch of ['\n', '\r', '\t', '\u0000', '\u001b', ' ', ' ', '\u0085', '­']) assert.equal(valorSeguro('a' + ch + 'b', [c]), false, `${c} admite U+${ch.codePointAt(0).toString(16)}`);
      assert.equal(valorSeguro('', [c]), false);
      assert.equal(valorSeguro('a'.repeat(TOPE_VALOR + 1), [c]), false);
    }
    assert.deepEqual(Object.keys(HOSTILES).sort(), Object.keys(CONTEXTOS).sort(), 'cada contexto con sus hostiles');
  });
  test('la base de siempre cabe en todos (salvo «nombre»: un identificador); los extra, solo donde hacen falta', () => {
    for (const c of Object.keys(CONTEXTOS)) {
      if (c === 'js-nombre') { assert.equal(valorSeguro('Ñandú2', [c]), true); continue; }
      for (const v of ['Ñandú Pérez de la A.', '12.345.678-9', 'Firma uno · dos', 'MANTENIMIENTO, ACCIONES Y PRUEBAS.']) assert.equal(valorSeguro(v, [c]), true, `${c}: ${v}`);
    }
    // «/» (matrículas y fechas inventadas): plantilla, atributo JSX, comentario de línea y cadena entre comillas dobles
    // (frases de alcance: «66/110», «Y/O»); no en comillas simples, texto JSX, comentarios de bloque ni expresiones regulares.
    for (const c of ['js-plantilla', 'jsx-atributo', 'js-comentario-linea', 'js-comilla-doble']) assert.equal(valorSeguro('T9-Z/Z-QQQ 09/09/1999', [c]), true, c);
    for (const c of ['js-comilla-simple', 'jsx-texto', 'js-comentario-bloque', 'js-regex', 'css-comentario']) assert.equal(valorSeguro('a/b', [c]), false, c);
    // «(», «)» y «'» (frases de alcance inventadas como «ANALISIS DE XYZ'S (GRUPO 9)»): SOLO entre comillas dobles.
    assert.equal(valorSeguro("ANALISIS DE XYZ'S (GRUPO 9) 99/999 KV", ['js-comilla-doble']), true);
    for (const c of Object.keys(CONTEXTOS).filter((x) => x !== 'js-comilla-doble')) {
      for (const ch of ['(', ')', "'"]) assert.equal(valorSeguro('a' + ch + 'b', [c]), false, `${c} admite ${ch}`);
    }
    // «–» solo en una plantilla; «\.» solo en una expresión regular.
    assert.equal(valorSeguro('SSEE UNO – SSEE DOS', ['js-plantilla']), true);
    assert.equal(valorSeguro('SSEE UNO – SSEE DOS', ['js-comentario-linea']), false);
    assert.equal(valorSeguro('9\\.999,00', ['js-regex']), true);
    for (const c of Object.keys(CONTEXTOS).filter((x) => x !== 'js-regex')) assert.equal(valorSeguro('9\\.999', [c]), false, c);
  });
  test('una marca en varios lugares: la clase es la INTERSECCIÓN (y sin contextos conocidos, nada cabe)', () => {
    assert.equal(valorSeguro('T9-Z/Z-QQQ', ['js-plantilla', 'jsx-atributo']), true);
    assert.equal(valorSeguro('T9-Z/Z-QQQ', ['js-plantilla', 'js-comilla-simple']), false);
    assert.equal(valorSeguro('Nombre', ['js-nombre', 'js-comilla-simple', 'js-comentario-linea']), true);
    assert.equal(valorSeguro('Nombre Dos', ['js-nombre', 'js-comilla-simple']), false);
    assert.equal(valorSeguro('a\\.b', ['js-regex', 'js-plantilla']), false);
    for (const malo of [undefined, [], ['inventado'], ['js-plantilla', 'otro'], 'js-plantilla']) assert.equal(claseDe(malo), null);
    assert.equal(valorSeguro('abc', []), false);
    assert.equal(valorSeguro('abc'), false);
  });
  test('leerTablaMarcas: valida la forma y el generador', () => {
    const ok = { generador: 'moto', programa: { sha256: 'a'.repeat(64), marcas: { '01': ['jsx-texto'] } }, estilos: { sha256: 'b'.repeat(64), marcas: {} }, tipos: { '01': 'acta' } };
    const t = leerTablaMarcas(JSON.stringify(ok), 'moto');
    assert.deepEqual(t.programa.marcas, { '01': ['jsx-texto'] });
    assert.equal(t.tipos['01'], 'acta');
    assert.throws(() => leerTablaMarcas(JSON.stringify(ok), 'applus'), ErrorContexto);
    assert.throws(() => leerTablaMarcas('{', 'moto'), ErrorContexto);
    for (const malo of [
      { ...ok, programa: { ...ok.programa, marcas: { '01': ['inventado'] } } },
      { ...ok, programa: { ...ok.programa, marcas: { 'x1': ['jsx-texto'] } } },
      { ...ok, programa: { ...ok.programa, marcas: { '01': [] } } },
      { ...ok, programa: { ...ok.programa, sha256: 'z' } },
      { ...ok, estilos: null },
      { ...ok, tipos: { '01': 'otro' } }
    ]) assert.throws(() => leerTablaMarcas(JSON.stringify(malo), 'moto'), ErrorContexto);
  });
  test('99 §240: el nombre admite lo que JavaScript acepta en un identificador (sin «_» ni «$» al empezar)', () => {
    for (const v of ['Ñandú2', 'ǅǈǋﬀｱ', 'abc_def', 'X9']) assert.equal(valorSeguro(v, ['js-nombre']), true, v);
  });
  test('99 §240: con «js-nombre» la clase es la de un nombre (no la intersección) y no admite NINGÚN cierre de otro contexto', () => {
    const todos = new Set(Object.values(CONTEXTOS).flatMap((d) => [...d.cierres]));
    for (const ch of todos) assert.equal(/\p{ID_Continue}/u.test(ch), false, `\\p{ID_Continue} admite ${JSON.stringify(ch)}`);
    for (const c of Object.keys(CONTEXTOS).filter((x) => x !== 'js-nombre')) {
      assert.equal(claseDe(['js-nombre', c]).nombre, true, c);
      for (const ch of todos) assert.equal(valorSeguro('a' + ch + 'b', ['js-nombre', c]), false, `js-nombre + ${c} admite ${JSON.stringify(ch)}`);
      assert.equal(valorSeguro('Nombre_Ficticio9', ['js-nombre', c]), true, c);
    }
  });
  test('99 §240: estilos con url( sin comillas o una «\\» fuera de una cadena: no se publican (no se adivina el lugar)', () => {
    assert.throws(() => contextosCss('a{background:url(x/*__SGM_DATO_01__*/.png)}'), /url\( sin comillas/);
    assert.throws(() => contextosCss('a{b:URL( x)} /* __SGM_DATO_01__ */'), /url\( sin comillas/);
    assert.throws(() => contextosCss('.a\\/* __SGM_DATO_01__ */ {}'), /fuera de una cadena/);
    assert.deepEqual(contextosCss('a{background:url("x.png")} b{c:url( \'y\' )} /* __SGM_DATO_01__ */ d{content:"\\\\"}'), { '01': ['css-comentario'] });
  });
  test('estilos: tokens, contexto de cada marca (solo comentarios) y misma forma', () => {
    const css = '/* nota __SGM_DATO_01__ */ a{content:"x"} .b{grid-column:2/3}';
    assert.deepEqual(tokensCss(css).map((x) => x.tipo).slice(0, 4), ['comentario', 'espacio', 'palabra', 'signo:{']);
    assert.deepEqual(contextosCss(css), { '01': ['css-comentario'] });
    assert.throws(() => contextosCss('a{color:__SGM_DATO_02__}'), ErrorContexto);
    assert.throws(() => contextosCss('a{content:"__SGM_DATO_02__"}'), ErrorContexto);
    assert.equal(mismaFormaCss(css, css.replace('__SGM_DATO_01__', 'Persona Ficticia')), true);
    assert.equal(mismaFormaCss(css, css.replace('__SGM_DATO_01__', '*/ body{display:none} /*')), false);
  });
});

describe('marcas de datos: restaurar y extraer (cada una con su clase)', () => {
  const PUB = [
    "const FIRM = { nombre: '__SGM_DATO_01__', doc: '__SGM_DATO_02__' };",
    'const marcaXml = `<w:t>__SGM_DATO_02__</w:t>`;',
    'const re = /\\$__SGM_DATO_03__/;',
    '<dd>__SGM_DATO_04__</dd> // comentario con __SGM_DATO_01__ (fin del bloque)'
  ].join('\n');
  // La tabla que derivaría el analizador (la prueba estática lo comprueba con Babel en los 7 programas reales).
  const MARCAS = { '01': ['js-comilla-simple', 'js-comentario-linea'], '02': ['js-comilla-simple', 'js-plantilla'], '03': ['js-regex'], '04': ['jsx-texto'] };
  const VALORES = { '01': 'Persona Ficticia de Prueba', '02': '9.999.999', '03': '1\\.234\\.567,00', '04': 'NIT FICTICIO 1' };
  const ORIG = restaurarPrograma(PUB, VALORES, MARCAS);
  const extraer = (o, p = PUB, op = {}) => extraerDatosPrograma(o, p, { marcas: MARCAS, ...op });

  test('restaurar pone cada valor tal cual en su marca (también las repetidas)', () => {
    assert.ok(ORIG.includes("nombre: 'Persona Ficticia de Prueba'"));
    assert.ok(ORIG.includes('<w:t>9.999.999</w:t>'));
    assert.ok(ORIG.includes('/\\$1\\.234\\.567,00/'));
    assert.ok(!/__SGM_DATO_/.test(ORIG));
    assert.deepEqual(clavesDeMarcas(PUB), ['01', '02', '03', '04']);
  });
  test('restaurar NIEGA si falta un valor, si la marca no tiene lugar en la tabla o si el valor no cabe en SU clase', () => {
    assert.throws(() => restaurarPrograma(PUB, { ...VALORES, '04': undefined }, MARCAS), ErrorPrograma);
    const { '03': _, ...sin03 } = VALORES;
    assert.throws(() => restaurarPrograma(PUB, sin03, MARCAS), /necesita 1 dato/);
    const { '04': __, ...sinLugar } = MARCAS;
    assert.throws(() => restaurarPrograma(PUB, VALORES, sinLugar), /sin su lugar/);
    assert.throws(() => restaurarPrograma(PUB, VALORES), /sin su lugar/);
    assert.throws(() => restaurarPrograma(PUB, VALORES, { ...MARCAS, '04': ['inventado'] }), /sin su lugar/);
    for (const malo of ["x' + alert(1) + '", 'a`b', '${x}', 'a\\', '<script>', 'a;b', 'a"b', 'a{b}', 'x'.repeat(TOPE_VALOR + 1), '',
      '1/,x(),/x', 'a(b)', 'a/b', 'a:b', 'Firma: uno', 'a\nb', 'a b', 'a*/b', 'a=b', 'a+b']) {
      assert.throws(() => restaurarPrograma(PUB, { ...VALORES, '04': malo }, MARCAS), ErrorPrograma, malo);
    }
    // El «\.» solo cabe en la marca de la expresión regular.
    assert.doesNotThrow(() => restaurarPrograma(PUB, { ...VALORES, '03': '9\\.999' }, MARCAS));
    assert.throws(() => restaurarPrograma(PUB, { ...VALORES, '02': '9\\.999' }, MARCAS), ErrorPrograma);
  });
  test('un valor hostil en la marca que va DENTRO de una expresión regular no pasa ni al cargar ni al abrir', () => {
    // El publicado tiene la marca 03 en /\$__SGM_DATO_03__/; un archivo trucado pone ahí «1/,x(),/x».
    const trucado = ORIG.replace('/\\$1\\.234\\.567,00/', '/\\$1/,x(),/x/');
    assert.notEqual(trucado, ORIG);
    const r = extraer(trucado);
    assert.equal(r.igual, false, 'no se alinea como «igual al publicado»');
    assert.ok(r.faltan.includes('03'), 'ni por contexto: la marca queda sin valor');
    assert.throws(() => restaurarPrograma(PUB, { ...VALORES, '03': '1/,x(),/x' }, MARCAS), ErrorPrograma);
  });
  test('exacto: el original igual al publicado devuelve cada valor', () => {
    const r = extraer(ORIG);
    assert.equal(r.igual, true);
    assert.equal(r.metodo, 'exacto');
    assert.deepEqual(r.extra, VALORES);
  });
  test('sin la tabla de una marca, la extracción se niega (no adivina su clase)', () => {
    assert.throws(() => extraerDatosPrograma(ORIG, PUB, { marcas: { '01': ['js-comilla-simple'] } }), ErrorCarga);
    assert.throws(() => extraerDatosPrograma(ORIG, PUB), ErrorCarga);
  });
  test('exacto NIEGA si una marca repetida trae dos valores distintos (va por contexto)', () => {
    const roto = ORIG.replace('// comentario con Persona Ficticia de Prueba', '// comentario con Otra Persona');
    const r = extraer(roto, PUB, { soloExacto: true });
    assert.equal(r.igual, false);
    const c = extraer(roto);
    assert.equal(c.metodo, 'contexto');
    assert.deepEqual(c.choques, ['01']);
  });
  test('contexto: con el programa cambiado LEJOS de las marcas, los valores se hallan igual y avisa DISTINTO', () => {
    const cambiado = ORIG + '\nconst nuevo = 2; // corrección del Ingeniero';
    const r = extraer(cambiado);
    assert.equal(r.igual, false);
    assert.equal(r.metodo, 'contexto');
    assert.deepEqual(r.extra, VALORES);
    assert.deepEqual(r.faltan, []);
  });
  test('contexto: si cambió JUSTO al lado de una marca, esa falta', () => {
    const cambiado = ORIG.replace('<dd>NIT FICTICIO 1</dd>', '<span>NIT FICTICIO 1</span>');
    const r = extraer(cambiado);
    assert.ok(r.faltan.includes('04'));
    assert.equal(r.extra['01'], VALORES['01']);
    assert.equal(r.extra['02'], VALORES['02']);
  });
  test('contexto: dos bloques casi iguales se distinguen ampliando el contexto', () => {
    const bloque = (k, titulo) => `// ${titulo}\n` + 'x'.repeat(200) + `\nrow = row.replace('<w:t>__SGM_DATO_${k}__</w:t>', ot);\n` + 'y'.repeat(200) + '\n';
    const pub = bloque('01', 'BRIGADA') + bloque('02', 'PRUEBAS');
    const m = { '01': ['js-comilla-simple'], '02': ['js-comilla-simple'] };
    const orig = restaurarPrograma(pub, { '01': '11111111111', '02': '22222222222' }, m) + '// cambio al final';
    const r = extraerDatosPrograma(orig, pub, { marcas: m });
    assert.equal(r.metodo, 'contexto');
    assert.deepEqual(r.extra, { '01': '11111111111', '02': '22222222222' });
  });
  test('99 §240 r4: dos lugares con el MISMO contexto se distinguen (el contexto crece hasta ser único en el PUBLICADO)', () => {
    const alrededor = (k, n) => { const i = PUB_CAMPOS.indexOf(marca(k)); return [PUB_CAMPOS.slice(i - n, i), PUB_CAMPOS.slice(i + marca(k).length, i + marca(k).length + n)]; };
    assert.deepEqual(alrededor('01', 60), alrededor('03', 60), 'control: los lugares de la 01 y la 03 son gemelos a 60 caracteres');
    const r = extraerDatosPrograma(ORIG_CAMPOS + '\n// cambio lejos', PUB_CAMPOS, { marcas: M_CAMPOS });
    assert.equal(r.metodo, 'contexto');
    assert.deepEqual(r.extra, V_CAMPOS);
    assert.deepEqual([...r.faltan, ...r.choques], []);
  });
  test('99 §240 r4: si el original PIERDE el lugar de una marca con lugar gemelo, esa marca FALTA (no toma el valor de su vecina)', () => {
    const sinMunicipio = ORIG_CAMPOS.replace(`placeholder="Ej. ${V_CAMPOS['03']}..."`, 'placeholder="Municipio"');
    assert.notEqual(sinMunicipio, ORIG_CAMPOS);
    const r = extraerDatosPrograma(sinMunicipio, PUB_CAMPOS, { marcas: M_CAMPOS });
    assert.deepEqual(r.faltan, ['03'], 'antes de r4, la 03 tomaba EN SILENCIO el valor de la 01 (su contexto de 60 solo quedaba en el lugar de la 01)');
    assert.deepEqual(r.choques, []);
    assert.deepEqual(r.extra, { '01': V_CAMPOS['01'], '02': V_CAMPOS['02'] });
    // Y lo mismo si cambia el texto JUSTO al lado de la marca (como una edición junto a una marca del bloque Pruebas de APPLUS).
    const junto = ORIG_CAMPOS.replace(`placeholder="Ej. ${V_CAMPOS['03']}..."/>`, `placeholder="Ej. ${V_CAMPOS['03']}..." />`);
    const j = extraerDatosPrograma(junto, PUB_CAMPOS, { marcas: M_CAMPOS });
    assert.ok(j.faltan.includes('03') && !('03' in j.extra), 'la 03 falta');
    assert.equal(j.extra['01'], V_CAMPOS['01']);
  });
  test('99 §240 r4: una marca repetida en dos lugares gemelos SÍ se halla (los dos lugares son de ella), también si el original pierde uno', () => {
    const bloque = 'x'.repeat(30) + '\n' + campo('Zona', '01', SIGUE);
    const pub = bloque + bloque + '<p>fin</p>\n';
    const m = { '01': ['jsx-atributo'] };
    const orig = restaurarPrograma(pub, { '01': V_CAMPOS['01'] }, m);
    assert.deepEqual(extraerDatosPrograma(orig + '// cambio', pub, { marcas: m }).extra, { '01': V_CAMPOS['01'] });
    const sinUno = orig.replace(`placeholder="Ej. ${V_CAMPOS['01']}..."`, 'placeholder="Zona"');
    assert.deepEqual(extraerDatosPrograma(sinUno, pub, { marcas: m }).extra, { '01': V_CAMPOS['01'] });
  });
  test('99 §240 r4: si el contexto no se puede hacer único en el publicado, esa marca falta (no adivina)', () => {
    // Dos marcas DISTINTAS rodeadas de lo mismo más allá del contexto más grande (1920 caracteres a cada lado): nada las
    // distingue en el publicado, así que ninguna se ubica por contexto.
    const relleno = '// ' + 'relleno '.repeat(250) + '\n';
    const pub = relleno + "f('__SGM_DATO_01__');\n" + relleno + "f('__SGM_DATO_02__');\n" + relleno;
    const m = { '01': ['js-comilla-simple'], '02': ['js-comilla-simple'] };
    const orig = restaurarPrograma(pub, { '01': 'Uno Ficticio', '02': 'Dos Ficticio' }, m);
    assert.equal(extraerDatosPrograma(orig, pub, { marcas: m }).igual, true, 'control: igual al publicado, por la comparación exacta');
    const r = extraerDatosPrograma(orig + '// cambio', pub, { marcas: m });
    assert.deepEqual(r.faltan.sort(), ['01', '02']);
    assert.deepEqual(r.extra, {});
  });
  test('contexto: una lista de marcas seguidas (cantidades de ejemplo) se distingue con las vecinas como comodines', () => {
    const pub = "const qs = ['(X__SGM_DATO_01__)', '(X__SGM_DATO_02__)', '(X__SGM_DATO_03__)', '(X__SGM_DATO_04__)'];\nfin();";
    const m = { '01': ['js-comilla-simple'], '02': ['js-comilla-simple'], '03': ['js-comilla-simple'], '04': ['js-comilla-simple'] };
    const v = { '01': '9 UND', '02': '8,5 UND', '03': '7,25 UND', '04': '6 UND' };
    const orig = restaurarPrograma(pub, v, m).replace('fin();', 'fin(); // otro cambio');
    const r = extraerDatosPrograma(orig, pub, { marcas: m });
    assert.equal(r.metodo, 'contexto');
    assert.deepEqual(r.extra, v);
  });
  test('99 §240: un archivo armado para que la comparación exacta retroceda sin fin termina RÁPIDO (con su tope)', () => {
    // Marcas seguidas cuyo tramo siguiente cabe entero en su clase; cada valor se rellena con copias de ese tramo (muchos
    // cortes posibles) y un cambio al final obliga a probarlos todos. Sin tope, crecía como n^marcas.
    const n = 12;
    const pub = '// inicio ' + Array.from({ length: n }, (_, i) => `__SGM_DATO_${String(i + 1).padStart(2, '0')}__ y`).join(' ') + ' fin\nconst z = 1;';
    const m = Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1).padStart(2, '0'), ['js-comentario-linea']]));
    const valor = ('x y ').repeat(10) + 'x';
    const orig = pub.replace(/__SGM_DATO_\d+__/g, valor) + '\n// cambio al final';
    for (const op of [{ soloExacto: true }, {}]) {
      const t0 = performance.now();
      const r = extraerDatosPrograma(orig, pub, { marcas: m, ...op });
      assert.ok(performance.now() - t0 < TOPE_MS, 'menos de 8 s ' + JSON.stringify(op));
      assert.equal(r.igual, false);
    }
  });
  test('programa y estilos comparten las claves (un mismo valor en los dos)', () => {
    const est = '/* nota para __SGM_DATO_01__ */ a{}';
    const tabla = tablaDe(PUB, est, MARCAS, { '01': ['css-comentario'] });
    const r = extraerDatosGenerador({ programa: ORIG, estilos: ['/* nota para Persona Ficticia de Prueba */ a{}'] }, { programa: PUB, estilos: est, tabla });
    assert.deepEqual(r.extra, VALORES);
    assert.equal(r.programa.igual, true);
    assert.equal(r.estilos.igual, true);
    const otro = extraerDatosGenerador({ programa: ORIG, estilos: ['/* nota para Otra Persona */ a{}'] }, { programa: PUB, estilos: est, tabla });
    assert.deepEqual(otro.choques, ['01']);
  });
});

describe('99 §240: publicar un programa corregido (scripts/facturacion-programa.mjs, paso 1)', () => {
  // Lo publicado (inventado): la marca 01 aparece UNA vez, en la clave con que el programa busca en la plantilla Word.
  const pub = {
    programa: "const clave = `<w:t>Ciudad Ficticia, __SGM_DATO_01__.</w:t>`;\nconst firma = '__SGM_DATO_02__';\n// nota con __SGM_DATO_02__",
    estilos: 'a{b:c}'
  };
  const tablaPub = { programa: { marcas: { '01': ['js-plantilla'], '02': ['js-comentario-linea', 'js-comilla-simple'] } }, estilos: { marcas: {} } };
  const v = { '01': '9 de Ficticio de 1999', '02': 'Persona Ficticia' };
  const anterior = { programa: restaurarPrograma(pub.programa, v, tablaPub.programa.marcas), estilos: 'a{b:c}' };
  const tipos = { '01': 'acta', '02': 'privado' };
  test('sin cambios junto a las marcas: los valores salen del original nuevo', () => {
    const textos = { programa: anterior.programa + '\nconst otra = 1;', estilos: 'a{b:c}' };
    const r = valoresPublicados({ textos, pub, tablaPub, tiposPublicados: tipos });
    assert.equal(r.error, null);
    assert.deepEqual(r.valores, v);
    assert.deepEqual(r.tipos, tipos);
  });
  test('el Ingeniero cambió el texto JUSTO al lado de una marca de aparición única: sin --anterior dice qué hacer; con él, conserva la marca', () => {
    const textos = { programa: anterior.programa.replace('Ciudad Ficticia, ', 'Ciudad Ficticia de Indias, '), estilos: 'a{b:c}' };
    const sin = valoresPublicados({ textos, pub, tablaPub, tiposPublicados: tipos });
    assert.match(sin.error, /marcas 01/);
    assert.match(sin.error, /--anterior/);
    assert.ok(!sin.error.includes(v['01']), 'el mensaje no trae el valor');
    const con = valoresPublicados({ textos, pub, tablaPub, tiposPublicados: tipos, anterior });
    assert.equal(con.error, null);
    assert.deepEqual(con.valores, v, 'la marca 01 conserva su número y su valor (sale del anterior)');
    assert.deepEqual(con.tipos, tipos);
    assert.ok(con.avisos.some((a) => /marca 01/.test(a)) && con.avisos.every((a) => !a.includes(v['01'])));
  });
  test('si el valor ya no está en el original nuevo, la marca se retira (y se avisa, sin el valor)', () => {
    const textos = { programa: anterior.programa.replace('<w:t>Ciudad Ficticia, 9 de Ficticio de 1999.</w:t>', '<w:t>Otra clave</w:t>'), estilos: 'a{b:c}' };
    const r = valoresPublicados({ textos, pub, tablaPub, tiposPublicados: tipos, anterior });
    assert.equal(r.error, null);
    assert.deepEqual(r.valores, { '02': v['02'] });
    assert.ok(r.avisos.some((a) => /marca 01.*se retira/.test(a)));
  });
  test('un --anterior que no es el publicado se niega', () => {
    const textos = { programa: anterior.programa.replace('Ciudad Ficticia, ', 'Ciudad Ficticia de Indias, '), estilos: 'a{b:c}' };
    const r = valoresPublicados({ textos, pub, tablaPub, tiposPublicados: tipos, anterior: { ...anterior, programa: anterior.programa + '\nconst x = 2;' } });
    assert.match(r.error, /--anterior no es el original que se publicó/);
  });
  test('99 §240 r3: el número de una marca RETIRADA no se vuelve a usar (marcas.json guarda la «ultima»)', () => {
    // Publicación 2 (--anterior): el Ingeniero cambió la línea de la marca 02 (la MÁS ALTA) y su valor ya no está: se retira.
    const textos2 = { programa: anterior.programa.replace("const firma = 'Persona Ficticia';\n// nota con Persona Ficticia", 'const firma = quien();\n// nota sin nombre'), estilos: 'a{b:c}' };
    const r2 = valoresPublicados({ textos: textos2, pub, tablaPub, tiposPublicados: tipos, anterior });
    assert.equal(r2.error, null);
    assert.deepEqual(r2.valores, { '01': v['01'] });
    assert.ok(r2.avisos.some((a) => /marca 02.*se retira/.test(a)));
    const p2 = numerarNuevos({ valores: r2.valores, tipos: r2.tipos, lista: [], textos: textos2, usadas: ['01', '02'], ultima: null });
    assert.equal(p2.ultima, '02', 'marcas.json de la publicación 2 queda con la última usada: la 02');
    // Publicación 3 (--literales): un dato NUEVO. Lo publicado ya no trae la 02 y marcas.json ya no la nombra en «tipos».
    const textos3 = { programa: textos2.programa.replace('// nota sin nombre', '// nota de Otra Persona Ficticia'), estilos: 'a{b:c}' };
    const p3 = numerarNuevos({ valores: r2.valores, tipos: r2.tipos, lista: [{ valor: 'Otra Persona Ficticia', tipo: 'privado' }], textos: textos3, usadas: ['01'], ultima: p2.ultima });
    assert.deepEqual(p3.valores, { '01': v['01'], '03': 'Otra Persona Ficticia' }, 'el dato nuevo es la 03, NO la 02 retirada');
    assert.deepEqual(p3.tipos, { '01': 'acta', '03': 'privado' });
    assert.equal(p3.ultima, '03');
    // Sin «ultima» (antes de r3) habría salido la 02: con los datos viejos de Firestore (02 = el valor retirado), ese valor
    // iría a parar al lugar del dato nuevo.
    assert.ok('02' in numerarNuevos({ valores: r2.valores, tipos: r2.tipos, lista: ['Otra Persona Ficticia'], textos: textos3, usadas: ['01'] }).valores);
    // Una «ultima» que no es un número de marca se niega; los errores nunca traen el valor.
    assert.throws(() => numerarNuevos({ valores: {}, lista: [], textos: textos3, ultima: 'x' }), /ultima/);
    assert.throws(() => numerarNuevos({ valores: {}, lista: ['Valor Que No Está'], textos: textos3 }), (e) => !e.message.includes('Valor Que No Está'));
  });
  // 99 §240 r4: el ejemplo de un campo (marca 01) y un nombre (marca 02); el programa usa la palabra «municipio» en el código.
  const pubC = { programa: 'const campo = <input value={estado.municipio} placeholder="Ej. __SGM_DATO_01__..." />;\nconst firma = \'__SGM_DATO_02__\';', estilos: 'a{}' };
  const tablaC = { programa: { marcas: { '01': ['jsx-atributo'], '02': ['js-comilla-simple'] } }, estilos: { marcas: {} } };
  const vC = { '01': 'PUEBLO UNO, PUEBLO DOS', '02': 'Persona Ficticia' };
  const tiposC = { '01': 'acta', '02': 'privado' };
  const anteriorC = { programa: restaurarPrograma(pubC.programa, vC, tablaC.programa.marcas), estilos: 'a{}' };
  /**
   * El camino del script SIN Babel (paso 1, paso 2, lo saneado y LUGARES; 99 §240 r5, vuelta 2): {error, avisos, valores,
   * saneado, perdidos, deComun}. `lista`: --literales; `publicos`: --publico.
   */
  const publicar = ({ textos, pub, tablaPub, tiposPublicados = {}, anterior = null, lista = [], publicos = [] }) => {
    const r = valoresPublicados({ textos, pub, tablaPub, tiposPublicados, anterior });
    if (r.error) return { error: r.error, avisos: r.avisos };
    const usadas = [...clavesDeMarcas(pub.programa), ...clavesDeMarcas(pub.estilos)];
    const n = numerarNuevos({ valores: r.valores, tipos: r.tipos, lista, textos, usadas, ultima: usadas.sort().at(-1) || null });
    const saneado = { programa: sanear(textos.programa, n.valores), estilos: sanear(textos.estilos, n.valores) };
    const lp = lugaresPerdidos(pub, saneado, n.valores);
    const d = decisiones({ perdidos: lp.perdidos, publicos });
    return { error: d.error, avisos: [...r.avisos, ...d.avisos], valores: n.valores, saneado, perdidos: lp.perdidos, deComun: lp.deComun };
  };
  test('99 §240 r4/r5: el dato cambió por una palabra COMÚN del programa: sin --anterior dice qué pasó y qué hacer; con --anterior la marca se retira y su lugar PIDE decidir', () => {
    const textos = { programa: anteriorC.programa.replace(`Ej. ${vC['01']}...`, 'Ej. municipio...'), estilos: 'a{}' };
    // La comparación exacta lo toma como el valor nuevo de la 01 (cabe en su clase); al publicarlo se taparía también en el
    // código (estado.municipio): antes de r4, el script se detenía después con «lugar sin clase permitida (token «name»)».
    const sin = valoresPublicados({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC });
    assert.match(sin.error, /en el lugar de la marca 01 el original trae ahora un texto que el programa publicado ya tiene escrito, como palabra entera/);
    assert.match(sin.error, /palabra común/);
    assert.match(sin.error, /Qué hacer: vuelva a correr con --anterior/);
    assert.match(sin.error, /se niega hasta que usted decida qué es: si es un dato, páselo en --literales/);
    assert.match(sin.error, /agregue --publico con el número de esa marca/);
    assert.ok(!sin.error.includes(vC['01']) && !sin.error.includes('municipio'), 'el mensaje no trae valores');
    const con = valoresPublicados({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC });
    assert.equal(con.error, null);
    assert.deepEqual(con.valores, { '02': vC['02'] }, 'la 01 se retira');
    assert.ok(con.avisos.some((a) => /^marca 01: su valor ya no está en el original nuevo: se retira/.test(a)));
    // 99 §240 r5, vuelta 2: pero NO en silencio: en su lugar queda «municipio» a la vista y el script pide decidir.
    const p = publicar({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC });
    assert.match(p.error, /^la marca 01 pierde un lugar y ahí el original trae ahora palabras NUEVAS que ninguna marca tapa \(marca 01: app\.jsx publicado, línea 1\)/);
    assert.match(p.error, /A LA VISTA/);
    assert.match(p.error, /páselo en --literales/);
    assert.match(p.error, /agregue --publico 01 /);
    assert.ok(!p.error.includes(vC['01']) && !p.error.includes('municipio'), 'el mensaje no trae valores');
  });
  test('99 §240 r5: --publico N: lo que el original trae ahora en el lugar que perdió la marca N queda publicado tal cual (decisión explícita); un --publico de más o mal escrito se niega', () => {
    const textos = { programa: anteriorC.programa.replace(`Ej. ${vC['01']}...`, 'Ej. municipio...'), estilos: 'a{}' };
    const base = { textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC };
    const r = publicar({ ...base, publicos: ['01'] });
    assert.equal(r.error, null);
    assert.deepEqual(r.valores, { '02': vC['02'] });
    assert.ok(r.saneado.programa.includes('Ej. municipio...'), 'queda a la vista porque se decidió así');
    assert.ok(r.avisos.some((a) => a === 'marca 01: lo que el original trae ahora en el lugar que perdió (app.jsx publicado, línea 1) queda publicado tal cual, a la vista de todos (--publico 01)'));
    assert.ok(r.avisos.every((a) => !a.includes('municipio') && !a.includes(vC['01'])));
    assert.match(publicar({ ...base, publicos: ['01', '02'] }).error, /^--publico 02: la marca 02 no necesita esa decisión/);
    assert.match(publicar({ ...base, textos: { programa: anteriorC.programa, estilos: 'a{}' }, publicos: ['01'] }).error, /^--publico 01: la marca 01 no necesita/);
    assert.match(publicar({ ...base, publicos: ['x'] }).error, /--publico lleva el número de una marca/);
  });
  test('99 §240 r5: --literales con el texto nuevo: se tapa con una marca nueva, ese lugar ya no pide --publico y la marca nueva queda anotada (el paso 3 revisa que no toque el código)', () => {
    const textos = { programa: anteriorC.programa.replace(`Ej. ${vC['01']}...`, 'Ej. municipio...'), estilos: 'a{}' };
    const r = publicar({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC, lista: ['municipio'] });
    assert.equal(r.error, null);
    assert.deepEqual(r.valores, { '02': vC['02'], '03': 'municipio' }, 'el texto nuevo toma un número nuevo');
    assert.deepEqual(r.deComun, { '03': ['01'] }, 'la 03 quedó en el lugar que perdió la 01');
    assert.ok(r.avisos.some((a) => /^marca 01: pierde un lugar \(app\.jsx publicado, línea 1\); ahí no queda ninguna palabra nueva a la vista/.test(a)));
    // Con --literales Y --publico a la vez: lo nuevo ya lo tapa la 03, así que el --publico sobra.
    assert.match(publicar({ textos, pub: pubC, tablaPub: tablaC, anterior: anteriorC, lista: ['municipio'], publicos: ['01'] }).error, /^--publico 01: la marca 01 no necesita esa decisión .*p\. ej\. la de --literales/);
  });
  test('99 §240 r5: la «palabra común» es una palabra ENTERA: un texto nuevo que solo está DENTRO de otra palabra es un dato nuevo de su marca (se tapa como tal)', () => {
    assert.equal(comoPalabra('value={estado.municipio}', 'municipio'), true);
    assert.equal(comoPalabra('value={estado.municipios}', 'municipio'), false);
    assert.equal(comoPalabra('const x_municipio = 1;', 'municipio'), false);
    assert.equal(comoPalabra('const $municipio = 1;', 'municipio'), false);
    assert.equal(comoPalabra('// el municipio.', 'municipio'), true);
    assert.equal(comoPalabra('// XPUEBLO UNO', 'PUEBLO UNO'), false);
    assert.equal(comoPalabra('// (PUEBLO UNO)', 'PUEBLO UNO'), true);
    assert.equal(comoPalabra('a\u0000municipio\u0000b', 'municipio'), true, 'una marca cuenta como borde');
    assert.equal(comoPalabra('Ej. -9', '-9'), true);
    // En el código: `estado.municipios`. El ejemplo pasa a «municipio» (solo dentro de esa palabra): ya no es «común».
    const pubS = { programa: pubC.programa.replace('estado.municipio', 'estado.municipios'), estilos: 'a{}' };
    const antS = { programa: restaurarPrograma(pubS.programa, vC, tablaC.programa.marcas), estilos: 'a{}' };
    const textos = { programa: antS.programa.replace(`Ej. ${vC['01']}...`, 'Ej. municipio...'), estilos: 'a{}' };
    const r = valoresPublicados({ textos, pub: pubS, tablaPub: tablaC, tiposPublicados: tiposC });
    assert.equal(r.error, null, 'no pide --anterior');
    assert.deepEqual(r.valores, { '01': 'municipio', '02': vC['02'] }, 'es el valor nuevo de la 01 (al tapar, el paso 3 revisa el nombre)');
  });
  test('99 §240 r4/r5: dos marcas con el MISMO texto en el original: se niega diciendo cuáles y qué hacer; con --anterior, el aviso no culpa a la que no cambió y no hace falta decidir', () => {
    const textos = { programa: anteriorC.programa.replace(`Ej. ${vC['01']}...`, `Ej. ${vC['02']}...`), estilos: 'a{}' };
    const sin = valoresPublicados({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC });
    assert.match(sin.error, /las marcas 01 y 02 traen ahora el mismo texto/);
    assert.match(sin.error, /--anterior/);
    assert.ok(!sin.error.includes(vC['02']));
    const con = publicar({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC });
    assert.equal(con.error, null, 'en el lugar de la 01 queda la 02: nada a la vista');
    assert.deepEqual(con.valores, { '02': vC['02'] }, 'la 01 se retira; la 02 queda en los dos lugares');
    // 99 §240 r5: cambió el lugar de la 01, no el de la 02 (antes el aviso de la 02 decía «en algún lugar el original trae
    // ahora OTRO texto»).
    assert.deepEqual(con.avisos.filter((a) => a.startsWith('marca 02')), ['marca 02: su valor sale del --anterior (sigue en el original nuevo; conserva su número)']);
    assert.ok(con.avisos.some((a) => a === 'marca 01: en su lugar el original trae ahora el mismo texto que la marca 02, que lo sigue tapando'));
    assert.ok(con.avisos.some((a) => /^marca 01: su valor ya no está en el original nuevo: se retira/.test(a)));
    assert.ok(con.avisos.some((a) => /^marca 01: pierde un lugar \(app\.jsx publicado, línea 1\); ahí no queda ninguna palabra nueva a la vista \(se borró, o lo tapa una marca\)$/.test(a)));
  });
  test('99 §240 r5: dos marcas cambian al MISMO texto nuevo: con --anterior no se retiran en silencio (el texto quedaría a la vista): pide decidir', () => {
    const nuevo = 'Texto Nuevo Ficticio';
    const textos = { programa: anteriorC.programa.replace(`Ej. ${vC['01']}...`, `Ej. ${nuevo}...`).replace(`'${vC['02']}'`, `'${nuevo}'`), estilos: 'a{}' };
    const con = publicar({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC });
    assert.match(con.error, /^las marcas 01 y 02 pierden un lugar y ahí el original trae ahora palabras NUEVAS/);
    assert.match(con.error, /marca 01: app\.jsx publicado, línea 1 · marca 02: app\.jsx publicado, línea 2/);
    assert.match(con.error, /agregue --publico 01 --publico 02 /);
    assert.ok(!con.error.includes(nuevo));
    const lit = publicar({ textos, pub: pubC, tablaPub: tablaC, tiposPublicados: tiposC, anterior: anteriorC, lista: [nuevo] });
    assert.equal(lit.error, null);
    assert.deepEqual(lit.valores, { '03': nuevo });
    assert.deepEqual(lit.deComun, { '03': ['01', '02'] });
    assert.ok(!lit.saneado.programa.includes(nuevo));
  });
  test('99 §240 r4: el original pierde el lugar de una marca con lugar gemelo: el script pide --anterior (no toma el valor de la vecina)', () => {
    const pub = { programa: PUB_CAMPOS, estilos: 'a{}' };
    const tabla = { programa: { marcas: M_CAMPOS }, estilos: { marcas: {} } };
    const anterior = { programa: ORIG_CAMPOS, estilos: 'a{}' };
    const textos = { programa: ORIG_CAMPOS.replace(`placeholder="Ej. ${V_CAMPOS['03']}..."`, 'placeholder="Municipio"'), estilos: 'a{}' };
    const sin = valoresPublicados({ textos, pub, tablaPub: tabla });
    assert.match(sin.error, /el original cambió en el lugar de la marca 03 o justo al lado: no se puede hallar por su contexto/);
    assert.ok(!sin.error.includes(V_CAMPOS['01']));
    const con = valoresPublicados({ textos, pub, tablaPub: tabla, anterior });
    assert.equal(con.error, null);
    assert.deepEqual(con.valores, { '01': V_CAMPOS['01'], '02': V_CAMPOS['02'] }, 'la 03 se retira; la 01 conserva el suyo');
    assert.ok(con.avisos.some((a) => /marca 03.*se retira/.test(a)));
  });
  test('99 §240 r4: el mensaje de «sin lugar» dice la causa (mismo texto que otra marca, o dentro de una más larga) y qué hacer, sin valores', () => {
    const igual = mensajeSinUso(['02'], { '01': 'Ana Ficticia', '02': 'Ana Ficticia' });
    assert.match(igual, /marca 02: trae el mismo texto que la marca 01/);
    const dentro = mensajeSinUso(['02'], { '01': 'Ing. Ana Ficticia', '02': 'Ana Ficticia' });
    assert.match(dentro, /marca 02: su texto solo está dentro del texto de la marca 01/);
    // 99 §240 r5: singular o plural según cuántas.
    assert.match(igual, /^esta marca no quedó en ningún lugar propio/);
    const varias = mensajeSinUso(['03', '04'], { '01': 'Ing. Ana Ficticia', '02': 'Dra. Ana Ficticia', '03': 'Ana Ficticia', '04': 'Ana Ficticia' });
    assert.match(varias, /^estas marcas no quedaron en ningún lugar propio/);
    assert.match(varias, /marca 03: trae el mismo texto que la marca 04/);
    const dentroDeVarias = mensajeSinUso(['03'], { '01': 'Ing. Ana Ficticia', '02': 'Dra. Ana Ficticia', '03': 'Ana Ficticia' });
    assert.match(dentroDeVarias, /marca 03: su texto solo está dentro del texto de las marcas 01 y 02 /);
    assert.equal(lasMarcas(['17', '18', '19']), 'las marcas 17, 18 y 19');
    assert.equal(lasMarcas(['89']), 'la marca 89');
    for (const m of [igual, dentro, varias, dentroDeVarias]) {
      assert.match(m, /--literales/);
      assert.match(m, /--anterior/);
      assert.ok(!m.includes('Ana Ficticia'));
    }
  });
  test('99 §240 r3: si el valor de una marca solo queda DENTRO de otro valor más largo, se retira (no queda sin lugar)', () => {
    const pubB = { programa: "const cargo = '__SGM_DATO_01__';\n// firma: __SGM_DATO_02__\nconst z = 1;", estilos: 'a{}' };
    const tablaB = { programa: { marcas: { '01': ['js-comilla-simple'], '02': ['js-comentario-linea'] } }, estilos: { marcas: {} } };
    const vB = { '01': 'Ing. Persona Ficticia', '02': 'Persona Ficticia' };
    const anteriorB = { programa: restaurarPrograma(pubB.programa, vB, tablaB.programa.marcas), estilos: 'a{}' };
    const textosB = { programa: anteriorB.programa.replace('// firma: Persona Ficticia\n', '// sin firma todavía\n'), estilos: 'a{}' };
    const r = valoresPublicados({ textos: textosB, pub: pubB, tablaPub: tablaB, tiposPublicados: { '01': 'privado', '02': 'privado' }, anterior: anteriorB });
    assert.equal(r.error, null);
    assert.deepEqual(r.valores, { '01': vB['01'] }, 'la 02 solo seguía dentro de la 01: se retira');
    assert.ok(r.avisos.some((a) => /marca 02.*se retira/.test(a)));
  });
});

describe('99 §240 r5, vuelta 2: LUGARES — un lugar que una marca pierde nunca deja un texto nuevo a la vista sin decidir (scripts/facturacion-programa.mjs)', () => {
  // Un programa INVENTADO: el ejemplo de un campo (01, una vez), un nombre en DOS lugares (02: texto JSX y comillas
  // simples) y un autor en un comentario de los estilos (03). Los textos nuevos también son inventados.
  const PUB = [
    'function Acta({ estado, poner }) {',
    '  return (',
    '    <div className="acta">',
    '      <label>Municipio</label>',
    '      <input value={estado.municipio} onChange={(e) => poner(e.target.value)}',
    '             placeholder="Ej. __SGM_DATO_01__..."/>',
    '      {/* separa el campo de la firma: un comentario bastante largo, para que cada marca tenga su contexto */}',
    '      <p className="firma">Firma: __SGM_DATO_02__</p>',
    '      {/* separa la firma del cierre: otro comentario bastante largo, para que cada marca tenga el suyo */}',
    '    </div>',
    '  );',
    '}',
    "const quien = { cargo: 'Revisor', nombre: '__SGM_DATO_02__' };",
    '// fin del programa de prueba'
  ].join('\n');
  const EST = '/* hecho por __SGM_DATO_03__ */\n.acta { color: red; }';
  const tabla = { programa: { marcas: { '01': ['jsx-atributo'], '02': ['js-comilla-simple', 'jsx-texto'] } }, estilos: { marcas: { '03': ['css-comentario'] } } };
  const v = { '01': 'PUEBLO UNO, PUEBLO DOS', '02': 'Persona Ficticia', '03': 'Autor Ficticio' };
  const tipos = { '01': 'acta', '02': 'privado', '03': 'privado' };
  const pub = { programa: PUB, estilos: EST };
  const anterior = { programa: restaurarPrograma(PUB, v, tabla.programa.marcas), estilos: restaurarPrograma(EST, v, tabla.estilos.marcas) };
  const cambiar = (de, a, q = 'programa') => {
    const t = { ...anterior };
    assert.equal(t[q].split(de).length - 1, 1, 'el trozo a cambiar está una sola vez');
    t[q] = t[q].replace(de, a);
    return t;
  };
  /** El camino del script sin Babel, como en el paso 1 (valores → numerar → sanear → LUGARES → decisiones). */
  const publicar = ({ textos, conAnterior = true, lista = [], publicos = [] }) => {
    const r = valoresPublicados({ textos, pub, tablaPub: tabla, tiposPublicados: tipos, anterior: conAnterior ? anterior : null });
    if (r.error) return { error: r.error, avisos: r.avisos, paso: 1 };
    const n = numerarNuevos({ valores: r.valores, tipos: r.tipos, lista, textos, usadas: ['01', '02', '03'], ultima: '03' });
    const saneado = { programa: sanear(textos.programa, n.valores), estilos: sanear(textos.estilos, n.valores) };
    const lp = lugaresPerdidos(pub, saneado, n.valores);
    const d = decisiones({ perdidos: lp.perdidos, publicos });
    return { error: d.error, avisos: [...r.avisos, ...d.avisos], valores: n.valores, saneado, perdidos: lp.perdidos, deComun: lp.deComun, paso: 'lugares' };
  };
  const aLaVista = (r, t) => r.saneado.programa.includes(t) || r.saneado.estilos.includes(t);
  const sinValores = (m, ...nuevos) => { for (const t of [...Object.values(v), ...nuevos]) assert.ok(!m.includes(t), 'el mensaje no trae valores'); };

  test('diffLineas: los tramos cambiados, mínimos (contra la subsecuencia común más larga, con datos al azar) y con tope', () => {
    assert.deepEqual(diffLineas(['a', 'b', 'c'], ['a', 'b', 'c']), []);
    assert.deepEqual(diffLineas(['a', 'b', 'c'], ['a', 'x', 'c']), [{ a0: 1, a1: 2, b0: 1, b1: 2 }]);
    assert.deepEqual(diffLineas(['a', 'b', 'c'], ['a', 'c']), [{ a0: 1, a1: 2, b0: 1, b1: 1 }]);
    assert.deepEqual(diffLineas(['a', 'c'], ['a', 'b', 'c']), [{ a0: 1, a1: 1, b0: 1, b1: 2 }]);
    assert.deepEqual(diffLineas(['a', 'b', 'c', 'd'], ['x', 'b', 'c', 'y']), [{ a0: 0, a1: 1, b0: 0, b1: 1 }, { a0: 3, a1: 4, b0: 3, b1: 4 }]);
    // r6, vuelta 2: el tramo del tope va marcado (`tope: true`): ahí --publico no vale (no se sabe qué línea ocupa cada lugar).
    assert.deepEqual(diffLineas(['a', 'b', 'c', 'd'], ['x', 'b', 'c', 'y'], 1), [{ a0: 0, a1: 4, b0: 0, b1: 4, tope: true }], 'pasado el tope: un solo tramo (lo seguro)');
    assert.deepEqual(diffLineas(['a', 'b'], ['a', 'b', 'c'], 0), [{ a0: 2, a1: 2, b0: 2, b1: 3 }], 'solo agregar (o solo quitar) no llega al tope');
    let semilla = 7;
    const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
    const lcs = (a, b) => {
      const t = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
      return t[a.length][b.length];
    };
    for (let caso = 0; caso < 300; caso++) {
      const a = Array.from({ length: azar(20) }, () => 'l' + azar(4));
      const b = Array.from({ length: azar(20) }, () => 'l' + azar(4));
      let ia = 0;
      let ib = 0;
      let iguales = 0;
      for (const h of [...diffLineas(a, b), { a0: a.length, a1: a.length, b0: b.length, b1: b.length }]) {
        assert.equal(h.a0 - ia, h.b0 - ib);
        for (let i = 0; i < h.a0 - ia; i++) { assert.equal(a[ia + i], b[ib + i]); iguales++; }
        ia = h.a1;
        ib = h.b1;
      }
      assert.equal(iguales, lcs(a, b), 'el menor número de líneas quitadas y puestas');
    }
  });
  test('palabrasNuevas: cuenta palabras (no marcas) que no estaban, con repeticiones; r6: un trozo pegado a una marca es una palabra (la que se ve)', () => {
    assert.equal(palabrasNuevas('Ej. __SGM_DATO_01__...', 'Ej. Villa Imaginada...'), 2);
    assert.equal(palabrasNuevas('Ej. __SGM_DATO_01__...', 'Ej. __SGM_DATO_02__...'), 0, 'lo tapa otra marca');
    assert.equal(palabrasNuevas('Ej. __SGM_DATO_01__...', 'Ej. (...)'), 0, 'solo signos');
    assert.equal(palabrasNuevas('Zona: __SGM_DATO_01__', 'Zona: Zona'), 1, 'una palabra que ya estaba, pero una vez más');
    // 99 §240 r6: se cuenta lo que queda publicado. «s» (el resto de «Viejos» cuando «Pueblo Viejo» va en --literales) es
    // nuevo en lo publicado: se decide (antes, r5, se medía «Viejos», que ya estaba, y pasaba sin decidir).
    assert.equal(palabrasNuevas('// con Pueblo Viejo o con Pueblo Viejos', '// con __SGM_DATO_04__ o con __SGM_DATO_04__s'), 1, '«s» se ve: es nueva');
    assert.equal(palabrasNuevas('// con __SGM_DATO_01__s', '// con __SGM_DATO_04__s'), 0, 'el mismo trozo pegado a otra marca no es nuevo');
    assert.equal(palabrasNuevas('TR___SGM_DATO_05__ x', 'TR___SGM_DATO_05__ x'), 0, 'la marca empieza en el 2.º «_», como RE_MARCA');
  });
  test('control: el original sin cambios, o con una corrección lejos de las marcas, no pide nada', () => {
    for (const textos of [anterior, cambiar('// fin del programa de prueba', '// fin del programa de prueba (corregido)')]) {
      const r = publicar({ textos, conAnterior: false });
      assert.equal(r.error, null);
      assert.deepEqual(r.perdidos, {});
      assert.deepEqual(r.valores, v);
    }
  });
  test('X1/F1: cambió JUSTO al lado y el dato también («Ej.» → «Ejemplo:»): con --anterior ya no se retira con un aviso: pide decidir; el dato en --literales y --publico para el rótulo', () => {
    const textos = cambiar(`placeholder="Ej. ${v['01']}..."`, 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
    const sin = publicar({ textos, conAnterior: false });
    assert.equal(sin.paso, 1);
    assert.match(sin.error, /^el original cambió en el lugar de la marca 01 o justo al lado: no se puede hallar por su contexto/);
    assert.match(sin.error, /se niega hasta que usted decida qué es/, 'el mensaje dice lo que el script hace');
    const con = publicar({ textos });
    assert.match(con.error, /^la marca 01 pierde un lugar y ahí el original trae ahora palabras NUEVAS que ninguna marca tapa \(marca 01: app\.jsx publicado, línea 6\)/);
    assert.match(con.error, /agregue --publico 01 /);
    assert.match(con.error, /el dato en --literales y --publico para lo demás/);
    sinValores(con.error, 'Villa Imaginada Nueva');
    // Solo el dato en --literales: «Ejemplo» sigue a la vista → todavía pide decidir.
    assert.match(publicar({ textos, lista: ['Villa Imaginada Nueva'] }).error, /^la marca 01 pierde un lugar/);
    const ambas = publicar({ textos, lista: ['Villa Imaginada Nueva'], publicos: ['01'] });
    assert.equal(ambas.error, null);
    assert.ok(!aLaVista(ambas, 'Villa Imaginada Nueva') && aLaVista(ambas, 'Ejemplo:'));
    const pub01 = publicar({ textos, publicos: ['01'] });
    assert.equal(pub01.error, null);
    assert.ok(aLaVista(pub01, 'Villa Imaginada Nueva'), 'a la vista SOLO porque se decidió (--publico 01)');
  });
  test('X2: el dato nuevo trae caracteres fuera de la clase de su lugar («( )»): pide decidir; partido en --literales, lo que queda son signos y no pide nada', () => {
    const textos = cambiar(`Ej. ${v['01']}...`, 'Ej. Villa (Imaginada)...');
    assert.match(publicar({ textos, conAnterior: false }).error, /en el lugar de la marca 01 o justo al lado/);
    assert.match(publicar({ textos }).error, /^la marca 01 pierde un lugar .*\(marca 01: app\.jsx publicado, línea 6\)/);
    const lit = publicar({ textos, lista: ['Villa', 'Imaginada'] });
    assert.equal(lit.error, null);
    assert.ok(!aLaVista(lit, 'Villa') && !aLaVista(lit, 'Imaginada'));
  });
  test('X3: una marca con DOS lugares cambia en UNO a un texto fuera de su clase: antes publicaba sin aviso (solo se notaba en la cuenta de marcas); ahora pide decidir, sin --anterior', () => {
    const textos = cambiar(`Firma: ${v['02']}</p>`, 'Firma: Firmante (Imaginada)</p>');
    const r = publicar({ textos, conAnterior: false });
    assert.equal(r.paso, 'lugares', 'la marca se halla en su otro lugar: no hace falta --anterior');
    assert.match(r.error, /^la marca 02 pierde un lugar y ahí el original trae ahora palabras NUEVAS que ninguna marca tapa \(marca 02: app\.jsx publicado, línea 8\)/);
    sinValores(r.error, 'Firmante (Imaginada)');
    const lit = publicar({ textos, conAnterior: false, lista: ['Firmante', 'Imaginada'] });
    assert.equal(lit.error, null);
    assert.ok(lit.avisos.some((a) => /^marca 02: pierde un lugar \(app\.jsx publicado, línea 8\); ahí no queda ninguna palabra nueva a la vista/.test(a)));
    assert.equal(publicar({ textos, conAnterior: false, publicos: ['02'] }).error, null);
  });
  test('X4/X5/F4: una marca con DOS lugares cambia en UNO a un texto que SÍ cabe (choque): el mensaje sin --anterior dice lo que pasó; con --anterior conserva su número y pide decidir', () => {
    for (const [de, a, linea] of [[`Firma: ${v['02']}</p>`, 'Firma: Otra Firmante Imaginada</p>', 8], [`nombre: '${v['02']}'`, "nombre: 'Otra Firmante Imaginada'", 13]]) {
      const textos = cambiar(de, a);
      const sin = publicar({ textos, conAnterior: false });
      assert.match(sin.error, /^la marca 02 da textos distintos en sus lugares: en alguno el original trae ahora otro texto/);
      assert.ok(!/justo al lado de la marca 02/.test(sin.error));
      const con = publicar({ textos });
      assert.ok(con.avisos.some((x) => /^marca 02: su valor sale del --anterior .*conserva su número.*OTRO texto: abajo se revisa ese lugar$/.test(x)));
      assert.match(con.error, new RegExp(`^la marca 02 pierde un lugar .*\\(marca 02: app\\.jsx publicado, línea ${linea}\\)`));
      sinValores(con.error, 'Otra Firmante Imaginada');
      const lit = publicar({ textos, lista: ['Otra Firmante Imaginada'] });
      assert.equal(lit.error, null);
      assert.deepEqual(lit.valores, { ...v, '04': 'Otra Firmante Imaginada' }, 'la 02 sigue; el texto nuevo es la 04');
      assert.ok(!aLaVista(lit, 'Otra Firmante Imaginada'));
      assert.match(publicar({ textos, lista: ['Otra Firmante Imaginada'], publicos: ['02'] }).error, /^--publico 02: la marca 02 no necesita esa decisión/);
    }
  });
  test('se BORRÓ el lugar de una marca: no hace falta decidir (no queda nada nuevo a la vista); solo avisa', () => {
    const textos = cambiar(`      <p className="firma">Firma: ${v['02']}</p>\n`, '');
    const r = publicar({ textos, conAnterior: false });
    assert.equal(r.error, null);
    assert.deepEqual(r.perdidos, { '02': [{ archivo: 'app.jsx', lineas: [8], aLaVista: false }] });
    assert.ok(r.avisos.some((a) => a === 'marca 02: pierde un lugar (app.jsx publicado, línea 8); ahí no queda ninguna palabra nueva a la vista (se borró, o lo tapa una marca)'));
  });
  test('se mide LUGAR por lugar, no la cuenta total: la marca pierde un lugar (con texto nuevo) y gana otro (una copia de su valor): igual pide decidir', () => {
    const t = cambiar(`Firma: ${v['02']}</p>`, 'Firma: Otra Firmante Imaginada</p>');
    const textos = { ...t, programa: t.programa.replace('// fin del programa de prueba', `// fin del programa de prueba\n// copia: ${v['02']}`) };
    const r = publicar({ textos });
    assert.equal((r.saneado.programa.match(/__SGM_DATO_02__/g) || []).length, 2, 'en total, la 02 sigue en 2 lugares');
    assert.match(r.error, /^la marca 02 pierde un lugar .*línea 8\)/);
  });
  test('LUGARES solo mira los lugares que una marca PIERDE: el código o texto nuevo lejos de las marcas, o la línea de una marca que cambia y se mueve, no es un lugar perdido (99 §240 r6: eso lo pide decidir PALABRAS, tests/facturacion_palabras.test.js)', () => {
    const lejos = cambiar('// fin del programa de prueba', '// fin del programa de prueba\n// revisó: Revisora Imaginada Gamma');
    const r = publicar({ textos: lejos, conAnterior: false });
    assert.equal(r.error, null, 'aquí (sin el analizador) solo se revisan los lugares perdidos');
    assert.deepEqual(r.perdidos, {});
    // r6: ya no hay «sinMarca» (un aviso que se podía ignorar): lo nuevo lo pide decidir palabrasSinDecidir.
    assert.equal('sinMarca' in lugaresPerdidos(pub, r.saneado, r.valores), false);
    const lit = publicar({ textos: lejos, conAnterior: false, lista: ['Revisora Imaginada Gamma'] });
    assert.ok(!aLaVista(lit, 'Revisora Imaginada Gamma'));
    // La firma (02) se borra de su línea y reaparece, con otro nombre, al final del programa: el lugar borrado no deja
    // nada a la vista (aviso); el texto nuevo del final lo pide decidir PALABRAS (antes era el LÍMITE: solo un aviso).
    const t = cambiar(`      <p className="firma">Firma: ${v['02']}</p>\n`, '');
    const movida = { ...t, programa: t.programa.replace('// fin del programa de prueba', '// fin del programa de prueba\nconst firma2 = <p className="firma">Firma: Otra Firmante Imaginada</p>;') };
    const m = publicar({ textos: movida, conAnterior: false });
    assert.equal(m.error, null, 'la 02 se halla en su otro lugar; el lugar borrado no deja nada a la vista');
    assert.deepEqual(m.perdidos, { '02': [{ archivo: 'app.jsx', lineas: [8], aLaVista: false }] });
  });
  test('99 §240 r6: --publico acepta una cifra sola («7» es la marca 07) y los mensajes concuerdan en singular y plural', () => {
    const perdidos = { '07': [{ archivo: 'app.jsx', lineas: [3], aLaVista: true }] };
    assert.equal(decisiones({ perdidos, publicos: ['7'] }).error, null, '«7» decide la marca 07');
    assert.equal(decisiones({ perdidos, publicos: ['007'] }).error, null);
    assert.match(decisiones({ perdidos, publicos: ['7a'] }).error, /--publico lleva el número de una marca, solo con cifras \(p\. ej\. --publico 89, o --publico 7 para la marca 07\)/);
    const uno = decisiones({ perdidos, publicos: ['07', '9'] }).error;
    assert.match(uno, /^--publico 09: la marca 09 no necesita esa decisión .*Quite ese --publico/);
    const dos = decisiones({ perdidos, publicos: ['07', '8', '9'] }).error;
    assert.match(dos, /^--publico 08, 09: las marcas 08 y 09 no necesitan esa decisión \(no pierden .*Quite esos --publico/);
    const sinUso = mensajeSinUso(['03', '04'], { '01': 'Ing. Ana Ficticia', '02': 'Dra. Ana Ficticia', '03': 'Ana Ficticia', '04': 'Ana Ficticia' });
    assert.match(sinUso, /el original cambió en el lugar de esas marcas/);
    assert.match(mensajeSinUso(['02'], { '01': 'Ing. Ana Ficticia', '02': 'Ana Ficticia' }), /el original cambió en el lugar de esa marca: .*de ahí sale su valor/);
  });
  test('también en los ESTILOS: el comentario con la marca cambia (al lado y el dato): pide decidir y dice el archivo', () => {
    const textos = cambiar(`/* hecho por ${v['03']} */`, '/* hecho por: Autora Imaginada Beta */', 'estilos');
    assert.match(publicar({ textos, conAnterior: false }).error, /en el lugar de la marca 03 o justo al lado/);
    const r = publicar({ textos });
    assert.match(r.error, /^la marca 03 pierde un lugar .*\(marca 03: estilos\.css publicado, línea 1\)/);
    sinValores(r.error, 'Autora Imaginada Beta');
    assert.equal(publicar({ textos, lista: ['Autora Imaginada Beta'] }).error, null);
  });
});

describe('99 §240 r3: Babel 7.25.0 se descarga con reintentos y un error claro (scripts/facturacion-babel.mjs)', () => {
  test('sin red: 3 intentos y un mensaje que dice cuántos y por qué (no se salta)', async () => {
    let llamadas = 0;
    const falla = async () => { llamadas++; throw new Error('sin conexión (inventado)'); };
    await assert.rejects(descargarBabel({ fetch: falla, esperas: [0, 0] }), (e) => {
      assert.match(e.message, /tras 3 intentos/);
      assert.match(e.message, /intento 1: sin conexión.*intento 2: sin conexión.*intento 3: sin conexión/);
      assert.match(e.message, /cdnjs\.cloudflare\.com/);
      return true;
    });
    assert.equal(llamadas, INTENTOS_DESCARGA);
    assert.equal(INTENTOS_DESCARGA, 3);
  });
  test('un archivo con otra huella NUNCA se usa (ni una respuesta de error del servidor)', async () => {
    const otro = async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('var Babel = {};').buffer });
    await assert.rejects(descargarBabel({ fetch: otro, esperas: [0, 0] }), /huella SRI esperada/);
    const caido = async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) });
    await assert.rejects(descargarBabel({ fetch: caido, esperas: [0, 0] }), /respuesta 503/);
  });
  test('se recupera si el segundo intento sí trae el archivo con su huella', { skip: existsSync(COPIA_BABEL) ? false : 'sin una copia comprobada de Babel en esta máquina' }, async () => {
    const bytes = readFileSync(COPIA_BABEL);
    let n = 0;
    const segunda = async () => { n++; if (n === 1) throw new Error('corte pasajero (inventado)'); return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) }; };
    assert.equal((await descargarBabel({ fetch: segunda, esperas: [0, 0] })).length, bytes.length);
    assert.equal(n, 2);
  });
});

// ── Un generador INVENTADO con la firma de cdm-g1 ──────────────────────────────────────────────────────────────────
const CDM = generadorPorId('cdm-g1');
const PROGRAMA_PUB = [
  'const { useState } = React;',
  `// ${CDM.firma[0]}`,
  'const NIT = `<w:t>__SGM_DATO_01__</w:t>`;',
  'const OT = "__SGM_DATO_02__"; // valor de la plantilla: __SGM_DATO_02__',
  'function App() { return <div>Pedido __SGM_DATO_03__</div>; }',
  "ReactDOM.createRoot(document.getElementById('root')).render(<App/>);"
].join('\n');
const ESTILOS_PUB = 'body{margin:0}\n.x{color:#123456}';
const VALORES = { '01': '999.888.777-1', '02': '12345678901', '03': '5555555555' };
const MARCAS_PUB = { '01': ['js-plantilla'], '02': ['js-comilla-doble', 'js-comentario-linea'], '03': ['jsx-texto'] };
const TABLA_PUB = tablaDe(PROGRAMA_PUB, ESTILOS_PUB, MARCAS_PUB);
const programaOriginal = () => restaurarPrograma(PROGRAMA_PUB, VALORES, MARCAS_PUB);
function htmlDe({ programa = programaOriginal(), datos, estilos = ['body{margin:0}', '.x{color:#123456}'] } = {}) {
  const d = datos ?? `// comentario del original
window.APP_DATA = {
  catalogo: [{"id": 1, "desc": "Ítem ficticio", "unidad": "Lts", "precio": 10.5}],
  ots: [{"matricula": "TX-FICTICIO", "ot": 1, "sn": "SN-0", "mva": 2.0}],
  subestacionesCatalogo: [{"subestacion": "S/E FICTICIA", "codigo": 1}],
  templateB64: "QUJDRA==",
};`;
  return `<!DOCTYPE html><html><head><title>x</title>${estilos.map((s) => `<style>${s}</style>`).join('')}</head><body><div id="root"></div>
<script id="app-data">${d}</script>
<script type="text/babel" id="app-code">${programa}</script></body></html>`;
}
const enBytes = (s) => new TextEncoder().encode(s);
const cargaDe = (html, extra = {}) => prepararCarga({
  html, nombre: 'Generador_Ficticio.html', bytes: enBytes(html), idElegido: 'cdm-g1',
  publicado: { programa: PROGRAMA_PUB, estilos: ESTILOS_PUB, tabla: TABLA_PUB }, ...extra
});

describe('prepararCarga (generador inventado)', () => {
  test('arma el JSON con __extra, su huella, el archivo y «programa igual»', async () => {
    const html = htmlDe();
    const c = await cargaDe(html);
    assert.equal(c.id, 'cdm-g1');
    assert.equal(c.reconocidoPor, 'programa');
    const datos = JSON.parse(c.datosTexto);
    assert.deepEqual(Object.keys(datos), ['catalogo', 'ots', 'subestacionesCatalogo', 'templateB64', '__extra']);
    assert.deepEqual(datos.__extra, VALORES);
    assert.equal(c.huella, sha(c.datosTexto));
    assert.equal(c.bytes, Buffer.byteLength(c.datosTexto));
    assert.deepEqual(c.archivo, { nombre: 'Generador_Ficticio.html', bytes: enBytes(html).length, sha256: sha(html) });
    assert.deepEqual(c.programa, { sha256: sha(programaOriginal()), igual: true, estilosIguales: true });
    assert.deepEqual(c.avisos, []);
    assert.equal(c.nExtra, 3);
    assert.equal(c.resumen.find((r) => r.clave === '__extra').detalle, '3 datos');
  });
  test('el programa del archivo cambió lejos de las marcas: se puede guardar, con el aviso «DISTINTO»', async () => {
    const c = await cargaDe(htmlDe({ programa: programaOriginal() + '\n// corrección nueva' }));
    assert.equal(c.reconocidoPor, 'firma');
    assert.equal(c.programa.igual, false);
    assert.match(c.avisos[0], /DISTINTO del publicado/);
    assert.deepEqual(JSON.parse(c.datosTexto).__extra, VALORES);
  });
  test('estilos distintos: lo dice', async () => {
    const c = await cargaDe(htmlDe({ estilos: ['body{margin:1px}'] }));
    assert.equal(c.programa.estilosIguales, false);
    assert.ok(c.avisos.some((a) => /estilos/.test(a)));
  });
  test('NIEGA un archivo de OTRO generador (y dice cuál es)', async () => {
    const moto = generadorPorId('moto');
    const html = htmlDe({ programa: `// ${moto.firma[0]}\nconst a = 1;` });
    await assert.rejects(cargaDe(html), (e) => e instanceof ErrorCarga && /MOTOTRANSPORTAMOS/.test(e.message) && /no el de CDM/.test(e.message));
  });
  test('NIEGA un archivo que no es de ninguno', async () => {
    await assert.rejects(cargaDe(htmlDe({ programa: 'const a = 1;' })), /No se reconoce/);
    await assert.rejects(cargaDe('<html><body>nada</body></html>'), /no parece un generador/);
  });
  test('NIEGA datos sin una clave obligatoria, con __extra propia o ejecutables', async () => {
    await assert.rejects(cargaDe(htmlDe({ datos: 'window.APP_DATA = { catalogo: [], ots: [], subestacionesCatalogo: [] };' })), /le faltan datos.*Plantilla Word del acta/);
    await assert.rejects(cargaDe(htmlDe({ datos: 'window.APP_DATA = { catalogo: [], ots: [], subestacionesCatalogo: [], templateB64: "", __extra: {} };' })), /campo reservado/);
    await assert.rejects(cargaDe(htmlDe({ datos: 'window.APP_DATA = { catalogo: fetch("x"), ots: [], subestacionesCatalogo: [], templateB64: "" };' })), ErrorCarga);
  });
  test('NIEGA si el programa cambió justo donde está un dato privado', async () => {
    const html = htmlDe({ programa: programaOriginal().replace('<div>Pedido 5555555555</div>', '<p>Pedido nuevo 5555555555</p>') + '\n' });
    await assert.rejects(cargaDe(html), /cambió justo donde van 1 dato/);
  });
  test('NIEGA un archivo con un valor hostil donde va un dato (no lo acepta como «programa igual»)', async () => {
    const html = htmlDe({ programa: programaOriginal().replace('<div>Pedido 5555555555</div>', '<div>Pedido 1/,x(),/x</div>') });
    await assert.rejects(cargaDe(html), ErrorCarga);
    // Propio de cada lugar: en texto JSX, unas llaves; en la plantilla, un «`»; en la cadena, su comilla.
    for (const [de, a] of [['<div>Pedido 5555555555</div>', '<div>Pedido {alert(1)}</div>'], ['`<w:t>999.888.777-1</w:t>`', '`<w:t>a`+alert(1)+`</w:t>`'],
      ['"12345678901"; // valor de la plantilla: 12345678901', '"x" + alert(1) + ""; // valor de la plantilla: x" + alert(1) + "']]) {
      await assert.rejects(cargaDe(htmlDe({ programa: programaOriginal().replace(de, a) })), ErrorCarga, a);
    }
  });
  test('NIEGA si la tabla de marcas publicada no es la de ese programa (sitio publicado a medias)', async () => {
    const otra = tablaDe(PROGRAMA_PUB + '\n', ESTILOS_PUB, MARCAS_PUB);
    await assert.rejects(cargaDe(htmlDe(), { publicado: { programa: PROGRAMA_PUB, estilos: ESTILOS_PUB, tabla: otra } }), /tabla de marcas no coinciden/);
    await assert.rejects(cargaDe(htmlDe(), { publicado: { programa: PROGRAMA_PUB, estilos: ESTILOS_PUB } }), /No se pudo leer el programa publicado/);
    assert.equal(await tablaCorresponde(TABLA_PUB, PROGRAMA_PUB, ESTILOS_PUB), true);
    assert.equal(await tablaCorresponde(otra, PROGRAMA_PUB, ESTILOS_PUB), false);
  });
  test('NIEGA datos de más de 1 MB y un archivo vacío', async () => {
    const grande = `window.APP_DATA = { catalogo: [], ots: [], subestacionesCatalogo: [], templateB64: "${'A'.repeat(TOPE_DATOS_BYTES)}" };`;
    await assert.rejects(cargaDe(htmlDe({ datos: grande })), /máximo/);
    await assert.rejects(prepararCarga({ html: '', nombre: 'x.html', bytes: new Uint8Array(0), idElegido: 'cdm-g1', publicado: { programa: PROGRAMA_PUB, estilos: ESTILOS_PUB, tabla: TABLA_PUB } }), /vacío/);
  });
  test('la huella es SHA-256 en hexadecimal (texto UTF-8 y bytes)', async () => {
    assert.equal(await huellaSha256('Ñandú – ok'), sha('Ñandú – ok'));
    assert.equal(await huellaSha256(enBytes('abc')), sha('abc'));
  });
  test('resumen en palabras', () => {
    const r = resumenDatos({ catalogo: [1, 2], templateB64: 'x'.repeat(4096), contrato: { a: 1 }, otra: 3 });
    assert.deepEqual(r.map((x) => [x.etiqueta, x.detalle]), [
      ['Catálogo de ítems y precios', '2 registros'], ['Plantilla Word del acta', '4 KB'], ['Datos del contrato', '1 dato'], ['otra', '3']
    ]);
  });
});

describe('revisión por forma (lo que no puede quedar en un archivo público)', () => {
  test('encuentra NIT, números con puntos de miles, números largos, cédula escrita, base64 y APP_DATA', () => {
    const b64 = 'UEsDB' + 'A'.repeat(30);
    const t = ['nit 999.888.777-1', 'valor $ 12.345.678,00', 'ot 12345678901', 'CC: 1', `b64 "${b64}"`, 'window.APP_DATA = {'].join('\n');
    const tipos = literalesPorForma(t).map((x) => x.tipo);
    for (const tipo of ['NIT', 'número con puntos de miles', 'número largo', 'cédula escrita', 'plantilla o imagen en base64', 'datos del generador escritos en el programa']) {
      assert.ok(tipos.includes(tipo), tipo);
    }
    assert.ok(literalesPorForma(t).every((x) => !/\d/.test(x.muestra)), 'la muestra no lleva cifras');
  });
  test('no confunde números técnicos, colores CSS, decimales cortos ni marcas', () => {
    const t = ['const DIA = 86400000;', 'color: #000000; background:#123456;', '"1.500" o "1.000"', marca('07'), ...NUMEROS_TECNICOS].join('\n');
    assert.deepEqual(literalesPorForma(t), []);
  });
  test('99 §240: encuentra matrículas, fechas, periodos y cantidades de filas de ejemplo (inventadas), con la muestra tapada', () => {
    const t = ['placeholder="Ej. T9-Z/Z-QQQ, T9A-Z/Q-WWW"', '`<w:t> 09/09/1999 – 10/10/99</w:t>`', '// Cartagena, 9 de septiembre 1999.',
      '`ACTA DE SEPTIEMBRE DE 1999`', '// del acta modelo (oct-1999)', "'Ítem ficticio. (X9900 Lts)'", "'(X9,5 UND)'"].join('\n');
    const r = literalesPorForma(t);
    const tipos = r.map((x) => x.tipo);
    assert.equal(tipos.filter((x) => x === 'matrícula de transformador').length, 2);
    assert.equal(tipos.filter((x) => x === 'fecha').length, 3);
    assert.equal(tipos.filter((x) => x === 'periodo').length, 3);
    assert.equal(tipos.filter((x) => x === 'cantidad de una fila de ejemplo').length, 2);
    assert.ok(r.every((x) => !/\d/.test(x.muestra)), 'sin cifras');
    assert.ok(r.filter((x) => x.tipo === 'matrícula de transformador').every((x) => !/[A-Z]/.test(x.muestra)), 'la matrícula sale tapada entera');
  });
  test('99 §240: no confunde columnas CSS, versiones, tensiones, fechas de las notas de SGM ni meses sueltos', () => {
    const t = ['.x{grid-column:2/3}', 'react/18.3.1/umd', 'TENSION 230/115/69/34.5/13.2 KV', '(2026-11-30)', 'márgenes 0/70',
      "const MESES = ['Enero','Febrero','Marzo'];", 'fmt(fsi.getMonth())', 'el mes de ${mesLower} del ${yyyy}', 'T1-${x}', 'dd/mm/aaaa',
      'offset-2020', 'const MESES_LOWER = MESES.map(m => m.toLowerCase());', '`${yyyy}-${mm}-${dd}`', 'jszip/3.10.1/jszip.min.js',
      'TR_${matricula}', 'T1-${a}/${b}', 'RESPALDO, TRAFO-MOVIL...', "tipo === 'TRAFO-MOVIL'", 'utf8-abc', 'node20-test1.5', 'T-${x}'].join('\n');
    assert.deepEqual(literalesPorForma(t, { codigoDelModulo: true }), [], 'en el CÓDIGO del módulo');
    assert.deepEqual(FECHAS_DE_NOTAS, ['2026-11-30'], 'solo la fecha de las notas del módulo');
  });
  test('99 §240 r4: la fecha de las notas de SGM se exceptúa SOLO en el código del módulo; en un programa publicado se ve (y el script no la exceptúa)', () => {
    for (const f of FECHAS_DE_NOTAS) {
      assert.deepEqual(literalesPorForma(`// medido el ${f}`, { codigoDelModulo: true }), []);
      assert.deepEqual(literalesPorForma(`useState('${f}')`).map((x) => x.tipo), ['fecha'], 'un programa publicado (sin la opción)');
      assert.deepEqual(literalesPorForma(`useState('${f}')`, { codigoDelModulo: 'sí' }).map((x) => x.tipo), ['fecha'], 'solo con true');
    }
    // El script que publica un programa revisa lo saneado SIN la excepción.
    const script = readFileSync(new URL('../scripts/facturacion-programa.mjs', import.meta.url), 'utf8');
    assert.match(script, /literalesPorForma\(saneado\.programa\)/);
    assert.doesNotMatch(script, /codigoDelModulo/);
  });
  test('99 §240 r4: ve las demás formas de las listas de transformadores (puesta a tierra, el móvil con su subestación y «T-<letras><n>»), todo inventado', () => {
    const casos = [
      "'TPT9-QQQ99.9'", '`<w:t>TR_TPT9-QQQ99.9</w:t>`', '// tpt9-qqq99.9', 'QQQQ9-ZZZ99.9', 'TPT9-QQQQ99,9', '"TPT9Q-Q/Q-ZZZ99,9"',
      'TRAFO-MOVIL QQQ 999/99.9/99.9', "'TRAFO-MOVIL QQQ 99.9/99.9'", "placeholder=\"Ej. T-QQQ99, otra\"", "'t-qqq99'"
    ];
    for (const t of casos) {
      const r = literalesPorForma(t);
      assert.deepEqual(r.map((x) => x.tipo), ['matrícula de transformador'], t);
      assert.ok(!/[A-Za-z\d]/.test(r[0].muestra), 'la matrícula sale tapada entera: ' + t);
    }
  });
  test('99 §240 r5: ve una matrícula PEGADA a letras o cifras al final (inventadas), tapada; los controles siguen sin marcarse', () => {
    const casos = [
      'TPT9-QQQ99.9KV', 'T-QQQ99A', "'T-QQQ9X'", '`<w:t>TPT9-QQQ99.9KV</w:t>`', 'tpt9-qqq99,9kv', 'T9-Q/Q-ZZZ9A', 'T9-Q/Q-ZZZKV',
      'TRAFO-MOVIL QQQ 999/99KV', 'TRAFO-MOVIL QQQ 999/99.9/99.9KV', 'T9-Q/Q-ZZZ123', 'T-QQQ991', 'TPT9-QQQ99.912'
    ];
    for (const t of casos) {
      const r = literalesPorForma(t);
      assert.deepEqual(r.map((x) => x.tipo), ['matrícula de transformador'], t);
      assert.ok(!/\d/.test(r[0].muestra) && !/Q|Z|q/.test(r[0].muestra), 'tapada: ' + t);
    }
    for (const t of ['utf8-abc', 'node20-test1.5', 'es2015-preset', 'React18-dom18.3', 'x-abc12.5', 'grid-col12.5', 'T-${x}', 'T-ABC', 'T-AB12',
      'T-ABCDE1', 'T-Shirt12', 'IT-ABCDEF12', "tipo === 'TRAFO-MOVIL'", 'RESPALDO, TRAFO-MOVIL...', 'TR_${matricula}', 'T1-${a}/${b}']) {
      assert.deepEqual(literalesPorForma(t, { codigoDelModulo: true }), [], t);
    }
  });
  test('99 §240 r3: ve matrículas pegadas a «_», en minúsculas, con un guion de más o sin guion tras el número; fechas aaaa-mm-dd, dd-mm-aaaa y dd.mm.aaaa; y periodos con guion, «/», «_» o punto (todo inventado)', () => {
    const casos = [
      ['`<w:t>TR_T9-Q/Q-ZZZ</w:t>`', 'matrícula de transformador'],
      ["'t9-q/q-zzz'", 'matrícula de transformador'],
      ['// T9-Q-Q/Q-ZZZZ', 'matrícula de transformador'],
      ['"T9Q/Q-ZZZ"', 'matrícula de transformador'],
      ["useState('1999-09-09')", 'fecha'],
      ['// 09-09-1999', 'fecha'],
      ['`09.09.1999`', 'fecha'],
      ['ACTA Septiembre-1999', 'periodo'],
      ['// septiembre/1999', 'periodo'],
      ["'marzo-1999'", 'periodo'],
      ['Liquidacion_abril_1999', 'periodo'],
      ['corte sep.1999', 'periodo']
    ];
    for (const [t, tipo] of casos) {
      const r = literalesPorForma(t);
      assert.deepEqual(r.map((x) => x.tipo), [tipo], t);
      assert.ok(!/\d/.test(r[0].muestra), 'sin cifras: ' + t);
      if (tipo.startsWith('matrícula')) assert.ok(!/[A-Za-z]/.test(r[0].muestra), 'la matrícula sale tapada entera: ' + t);
    }
  });
});

describe('el programa que corre HOY frente al del archivo cargado', () => {
  const vigenteDe = async (programaDelArchivo, extra = VALORES) => ({
    version: 2, datos: JSON.stringify({ catalogo: [], __extra: extra }),
    programa: { sha256: await huellaSha256(programaDelArchivo), igual: true, estilosIguales: true }
  });
  test('igual: el publicado con los datos privados de la versión ES el programa del archivo', async () => {
    const r = await estadoProgramaVigente(PROGRAMA_PUB, await vigenteDe(programaOriginal()), MARCAS_PUB);
    assert.equal(r.estado, 'igual');
    assert.equal(r.programa, programaOriginal());
  });
  test('distinto: el archivo traía una corrección aún no publicada (y deja de serlo cuando se publica)', async () => {
    const corregido = programaOriginal() + '\n// corrección del Ingeniero';
    const v = await vigenteDe(corregido);
    assert.equal((await estadoProgramaVigente(PROGRAMA_PUB, v, MARCAS_PUB)).estado, 'distinto');
    assert.equal((await estadoProgramaVigente(PROGRAMA_PUB + '\n// corrección del Ingeniero', v, MARCAS_PUB)).estado, 'igual', 'publicado el programa nuevo, el aviso se va solo');
  });
  test('distinto: se publicó OTRO programa después de cargar (con un dato privado distinto también)', async () => {
    const v = await vigenteDe(programaOriginal());
    assert.equal((await estadoProgramaVigente(PROGRAMA_PUB.replace('Pedido', 'Pedido N.'), v, MARCAS_PUB)).estado, 'distinto');
    assert.equal((await estadoProgramaVigente(PROGRAMA_PUB, await vigenteDe(programaOriginal(), { ...VALORES, '03': '4444444444' }), MARCAS_PUB)).estado, 'distinto');
  });
  test('faltan: el publicado trae una marca que la versión no tiene (o un valor hostil escrito directo en la base)', async () => {
    const v = await vigenteDe(programaOriginal());
    const r = await estadoProgramaVigente(PROGRAMA_PUB + '\n// __SGM_DATO_99__', v, MARCAS_PUB);
    assert.equal(r.estado, 'faltan');
    assert.match(r.mensaje, /vuelva a cargar/i);
    for (const h of ['1/,x(),/x', '{alert(1)}', 'a<b>']) {
      const hostil = await vigenteDe(programaOriginal(), { ...VALORES, '03': h });
      assert.equal((await estadoProgramaVigente(PROGRAMA_PUB, hostil, MARCAS_PUB)).estado, 'faltan', h);
    }
    // Una marca sin lugar en la tabla tampoco se arma.
    assert.equal((await estadoProgramaVigente(PROGRAMA_PUB, v, { '01': ['js-plantilla'] })).estado, 'faltan');
  });
});

describe('textos de la pantalla', () => {
  test('estado de un generador', () => {
    assert.equal(estadoGenerador(null).tipo, 'vacio');
    const e = estadoGenerador({ version: 3, cargadoPor: { nombre: 'Admin Ficticio' }, cargadoEnMs: Date.UTC(2026, 10, 30, 15, 15), programa: { igual: false } });
    assert.equal(e.tipo, 'ok');
    assert.match(e.texto, /versión 3 · 30\/11\/2026.*10:15 · por Admin Ficticio/);
    assert.match(e.aviso, /Al cargar la versión 3.*cambios de programa/, 'sin comparar todavía: lo anotado al cargar, como algo de esa fecha');
    assert.equal(estadoGenerador({ version: 1, programa: { igual: true } }).aviso, '');
    // El nombre es el del perfil tal cual (99 §240): vacío o no texto → «un administrador».
    for (const nombre of ['', '   ', 12345, null, { a: 1 }]) assert.match(estadoGenerador({ version: 2, cargadoPor: { nombre } }).texto, /por un administrador$/, String(nombre));
  });
  test('estado de un generador según el programa que corre HOY', () => {
    const v = { version: 4, programa: { igual: false } };
    assert.equal(estadoGenerador(v, 'igual').aviso, '', 'ya se publicó el programa del archivo: sin aviso (aunque al cargar era distinto)');
    assert.match(estadoGenerador({ version: 4, programa: { igual: true } }, 'distinto').aviso, /no es el mismo del archivo de la versión 4/);
    assert.match(estadoGenerador(v, 'faltan').aviso, /vuelva a cargar/);
    // 99 §240: las marcas son de datos privados O de textos de actas anteriores: el aviso no dice solo «privados».
    assert.match(estadoGenerador(v, 'faltan').aviso, /datos que esta versión no trae \(privados o de actas anteriores\)/);
  });
  test('sin poder leer la lista NO dice «sin datos»', () => {
    const e = estadoGenerador(null, undefined, { sinLectura: true });
    assert.equal(e.tipo, 'desconocido');
    assert.doesNotMatch(e.texto, /Sin datos/);
    assert.match(e.texto, /No se pudo leer si este generador tiene datos/);
    // 99 §240: sin culpar a la conexión (la lectura también se niega si el perfil no está activo).
    assert.doesNotMatch(e.texto, /conexi/);
  });
  test('el nombre de la tarjeta es el mismo de los mensajes', () => {
    for (const g of GENERADORES) assert.ok(nombreGenerador(g).startsWith(tituloGenerador(g) + ' · contrato'), g.id);
  });
  test('tamaños y fechas', () => {
    assert.equal(tamano(261 * 1024), '261 KB');
    assert.equal(tamano(10), '1 KB');
    assert.equal(tamano(1.5 * 1024 * 1024), '1,5 MB');
    assert.equal(fechaHora(null), '');
  });
});
