// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · página de UN generador: pages/facturacion-generador.html?id=<id> (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Orden (nada del generador se carga antes de saber quién es):
//   1. sesión de ADMINISTRADOR (session-guard, requireAdmin: si no lo es, lo manda al inicio); sin perfil, se avisa;
//      recién con la sesión se mira el id (así un id desconocido se ve como aviso y no deja la pantalla de espera);
//   2. sus datos de Firestore (facturacion_generadores/{id}); se comprueba la huella SHA-256;
//   3. su programa, sus estilos y su tabla de marcas publicados (assets/facturacion/<id>/; la tabla debe ser la de ESE
//      programa y ESOS estilos), con las marcas puestas de vuelta: cada valor debe caber en la clase del lugar de su
//      marca (99 §240) y los estilos restaurados deben tener la misma secuencia de tokens que los publicados; si el
//      programa que va a correr NO es el del archivo cargado (huella distinta), un aviso fijo arriba lo dice (el acta
//      podría salir distinta de la de su archivo);
//   4. window.APP_DATA y, recién entonces, React, ReactDOM, Babel, JSZip y SheetJS (las mismas del original, con su
//      huella SRI); ANTES de compilar, el programa restaurado debe tener la misma secuencia de tokens que el publicado
//      con las marcas (montaje.js, con ese mismo Babel); si no, no abre y lo dice;
//   5. (99 §245) la captura de las actas (ui/facturacion/captura_actas.js, cargada en paralelo por import()): envuelve
//      la descarga del programa para guardar el acta en SGM DESPUÉS de descargarla; si no se instala, un aviso lo dice.
// Lo que el programa guarda en el localStorage del navegador con su clave propia se borra antes de montar y al cerrar
// la página. Aceite RECUERDA los datos del contrato del paso 3 (decisión del Ingeniero, 99 §240.10): sus
// lecturas y escrituras van a una clave atada a los datos del contrato (las marcas) y al programa publicado
// (`recordarPorDatos`): un original con otros datos del contrato arranca con los del archivo; uno con solo OT nuevas, no.
// La página no lleva el marco de SGM: es la del generador, como el archivo original (se abre dentro de Facturación
// en un marco propio, o sola en otra pestaña). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { ensureSession } from '../../auth/session-guard.js';
import { generadorPorId, nombreGenerador, rutasPublicadas, restaurarPrograma, borrarAlmacenLocal, ErrorPrograma } from '../../domain/facturacion_generadores.js';
import { recordarPorDatos, huellaDelRecuerdo } from '../../domain/facturacion_recuerdo.js';
import { huellaSha256, estadoProgramaVigente, tablaCorresponde, MSG_TABLA_DISTINTA } from '../../domain/facturacion_carga.js';
import { leerTablaMarcas, mismaFormaCss } from '../../domain/facturacion_marcas.js';
import { crearRepositorioFacturacion, ErrorFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';
import { montarGenerador, MSG_FORMA_PROGRAMA } from './montaje.js';

const RAIZ_SITIO = new URL('../../../../', import.meta.url);

/** Estilos en línea (la página carga después los estilos del generador: en línea mandan sobre los suyos). */
const ESTILO_ERROR = 'margin:24px 16px;padding:12px 14px;border-radius:8px;font:500 15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#b3140e;background:#fdecea;border:1px solid #f3b8b4';
const ESTILO_AVISO = 'position:relative;z-index:99999;margin:0;padding:10px 16px;font:600 14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#7a4200;background:#fff4e0;border-bottom:2px solid #f0b45a';

/** 99 §245: si la captura de actas no se instaló (no cargó, o el programa no trae sus funciones), el aviso fijo de arriba. */
const MSG_SIN_CAPTURA = 'Las actas que genere aquí NO se guardarán solas en SGM. Súbalas en Facturación → Actas por mes.';

/** El localStorage, o null si el navegador lo niega (leerlo puede lanzar). */
const almacen = () => { try { return window.localStorage; } catch (_) { return null; } };

/** Un texto sin el punto final (para no repetirlo al unir frases). */
const sinPunto = (t) => String(t || '').replace(/[.\s]+$/, '');

function decir(texto, error = false) {
  const e = document.getElementById('facEstado');
  if (!e) return;
  e.textContent = texto;
  if (!error) return;
  e.setAttribute('role', 'alert');
  e.setAttribute('style', ESTILO_ERROR);
  const volver = document.createElement('a');
  volver.href = 'facturacion.html';
  volver.target = '_top';             // dentro del marco de Facturación, vuelve la página entera
  volver.textContent = 'Volver a Facturación';
  volver.setAttribute('style', 'display:inline-block;margin-top:8px;color:#0b3d91;font-weight:700');
  e.append(document.createElement('br'), volver);
}

/** Aviso fijo arriba del generador (no se quita: dice algo que sigue siendo cierto mientras la página esté abierta). */
function avisar(texto) {
  const p = document.createElement('p');
  p.id = 'facAviso';
  p.setAttribute('role', 'alert');
  p.setAttribute('style', ESTILO_AVISO);
  p.textContent = texto;
  document.body.insertBefore(p, document.body.firstChild);
}

async function texto(ruta) {
  const r = await fetch(new URL(ruta, RAIZ_SITIO), { cache: 'no-cache' });
  if (!r.ok) throw new Error('No se pudo leer el programa publicado (' + r.status + ')');
  return r.text();
}

async function principal() {
  const sesion = await ensureSession({ requireAdmin: true });
  if (!sesion || sesion.role !== 'admin') return decir(MSG_SOLO_ADMIN, true);
  if (sesion.profile && sesion.profile.legacy) return decir(MSG_SIN_PERFIL, true);

  const id = new URLSearchParams(location.search).get('id');
  const gen = generadorPorId(id);
  if (!gen) return decir('Generador desconocido: el enlace está incompleto o es viejo. Vuelva a Facturación y ábralo desde su tarjeta.', true);
  document.title = 'Generador de actas · ' + nombreGenerador(gen) + ' · SGM';

  decir('Leyendo los datos del generador…');
  const repo = crearRepositorioFacturacion({ sesion: () => sesion });
  const vigente = await repo.leer(gen.id);
  if (!vigente) return decir(`Aún no se han cargado los datos de ${nombreGenerador(gen)}. Cárguelos en Facturación con el archivo original.`, true);
  if (await huellaSha256(vigente.datos) !== vigente.huella) return decir('Los datos guardados no coinciden con su huella: no se abre el generador. Vuelva a cargarlos en Facturación.', true);
  const datos = JSON.parse(vigente.datos);
  const extra = datos.__extra || {};
  delete datos.__extra;

  const rutas = rutasPublicadas(gen.id);
  const [programa, estilos, marcas] = await Promise.all([texto(rutas.programa), texto(rutas.estilos), texto(rutas.marcas)]);
  let tabla;
  try { tabla = leerTablaMarcas(marcas, gen.id); } catch (_) { throw new ErrorPrograma(MSG_TABLA_DISTINTA); }
  if (!(await tablaCorresponde(tabla, programa, estilos))) throw new ErrorPrograma(MSG_TABLA_DISTINTA);
  // El programa ORIGINAL (marcas puestas de vuelta, cada valor con la clase de su lugar) y si es el del archivo cargado.
  const estado = await estadoProgramaVigente(programa, vigente, tabla.programa.marcas);
  if (estado.estado === 'faltan') throw new ErrorPrograma(estado.mensaje);
  const original = { programa: estado.programa, estilos: restaurarPrograma(estilos, extra, tabla.estilos.marcas) };
  if (!mismaFormaCss(estilos, original.estilos)) throw new ErrorPrograma(MSG_FORMA_PROGRAMA);
  if (estado.estado === 'distinto') {
    avisar(`Atención: el programa de este generador en SGM no es el mismo del archivo cargado en la versión ${vigente.version}. `
      + 'El acta puede salir distinta de la de su archivo. Si su archivo trae cambios de programa, hay que publicarlos en SGM '
      + '(pídaselo a Claude); si ya se publicaron, vuelva a cargar el archivo en Facturación.');
  }

  // La clave propia del programa en el localStorage se borra al abrir y al cerrar. Si el generador recuerda (Aceite,
  // 99 §240.10) y se pudo desviar, el programa no la usa: lo que lee y escribe va a la clave de la huella de los datos
  // del contrato y del programa (lo recordado con otros datos no los tapa). Si no se pudo (sin almacén, catálogo viejo
  // en caché, o el navegador no deja desviar), la usa mientras está abierto y se borra al cerrar: olvida, como antes.
  borrarAlmacenLocal(almacen(), gen.id);
  window.addEventListener('pagehide', () => borrarAlmacenLocal(almacen(), gen.id));
  recordarPorDatos({ almacen: almacen(), proto: window.Storage && window.Storage.prototype, gen, huella: await huellaDelRecuerdo(extra, programa) });

  decir('Abriendo el generador…');
  // 99 §245 (pedido del Ingeniero: las actas de cada aliado guardadas por mes, «solas y a mano»): la captura se carga EN
  // PARALELO por import() (archivo NUEVO, G-006) y se instala DESPUÉS de montar el programa. Si no carga o no se instala,
  // un aviso fijo lo dice y el generador sigue igual: «Generar» descarga como siempre.
  const capturaP = import('./captura_actas.js').catch((e) => e);
  await montarGenerador({ appData: datos, programa: original.programa, estilos: original.estilos, publicado: programa });
  document.getElementById('facEstado')?.remove();
  try {
    const m = await capturaP;
    if (!m || typeof m.instalarCaptura !== 'function') throw (m instanceof Error ? m : new Error('la captura de actas no cargó'));
    await m.instalarCaptura({ win: window, gen, sesion });
  } catch (e) {
    console.error('[facturacion] la captura de actas no se instaló:', e);
    avisar(MSG_SIN_CAPTURA);
  }
}

// Sin «await» arriba: el documento termina de leerse ya (montaje.js espera eso antes de cargar Babel).
principal().catch((e) => {
  console.error('[facturacion] no se pudo abrir el generador:', e);
  // Los errores propios ya dicen qué hacer; los demás (red, librerías), que se recargue.
  if (e instanceof ErrorPrograma || e instanceof ErrorFacturacion) return decir(e.message, true);
  return decir('No se pudo abrir el generador: ' + sinPunto((e && e.message) || 'error desconocido') + '. Recargue la página; si sigue igual, vuelva a Facturación.', true);
});
