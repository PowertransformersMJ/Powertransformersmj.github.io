// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · TEXTOS (PURO)
// ──────────────────────────────────────────────────────────────────────────────
// Archivo NUEVO a propósito (L-102). Sin Firebase, sin DOM, sin importaciones.
// Todo lo que la pantalla de Mensajes le dice a la persona, en un solo sitio:
//   · ACUERDO_CHAT  el acuerdo de uso con versión. Cada cuenta acepta CADA versión una
//                   vez: queda en chat_acuerdos/{uid}__{versión} (idAcuerdo de
//                   domain/mensajes.js) con el texto EXACTO que vio. La regla de
//                   firestore.rules (chatAcuerdoNuevo) compara ese texto, carácter a
//                   carácter, con el literal VIGENTE que lleva la propia regla
//                   (chatAcuerdoTexto, molde de odtAcuerdo), y la regla del mensaje exige
//                   el documento de la versión vigente (chatAcuerdoVigente). Una prueba
//                   (tests/mensajes_reglas_estatico.test.js) amarra los dos literales:
//                   si se cambia uno sin el otro, falla.
//                   APROBADO por el Ingeniero en la vista previa el 2026-12-14 (TEXTOS_CHAT_APROBADOS = true).
//                   Mientras NO se haya publicado,
//                   se corrige aquí y en la regla sin cambiar la versión.
//                   CÓMO PASAR A v2 (si el texto cambia DESPUÉS de publicarse):
//                     1) aquí: version 'chat-acuerdo-v2' y el texto nuevo;
//                     2) en firestore.rules: chatAcuerdoVigente() → 'chat-acuerdo-v2' y
//                        chatAcuerdoTexto() → el texto nuevo (los mismos saltos de línea, '\n');
//                     3) correr la prueba de amarre y desplegar las reglas con la página.
//                   Nadie queda atrapado: la cuenta que aceptó v1 tiene
//                   chat_acuerdos/{uid}__chat-acuerdo-v1 (que no cambia nunca) y ahora CREA
//                   otro, {uid}__chat-acuerdo-v2; hasta aceptarlo, la regla no le deja
//                   enviar y la página le muestra el acuerdo nuevo.
//   · AVISO_FIJO    la franja que se ve siempre arriba de la conversación.
//   · ESTADO_PAGINA 'vista_previa' (franja «VISTA PREVIA · sin menú») o 'publicado'.
//   · TEXTOS_CHAT   rótulos, avisos y estados de la pantalla.
//   · MENSAJES_ERROR_CHAT  lo que dice cada código de ErrorChat (domain/mensajes.js).
//   · Fechas: 'dd/mm hh:mm' en la hora de Colombia (UTC−5, sin horario de verano).
// Repo público: aquí no va ningún nombre, correo ni número de una persona real.
// ══════════════════════════════════════════════════════════════════════════════

/**
 * 'vista_previa' mientras el Ingeniero no dé su «procede»; después, 'publicado'. Publicado desde 99 §269: se entra por
 * el botón de abajo a la derecha de cada página (assets/js/ui/mensajes/burbuja.js), sin franja.
 */
export const ESTADO_PAGINA = 'publicado';

/**
 * ¿El Ingeniero ya aprobó el acuerdo y el aviso fijo? SÍ: los aprobó en la vista previa el 2026-12-14
 * (agregó al punto 1 la frase del responsable técnico; fotos HEIC: se envían con aviso). Con false la
 * pantalla los mostraría con ROTULO_BORRADOR_CHAT (molde de domain/odt_afinia_textos.js, TEXTOS_APROBADOS).
 */
export const TEXTOS_CHAT_APROBADOS = true;
export const ROTULO_BORRADOR_CHAT = 'Borrador · pendiente del Ingeniero';

/** El acuerdo de uso (versión 1). El texto va TAL CUAL a chat_acuerdos/{uid}__{versión}.texto. */
export const ACUERDO_CHAT = Object.freeze({
  version: 'chat-acuerdo-v1',
  titulo: 'Acuerdo de uso de Mensajes',
  texto: [
    'Mensajes es un canal de SGM para coordinar el trabajo del contrato de mantenimiento de transformadores de potencia con AFINIA. Al pulsar «Acepto», usted declara que entiende y acepta lo siguiente:',
    '1. Quién ve los mensajes: cada conversación es entre dos personas. Solo esas dos personas ven lo que se escribe y se envía en ella; ningún otro usuario ni administrador de SGM puede verlo. Solo el responsable técnico de la plataforma puede entrar a la base de datos, para soporte o para retirar algo enviado por error.',
    '2. Qué se guarda: los mensajes, fotos, videos y archivos que se envían, con la fecha, la hora y quién los envió, y cuándo cada persona leyó la conversación por última vez («Visto»).',
    '3. Lo enviado no se borra ni se edita.',
    '4. No envíe cédulas, datos de salud ni fotos de personas, salvo que hagan falta para el trabajo y la persona lo haya autorizado.',
    '5. Las fotos se envían sin la ubicación GPS, salvo que usted elija «Enviar fotos como archivo original» o que el navegador no pueda abrir la foto para limpiarla (por ejemplo, una foto HEIC del iPhone en Chrome): en esos casos va el archivo original, que puede llevar la ubicación. Los videos pueden llevar el lugar donde se grabaron.',
    '6. Si envió algo por error, escriba al administrador de SGM para pedir que se retire.'
  ].join('\n')
});

/** La franja fija de arriba de la conversación. */
export const AVISO_FIJO = 'Lo que se escribe y se envía aquí queda guardado en SGM y no se borra. Solo lo ven las dos personas de la conversación. No envíe cédulas ni datos personales que no hagan falta. Los videos pueden llevar el lugar donde se grabaron.';

/** Rótulos, avisos y estados de la pantalla (la pantalla los pinta con textContent). */
export const TEXTOS_CHAT = Object.freeze({
  titulo: 'Mensajes',
  subtitulo: 'Conversaciones directas dentro de SGM.',
  franjaVistaPrevia: 'VISTA PREVIA · sin menú',
  recargar: 'No se pudo cargar Mensajes. Recargue con Cmd + Shift + R (en Windows, Ctrl + Shift + R).',
  cargando: 'Cargando…',
  // Acuerdo (dos pasos, sin confirm() nativo)
  acepto: 'Acepto',
  confirmarAcepto: 'Confirmar: acepto el acuerdo',
  cancelar: 'Cancelar',
  acuerdoGuardado: 'Acuerdo aceptado.',
  // Un envío falló porque faltaba el acuerdo y la persona lo acaba de aceptar: no se reenvía solo.
  acuerdoAceptadoReintentar: 'Acuerdo aceptado. Toque «Reintentar» para enviar su mensaje.',
  // Lista de conversaciones
  listaVacia: 'Todavía no tiene conversaciones. Aquí verá los mensajes que le envíe el administrador.',
  sinConexion: 'Sin conexión: no se pudo revisar.',
  nuevaConversacion: 'Nueva conversación',
  elegirPersona: 'Elija con quién conversar',
  sinPersonas: 'No hay otras personas activas en SGM con quien conversar.',
  abrir: 'Abrir',
  nuevo: 'Nuevo',
  volver: 'Volver a la lista',
  sinMensajes: 'Todavía no hay mensajes en esta conversación.',
  // Conversación
  verAnteriores: 'Ver mensajes anteriores',
  noHayAnteriores: 'No hay mensajes anteriores.',
  enviando: 'Enviando…',
  pendiente: 'Pendiente',
  visto: 'Visto',
  cajaTexto: 'Escriba un mensaje',
  enviar: 'Enviar',
  fotoOVideo: 'Foto o video',
  archivo: 'Archivo',
  casillaOriginal: 'Enviar fotos como archivo original (puede llevar la ubicación GPS)',
  tituloCedula: 'Revise antes de enviar',
  avisoCedula: 'Parece que el mensaje trae un número de cédula u otro documento de identidad. Lo enviado no se borra. ¿Lo envía de todos modos?',
  confirmarCedula: 'Sí, enviarlo así',
  corregir: 'No, voy a corregirlo',
  // Con un error a la vista, la lista de archivos elegidos se recoge a una línea; estos botones la abren o la cierran.
  verArchivos: 'Ver archivos',
  ocultarArchivos: 'Ocultar archivos',
  noCierre: 'No cierre ni cambie de aplicación mientras se envía.',
  reintentar: 'Reintentar',
  // Envío con archivos: sin señal, cancelar y el freno de la plataforma
  esperandoConexion: 'Esperando conexión…',
  cancelarEnvio: 'Cancelar envío',
  envioCancelado: 'Se canceló el envío. Toque «Reintentar» cuando tenga señal: lo que ya se subió no se vuelve a subir.',
  sinSenalArchivos: 'El equipo no tiene conexión: no se subió nada. Cuando vuelva la señal, toque «Reintentar».',
  noAceptoMensaje: 'La plataforma no aceptó el mensaje. Toque «Reintentar»; si vuelve a fallar, avise al administrador.',
  // La regla negó el mensaje y NO fue el freno de 1 s (perfil con otro nombre, cuenta desactivada, pestaña vieja con
  // otra versión del acuerdo): reintentar desde esta página no lo arregla; recargar sí puede (y pierde lo escrito).
  noAceptoRecargar: 'La plataforma no aceptó el mensaje. Copie lo que escribió, recargue la página e intente de nuevo; si vuelve a fallar, avise al administrador.',
  envioReemplazado: 'Este mensaje ya se volvió a preparar con sus cambios: envíe la versión nueva.',
  // Adjuntos
  reproducir: 'Reproducir',
  descargar: 'Descargar',
  verImagen: 'Ver imagen',
  videoNoSeVe: 'Este navegador no pudo reproducir el video. Descárguelo para verlo.',
  fotoComoArchivo: 'Este navegador no pudo abrir la foto para quitarle la ubicación GPS: se envió como archivo original.',
  archivoAgregadoDespues: 'Archivo agregado después del envío'
});

/** Lo que dice cada código de ErrorChat (domain/mensajes.js), en llano. */
export const MENSAJES_ERROR_CHAT = Object.freeze({
  sin_permiso: 'La plataforma no aceptó la operación con su cuenta.',
  no_existe: 'La conversación o el archivo no existe, o no es suyo.',
  validacion: 'Hay datos que no cumplen el formato.',
  red: 'No hay conexión con la plataforma. Revise su red e inténtelo de nuevo.',
  tiempo: 'La plataforma no respondió a tiempo.',
  indice: 'La lista se está preparando en la plataforma (índice en construcción). Inténtelo en unos minutos.',
  cuenta: 'La sesión venció. Recargue la página e ingrese de nuevo.',
  cuota: 'La plataforma llegó a su límite de uso por ahora. Inténtelo más tarde y avise al administrador.',
  cancelado: 'El envío se canceló.',
  archivo: 'No se pudo leer el archivo. Vuelva a elegirlo.',
  metadatos: 'La foto todavía trae datos de la cámara (puede incluir la ubicación GPS): no se envió. Avise al administrador.',
  acuerdo: 'Antes de escribir debe aceptar el acuerdo de uso de Mensajes.',
  desconocido: 'No se pudo completar la operación.'
});

// ── Fechas en la hora de Colombia (UTC−5 todo el año) ──────────────────────────
const DESFASE_BOGOTA_MS = -5 * 60 * 60 * 1000;
const dos = (n) => String(n).padStart(2, '0');
function partesBogota(ms) {
  const n = Number(ms);
  if (ms == null || !Number.isFinite(n)) return null;
  const d = new Date(n + DESFASE_BOGOTA_MS);
  return { dia: dos(d.getUTCDate()), mes: dos(d.getUTCMonth() + 1), anio: String(d.getUTCFullYear()), hora: dos(d.getUTCHours()), min: dos(d.getUTCMinutes()) };
}

/** 'dd/mm hh:mm' (hora de Colombia, 24 h). '' si no hay hora. */
export function fechaHoraCorta(ms) {
  const p = partesBogota(ms);
  return p ? p.dia + '/' + p.mes + ' ' + p.hora + ':' + p.min : '';
}

/** 'dd/mm/aaaa hh:mm' (hora de Colombia, 24 h). '' si no hay hora. */
export function fechaHoraLarga(ms) {
  const p = partesBogota(ms);
  return p ? p.dia + '/' + p.mes + '/' + p.anio + ' ' + p.hora + ':' + p.min : '';
}

/**
 * «Archivo agregado después del envío (dd/mm hh:mm)»: la marca de un archivo que se subió más tarde
 * que su mensaje (archivoAgregadoDespues de domain/mensajes.js). Sin hora: el rótulo solo.
 */
export function textoArchivoAgregadoDespues(ms) {
  const f = fechaHoraCorta(ms);
  return f ? TEXTOS_CHAT.archivoAgregadoDespues + ' (' + f + ')' : TEXTOS_CHAT.archivoAgregadoDespues;
}

/** «Visto dd/mm hh:mm» bajo el último mensaje propio. '' si no hay hora. */
export function textoVisto(ms) {
  const f = fechaHoraCorta(ms);
  return f ? TEXTOS_CHAT.visto + ' ' + f : '';
}
