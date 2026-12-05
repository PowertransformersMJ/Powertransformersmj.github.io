// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · los 7 generadores de actas de conciliación (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-11-30): «integra en producción un módulo llamado facturación» con los generadores
// de actas de conciliación de AFINIA (un HTML autónomo por contratista, repo local `generadores-actas-afinia`).
//
// CÓMO SE PARTE CADA GENERADOR (el repo es PÚBLICO; decisión del Ingeniero, 99 §240: en el repo NO queda ningún dato
// real):
//   · El PROGRAMA (la app React del <script id="app-code">) se publica en assets/facturacion/<id>/app.jsx, igual
//     al original salvo los DATOS que traía escritos, cada uno cambiado por una marca `__SGM_DATO_NN__`:
//       - privados: cédulas, NIT, pedidos, valores, nombres de personas, OT, series;
//       - de actas anteriores y del catálogo: fechas y periodos, matrículas, alcances con sus subestaciones y su
//         potencia, descripciones de ítems del catálogo con sus cantidades de ejemplo, las frases de alcance de cada ítem
//         (tablas ALCANCE_FRASES y ALCANCE_FAMILIAS: copian el catálogo), los textos de las filas de ejemplo de las
//         plantillas (también los trozos que repetían un comentario, un ejemplo de un campo o un mensaje de error), los
//         cargos de los firmantes de AFINIA y, en PLS-RCO, la fecha de la comunicación de aceptación, el periodo y las OT
//         del acta modelo y el plazo de entrega del contrato; desde 99 §240 r3 también el objeto largo del contrato de
//         APPLUS (con el que su programa arma el alcance), las anclas de ubicación copiadas de las plantillas (zona,
//         departamento, municipio, subestación y código DANE del acta de ejemplo, y lo que las repite en un comentario),
//         los nombres de lugar de los ejemplos de los campos (zona, departamento, municipio, subestación: no son lógica),
//         los ejemplos de los buscadores sacados del catálogo y los años de las actas citadas en un comentario.
//     Los estilos, en estilos.css (con sus marcas, si traen alguna). Cada marca tiene su CONTEXTO (dónde está en el
//     programa) y su clase de caracteres: ver domain/facturacion_marcas.js y assets/facturacion/<id>/marcas.json.
//   · Los DATOS (window.APP_DATA: catálogo y precios, transformadores y OT, plantillas Word…) y los valores de las
//     marcas (en APP_DATA.__extra, clave NN → texto) viven SOLO en Firestore: facturacion_generadores/{id}, que solo
//     leen y escriben administradores con perfil (firestore.rules, bloque «Facturación»). Excepción decidida por el
//     Ingeniero: los datos del contrato que Aceite recuerda en el navegador del administrador (99 §240.10).
//   · Al abrir un generador, la página pone las marcas de vuelta con los datos de Firestore ANTES de compilar: el
//     programa que corre es, letra por letra, el del archivo original (fidelidad del acta).
//   · Lo que SÍ queda escrito en los archivos publicados, a propósito (99 §240; la misma lista está en la cabecera de
//     tests/facturacion_literales.test.js):
//       - los números de contrato, los nombres de los contratistas, la razón social del contratante (CARIBEMAR /
//         AFINIA), los nombres cortos de servicio de las tarjetas (`servicio`) y la «firma» con que se reconoce el
//         archivo (`firma`): decisión del Ingeniero;
//       - la geografía que es LÓGICA del programa (listas de zonas, departamentos, municipios y códigos DANE que el
//         programa usa para elegir o validar): decisión del Ingeniero. Hoy esas listas vienen en los datos (catálogo de
//         subestaciones, en Firestore); en los programas solo queda «Cartagena», la ciudad fija de la fecha del acta, y
//         un comentario que explica por qué la clave de una subestación lleva el departamento (nombres repetidos del
//         inventario);
//       - los rótulos fijos de las plantillas (p. ej. «Centro de Costo:») y el vocabulario genérico del oficio con que el
//         programa arma sus fórmulas (p. ej. «MANTENIMIENTO SOBRE TRANSFORMADOR DE POTENCIA, ACCIONES CORRECTIVAS
//         MAYORES …»; VOCABULARIO_COMUN de la prueba): no son datos de un acta.
//     Ningún precio, NIT, cédula, OT, serie, pedido, reserva, nombre de persona, cargo de un firmante, fecha, periodo,
//     matrícula, descripción de ítem del catálogo (ni entera ni a trozos), frase de alcance, fila de ejemplo de una
//     plantilla, condición del contrato, objeto largo de un contrato ni lugar copiado de un acta.
// Puro: sin DOM ni Firebase (se prueba en Node). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { RE_MARCA, marca, TOPE_VALOR, valorSeguro, claseDe, CONTEXTOS } from './facturacion_marcas.js';

/** Colección de Firestore y su subcolección de versiones (cada carga guarda una versión inmutable). */
export const COL_FACTURACION = 'facturacion_generadores';
export const SUB_VERSIONES = 'versiones';

/** Las librerías que cargan los 7 originales, en su orden y con sus versiones exactas (cdnjs). */
export const CDN_GENERADOR = Object.freeze([
  'https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/babel-standalone/7.25.0/babel.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
]);
/**
 * La huella (SRI) de cada librería: el navegador se NIEGA a correrla si el archivo del CDN no es exactamente ese (la
 * página del generador tiene la sesión del administrador). Son las que publica cdnjs para esas versiones (comprobadas
 * contra el archivo descargado el 2026-11-30). Mismo archivo, mismo comportamiento: no cambia el acta.
 */
export const SRI_GENERADOR = Object.freeze({
  [CDN_GENERADOR[0]]: 'sha512-QVs8Lo43F9lSuBykadDb0oSXDL/BbZ588urWVCRwSIoewQv/Ewg1f84mK3U790bZ0FfhFa1YSQUmIhG+pIRKeg==',
  [CDN_GENERADOR[1]]: 'sha512-6a1107rTlA4gYpgHAqbwLAtxmWipBdJFcq8y5S/aTge3Bp+VAklABm2LO+Kg51vOWR9JMZq1Ovjl5tpluNpTeQ==',
  [CDN_GENERADOR[2]]: 'sha512-iBHlmNVgwp1J4851YYyRSUI819eTFik00IL4D5R1ZZm+ZeVl7d/paILVF1X7HOT6z9OCIFxzDByrDX6y8wCD9w==',
  [CDN_GENERADOR[3]]: 'sha512-XMVd28F1oH/O71fzwBnV7HucLxVwtxf26XV8P4wPk26EDxuGZ91N8bsOttmnomcCD3CS5ZMRL50H0GgOHvegtg==',
  [CDN_GENERADOR[4]]: 'sha512-r22gChDnGvBylk90+2e/ycr3RVrDi8DIOkIGNhJlKfuyQM4tIRAI062MaV8sfjQKYVGjOBaZBOA87z+IhZE9DA=='
});

const g = (o) => Object.freeze({ ...o, firma: Object.freeze(o.firma), claves: Object.freeze(o.claves), almacenLocal: Object.freeze(o.almacenLocal || []), recuerda: o.recuerda === true, nota: o.nota || '' });

/**
 * Los 7 generadores. `firma`: textos (públicos: número de contrato y contratista) que el programa del archivo
 * original debe traer TODOS para reconocerlo. `claves`: lo que su APP_DATA debe traer. `archivo`: su nombre en el
 * repo de origen (solo orientativo: se reconoce por el contenido, no por el nombre). `almacenLocal`: las claves que su
 * programa escribe en el localStorage del navegador; con esa clave propia, SGM las borra al abrirlo y al cerrarlo
 * (`borrarAlmacenLocal`). `recuerda`: si SGM le deja recordar eso de una vez a otra, atado a los datos del contrato y
 * al programa (`domain/facturacion_recuerdo.js`, 99 §240.10). `nota`: lo que la pantalla le dice al administrador sobre ese generador.
 */
export const GENERADORES = Object.freeze([
  g({
    id: 'applus', contratista: 'APPLUS NORCONTROL', contrato: '4124000150',
    servicio: 'Brigada de mantenimiento y pruebas eléctricas', archivo: 'Generador_Acta_Applus.html',
    firma: ['Contrato 4124000150 · APPLUS NORCONTROL ↔ AFINIA'],
    claves: ['catalogo', 'ots', 'subestacionesCatalogo', 'templateBrigadaB64', 'templatePruebasB64', 'firmaBlancaBrigadaB64', 'firmaBlancaPruebasB64']
  }),
  g({
    id: 'cdm-g1', contratista: 'CDM', contrato: '4124000154', grupo: 'G1',
    servicio: 'Mantenimiento de transformadores', archivo: 'Generador_Acta_CDM_AFINIA.html',
    firma: ['Contrato 4124000154 G1 · Mantenimiento de transformadores · CDM ↔ AFINIA'],
    claves: ['catalogo', 'ots', 'subestacionesCatalogo', 'templateB64']
  }),
  g({
    id: 'tys-g2', contratista: 'CONSORCIO TYS', contrato: '4124000155', grupo: 'G2',
    servicio: 'Mantenimiento de transformadores', archivo: 'Generador_Acta_TYSG2_AFINIA.html',
    firma: ['Contrato 4124000155 G2 · Mantenimiento de transformadores · TYS ↔ AFINIA'],
    claves: ['catalogo', 'subestacionesCatalogo', 'ots', 'templateB64']
  }),
  g({
    id: 'tys-g3', contratista: 'CONSORCIO TYS', contrato: '4124000156', grupo: 'G3',
    servicio: 'Mantenimiento de transformadores', archivo: 'Generador_Acta_TYSG3_AFINIA.html',
    firma: ['Contrato 4124000156 G3 · Mantenimiento de transformadores · TYS ↔ AFINIA'],
    claves: ['catalogo', 'subestacionesCatalogo', 'ots', 'templateB64']
  }),
  g({
    id: 'moto', contratista: 'MOTOTRANSPORTAMOS', contrato: '4125000067',
    servicio: 'Traslado y movilización de transformadores', archivo: 'Generador_Acta_Moto_AFINIA.html',
    firma: ['Contrato 4125000067 · Traslado y movilización de transformadores · MOTOTRANSPORTAMOS ↔ AFINIA'],
    claves: ['catalogo', 'subestacionesCatalogo', 'ots', 'templateB64']
  }),
  g({
    id: 'pls-rco', contratista: 'CONSORCIO PLS - RCO', contrato: '4125000143',
    servicio: 'Suministro de elementos y accesorios para transformadores', archivo: 'Generador_Acta_PLSRCO_AFINIA.html',
    firma: ['Contrato 4125000143 · CONSORCIO PLS - RCO', 'Suministro de elementos y accesorios para transformadores de potencia · PLS-RCO ↔ AFINIA'],
    claves: ['contrato', 'catalogo', 'subestacionesCatalogo', 'ots', 'templateB64', 'membrete']
  }),
  g({
    id: 'aceite-cidet-cdm', contratista: 'UNIÓN TEMPORAL CIDET – CDM', contrato: '4125000086',
    servicio: 'Toma de muestras y ensayos de aceite', archivo: 'Generador_Acta_Analisis_Aceite_AFINIA.html',
    firma: ["contrato: '4125000086'", 'Toma de muestras y ensayos de aceites dieléctricos'],
    claves: ['catalogo', 'ots', 'tpts', 'subestacionesCatalogo', 'templateB64'],
    // Su programa «recuerda» en el navegador los datos del contrato del paso 3 (NIT, pedido, firmante y su cédula…):
    // los escribe TODOS apenas se abre, los cambie o no. Antes SGM los borraba al abrir y al cerrar (99 §240.4); el
    // Ingeniero decidió que los recuerde (99 §240.10). SGM los ata a los datos del contrato y al programa: un original
    // con otros datos del contrato arranca con los del archivo; uno que solo trae OT nuevas, no.
    almacenLocal: ['actaAnalisisAceite.contrato.v2'],
    recuerda: true,
    nota: 'Los datos del contrato del paso 3 quedan guardados en este navegador desde que abre el generador (aunque no los cambie, y también después de cerrar sesión) y salen así en la próxima acta. Si carga en Facturación un original con otros datos del contrato u otros textos fijos del acta, o si cambia el programa del generador, arranca con los del archivo; si el original solo trae transformadores u OT nuevas, lo recordado se mantiene. Un dato que deje vacío vuelve a salir con el del archivo.'
  })
]);

export const IDS_GENERADORES = Object.freeze(GENERADORES.map((x) => x.id));

/**
 * Borra de `almacen` (el localStorage del navegador) lo que el programa de un generador guarda ahí con su clave propia
 * (o lo de los 7, sin `id`). Lo que Aceite recuerda (`domain/facturacion_recuerdo.js`, 99 §240.10) no se toca: va en
 * otras claves. Nunca lanza: un navegador sin almacén o que lo niega no debe impedir abrir
 * ni cerrar nada.
 */
export function borrarAlmacenLocal(almacen, id) {
  const gens = id ? GENERADORES.filter((x) => x.id === id) : GENERADORES;
  for (const gen of gens) {
    for (const k of gen.almacenLocal) {
      try { if (almacen) almacen.removeItem(k); } catch (_) { /* sin almacén: nada que borrar */ }
    }
  }
}

/** El generador de un id, o null. */
export function generadorPorId(id) {
  return GENERADORES.find((x) => x.id === id) || null;
}

/** «APPLUS NORCONTROL · contrato 4124000150» (con el grupo si lo tiene). */
export function nombreGenerador(gen) {
  if (!gen) return '';
  return `${gen.contratista}${gen.grupo ? ' ' + gen.grupo : ''} · contrato ${gen.contrato}`;
}

/** Rutas públicas (desde la raíz del sitio) del programa, los estilos y la tabla de marcas (99 §240) de un generador. */
export function rutasPublicadas(id) {
  return { programa: `assets/facturacion/${id}/app.jsx`, estilos: `assets/facturacion/${id}/estilos.css`, marcas: `assets/facturacion/${id}/marcas.json` };
}

// ── Las marcas (99 §240: marcas con contexto, domain/facturacion_marcas.js) ─────────────────────────────────────
export { RE_MARCA, marca, TOPE_VALOR, valorSeguro, claseDe, CONTEXTOS };

/** Las claves (NN) de las marcas de un programa publicado, sin repetir y en orden de aparición. */
export function clavesDeMarcas(programa) {
  const out = [];
  for (const m of String(programa).matchAll(RE_MARCA)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export class ErrorPrograma extends Error {
  constructor(mensaje) { super(mensaje); this.name = 'ErrorPrograma'; }
}

/**
 * El programa ORIGINAL a partir del publicado y de los datos (APP_DATA.__extra). Cada marca se cambia por su valor tal
 * cual (sin comillas ni escapes: la marca ocupa el lugar exacto del texto que había). `marcas`: {NN: [contexto…]} de
 * ESTE texto (de assets/facturacion/<id>/marcas.json). Lanza ErrorPrograma si falta un dato, si una marca no tiene
 * contexto en la tabla o si un valor trae algo fuera de la clase de su marca (`valorSeguro`): cubre también lo que
 * alguien escriba directo en Firestore.
 */
export function restaurarPrograma(programa, extra, marcas) {
  const datos = extra && typeof extra === 'object' ? extra : {};
  const tabla = marcas && typeof marcas === 'object' ? marcas : {};
  const faltan = [];
  const sinLugar = [];
  const raros = [];
  for (const k of clavesDeMarcas(programa)) {
    if (!Object.prototype.hasOwnProperty.call(datos, k)) faltan.push(k);
    else if (!Object.prototype.hasOwnProperty.call(tabla, k) || !claseDe(tabla[k])) sinLugar.push(k);
    else if (!valorSeguro(datos[k], tabla[k])) raros.push(k);
  }
  if (faltan.length) throw new ErrorPrograma(`El programa publicado en SGM necesita ${faltan.length} dato(s) que los datos guardados no traen (marcas ${faltan.join(', ')}). Vuelva a cargar los datos en Facturación con el archivo original del generador.`);
  if (sinLugar.length) throw new ErrorPrograma(`El programa publicado en SGM trae ${sinLugar.length} marca(s) sin su lugar en la tabla de marcas (marcas ${sinLugar.join(', ')}): no se abre el generador. Recargue la página; si sigue igual, hay que volver a publicar el programa (pídaselo a Claude).`);
  if (raros.length) throw new ErrorPrograma(`Los datos guardados traen ${raros.length} dato(s) con caracteres que no se aceptan en su lugar del programa (marcas ${raros.join(', ')}): no se abre el generador. Vuelva a cargar los datos en Facturación con el archivo original del generador.`);
  return String(programa).replace(RE_MARCA, (_, k) => datos[k]);
}

// ── Revisión por FORMA (lo que no debe quedar escrito en un archivo público del módulo) ─────────────────────────
/**
 * Números técnicos que los programas traen y NO son datos: los 7 contratos (y el de la plantilla de Moto), los ms de
 * un día, medidas en EMU de un membrete, un decimal de ejemplo y relleno de identificadores de Word. Y el contrato de
 * COMULSA (99 §245, respuesta 11.1 del Ingeniero: «Sí», va fijo; no tiene generador, sus actas se suben a mano).
 */
export const NUMEROS_TECNICOS = Object.freeze([
  '4124000150', '4124000154', '4124000155', '4124000156', '4125000067', '4125000143', '4125000086', '4123000105', '4126000107',
  '86400000', '434975', '1747520', '3333333', '01234567', '00000000', '77777777'
]);
/**
 * Fechas ISO que NO son de un acta: las de las notas del propio SGM en el CÓDIGO del módulo (cuándo se midió, se decidió
 * o se descargó algo: «medido el 2026-11-30»). Solo se exceptúan con `literalesPorForma(texto, { codigoDelModulo: true })`
 * (99 §240 r4): nunca en un programa publicado (assets/facturacion/<id>/), que sale de un original y podría traer esa
 * misma fecha de un acta. Sumar una aquí es una decisión que se revisa: nunca una fecha de un acta.
 */
export const FECHAS_DE_NOTAS = Object.freeze(['2026-11-30']);
const MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
/** Ni letra ni cifra antes (así «TR_» + matrícula o «Liquidacion_abril_…» también se ven: «_» no cuenta como letra). */
const NO_ALNUM_ANTES = '(?<![A-Za-z0-9ÁÉÍÓÚÑáéíóúñ])';
/** Una matrícula sale tapada entera (letras y cifras), no solo sus cifras. */
const taparTodo = (v) => v.replace(/[A-Za-z\d]/g, '•');
const FORMAS = [
  { tipo: 'NIT', re: /\d{3}\.\d{3}\.\d{3}-\d/g },
  // Cédulas y valores en pesos con puntos de miles (también escapados «\.»), de 6 cifras o más.
  { tipo: 'número con puntos de miles', re: /(?<![\d.#])\d{1,3}(?:\\?\.\d{3})+(?:,\d{1,2})?(?!\d)/g, min: 6 },
  { tipo: 'número largo', re: /(?<![\w.#])\d{6,}(?:-\d+)*(?!\w)/g },
  // Series de placa y códigos con letras y cifras (p. ej. una letra y 7 cifras con guion).
  { tipo: 'serie o código con cifras', re: /(?<![\w.#\\])[A-Z]{1,3}\d{5,}(?:[-/]\d+)*(?!\w)/g },
  { tipo: 'cédula escrita', re: /\b(?:C\.?\s?C\.?|c[ée]dula)\s*:?\s*\d/gi },
  { tipo: 'plantilla o imagen en base64', re: /UEsDB[A-Za-z0-9+/]{20,}|iVBORw0KGgo[A-Za-z0-9+/]{20,}|\/9j\/4AAQ[A-Za-z0-9+/]{20,}/g },
  { tipo: 'datos del generador escritos en el programa', re: /window\.APP_DATA\s*=\s*\{/g },
  // 99 §240 (textos de actas anteriores): matrículas («T<n>-<letras>/<letras>-<código>», también en minúsculas, pegadas a
  // «_», con un guion de más «T<n>-<l>-<l>/<l>-<código>» o sin guion tras el número «T<n><l>/<l>-<código>»), fechas
  // (dd/mm/aa o aaaa, dd-mm-aaaa, dd.mm.aaaa, aaaa-mm-dd, «<día> de <mes>»), periodos («marzo de <año>», «Abril-<año>»,
  // «abril/<año>», «dic-<año>») y cantidades de filas de ejemplo («(X<n> <unidad>)»).
  // 99 §240 r5: las matrículas NO piden borde al final: una pegada a letras o cifras («…99.9KV», «T-…99A», inventadas)
  // también se ve (con borde, no se veía). Sin él siguen 0 hallazgos en los archivos públicos del módulo y, fuera de las
  // pruebas, las mismas cuentas en el resto del repo (medido en la revisión r5; ve las 239 reales distintas, sueltas y
  // pegadas). Un código más largo que EMPIECE con esa forma («T-», tres letras y cuatro cifras) también se marca: es el
  // lado seguro. El borde del PRINCIPIO sigue: sin él, el final de una palabra del código con cifras (p. ej.
  // «React18-dom18.3») daría un falso hallazgo.
  { tipo: 'matrícula de transformador', re: /(?<![A-Za-z0-9])T\d{1,2}[A-Z]?-?(?:[A-Z]{1,3}-)?[A-Z]{1,3}\/[A-Z]{1,3}-[A-Z]{2,4}\d{0,2}/gi, tapar: taparTodo },
  // 99 §240 r4: las demás formas de las listas reales de transformadores (medido en los 7 originales en la revisión r4:
  // sin ellas, la forma no veía 35 de las 239 matrículas distintas): las de puesta a tierra («<2 a 4 letras><n>[<l>]-» y
  // «<letras><kV con decimal>», también con «<l>/<l>-» en medio), el móvil con su subestación y sus tensiones
  // («TRAFO-MOVIL <código> <kV>/<kV>») y «T-<letras><n>».
  { tipo: 'matrícula de transformador', re: /(?<![A-Za-z0-9])[A-Z]{2,4}\d{1,2}[A-Z]?-(?:[A-Z]{1,3}\/[A-Z]{1,3}-)?[A-Z]{2,5}\d{2,3}[.,]\d{1,2}/gi, tapar: taparTodo },
  { tipo: 'matrícula de transformador', re: /(?<![A-Za-z0-9])TRAFO[-_ ]MOVIL[-_ ]+[A-Z]{2,5}[-_ ]+\d{2,3}(?:[.,]\d{1,2})?(?:\/\d{1,3}(?:[.,]\d{1,2})?)+/gi, tapar: taparTodo },
  { tipo: 'matrícula de transformador', re: /(?<![A-Za-z0-9])T-[A-Z]{3,4}\d{1,2}/gi, tapar: taparTodo },
  { tipo: 'fecha', re: /(?<![\d/])\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})(?![\d/])/g },
  { tipo: 'fecha', re: /(?<![\d\-/.])\d{1,2}([-.])\d{1,2}\1(?:19|20)\d{2}(?![\d\-/.])/g },
  { tipo: 'fecha', re: /(?<![\d\-/.])(?:19|20)\d{2}([-/.])\d{1,2}\1\d{1,2}(?![\d\-/.])/g, exceptoEnCodigo: FECHAS_DE_NOTAS },
  { tipo: 'fecha', re: new RegExp(`\\b\\d{1,2} (?:de )?(?:${MESES})\\b`, 'gi') },
  { tipo: 'periodo', re: new RegExp(`${NO_ALNUM_ANTES}(?:${MESES})(?:(?: de| del)? |\\s?[-/_.]\\s?)(?:19|20)\\d{2}(?!\\d)`, 'gi') },
  { tipo: 'periodo', re: new RegExp(`${NO_ALNUM_ANTES}(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[-/_. ](?:19|20)\\d{2}(?!\\d)`, 'gi') },
  { tipo: 'cantidad de una fila de ejemplo', re: /\(X\s?\d[\d.,]*\s?[A-Za-zÁÉÍÓÚáéíóú]+\)/g }
];

/**
 * Lo que un texto trae con FORMA de dato privado: [{tipo, linea, columna, muestra}], con la muestra ENMASCARADA (las
 * cifras salen como «•»). Se usa en la prueba estática del repo y en el script que publica un programa.
 * `opciones.codigoDelModulo`: el texto es CÓDIGO del módulo (domain, ui, data, scripts, páginas, css), no un programa
 * publicado ni sus estilos: solo entonces valen las excepciones de las notas de SGM (FECHAS_DE_NOTAS; 99 §240 r4).
 */
export function literalesPorForma(texto, opciones = {}) {
  const t = String(texto);
  const out = [];
  const enCodigo = !!(opciones && opciones.codigoDelModulo === true);
  for (const f of FORMAS) {
    for (const m of t.matchAll(f.re)) {
      const v = m[0];
      if (NUMEROS_TECNICOS.includes(v) || (enCodigo && f.exceptoEnCodigo && f.exceptoEnCodigo.includes(v))) continue;
      if (f.min && v.replace(/\D/g, '').length < f.min) continue;
      const antes = t.slice(0, m.index);
      const linea = antes.split('\n').length;
      // La muestra va ENMASCARADA (el registro de CI es público): cifras (y, en una matrícula, también sus letras) → «•».
      const muestra = (f.tapar ? f.tapar(v) : v).slice(0, 40).replace(/\d/g, '•');
      out.push({ tipo: f.tipo, linea, columna: m.index - antes.lastIndexOf('\n'), muestra });
    }
  }
  return out;
}
