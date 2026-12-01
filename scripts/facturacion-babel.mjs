/**
 * facturacion-babel.mjs — el analizador de los programas de Facturación en Node (99 §240): el MISMO Babel standalone
 * 7.25.0 que cargan los generadores originales y la página de SGM (cdnjs, assets/js/domain/facturacion_generadores.js
 * CDN_GENERADOR), comprobado con su huella SRI antes de usarlo. Lo usan scripts/facturacion-programa.mjs (deriva el
 * contexto de cada marca al publicar) y tests/facturacion_estatico.test.js (lo vuelve a derivar y compara).
 *
 * De dónde sale el archivo, en este orden:
 *   1. `ruta` (o la variable SGM_BABEL_STANDALONE): un babel.min.js 7.25.0 ya descargado;
 *   2. la copia guardada en la carpeta temporal del sistema (sgm-facturacion/babel-standalone-7.25.0.min.js);
 *   3. se descarga de cdnjs (la misma URL de la página; hasta 3 intentos, con espera entre ellos) y se guarda en esa
 *      carpeta. Si no se puede, el error lo dice claro (en CI la prueba estática FALLA: no se salta).
 * En los tres casos se exige la huella SRI publicada (SRI_GENERADOR): si no coincide, no se usa. Nunca se guarda en el repo.
 * ESA huella es la protección (99 §240): el módulo `vm` de Node NO aísla código (desde un contexto vm se puede llegar al
 * proceso), así que aquí solo corre el archivo exacto de cdnjs que también corre en la página.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { CDN_GENERADOR, SRI_GENERADOR } from '../assets/js/domain/facturacion_generadores.js';
import { parsearConBabel } from '../assets/js/domain/facturacion_marcas.js';

export const URL_BABEL = CDN_GENERADOR.find((u) => u.includes('/babel-standalone/'));
export const COPIA_BABEL = join(tmpdir(), 'sgm-facturacion', 'babel-standalone-7.25.0.min.js');

const sri = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

let cargado = null;

/** Intentos de descarga y la espera antes de cada reintento (ms): un corte pasajero de la red de CI no tumba la prueba. */
export const INTENTOS_DESCARGA = 3;
export const ESPERAS_MS = Object.freeze([3000, 10000]);

/**
 * Descarga Babel 7.25.0 de cdnjs y exige su huella SRI, con hasta INTENTOS_DESCARGA intentos (esperando ESPERAS_MS
 * entre uno y otro). Lanza un Error que dice cuántas veces se intentó y por qué falló cada una: NUNCA se salta en
 * silencio ni usa un archivo con otra huella. `o.fetch` y `o.esperas` solo para la prueba.
 * @param {{fetch?: Function, esperas?: number[]}} [o]
 */
export async function descargarBabel(o = {}) {
  const traer = o.fetch || globalThis.fetch;
  const esperas = o.esperas || ESPERAS_MS;
  const esperado = SRI_GENERADOR[URL_BABEL];
  const motivos = [];
  for (let i = 1; i <= INTENTOS_DESCARGA; i++) {
    try {
      const r = await traer(URL_BABEL, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`respuesta ${r.status}`);
      const bytes = Buffer.from(await r.arrayBuffer());
      if (sri(bytes) !== esperado) throw new Error('el archivo no tiene la huella SRI esperada');
      return bytes;
    } catch (e) {
      motivos.push(`intento ${i}: ${e && e.message ? e.message : String(e)}`);
      if (i < INTENTOS_DESCARGA) await new Promise((res) => setTimeout(res, esperas[Math.min(i - 1, esperas.length - 1)] || 0));
    }
  }
  throw new Error(`No se pudo descargar Babel 7.25.0 de cdnjs (${URL_BABEL}) tras ${INTENTOS_DESCARGA} intentos (${motivos.join('; ')}). ` +
    'Sin él no se puede derivar el contexto de las marcas (99 §240): revise la salida a internet de la CI hacia cdnjs.cloudflare.com y ' +
    'vuelva a correr las pruebas. No se usa otra copia ni se salta la comprobación.');
}

/**
 * Babel standalone 7.25.0 (comprobado con su huella SRI), en un contexto `vm` propio. El contexto no recibe objetos de
 * este proceso (ni el `console`: se crea uno mudo DENTRO del contexto), pero `vm` no es una barrera de seguridad: lo que
 * protege es que solo corre el archivo con la huella esperada. Lanza un Error con el motivo si no se puede obtener o si
 * su huella no es la esperada.
 * @param {{ruta?: string, descargar?: boolean}} [o]
 */
export async function cargarBabel(o = {}) {
  if (cargado) return cargado;
  const esperado = SRI_GENERADOR[URL_BABEL];
  const ruta = o.ruta || process.env.SGM_BABEL_STANDALONE || COPIA_BABEL;
  let bytes = existsSync(ruta) ? readFileSync(ruta) : null;
  if (bytes && sri(bytes) !== esperado) throw new Error(`El Babel de ${ruta} no tiene la huella SRI esperada: no se usa.`);
  if (!bytes) {
    if (o.descargar === false) throw new Error('No hay copia de Babel 7.25.0 y no se pidió descargarla.');
    bytes = await descargarBabel();
    mkdirSync(join(tmpdir(), 'sgm-facturacion'), { recursive: true });
    if (ruta === COPIA_BABEL) writeFileSync(COPIA_BABEL, bytes);
  }
  const ctx = vm.createContext({});
  vm.runInContext('var self = this; var console = { log() {}, info() {}, warn() {}, error() {}, debug() {}, trace() {} };', ctx);
  vm.runInContext(bytes.toString('utf8'), ctx, { filename: 'babel-standalone-7.25.0.min.js' });
  if (!ctx.Babel || ctx.Babel.version !== '7.25.0') throw new Error('El archivo no es Babel standalone 7.25.0.');
  cargado = { Babel: ctx.Babel, parsear: parsearConBabel(ctx.Babel) };
  return cargado;
}
