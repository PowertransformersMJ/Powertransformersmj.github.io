// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · DATOS (Firestore + Storage)
// ──────────────────────────────────────────────────────────────────────────────
// Entrada y salida del chat. Lo puro (ids, topes, tipo por bytes, forma de cada documento)
// vive en domain/mensajes.js; los textos, en domain/mensajes_textos.js. Reglas: bloque
// «Mensajes · chat directo de SGM» de firestore.rules y de storage.rules.
// El SDK y las instancias se pueden INYECTAR (pruebas con tests/mensajes_dobles.js y con el
// emulador). Sin inyección: Firestore y Storage del CDN 10.14.1 (la MISMA URL que
// firebase-init.js) y las instancias de getDbSafe()/getStorageSafe().
// Archivo NUEVO a propósito (L-102). Nunca getDownloadURL (L-76): se baja con getBlob y la sesión.
// La instancia de Storage es COMPARTIDA con otros módulos: aquí nunca se le cambian los topes de
// reintento (maxOperationRetryTime…); los topes de tiempo del chat son propios (conTope, vigía) y
// cancelar usa task.cancel().
//
// ═══ LÍMITES CONOCIDOS (revisión del 2026-12-14; también en la cabecera del bloque Mensajes de storage.rules) ═══
//   1) Archivos sin mensaje: los archivos se suben ANTES de escribir el mensaje. Si el envío falla y la persona
//      RECARGA la página (o la cierra) en vez de tocar «Reintentar», lo que ya se había subido queda en Storage sin
//      ningún mensaje que lo use: nadie lo ve (ningún mensaje lo nombra) y nadie lo borra (la regla no deja borrar).
//      No es un riesgo de datos, pero ocupa espacio y cuesta. Mientras la página siga abierta, «Reintentar» y el
//      envío corregido con los mismos archivos los reusan (no suben otra copia).
//   2) Sin cuota por persona: cualquier miembro de una conversación puede subir archivos de hasta 100 MiB cada
//      uno, sin un tope de cuántos ni de cuánto en total. La defensa es la alerta de presupuesto de Google Cloud
//      (la crea el Ingeniero en la consola de facturación) y la medición del tamaño del bucket.
//
// ═══ API (el constructor de la pantalla programa contra esto) ════════════════════
//
// const repo = crearRepositorioMensajes({sdk, db, sdkStorage, storage, sesion, tiempoLoteMs,
//                                        esperar, prepararImagen, azar, navegador,
//                                        topeMetadatosMs, sinAvanceMs, acuerdo, temporizador,
//                                        topeTotalMs})   ← todo opcional
//   sdk            funciones de firebase-firestore (doc, collection, query, where, orderBy, limit,
//                  startAfter, onSnapshot, getDoc[FromServer], getDocs[FromServer], setDoc, updateDoc,
//                  writeBatch, serverTimestamp)
//   sdkStorage     funciones de firebase-storage (ref, uploadBytesResumable, uploadBytes, getBlob, getMetadata)
//   sesion         función → {uid, nombre, esAdmin, legacy, …} (por defecto sesionGlobal de
//                  data/odt_afinia_lotes.js); también se acepta el objeto directo
//   tiempoLoteMs   cuánto puede tardar UN paso de red del envío (un commit o una lectura) antes de responder
//                  «pendiente» (por defecto TIEMPO_LOTE_MS = 30000; las esperas del freno no cuentan)
//   topeTotalMs    cuánto puede tardar TODO el guardado del mensaje (lecturas, commits y esperas del freno)
//                  antes de responder «pendiente» (por defecto TOPE_TOTAL_MS = 120000)
//   esperar(ms)    promesa que espera (pruebas); prepararImagen(archivo, params) → {foto: Blob|null, mini: Blob|null}
//   azar()         número en [0, 1) para el azar de los reintentos del freno (por defecto Math.random)
//   navegador      objeto con onLine (por defecto globalThis.navigator)
//   topeMetadatosMs  tope propio de cada getMetadata (por defecto TOPE_METADATOS_MS = 15000)
//   sinAvanceMs    tiempo sin avance de una subida para avisar «esperando» (por defecto SIN_AVANCE_MS = 20000)
//   acuerdo        el acuerdo vigente {version, texto} (por defecto ACUERDO_CHAT; las pruebas simulan v2)
//   temporizador   {poner(fn, ms) → id, quitar(id)} para los topes y el vigía (por defecto setTimeout y
//                  clearTimeout; las pruebas usan el del reloj virtual de tests/mensajes_dobles.js)
//
// Todos los errores son ErrorChat {codigo, message} con el mensaje en llano para mostrar tal cual
// (códigos: sin_permiso · no_existe · validacion · red · tiempo · indice · cuenta · cuota · cancelado ·
//  archivo · metadatos · acuerdo · desconocido). Las escuchas NO lanzan: llaman a alError(ErrorChat).
//
// Conv (objeto de la pantalla, domain normalizarConversacion):
//   {id, miembros:[uidA,uidB], nombres:{uid:nombre}, creadoPor:{uid,nombre}|null, creadoEnMs, actualizadoEnMs,
//    ultimo: null|{msgId, por(uid), resumen, enMs}, pendientePara: uid|null, leido:{uid:{msgId, enMs}},
//    otro:{uid, nombre}, novedad:boolean}
// Msg (domain normalizarMensaje):
//   {id, por:{uid,nombre}, enMs, texto, adjuntos:[{id, nombre, tipo, bytes, mini}], pendiente:boolean}
//   (pendiente = hasPendingWrites: «Enviando…»/«Pendiente»; enMs llega con serverTimestamps:'estimate')
//
// repo.quienSoy() → {uid, nombre, esAdmin, legacy} | lanza ErrorChat('cuenta')
// repo.escucharConversaciones(alCambiar, alError) → desuscribir()
//      alCambiar({lista: Conv[], desdeCache:boolean})   (orden: actualizadoEn desc; limit 50)
//      Lista vacía con desdeCache=true = «Sin conexión: no se pudo revisar» (NO «no tiene conversaciones»).
// repo.abrirConversacion(convId) → Promise<{existe:boolean, conv: Conv|null}>
// repo.crearConversacion({uid, nombre}) → Promise<{creada:boolean, convId, conv: Conv}>   (solo admin;
//      si ya existe con esa persona, la devuelve con creada:false y no escribe)
// repo.escucharMensajes(convId, alCambiar, alError) → desuscribir()
//      alCambiar({mensajes: Msg[] (más viejo primero), desdeCache:boolean, hayMas:boolean})  (los 50 más nuevos)
//      La pantalla los une con fusionarMensajes(mapa, mensajes, {ventana: true}) de domain/mensajes.js:
//      nunca se pierde uno, y si la ventana llega llena y sin contacto con lo cargado (más de 50
//      mensajes nuevos mientras no se escuchaba) se queda solo la ventana (sin hueco en el hilo).
// repo.mensajesAnteriores(convId, cursor) → Promise<{mensajes: Msg[] (más viejo primero), hayMas:boolean}>
//      cursor = el Msg confirmado más viejo que se muestra (masViejo(mapa)) o su id. Lee del servidor.
//      (La pantalla los une con fusionarMensajes(mapa, mensajes), SIN {ventana}.)
// repo.enviar(convId, envio, alProgreso) → Promise<{estado:'enviado', msgId, convId, avisos:string[]}
//                                               | {estado:'pendiente', msgId, convId, avisos, final}>
//      final: Promise<{estado:'enviado', msgId, convId, avisos}> (trae OTRA VEZ los avisos para
//      mostrarlos al confirmarse) o rechaza con ErrorChat (con e.envio).
//      envio = {texto, archivos: File[]|FileList, original:false}. Guarde el MISMO objeto `envio` para
//      reintentar: el reintento usa los mismos ids y no vuelve a subir lo que ya subió. Dos llamadas a
//      la vez con el mismo `envio` comparten una sola ejecución. Para un mensaje NUEVO, use un objeto
//      `envio` nuevo.
//      ARCHIVOS YA SUBIDOS: los ids y la pieza preparada se guardan POR ARCHIVO elegido (el objeto File
//      + «original» o limpio). Si la persona cambia el texto, quita o agrega un archivo y envía un
//      `envio` NUEVO con los mismos File, el envío nuevo HEREDA el msgId del que falló (la ruta de
//      Storage lleva el msgId) y reusa lo ya subido (misma ruta; getMetadata confirma si no se sabe).
//      Solo se hereda si ese msgId nunca pudo entrar: ningún lote con él quedó en el aire (la regla
//      los negó todos, o no se alcanzó a escribir). El envío viejo queda REEMPLAZADO: enviar(viejo)
//      rechaza con ErrorChat('validacion', TEXTOS_CHAT.envioReemplazado). Si no se puede heredar
//      (lote «pendiente» o con respuesta perdida, o archivos de dos envíos distintos), lo que no
//      cuadre se sube otra vez con ids nuevos.
//      Sin señal (navigator.onLine === false) y con algo por subir: rechaza de una con
//      ErrorChat('red', TEXTOS_CHAT.sinSenalArchivos), sin subir nada.
//      Antes de enviar, la pantalla puede usar errorEnvio() y pareceDocumentoEnTexto() de domain/mensajes.js
//      (aviso de cédula con confirmación en la página). El acuerdo lo exige la REGLA: si el lote se niega y
//      la cuenta no lo ha aceptado, el error es ErrorChat('acuerdo').
//      Fotos (JPEG/PNG/WEBP/HEIC por bytes): se redibujan a JPEG (lado 2560, calidad 0,85, sin Exif) con
//      miniatura JPEG 640; con original:true va el archivo tal cual (más su miniatura limpia). Si el
//      navegador no la puede abrir (HEIC en Chrome), va como archivo sin miniatura y se avisa en `avisos`.
//      alProgreso({indice, total, nombre, fase, fraccion 0..1}); fase: 'preparando' | 'subiendo' |
//      'esperando' (≈20 s sin un aviso de avance DISTINTO del anterior: rótulo «Esperando conexión…»,
//      TEXTOS_CHAT.esperandoConexion; el SDK sigue intentando. Un aviso que SUBE o que BAJA (el SDK reinició un
//      trozo) vuelve a 'subiendo' y rearma el vigía; uno igual al anterior no cuenta) | 'subido' | 'guardando'
//      (llega con indice null). El error lanzado lleva e.envio (para «Reintentar»).
//      FRENO de 1 s de la regla (request.time > actualizadoEn de la conversación + 1 s): si niega el lote, se
//      reintenta hasta INTENTOS_LOTE = 6 veces en total, esperando ESPERA_FRENO_MS × intento + 0..AZAR_FRENO_MS
//      al azar y mirando antes de cada reintento si el mensaje ya entró. Los reintentos de una MISMA
//      conversación van en fila (uno a la vez); el primer intento de cada envío no espera la fila.
//      ¿FRENO O NO? Tras cada negativa se LEE la conversación (del servidor) y se anota su actualizadoEn. El
//      reintento sale al menos ESPERA_FRENO_MS (1,2 s) después de esa lectura, o sea más de 1 s después de esa
//      hora: si la regla lo vuelve a negar y actualizadoEn sigue IGUAL, no fue el freno (nombre de perfil
//      cambiado, cuenta desactivada, pestaña vieja con otro acuerdo…) y se corta YA, en 2 intentos:
//      ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoRecargar) («Copie lo que escribió, recargue la página…»:
//      reintentar desde esta página no lo arregla). Si la regla niega LEER la conversación, tampoco es el
//      freno: el mismo error, sin reintentar. Si actualizadoEn CAMBIÓ (alguien escribió entre medio), sí era
//      el freno y se sigue. Si la lectura falla por red, se sigue como antes. Agotados los 6 intentos con
//      el freno: ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoMensaje) («Toque Reintentar…»).
//      «PENDIENTE»: la respuesta es {estado:'pendiente', …, final} si UN paso de red (un commit o una lectura)
//      pasa tiempoLoteMs sin responder; también si el envío espera en la fila detrás de un paso así de otro
//      envío de la misma conversación. Las esperas del freno NO cuentan: con red lenta pero viva, los
//      reintentos no se vuelven «pendiente». Y un segundo tope, LARGO, sobre TODO el guardado (desde «Guardando…»:
//      la revisión de si ya entró, los commits, las lecturas y las esperas del freno, que aquí SÍ cuentan):
//      topeTotalMs (TOPE_TOTAL_MS = 2 min). Con red muy lenta pero viva, cada paso cabe en su tope y el envío no
//      se queda minutos en «Guardando…» sin decir nada: responde «pendiente» (la misma forma) y `final` sigue.
// repo.cancelar(envio) → boolean   Mientras se preparan o se suben los archivos: cancela las subidas en
//      curso (task.cancel()) y enviar() rechaza con ErrorChat('cancelado', TEXTOS_CHAT.envioCancelado) y
//      e.envio; «Reintentar» con el MISMO envío usa los mismos ids y no vuelve a subir lo que ya subió.
//      false si no había nada que cancelar (o ya se está guardando el mensaje: eso no se corta).
// repo.marcarLeido(convId, conv) → Promise<boolean>   (escribe solo si hay novedad; true = quedó marcado.
//      Un mismo msgId se intenta UNA vez por sesión: sin bucles si la regla lo niega.)
// repo.bajarArchivo(conv, msg, adj, {mini}) → Promise<{blob, clase:'imagen'|'video'|'archivo', mime,
//      etiqueta, bytes, ruta, subidoEnMs, subidoEnMsPromesa}>  Resuelve APENAS llega el blob (no espera la
//      hora de subida). El blob ya viene RETIPADO por sus bytes: image/* o video/* solo si se validaron; todo
//      lo demás application/octet-stream. Miniatura: solo si sus bytes son JPEG.
//      Hora de subida del archivo (getMetadata().timeCreated), para que la pantalla marque con
//      archivoAgregadoDespues(msg, ms) de domain/mensajes.js «Archivo agregado después del envío (dd/mm hh:mm)»
//      (textoArchivoAgregadoDespues de domain/mensajes_textos.js):
//        subidoEnMs          número si ya se sabe (caché de la página), o null si todavía no;
//        subidoEnMsPromesa   Promise<number|null> que NUNCA rechaza: null si getMetadata falla o pasa su tope
//                            (TOPE_METADATOS_MS = 15 s). Si subidoEnMs ya es número, resuelve ese mismo número.
//      La pantalla marca con subidoEnMs si viene; si es null, espera subidoEnMsPromesa (si la vista sigue).
//      getMetadata se pide UNA vez por ruta mientras la página esté abierta (miniaturas incluidas; la hora no
//      se suelta con soltarArchivosGrandes ni olvidarArchivos). Si falló o venció su tope, la próxima bajada
//      REAL (el blob no está en caché) la vuelve a pedir: un archivo que no estaba y se subió después
//      («relleno tardío») sí se marca. Si el blob ya está en caché, no se pide NADA.
//      Caché en memoria (una bajada por archivo): las MINIATURAS se quedan mientras la página esté
//      abierta; repo.soltarArchivosGrandes(convId?) libera los archivos completos (videos, fotos,
//      originales) al salir de la conversación. repo.olvidarArchivos(convId?) lo libera TODO. Cada llamada
//      devuelve un objeto nuevo con el MISMO blob.
// repo.acuerdoAceptado() → Promise<boolean>   (¿existe chat_acuerdos/{uid}__{versión vigente}?)
// repo.aceptarAcuerdo() → Promise<{yaEstaba:boolean}>   (CREA chat_acuerdos/{uid}__{versión} con ACUERDO_CHAT;
//      una versión nueva es OTRO documento: nunca se cambia el de la anterior)
// repo.personasParaConversar() → Promise<Array<{uid, nombre, rol, correo}>>   (solo admin: activos, no
//      visitantes, menos él, uid alfanumérico; ordenadas por nombre; lee usuarios con limit 200. No usa
//      data/usuarios.js: importa el CDN de forma fija (no se puede inyectar) y lista sin limit.)
// También exporta: ErrorChat (la misma clase de domain/mensajes.js), prepararImagenChat (el redibujo por
// defecto), TIEMPO_LOTE_MS, TOPE_TOTAL_MS, ESPERA_FRENO_MS, AZAR_FRENO_MS, INTENTOS_LOTE, TOPE_METADATOS_MS, SIN_AVANCE_MS y
// TIPO_SUBIDA ('application/octet-stream').
// ══════════════════════════════════════════════════════════════════════════════

import {
  COL_CHAT, TOPES_CHAT, FOTO_CHAT, TOPE_PERSONAS, ErrorChat, errorChatDesde,
  esUid, esIdConv, esIdMsg, idConversacion, otroMiembro, nuevoId, textoParaGuardar,
  limpiarNombreArchivo, nombreComoJpeg, tipoDeclarado, tipoPorBytes, esFotoRedibujable, errorEnvio,
  hayNovedad, rutaArchivo, normalizarConversacion, normalizarMensaje, ordenarMensajes,
  documentoConversacion, documentoMensaje, cambioEnvio, cambioLeido, documentoAcuerdo, idAcuerdo, aMs
} from '../domain/mensajes.js';
import { ACUERDO_CHAT, TEXTOS_CHAT } from '../domain/mensajes_textos.js';
// Nombres que YA existían en módulos publicados (L-102):
import { sesionGlobal } from './odt_afinia_lotes.js';
import { metadatosEn } from '../domain/informe_brigada_fotos.js';
import { esRolVisitante } from '../domain/acceso_por_rol.js';

// La pantalla puede tomar ErrorChat de aquí o de domain/mensajes.js (es la misma clase).
export { ErrorChat };

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const CDN_STORAGE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

/**
 * Lo más que puede tardar UN paso de red del envío (un commit o una lectura) antes de responder «pendiente»
 * (el SDK lo sigue intentando). Las esperas del freno no cuentan.
 */
export const TIEMPO_LOTE_MS = 30000;
/**
 * Lo más que puede tardar TODO el guardado del mensaje (la revisión de si ya entró, los commits, las lecturas y las
 * esperas del freno, que aquí SÍ cuentan) antes de responder «pendiente» (el SDK lo sigue intentando).
 */
export const TOPE_TOTAL_MS = 120000;
/** Freno de 1 s de la regla: el reintento k espera ESPERA_FRENO_MS × k + 0..AZAR_FRENO_MS al azar. */
export const ESPERA_FRENO_MS = 1200;
export const AZAR_FRENO_MS = 700;
/** Intentos del lote en TOTAL cuando la regla lo niega (el primero + 5 reintentos). */
export const INTENTOS_LOTE = 6;
/** Tope propio de cada getMetadata (el SDK lo reintentaría 2 min sin señal): si vence, «no se sabe». */
export const TOPE_METADATOS_MS = 15000;
/** Una subida sin avance durante esto avisa la fase 'esperando' («Esperando conexión…»). */
export const SIN_AVANCE_MS = 20000;
/** Todo se sube con este tipo: la página lo vuelve a tipar por BYTES al bajarlo (comité §266). */
export const TIPO_SUBIDA = 'application/octet-stream';

const nada = () => {};
function llamar(fn, ...args) { try { if (typeof fn === 'function') fn(...args); } catch (_) { /* la pantalla no tumba la escucha */ } }

/** setTimeout y clearTimeout de verdad (las pruebas inyectan los del reloj virtual: opción `temporizador`). */
const TEMPORIZADOR_REAL = Object.freeze({ poner: (fn, ms) => setTimeout(fn, ms), quitar: (id) => clearTimeout(id) });

/** La promesa, o ErrorChat('tiempo') si no responde en `ms`. NO la cancela (sigue en curso). */
function conTope(promesa, ms, tm = TEMPORIZADOR_REAL) {
  let t = null;
  const tope = new Promise((_, rej) => { t = tm.poner(() => rej(new ErrorChat('tiempo')), ms); });
  return Promise.race([promesa, tope]).finally(() => tm.quitar(t));
}

/** Una señal para cortar un envío entre pasos: `promesa` rechaza con ErrorChat('cancelado') al disparar. */
function nuevaSenal() {
  let disparar = nada;
  const promesa = new Promise((_, mal) => { disparar = () => mal(new ErrorChat('cancelado', TEXTOS_CHAT.envioCancelado)); });
  promesa.catch(nada);
  return { promesa, disparar };
}

/** Fecha ISO de Storage (timeCreated) → milisegundos, o null. */
function msDeFecha(t) {
  if (typeof t !== 'string') return null;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : ms;
}

async function bytesDe(blob) { return new Uint8Array(await blob.arrayBuffer()); }
async function cabezaDe(blob) { return new Uint8Array(await blob.slice(0, 64).arrayBuffer()); }

// ── Fotos: redibujar sin Exif (createImageBitmap + lienzo) ─────────────────────
// No se reusa prepararFoto (ui/informe-brigada/imagenes.js): sus parámetros (≈160 KB, lado 1600)
// no sirven aquí (lado 2560, calidad 0,85). Ningún createObjectURL en este archivo.
function medidas(ancho, alto, lado) {
  const s = Math.min(1, lado / Math.max(ancho, alto));
  return { ancho: Math.max(1, Math.round(ancho * s)), alto: Math.max(1, Math.round(alto * s)) };
}
function lienzo(ancho, alto) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(ancho, alto);
  const c = document.createElement('canvas');
  c.width = ancho; c.height = alto;
  return c;
}
function soltar(c) { try { c.width = 0; c.height = 0; } catch (_) { /* nada */ } }   // libera memoria (iPhone tiene poca)
function aJpegBlob(c, calidad) {
  if (typeof c.convertToBlob === 'function') return c.convertToBlob({ type: 'image/jpeg', quality: calidad });
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('El navegador no pudo convertir la imagen.'))), 'image/jpeg', calidad));
}
async function dibujarJpeg(fuente, lado, calidad) {
  const m = medidas(fuente.width, fuente.height, lado);
  const c = lienzo(m.ancho, m.alto);
  try {
    const g = c.getContext('2d');
    g.fillStyle = '#FFFFFF';                  // JPEG no tiene transparencia
    g.fillRect(0, 0, m.ancho, m.alto);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(fuente, 0, 0, m.ancho, m.alto);
    return await aJpegBlob(c, calidad);
  } finally {
    soltar(c);
  }
}
/**
 * Por defecto: decodifica (con la orientación de la cámara), redibuja a JPEG y hace la miniatura,
 * una foto a la vez. Lanza si el navegador no la puede abrir (HEIC en Chrome).
 * @returns {Promise<{foto: Blob|null, mini: Blob|null}>}
 */
export async function prepararImagenChat(archivo, params = FOTO_CHAT) {
  if (typeof createImageBitmap !== 'function') throw new Error('Este navegador no puede abrir imágenes.');
  let bmp;
  try { bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); } catch (_) { bmp = await createImageBitmap(archivo); }
  try {
    const foto = params.soloMini ? null : await dibujarJpeg(bmp, params.lado, params.calidad);
    let mini = null;
    for (const q of params.calidadesMini || []) {
      const m = await dibujarJpeg(bmp, params.ladoMini, q);
      if (m.size <= TOPES_CHAT.mini) { mini = m; break; }
    }
    return { foto, mini };
  } finally {
    try { bmp.close(); } catch (_) { /* nada */ }
  }
}

/** Lo que sale del lienzo: JPEG por bytes y SIN metadatos (si los trae, no se envía). */
async function exigirJpegLimpio(blob, tope) {
  if (!blob || typeof blob.arrayBuffer !== 'function') return false;
  const b = await bytesDe(blob);
  if (tipoPorBytes(b).mime !== 'image/jpeg' || b.length < 1 || b.length > tope) return false;
  if (metadatosEn(b).length) throw new ErrorChat('metadatos');
  return true;
}


// ══════════════════════════════════════════════════════════════════════════════
export function crearRepositorioMensajes(opciones = {}) {
  let _F = opciones.sdk || null;
  let _db = opciones.db || null;
  let _S = opciones.sdkStorage || null;
  let _st = opciones.storage || null;
  const leerSesion = typeof opciones.sesion === 'function' ? opciones.sesion
    : opciones.sesion && typeof opciones.sesion === 'object' ? () => opciones.sesion : sesionGlobal;
  const tiempoLote = Number(opciones.tiempoLoteMs) > 0 ? Number(opciones.tiempoLoteMs) : TIEMPO_LOTE_MS;
  const topeTotal = Number(opciones.topeTotalMs) > 0 ? Number(opciones.topeTotalMs) : TOPE_TOTAL_MS;
  const esperar = typeof opciones.esperar === 'function' ? opciones.esperar : (ms) => new Promise((ok) => setTimeout(ok, ms));
  const prepararImagen = typeof opciones.prepararImagen === 'function' ? opciones.prepararImagen : prepararImagenChat;
  const azar = typeof opciones.azar === 'function' ? opciones.azar : Math.random;
  const navegador = 'navegador' in opciones ? opciones.navegador : globalThis.navigator;
  const topeMetadatos = Number(opciones.topeMetadatosMs) > 0 ? Number(opciones.topeMetadatosMs) : TOPE_METADATOS_MS;
  const sinAvance = Number(opciones.sinAvanceMs) > 0 ? Number(opciones.sinAvanceMs) : SIN_AVANCE_MS;
  const acuerdoVigente = opciones.acuerdo && typeof opciones.acuerdo.version === 'string' && typeof opciones.acuerdo.texto === 'string'
    ? opciones.acuerdo : ACUERDO_CHAT;
  const tm = opciones.temporizador && typeof opciones.temporizador.poner === 'function' && typeof opciones.temporizador.quitar === 'function'
    ? opciones.temporizador : TEMPORIZADOR_REAL;
  /** conTope con el temporizador de este repositorio. */
  const tope = (promesa, ms) => conTope(promesa, ms, tm);

  async function fs() { return _F || (_F = await import(CDN_FIRESTORE)); }
  async function db() {
    if (!_db) { const fb = await import('../firebase-init.js'); _db = fb.getDbSafe(); }
    if (!_db) throw new ErrorChat('red', 'La plataforma no está disponible en este momento (la base no inició).');
    return _db;
  }
  async function stSdk() { return _S || (_S = await import(CDN_STORAGE)); }
  async function st() {
    if (!_st) { const fb = await import('../firebase-init.js'); _st = fb.getStorageSafe(); }
    if (!_st) throw new ErrorChat('red', 'El almacenamiento de archivos no está disponible en este momento.');
    return _st;
  }
  /** Lectura que DECIDE: del servidor (si el SDK inyectado no tiene *FromServer, la normal). */
  const getServidor = (F, ref) => (F.getDocFromServer || F.getDoc)(ref);
  const getsServidor = (F, q) => (F.getDocsFromServer || F.getDocs)(q);
  const sinSenal = () => !!navegador && navegador.onLine === false;

  function sesion() {
    const s = leerSesion();
    if (!s || !s.uid) throw new ErrorChat('cuenta');
    if (!esUid(s.uid)) throw new ErrorChat('cuenta', 'El identificador de su cuenta no sirve para Mensajes. Avise al administrador.');
    return s;
  }
  function exigirAdmin() {
    const s = sesion();
    if (!s.esAdmin) throw new ErrorChat('sin_permiso', 'Solo un administrador puede hacer esto.');
    if (s.legacy) throw new ErrorChat('sin_permiso', 'Su cuenta de administrador no tiene perfil en la plataforma: créelo antes de conversar.');
    return s;
  }
  function exigirMiembro(convId, s) {
    if (!esIdConv(convId) || otroMiembro(convId, s.uid) === null) throw new ErrorChat('no_existe', 'Esta conversación no existe o no es suya.');
  }
  const refConv = (F, d, convId) => F.doc(d, COL_CHAT.conv, convId);
  const colMensajes = (F, d, convId) => F.collection(d, COL_CHAT.conv, convId, COL_CHAT.mensajes);
  const datosDe = (snap) => snap.data({ serverTimestamps: 'estimate' });
  const pendienteDe = (snap) => !!(snap.metadata && snap.metadata.hasPendingWrites);

  // Las fotos de documentos recibidos, por conversación: el cursor de «anteriores» es una de ellas.
  const fotosMsg = new Map();   // convId → Map(msgId → DocumentSnapshot)
  function recordar(convId, docs) {
    let m = fotosMsg.get(convId);
    if (!m) { m = new Map(); fotosMsg.set(convId, m); }
    for (const x of docs) m.set(x.id, x);
  }
  const aMensajes = (docs) => ordenarMensajes(docs.map((x) => normalizarMensaje(x.id, datosDe(x), pendienteDe(x))).filter(Boolean));

  /**
   * Abre una escucha sin bloquear: devuelve YA la función para desuscribir (sirve aunque la
   * escucha todavía no haya empezado). `armar` devuelve la desuscripción del SDK.
   */
  function escuchar(armar, alError) {
    let cancelado = false;
    let quitar = null;
    (async () => {
      try {
        const q = await armar();
        if (cancelado) { if (typeof q === 'function') q(); return; }
        quitar = q;
      } catch (e) { if (!cancelado) llamar(alError, errorChatDesde(e)); }
    })();
    return () => { cancelado = true; if (typeof quitar === 'function') { const f = quitar; quitar = null; f(); } };
  }

  // ── Storage ─────────────────────────────────────────────────────────────────
  /**
   * {size, …} = ya está · false = no está · null = no se pudo saber (sin señal, otro error, o el
   * tope propio de TOPE_METADATOS_MS venció: el SDK lo reintentaría hasta 2 min).
   */
  async function existeEnStorage(S, r) {
    try { return await tope(S.getMetadata(r), topeMetadatos); } catch (e) {
      const c = String((e && e.code) || '');
      if (/object-not-found/.test(c)) return false;
      return null;
    }
  }
  /** Corta el paso largo `p` si cancelar(envio) se dispara mientras espera. */
  const oCancelado = (plan, p) => Promise.race([p, plan.senal.promesa]);
  function revisarCancelado(plan) { if (plan.cancelado) throw new ErrorChat('cancelado', TEXTOS_CHAT.envioCancelado); }

  /**
   * Sube UNA vez: si ya está (un intento anterior cuyo final no se supo), no la vuelve a subir.
   * `alFase(fase, fraccion)`: 'subiendo' con su avance y 'esperando' cuando pasan `sinAvance` ms sin un
   * aviso de avance DISTINTO del anterior (vigía propio: la instancia de Storage es compartida y no se le
   * cambian los topes). Un aviso que BAJA también cuenta: el SDK reinicia un trozo que no alcanzó a subir
   * (señal débil); sin rearmar ahí, el rótulo volvería a «Subiendo… N %» y nunca más diría «Esperando conexión…».
   */
  async function subirUnaVez(plan, ruta, blob, alFase) {
    const S = await stSdk();
    const r = S.ref(await st(), ruta);
    let ultima = -1;   // la última fracción avisada (-1: todavía ninguna)
    let vigia = null;
    const armarVigia = () => {
      if (vigia !== null) tm.quitar(vigia);
      vigia = tm.poner(() => { vigia = null; llamar(alFase, 'esperando', Math.max(0, ultima)); }, sinAvance);
    };
    armarVigia();
    try {
      const ya = await oCancelado(plan, existeEnStorage(S, r));
      if (ya && typeof ya === 'object') {
        if (Number(ya.size) !== blob.size) {
          throw new ErrorChat('archivo', 'Un archivo de este envío ya está en la plataforma con otro tamaño. Vuelva a elegir los archivos y envíe un mensaje nuevo.');
        }
        llamar(alFase, 'subiendo', 1);
        return 'ya_estaba';
      }
      revisarCancelado(plan);
      const meta = { contentType: TIPO_SUBIDA };
      if (typeof S.uploadBytesResumable !== 'function') {
        await oCancelado(plan, S.uploadBytes(r, blob, meta));
      } else {
        await oCancelado(plan, new Promise((ok, mal) => {
          const tarea = S.uploadBytesResumable(r, blob, meta);
          plan.tareas.add(tarea);
          const fin = () => plan.tareas.delete(tarea);
          tarea.on('state_changed', (sn) => {
            const f = sn && sn.totalBytes ? sn.bytesTransferred / sn.totalBytes : 0;
            // Un aviso IGUAL al anterior (p. ej. el SDK solo cambió de estado) no es avance: ni rearma el
            // vigía ni quita «Esperando conexión…». Uno distinto (sube o baja) sí.
            if (f === ultima) return;
            ultima = f;
            armarVigia();
            llamar(alFase, 'subiendo', f);
          }, (e) => { fin(); mal(e); }, () => { fin(); ok(); });
          if (plan.cancelado) { try { tarea.cancel(); } catch (_) { /* ya terminó */ } }
        }));
      }
      llamar(alFase, 'subiendo', 1);
      return 'subido';
    } finally {
      if (vigia !== null) tm.quitar(vigia);
    }
  }

  /** Lo que se sube de un archivo elegido: {blob, nombre, tipo, mini: Blob|null, aviso: string|null}. */
  async function prepararPieza(archivo, original) {
    if (!archivo || typeof archivo.slice !== 'function' || typeof archivo.size !== 'number') {
      throw new ErrorChat('archivo');
    }
    let cabeza;
    try { cabeza = await cabezaDe(archivo); } catch (_) { throw new ErrorChat('archivo'); }
    const nombre = limpiarNombreArchivo(archivo.name);
    const tipo = tipoDeclarado(archivo.type);
    if (!esFotoRedibujable(cabeza)) return { blob: archivo, nombre, tipo, mini: null, aviso: null };
    let r;
    try {
      r = await prepararImagen(archivo, original ? { ...FOTO_CHAT, soloMini: true } : FOTO_CHAT);
    } catch (_) {
      // No se pudo abrir (HEIC en Chrome): va como archivo, sin miniatura, y se avisa.
      return { blob: archivo, nombre, tipo, mini: null, aviso: original ? null : TEXTOS_CHAT.fotoComoArchivo + ' («' + nombre + '»)' };
    }
    const mini = r && (await exigirJpegLimpio(r.mini, TOPES_CHAT.mini)) ? r.mini : null;
    if (original) return { blob: archivo, nombre, tipo, mini, aviso: null };
    if (!r || !(await exigirJpegLimpio(r.foto, TOPES_CHAT.bytes))) {
      throw new ErrorChat('archivo', 'No se pudo preparar la foto «' + nombre + '». Vuelva a elegirla o márquela para enviarla como archivo original.');
    }
    return { blob: r.foto, nombre: nombreComoJpeg(nombre), tipo: 'image/jpeg', mini, aviso: null };
  }

  // ── El tope de UN paso de red del envío (commit o lectura) ─────────────────────
  /**
   * Corre el paso `fn()`; si pasa `tiempoLote` sin responder, llama a `alColgarse()` (el paso sigue: el SDK lo
   * reintenta). `cuenta(±1)`: cuántos pasos colgados hay ahora mismo (para la fila).
   */
  async function vigilado(fn, alColgarse, cuenta = nada) {
    let colgado = false;
    const t = tm.poner(() => { colgado = true; cuenta(1); llamar(alColgarse); }, tiempoLote);
    try { return await fn(); } finally {
      tm.quitar(t);
      if (colgado) cuenta(-1);
    }
  }

  // ── El freno de 1 s: los reintentos de una MISMA conversación, en fila ─────────
  const filasFreno = new Map();   // convId → {cola: Promise, oyentes: Set<alColgarse>, colgados, n}
  /**
   * Corre `tarea(medir)` cuando terminen los reintentos anteriores de la conversación (salgan como salgan).
   * `medir(fn)` vigila un paso de red de la tarea. Si un paso de la fila se cuelga (de esta tarea o de una
   * anterior que esta espera), se avisa a TODOS los envíos en la fila (`alColgarse`): el que espera detrás de
   * un commit colgado también responde «pendiente». Si ya hay uno colgado al llegar, se avisa de una.
   */
  function enFilaFreno(convId, alColgarse, tarea) {
    let fila = filasFreno.get(convId);
    if (!fila) { fila = { cola: Promise.resolve(), oyentes: new Set(), colgados: 0, n: 0 }; filasFreno.set(convId, fila); }
    const f = fila;
    f.oyentes.add(alColgarse);
    f.n += 1;
    if (f.colgados > 0) llamar(alColgarse);
    const avisarTodos = () => { for (const o of [...f.oyentes]) llamar(o); };
    const medir = (fn) => vigilado(fn, avisarTodos, (d) => { f.colgados += d; });
    const correr = () => tarea(medir);
    const esta = f.cola.then(correr, correr);
    f.cola = esta.then(nada, nada);
    const salir = () => {
      f.oyentes.delete(alColgarse);
      f.n -= 1;
      if (f.n === 0 && filasFreno.get(convId) === f) filasFreno.delete(convId);
    };
    esta.then(salir, salir);
    return esta;
  }

  /** El trabajo de un envío (subir lo que falte y escribir el lote). Ver `enviar`. */
  async function ejecutarEnvio(plan, s, convId, aviso, conEnvio) {
    plan.cancelado = false;
    plan.senal = nuevaSenal();
    plan.tareas = new Set();
    plan.fase = 'subiendo';
    const total = plan.piezas.length;
    // 1) Preparar y subir cada archivo (uno a la vez: memoria del celular).
    const adjuntos = [];
    const avisos = [];
    try {
      for (let i = 0; i < total; i++) {
        const p = plan.piezas[i];
        revisarCancelado(plan);
        // Sin señal y con algo por subir: se dice YA (el SDK esperaría hasta 2 + 10 min sin avisar).
        if (!(p.listoArchivo && (p.listoMini || !(p.lista && p.lista.mini))) && sinSenal()) {
          throw new ErrorChat('red', TEXTOS_CHAT.sinSenalArchivos);
        }
        if (!p.lista) {
          aviso(i, 'preparando', 0);
          p.lista = await oCancelado(plan, prepararPieza(p.archivo, plan.original));
        }
        const pz = p.lista;
        if (pz.aviso) avisos.push(pz.aviso);
        if (!(pz.blob.size >= 1 && pz.blob.size <= TOPES_CHAT.bytes)) {
          throw new ErrorChat('validacion', errorEnvio({ texto: 'x', archivos: [{ name: pz.nombre, size: pz.blob.size, type: pz.tipo }] }) || 'El archivo no tiene un tamaño válido.');
        }
        // Lo que ESTA página vio terminar no se vuelve a preguntar; lo demás, getMetadata lo confirma.
        if (!p.listoArchivo) {
          await subirUnaVez(plan, rutaArchivo(convId, s.uid, plan.msgId, p.id), pz.blob, (fase, f) => aviso(i, fase, f));
          p.listoArchivo = true;
        } else {
          aviso(i, 'subiendo', 1);
        }
        if (pz.mini && !p.listoMini) {
          await subirUnaVez(plan, rutaArchivo(convId, s.uid, plan.msgId, p.id + '_mini'), pz.mini,
            (fase) => { if (fase === 'esperando') aviso(i, 'esperando', 1); });
          p.listoMini = true;
        }
        aviso(i, 'subido', 1);
        adjuntos.push({ id: p.id, nombre: pz.nombre, tipo: pz.tipo, bytes: pz.blob.size, mini: !!pz.mini });
      }
      revisarCancelado(plan);
    } catch (e) {
      if (plan.cancelado) throw conEnvio(new ErrorChat('cancelado', TEXTOS_CHAT.envioCancelado));
      throw conEnvio(e);
    }
    plan.avisos = avisos;

    // 2) UN lote: el mensaje + el update (a) de la conversación. Desde aquí no se cancela.
    plan.fase = 'guardando';
    aviso(null, 'guardando', 0);
    const F = await fs(); const d = await db();
    const refMsg = F.doc(d, COL_CHAT.conv, convId, COL_CHAT.mensajes, plan.msgId);
    const refC = refConv(F, d, convId);
    const yo = { uid: s.uid, nombre: typeof s.nombre === 'string' ? s.nombre : '' };
    const enviado = () => ({ estado: 'enviado', msgId: plan.msgId, convId, avisos: plan.avisos.slice() });
    /** ¿Ya entró (un intento anterior cuya respuesta se perdió)? Sin red: «no se sabe» = no. */
    const yaEntro = async (medir = (fn) => fn()) => {
      try { return (await medir(() => getServidor(F, refMsg))).exists(); } catch (_) { return false; }
    };

    // «Pendiente» (el SDK sigue y `final` dice cómo terminó) con DOS topes:
    //  · UN paso de red (commit o lectura) colgado más de tiempoLote; aquí las esperas del freno no cuentan;
    //  · TODO el guardado (la revisión de si ya entró, commits, lecturas y esperas del freno) más de topeTotal: con
    //    red muy lenta pero viva cada paso cabe en su tope, y sin este el envío quedaba minutos en «Guardando…».
    let colgarse = nada;
    const colgado = new Promise((ok) => { colgarse = ok; });
    const propio = (fn) => vigilado(fn, colgarse);

    /** Un intento del lote. Negado por la regla: no pudo entrar. Otro fallo: quedó la duda. */
    const lote = async (medir) => {
      plan.intentosLote += 1;
      const b = F.writeBatch(d);
      b.set(refMsg, documentoMensaje({ yo, texto: plan.texto, adjuntos, ts: F.serverTimestamp() }));
      b.update(refC, cambioEnvio({ convId, yo, msgId: plan.msgId, texto: plan.texto, ts: F.serverTimestamp() }));
      try { await medir(() => b.commit()); } catch (e) {
        const err = errorChatDesde(e);
        if (err.codigo !== 'sin_permiso') plan.dudoso = true;
        throw err;
      }
    };
    /** No fue el freno: reintentar desde esta página no lo arregla (perfil, cuenta o acuerdo cambiaron). */
    const noEsElFreno = () => new ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoRecargar);
    /**
     * actualizadoEn de la conversación EN EL SERVIDOR (ms), o null si no se pudo saber (red, o no llegó).
     * Si la regla niega LEERLA, el miembro perdió el acceso (perfil desactivado…): no es el freno.
     */
    const horaConv = async () => {
      let sn;
      try { sn = await propio(() => getServidor(F, refC)); } catch (e) {
        if (errorChatDesde(e).codigo === 'sin_permiso') throw noEsElFreno();
        return null;
      }
      if (!sn || typeof sn.exists !== 'function' || !sn.exists()) return null;
      return aMs((datosDe(sn) || {}).actualizadoEn);
    };
    /** Primer intento directo; si la regla lo niega, reintentos EN FILA por conversación (ver la cabecera). */
    const loteConFreno = async () => {
      try { await lote(propio); return; } catch (e) { if (errorChatDesde(e).codigo !== 'sin_permiso') throw e; }
      // ¿Falta el acuerdo? (la regla lo exige para escribir): entonces se dice eso, no un «no» genérico,
      // y sin esperar los reintentos. Un «sí» queda en memoria: no cuesta otra lectura.
      let aceptado = true;
      try { aceptado = await propio(acuerdoAceptado); } catch (_) { /* no se pudo saber: siguen los reintentos */ }
      if (!aceptado) throw new ErrorChat('acuerdo');
      // ¿Es el freno? Se anota actualizadoEn (A). Cada reintento sale ≥ ESPERA_FRENO_MS (1,2 s) DESPUÉS de leer A,
      // y A es anterior a esa lectura: el reintento llega más de 1 s después de A, así que el freno ya no lo
      // puede negar… salvo que alguien haya escrito entre medio (entonces actualizadoEn cambió).
      let antes = await horaConv();
      for (let intento = 1; intento < INTENTOS_LOTE; intento++) {
        const r = await enFilaFreno(convId, colgarse, async (medir) => {
          await esperar(Math.round(ESPERA_FRENO_MS * intento + azar() * AZAR_FRENO_MS));
          if (await yaEntro(medir)) return 'ya';
          try { await lote(medir); return 'entro'; } catch (e) {
            if (errorChatDesde(e).codigo !== 'sin_permiso') throw e;
            return 'negado';
          }
        });
        if (r !== 'negado') return;
        const ahora = await horaConv();
        if (antes !== null && ahora !== null && ahora === antes) throw noEsElFreno();
        antes = ahora;   // cambió (sí era el freno) o no se pudo saber: se sigue como antes
      }
      throw new ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoMensaje);
    };
    const topeDelTodo = tm.poner(() => colgarse(), topeTotal);
    const final = (async () => {
      if (plan.intentosLote > 0 && await yaEntro()) { plan.guardado = true; return enviado(); }
      await loteConFreno();
      plan.guardado = true;
      aviso(null, 'guardando', 1);
      return enviado();
    })();
    final.catch(nada);
    const PENDIENTE = {};
    let r;
    try {
      r = await Promise.race([final, colgado.then(() => PENDIENTE)]);
    } catch (e) {
      throw conEnvio(e);
    } finally {
      tm.quitar(topeDelTodo);   // ya respondió (enviado, error o «pendiente»): el tope largo no hace falta
    }
    if (r !== PENDIENTE) return r;
    const enCurso = final.then((x) => { plan.enCurso = null; return x; }, (x) => { plan.enCurso = null; return Promise.reject(conEnvio(x)); });
    enCurso.catch(nada);   // si la pantalla no la espera, no queda un rechazo sin manejar
    plan.enCurso = enCurso;
    return { estado: 'pendiente', msgId: plan.msgId, convId, avisos: plan.avisos.slice(), final: enCurso };
  }

  const planes = new WeakMap();      // envio → plan (los MISMOS ids en cada reintento)
  const porArchivo = new WeakMap();  // File → Map('original'|'limpio' → {pieza, plan}) (lo ya subido de cada archivo)
  const marcados = new Set();        // 'convId/msgId' ya intentados por marcarLeido
  const archivos = new Map();        // ruta → Promise<{base: {blob, …}, hora}> (caché de bajadas)
  const horasSubida = new Map();     // ruta → {ms: number|null, promesa} (hora de subida; NO se suelta con los archivos)
  const aceptados = new Set();       // uids que ya aceptaron la versión vigente (no se vuelve a leer)

  /**
   * La hora de subida de una ruta (getMetadata().timeCreated), pedida UNA vez mientras la página esté abierta:
   * {ms: número si ya se sabe (si no, null), promesa: Promise<number|null> que nunca rechaza (null si falla o
   * vence TOPE_METADATOS_MS)}. Si no se supo, se olvida: la próxima bajada REAL la vuelve a pedir (un archivo
   * que se subió después de una primera bajada fallida sí se marca «agregado después»).
   */
  function horaDeSubida(S, r, ruta) {
    const ya = horasSubida.get(ruta);
    if (ya) return ya;
    const h = { ms: null, promesa: null };
    const pedida = typeof S.getMetadata === 'function'
      ? tope(Promise.resolve().then(() => S.getMetadata(r)), topeMetadatos) : Promise.resolve(null);
    h.promesa = pedida.then((m) => msDeFecha(m && m.timeCreated), () => null).then((ms) => {
      if (ms === null) { if (horasSubida.get(ruta) === h) horasSubida.delete(ruta); } else h.ms = ms;
      return ms;
    });
    horasSubida.set(ruta, h);
    return h;
  }

  /** ¿Se puede heredar el msgId de este plan? Solo si ningún lote con él pudo entrar ni sigue en el aire. */
  const heredable = (plan) => !!plan && !plan.guardado && !plan.enMarcha && !plan.enCurso && !plan.dudoso && !plan.reemplazado;

  /** Un plan nuevo: hereda el msgId y las piezas de un envío fallido con los mismos archivos (ver `enviar`). */
  function armarPlan(convId, texto, lista, original) {
    const modo = original ? 'original' : 'limpio';
    const previos = lista.map((f) => {
      const r = f && typeof f === 'object' && porArchivo.get(f) ? porArchivo.get(f).get(modo) : null;
      return r && r.plan.convId === convId && heredable(r.plan) ? r : null;
    });
    // El envío fallido con MÁS archivos de los elegidos (empate: el del primer archivo).
    const cuenta = new Map();
    for (const r of previos) if (r) cuenta.set(r.plan, (cuenta.get(r.plan) || 0) + 1);
    let heredado = null; let mejor = 0;
    for (const [pl, n] of cuenta) if (n > mejor) { heredado = pl; mejor = n; }
    const usadas = new Set();
    const piezas = lista.map((archivo, i) => {
      const r = previos[i];
      if (r && r.plan === heredado && !usadas.has(r.pieza)) { usadas.add(r.pieza); return r.pieza; }
      return { archivo, id: nuevoId(), lista: null, listoArchivo: false, listoMini: false };
    });
    const plan = {
      convId, msgId: heredado ? heredado.msgId : nuevoId(), texto, original, guardado: false, intentosLote: 0,
      dudoso: false, reemplazado: false, piezas, avisos: [], cancelado: false, tareas: new Set(), senal: nuevaSenal(), fase: null
    };
    if (heredado) heredado.reemplazado = true;
    for (const p of piezas) {
      if (!p.archivo || typeof p.archivo !== 'object') continue;
      let m = porArchivo.get(p.archivo);
      if (!m) { m = new Map(); porArchivo.set(p.archivo, m); }
      m.set(modo, { pieza: p, plan });
    }
    return plan;
  }

  /** ¿Esta cuenta ya aceptó el acuerdo VIGENTE? (chat_acuerdos/{uid}__{versión}; lee del servidor; un «sí» queda en memoria) */
  async function acuerdoAceptado() {
    const s = sesion();
    if (aceptados.has(s.uid)) return true;
    const F = await fs(); const d = await db();
    let sn;
    try { sn = await getServidor(F, F.doc(d, COL_CHAT.acuerdos, idAcuerdo(s.uid, acuerdoVigente.version))); } catch (e) { throw errorChatDesde(e); }
    const ok = sn.exists() && (sn.data() || {}).version === acuerdoVigente.version;
    if (ok) aceptados.add(s.uid);
    return ok;
  }

  return {
    quienSoy() {
      const s = sesion();
      return { uid: s.uid, nombre: typeof s.nombre === 'string' ? s.nombre : '', esAdmin: !!s.esAdmin, legacy: !!s.legacy };
    },

    escucharConversaciones(alCambiar, alError) {
      return escuchar(async () => {
        const s = sesion();
        const F = await fs(); const d = await db();
        const q = F.query(F.collection(d, COL_CHAT.conv), F.where('miembros', 'array-contains', s.uid),
          F.orderBy('actualizadoEn', 'desc'), F.limit(TOPES_CHAT.listado));
        return F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
          const lista = snap.docs.map((x) => normalizarConversacion(x.id, datosDe(x), s.uid)).filter(Boolean);
          llamar(alCambiar, { lista, desdeCache: !!(snap.metadata && snap.metadata.fromCache) });
        }, (e) => llamar(alError, errorChatDesde(e)));
      }, alError);
    },

    async abrirConversacion(convId) {
      const s = sesion();
      exigirMiembro(convId, s);
      const F = await fs(); const d = await db();
      let sn;
      try { sn = await getServidor(F, refConv(F, d, convId)); } catch (e) { throw errorChatDesde(e); }
      if (!sn.exists()) return { existe: false, conv: null };
      return { existe: true, conv: normalizarConversacion(convId, datosDe(sn), s.uid) };
    },

    async crearConversacion(otro) {
      const s = exigirAdmin();
      const o = otro || {};
      if (!esUid(o.uid)) throw new ErrorChat('validacion', 'Esa persona no tiene una cuenta válida para Mensajes.');
      const convId = idConversacion(s.uid, o.uid);
      if (!convId) throw new ErrorChat('validacion', 'No puede abrir una conversación consigo mismo.');
      const F = await fs(); const d = await db();
      const ref = refConv(F, d, convId);
      const leer = async () => {
        const sn = await getServidor(F, ref);
        return sn.exists() ? normalizarConversacion(convId, datosDe(sn), s.uid) : null;
      };
      try {
        const ya = await leer();
        if (ya) return { creada: false, convId, conv: ya };
        const datos = documentoConversacion({
          yo: { uid: s.uid, nombre: s.nombre }, otro: { uid: o.uid, nombre: typeof o.nombre === 'string' ? o.nombre : '' }, ts: F.serverTimestamp()
        });
        await tope(F.setDoc(ref, datos), tiempoLote);
        return { creada: true, convId, conv: (await leer()) || normalizarConversacion(convId, datos, s.uid) };
      } catch (e) {
        const err = errorChatDesde(e);
        if (err.codigo === 'sin_permiso') {
          // ¿La creó otra pestaña en el mismo instante? Si existe, se abre esa.
          try { const ya = await leer(); if (ya) return { creada: false, convId, conv: ya }; } catch (_) { /* se informa el «no» */ }
          throw new ErrorChat('sin_permiso', 'La plataforma no dejó crear la conversación: la persona debe estar activa y su nombre en SGM no debe haber cambiado. Recargue e inténtelo de nuevo.');
        }
        throw err;
      }
    },

    escucharMensajes(convId, alCambiar, alError) {
      return escuchar(async () => {
        const s = sesion();
        exigirMiembro(convId, s);
        const F = await fs(); const d = await db();
        const q = F.query(colMensajes(F, d, convId), F.orderBy('en', 'desc'), F.limit(TOPES_CHAT.listado));
        return F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
          recordar(convId, snap.docs);
          llamar(alCambiar, {
            mensajes: aMensajes(snap.docs),
            desdeCache: !!(snap.metadata && snap.metadata.fromCache),
            hayMas: snap.docs.length >= TOPES_CHAT.listado
          });
        }, (e) => llamar(alError, errorChatDesde(e)));
      }, alError);
    },

    async mensajesAnteriores(convId, cursor) {
      const s = sesion();
      exigirMiembro(convId, s);
      const id = typeof cursor === 'string' ? cursor : cursor && cursor.id;
      if (!esIdMsg(id)) throw new ErrorChat('validacion', 'No se sabe desde qué mensaje buscar los anteriores.');
      const F = await fs(); const d = await db();
      try {
        let sn = fotosMsg.get(convId) && fotosMsg.get(convId).get(id);
        if (!sn || pendienteDe(sn)) sn = await getServidor(F, F.doc(d, COL_CHAT.conv, convId, COL_CHAT.mensajes, id));
        if (!sn || (typeof sn.exists === 'function' && !sn.exists())) throw new ErrorChat('no_existe', 'Ese mensaje ya no está disponible. Recargue la conversación.');
        const q = F.query(colMensajes(F, d, convId), F.orderBy('en', 'desc'), F.startAfter(sn), F.limit(TOPES_CHAT.listado));
        const r = await getsServidor(F, q);
        recordar(convId, r.docs);
        return { mensajes: aMensajes(r.docs), hayMas: r.docs.length >= TOPES_CHAT.listado };
      } catch (e) { throw errorChatDesde(e); }
    },

    async enviar(convId, envio, alProgreso) {
      const s = sesion();
      exigirMiembro(convId, s);
      if (!envio || typeof envio !== 'object') throw new ErrorChat('validacion', 'No hay nada que enviar.');
      const conEnvio = (e) => { const err = errorChatDesde(e); err.envio = envio; return err; };
      let plan = planes.get(envio);
      if (plan && plan.reemplazado) throw conEnvio(new ErrorChat('validacion', TEXTOS_CHAT.envioReemplazado));
      if (!plan || plan.convId !== convId) {
        const lista = envio.archivos == null ? [] : Array.from(envio.archivos);
        const texto = textoParaGuardar(envio.texto);
        const problema = errorEnvio({ texto, archivos: lista });
        if (problema) throw new ErrorChat('validacion', problema);
        plan = armarPlan(convId, texto, lista, envio.original === true);
        planes.set(envio, plan);
      }
      const total = plan.piezas.length;
      const aviso = (indice, fase, fraccion) => llamar(alProgreso, {
        indice, total, nombre: indice == null ? '' : limpiarNombreArchivo(plan.piezas[indice].archivo.name), fase, fraccion
      });
      if (plan.guardado) return { estado: 'enviado', msgId: plan.msgId, convId, avisos: [] };
      // Un lote todavía en cola (respuesta «pendiente»): NO se manda otro; se devuelve el mismo.
      if (plan.enCurso) return { estado: 'pendiente', msgId: plan.msgId, convId, avisos: plan.avisos.slice(), final: plan.enCurso };
      // Dos toques seguidos con el MISMO envío: comparten una sola ejecución (no compiten subiendo lo mismo).
      if (plan.enMarcha) return plan.enMarcha;
      plan.enMarcha = ejecutarEnvio(plan, s, convId, aviso, conEnvio).finally(() => { plan.enMarcha = null; plan.fase = null; });
      return plan.enMarcha;
    },

    /** Corta un envío mientras prepara o sube archivos (ver la cabecera). true = se canceló. */
    cancelar(envio) {
      const plan = envio && typeof envio === 'object' ? planes.get(envio) : null;
      if (!plan || !plan.enMarcha || plan.fase !== 'subiendo' || plan.cancelado) return false;
      plan.cancelado = true;
      for (const t of [...plan.tareas]) { try { t.cancel(); } catch (_) { /* ya había terminado */ } }
      plan.senal.disparar();
      return true;
    },

    async marcarLeido(convId, conv) {
      const s = sesion();
      exigirMiembro(convId, s);
      if (!conv || !hayNovedad({ ...conv, id: convId }, s.uid)) return false;
      const clave = convId + '/' + conv.ultimo.msgId;
      if (marcados.has(clave)) return false;
      marcados.add(clave);
      const F = await fs(); const d = await db();
      const cambios = cambioLeido({ ...conv, id: convId }, s.uid, F.serverTimestamp());
      if (!cambios) return false;
      try {
        await tope(F.updateDoc(refConv(F, d, convId), cambios), tiempoLote);
        return true;
      } catch (e) {
        const err = errorChatDesde(e);
        // Negado (la conversación cambió) o en cola: no se vuelve a intentar ese msgId (sin bucles).
        if (err.codigo === 'sin_permiso' || err.codigo === 'tiempo') return false;
        marcados.delete(clave);
        throw err;
      }
    },

    async bajarArchivo(conv, msg, adj, { mini = false } = {}) {
      const s = sesion();
      const convId = typeof conv === 'string' ? conv : conv && conv.id;
      exigirMiembro(convId, s);
      if (!adj || !esIdMsg(adj.id) || !msg || !esIdMsg(msg.id)) throw new ErrorChat('validacion', 'Ese archivo no tiene un identificador válido.');
      if (mini && adj.mini !== true) throw new ErrorChat('no_existe', 'Este archivo no tiene miniatura.');
      const ruta = rutaArchivo(convId, msg.por && msg.por.uid, msg.id, adj.id + (mini ? '_mini' : ''));
      if (!ruta) throw new ErrorChat('validacion', 'Ese archivo no pertenece a esta conversación.');
      let p = archivos.get(ruta);
      if (!p) {
        p = (async () => {
          const S = await stSdk();
          const r = S.ref(await st(), ruta);
          // La hora de subida va APARTE y a la par: la bajada no la espera (horaDeSubida, una por ruta).
          const hora = horaDeSubida(S, r, ruta);
          let blob;
          try { blob = await S.getBlob(r, mini ? TOPES_CHAT.mini : TOPES_CHAT.bytes); } catch (e) { throw errorChatDesde(e); }
          const t = tipoPorBytes(await cabezaDe(blob));
          const ver = mini ? t.mime === 'image/jpeg' : (t.clase === 'imagen' || t.clase === 'video');
          const mime = ver ? t.mime : TIPO_SUBIDA;
          // new Blob([blob], {type}) no copia la memoria: solo cambia el tipo con que se mostrará.
          const base = { blob: new Blob([blob], { type: mime }), clase: ver ? t.clase : 'archivo', mime, etiqueta: t.etiqueta, bytes: blob.size, ruta };
          return { base, hora };
        })();
        archivos.set(ruta, p);
        const esta = p;
        esta.catch(() => { if (archivos.get(ruta) === esta) archivos.delete(ruta); });   // un fallo no queda en la caché
      }
      const { base, hora } = await p;
      // Un objeto nuevo en cada llamada (el MISMO blob): subidoEnMs dice lo que se sabe AHORA.
      return { ...base, subidoEnMs: hora.ms, subidoEnMsPromesa: hora.promesa };
    },

    /**
     * Al salir de una conversación: libera los archivos COMPLETOS bajados (videos, fotos, originales) y
     * deja las miniaturas (se quedan mientras la página esté abierta). Sin convId, los de todas.
     * @returns {number} cuántos se liberaron
     */
    soltarArchivosGrandes(convId) {
      const pref = COL_CHAT.storage + '/' + (convId ? convId + '/' : '');
      let n = 0;
      for (const k of [...archivos.keys()]) if (k.startsWith(pref) && !k.endsWith('_mini')) { archivos.delete(k); n += 1; }
      return n;
    },

    /** Libera TODA la caché de archivos bajados (de una conversación, o toda), miniaturas incluidas. */
    olvidarArchivos(convId) {
      if (!convId) { archivos.clear(); return; }
      const pref = COL_CHAT.storage + '/' + convId + '/';
      for (const k of [...archivos.keys()]) if (k.startsWith(pref)) archivos.delete(k);
    },

    acuerdoAceptado,

    async aceptarAcuerdo() {
      const s = sesion();
      if (await acuerdoAceptado()) return { yaEstaba: true };
      const F = await fs(); const d = await db();
      try {
        // CREA el documento de ESTA versión: el de una versión anterior no se toca (la regla no deja).
        await tope(F.setDoc(F.doc(d, COL_CHAT.acuerdos, idAcuerdo(s.uid, acuerdoVigente.version)),
          documentoAcuerdo(F.serverTimestamp(), acuerdoVigente)), tiempoLote);
      } catch (e) {
        const err = errorChatDesde(e);
        if (err.codigo === 'sin_permiso') {
          // ¿Lo aceptó otra pestaña en el mismo instante? Entonces ya estaba.
          try { if (await acuerdoAceptado()) return { yaEstaba: true }; } catch (_) { /* se informa el «no» */ }
          throw new ErrorChat('sin_permiso', 'La plataforma no registró su aceptación. Recargue la página e inténtelo de nuevo; si sigue igual, avise al administrador.');
        }
        throw err;
      }
      aceptados.add(s.uid);
      return { yaEstaba: false };
    },

    async personasParaConversar() {
      const s = exigirAdmin();
      const F = await fs(); const d = await db();
      let r;
      try { r = await getsServidor(F, F.query(F.collection(d, COL_CHAT.usuarios), F.limit(TOPE_PERSONAS))); } catch (e) { throw errorChatDesde(e); }
      return r.docs
        .map((x) => ({ uid: x.id, p: x.data() || {} }))
        .filter(({ uid, p }) => uid !== s.uid && esUid(uid) && p.activo === true && !esRolVisitante(p.rol))
        .map(({ uid, p }) => ({
          uid,
          nombre: typeof p.nombre === 'string' ? p.nombre : '',
          rol: typeof p.rol === 'string' ? p.rol : '',
          correo: typeof p.email === 'string' ? p.email : ''
        }))
        .sort((a, b) => (a.nombre || a.correo).localeCompare(b.nombre || b.correo, 'es'));
    }
  };
}
