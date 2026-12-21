// ══════════════════════════════════════════════════════════════
// Informe de Mantenimiento Brigada · PDF DE UNA VERSIÓN EMITIDA (orquestador)
// ──────────────────────────────────────────────────────────────
// 99 §272 (SPEC §5.3 y §6). Arma el PDF de una versión EMITIDA con el mismo papel de
// «Ver hojas»: `lamina.js` copia las hojas a coordenadas y el pintor del dominio las
// escribe con pdf-lib (el vendorizado, verificado por su huella). Luego lo sube a
// Storage y registra su meta (la regla lo ata a la versión, a su huella y a quien la emitió).
//   · Nace en SIMULACRO (A12): no guarda nada; en «Versiones» los editores ven
//     «Ver PDF de prueba (no se guarda)». Con el visto bueno del Ingeniero, un commit de una
//     línea pasa MODO_PDF a 'publicado'.
//   · La guarda de la letra va ANTES de leer imágenes: desde un equipo sin Arial Narrow no se
//     gasta ninguna lectura de fotos, logos ni firmas.
//   · Nunca guarda un PDF incompleto: una imagen que la versión nombra y no se pudo leer frena.
//   · Un fallo al subir o al registrar ofrece «Reintentar» sin volver a armar ni a subir.
// Todos los avisos de un trabajo usan la MISMA clave ('pdf-' + clave): cada uno reemplaza al anterior.
// ══════════════════════════════════════════════════════════════

import { extraerLamina } from './lamina.js';
import { cargarPdfLib } from './cargador-pdf.js';
import { pintarConHuella, revisarFuenteConPdfLib, ErrorPdf } from '../../domain/informe_brigada_pdf.js';
import * as G from '../../domain/informe_brigada_guardados.js';

/** 'simulacro' | 'publicado' — pasa a 'publicado' con el visto bueno del Ingeniero (A12). */
export const MODO_PDF = 'simulacro';

/** Trabajos en curso: no se lanzan dos para la misma versión. */
const trabajos = new Map();
/** Lo ya armado (y quizá subido) de cada versión, para reintentar sin regenerar ni volver a subir. */
const preparados = new Map();

const MENSAJE = Object.freeze({
  lamina: 'Las hojas tienen algo que el PDF todavía no sabe copiar; el PDF no se guardó. Avise al administrador.',
  fuente: 'Este computador no tiene la letra Arial Narrow del formato: el PDF saldría con otros cortes de renglón y no se guarda. Guárdelo desde un computador Mac, o Windows con Office instalado, en «Versiones» → «Guardar PDF en la plataforma».',
  compositor: 'El compositor de PDF no es el fijado; no se guarda. Avise al administrador.',
  emisor: 'Su PDF lo guarda quien emitió la versión o el administrador.',
  anulado: 'El informe está anulado: su PDF no se guarda.',
  agotado: 'Esta versión ya tuvo 10 PDF retirados; si necesita otro, súbalo hecho por fuera.',
  sinPermiso: 'Solo quienes arman informes guardan el PDF de una versión.',
  // En simulacro no hay botón «Guardar PDF en la plataforma» y la prueba nunca guarda: otro texto (PDF-3).
  fuentePrueba: 'Este computador no tiene la letra Arial Narrow del formato: el PDF de prueba saldría con otros cortes de renglón. Ábralo desde un computador Mac, o Windows con Office instalado.'
});

/** '<informeId>_v<n>' */
export function claveDe(informeId, version) {
  return String(informeId) + '_v' + Number(version);
}

/* ── utilidades ─────────────────────────────────────────────────────────── */

const textoError = (err) => String((err && err.message) || err || 'error sin detalle');

/** Aviso de un trabajo: siempre con la clave del trabajo (el nuevo reemplaza al anterior). */
function avisar(ctx, clave, texto, tipo = 'info', ms = 7000) {
  if (!ctx || typeof ctx.avisar !== 'function') return null;
  return ctx.avisar(texto, tipo, ms, { clave: 'pdf-' + clave });
}

/** «Reintentar» dentro del aviso (antes del ✕), una sola vez. */
function ponerReintentar(div, alReintentar) {
  if (!div || typeof div.querySelector !== 'function' || typeof document === 'undefined') return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ibr-btn ibr-btn--chico';
  b.textContent = 'Reintentar';
  b.addEventListener('click', () => { div.remove(); alReintentar(); }, { once: true });
  const x = div.querySelector('.ibr-aviso-cerrar');
  if (x) div.insertBefore(b, x);
  else div.appendChild(b);
}

/** ErrorIBR del dominio de rutas (ya cargado por app.js); sin él, un Error con el mismo código. */
function errorIbr(ctx, codigo, mensaje, causa) {
  const C = ctx && ctx.dep && ctx.dep.rutas && ctx.dep.rutas.ErrorIBR;
  if (typeof C === 'function') return new C(codigo, mensaje, causa);
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/**
 * Marca un error del flujo con lo que la pantalla necesita: el `codigo` de ResultadoPdf,
 * si «Reintentar» sirve y el tipo de aviso. El mensaje ya va en español para la persona.
 */
function marcar(err, codigoPdf, { reintentar = false, tipo = 'error', estado = 'error' } = {}) {
  err.codigoPdf = codigoPdf;
  err.reintentar = reintentar;
  err.tipoAviso = tipo;
  err.estadoPdf = estado;
  return err;
}

function megas(n) {
  return (Math.round((Number(n) || 0) / 1048576 * 10) / 10).toFixed(1).replace('.', ',');
}

/** Cómo se llama cada clase de imagen en el detalle de lo que falta (singular, plural). */
const NOMBRE_REF = Object.freeze({ archivo: ['foto o anexo', 'fotos o anexos'], ficha: ['ficha', 'fichas'], marca: ['logo', 'logos'], firma: ['firma', 'firmas'] });

/** «1 firma sin leer», «2 logos sin leer»… de las refs que se quedaron sin bytes. */
function detalleFaltantes(refs) {
  const cuenta = new Map();
  for (const r of refs) { const t = String(r || '').split(':')[0]; cuenta.set(t, (cuenta.get(t) || 0) + 1); }
  return [...cuenta].map(([t, k]) => { const [uno, varios] = NOMBRE_REF[t] || ['imagen', 'imágenes']; return k + ' ' + (k === 1 ? uno : varios) + ' sin leer'; });
}

/* ── armar el PDF (pasos 4a–4i) ─────────────────────────────────────────── */

/**
 * Arma el PDF de la versión `version` del informe. No sube ni escribe nada.
 * `exigirEmisor` (lo pide el guardado): solo quien emitió esa versión o un administrador (A15).
 * @returns {Promise<{ bytes: Uint8Array, huella: string, tamano: number, nombre: string, avisos: string[], informe, versionDoc }>}
 */
export async function generarPdfDeVersion({ ctx, informeId, version, alAvance, exigirEmisor = false }) {
  const n = Number(version);
  const avance = (fase, pct) => { if (typeof alAvance === 'function') { try { alAvance(fase, pct); } catch (_) { /* la pantalla no tumba el trabajo */ } } };
  avance('leyendo');

  // 4a · el informe (estado, equipo y actividad)
  let informe;
  try { informe = await ctx.repo.obtener(informeId); }
  catch (err) { throw marcar(errorIbr(ctx, 'red', 'No se pudo leer el informe: ' + textoError(err), err), 'red', { reintentar: true }); }
  if (!informe) throw marcar(errorIbr(ctx, 'no_existe', 'El informe ya no existe: su PDF no se guarda.'), 'estado');
  if (informe.estado === 'anulado') throw marcar(errorIbr(ctx, 'estado', MENSAJE.anulado), 'estado', { tipo: 'info' });

  // 4b · la versión CONGELADA (contenido, firmas, logos, fecha, huella y quién la emitió)
  let versionDoc;
  try { versionDoc = await ctx.repo.obtenerVersion(informeId, n); }
  catch (err) { throw marcar(errorIbr(ctx, 'red', 'No se pudo leer la versión ' + n + ': ' + textoError(err), err), 'red', { reintentar: true }); }
  if (!versionDoc) throw marcar(errorIbr(ctx, 'no_existe', 'No se encontró la versión ' + n + ' congelada.'), 'estado');
  if (exigirEmisor) {
    const emisor = versionDoc.emitidoPor && versionDoc.emitidoPor.uid;
    const yo = ctx.usuario && ctx.usuario.uid;
    if (!(ctx.esAdmin || (emisor && yo && emisor === yo))) {
      throw marcar(errorIbr(ctx, 'sin_permiso', MENSAJE.emisor), 'estado', { tipo: 'aviso', estado: 'sin_permiso' });
    }
  }

  // 4c · el documento de esa versión (lo mismo que dibuja «Ver hojas» de una versión emitida)
  let documento;
  let refs;
  try {
    documento = ctx.dep.documento.construirDocumento(versionDoc.contenido, { estado: 'emitido', version: n, versionDoc });
    refs = ctx.dep.documento.refsDelDocumento(documento) || [];
  } catch (err) {
    console.warn('[informe-brigada] documento de la versión:', err);
    throw marcar(new ErrorPdf('pintor', 'No se pudo armar el documento de la versión ' + n + ': ' + textoError(err)), 'pintor');
  }

  // 4d · el compositor verificado por su huella
  let PDFLib;
  try { PDFLib = await cargarPdfLib(); }
  catch (err) {
    console.warn('[informe-brigada] compositor de PDF:', err);
    if (/no es el fijado/i.test(textoError(err))) throw marcar(new ErrorPdf('pintor', MENSAJE.compositor), 'compositor');
    throw marcar(errorIbr(ctx, 'red', 'No se pudo cargar el compositor de PDF: ' + textoError(err) + '. Revise la conexión y toque «Reintentar».', err), 'red', { reintentar: true });
  }

  // 4e · la Lámina, con la imagen de relleno en cada ref (todavía no se lee ninguna imagen)
  avance('dibujando');
  let lamina;
  try { lamina = await extraerLamina({ documento, refs, titulo: documento.meta.titulo }); }
  catch (err) {
    console.warn('[informe-brigada] lámina del PDF:', err);
    throw marcar(new ErrorPdf('lamina', MENSAJE.lamina), 'lamina');
  }
  // Un emitido no lleva marca de agua: si alguna hoja la trae, algo no cuadra y no se guarda.
  if (!lamina || !Array.isArray(lamina.hojas) || lamina.hojas.some((h) => h && h.agua)) {
    console.warn('[informe-brigada] lámina del PDF: una hoja de un emitido trae marca de agua');
    throw marcar(new ErrorPdf('lamina', MENSAJE.lamina), 'lamina');
  }

  // 4f · la letra (Arial Narrow) medida en la Lámina, ANTES de gastar lecturas en imágenes
  let f;
  try { f = await revisarFuenteConPdfLib(lamina, { PDFLib }); }
  catch (err) {
    console.warn('[informe-brigada] guarda de la letra:', err);
    if (err instanceof ErrorPdf && err.codigo === 'fuente') throw marcar(new ErrorPdf('fuente', MENSAJE.fuente), 'fuente');
    throw marcar(new ErrorPdf('pintor', 'No se pudo revisar la letra del PDF: ' + textoError(err)), 'pintor');
  }
  if (!f || !f.ok) throw marcar(new ErrorPdf('fuente', MENSAJE.fuente), 'fuente');

  // 4g · los bytes de cada imagen (con su huella; las firmas solo de la versión)
  avance('imagenes');
  let imagenes;
  try { imagenes = await ctx.resolverBytes(refs, { contenido: versionDoc.contenido, versionDoc }); }
  catch (err) {
    console.warn('[informe-brigada] imágenes del PDF:', err);
    throw marcar(new ErrorPdf('imagenes', 'No se pudieron leer las imágenes de la versión: ' + textoError(err) + '. Revise la conexión y toque «Reintentar».'), 'imagenes_red', { reintentar: true });
  }
  const avisosImg = (imagenes && Array.isArray(imagenes.avisos)) ? imagenes.avisos.map(String) : [];
  const sinBytes = refs.filter((r) => { const x = imagenes && typeof imagenes.get === 'function' ? imagenes.get(r) : null; return !x || !x.bytes; });
  const pasajera = avisosImg.some((a) => a.startsWith('No se pudieron leer '));
  const alterada = avisosImg.some((a) => a.includes('no coincid'));
  if (sinBytes.length || alterada) {
    if (pasajera && ctx.modo !== 'local') {
      throw marcar(new ErrorPdf('imagenes', 'No se pudieron leer ' + sinBytes.length + ' ' + (sinBytes.length === 1 ? 'imagen' : 'imágenes')
        + ' de la versión (fotos, logos o firmas): el PDF no se guarda incompleto. Revise la conexión y toque «Reintentar».'), 'imagenes_red', { reintentar: true });
    }
    const detalle = [...detalleFaltantes(sinBytes), ...avisosImg.filter((a) => a.includes('no coincid'))];
    if (ctx.modo === 'local') detalle.push('en modo local los archivos viven solo mientras esta página esté abierta; al recargar se pierden');
    throw marcar(new ErrorPdf('imagenes', 'A la versión ' + n + ' le falta una imagen o una no cuadra con su huella (' + detalle.join('; ')
      + '): ese PDF no se puede guardar. Si necesita el PDF de esta versión, súbalo hecho por fuera.'), 'imagenes_falta');
  }

  // 4h · pintar (con la segunda barrera de la letra) y huellar los bytes que se entregan
  avance('pintando');
  let r;
  try { r = await pintarConHuella(lamina, imagenes, { PDFLib }); }
  catch (err) {
    console.warn('[informe-brigada] pintor del PDF:', err);
    if (err instanceof ErrorPdf && err.codigo === 'fuente') throw marcar(new ErrorPdf('fuente', MENSAJE.fuente), 'fuente');
    if (err instanceof ErrorPdf && err.codigo === 'imagenes') throw marcar(new ErrorPdf('imagenes', 'Una imagen de la versión ' + n + ' no se pudo poner en el PDF: ' + textoError(err)), 'imagenes_falta');
    throw marcar(new ErrorPdf('pintor', 'No se pudo escribir el PDF de la versión ' + n + ': ' + textoError(err)), 'pintor');
  }

  // 4i · el tope del archivo
  const tamano = r && r.bytes ? r.bytes.length : 0;
  if (!tamano) throw marcar(new ErrorPdf('pintor', 'El PDF de la versión ' + n + ' salió vacío.'), 'pintor');
  if (tamano > G.TOPES_GUARDADOS.archivo) {
    throw marcar(new ErrorPdf('pintor', 'El PDF pesa ' + megas(tamano) + ' MB; el máximo es 50 MB.'), 'tamano');
  }

  const matricula = (informe.equipo_ref && informe.equipo_ref.matricula) || '';
  return {
    bytes: r.bytes, huella: r.huella, tamano,
    nombre: G.nombreGenerado(matricula, n),
    avisos: Array.isArray(r.avisos) ? r.avisos.slice() : [],
    informe, versionDoc
  };
}

/* ── guardar (pasos 0–9) ────────────────────────────────────────────────── */

/**
 * Guarda en la plataforma el PDF de una versión emitida. NUNCA rechaza.
 * `origen`: 'emision' (tras emitir, en segundo plano: lo de sin permiso y simulacro va en silencio)
 * o 'versiones' (el botón de la ventana «Versiones», o «Reintentar»).
 * @returns {Promise<{ estado: 'guardado'|'ya_estaba'|'simulacro'|'sin_permiso'|'error', meta?, motivo?, avisos?, codigo? }>}
 */
export function guardarPdfDeVersion({ ctx, informeId, version, origen = 'versiones', alAvance }) {
  const n = Number(version);
  const clave = claveDe(informeId, n);
  const enEmision = origen === 'emision';

  // 0 · simulacro: nada se guarda (en «Versiones» la pantalla ofrece «Ver PDF de prueba»).
  if (MODO_PDF !== 'publicado') return Promise.resolve({ estado: 'simulacro' });
  // 1 · permiso y trabajo en curso
  if (!ctx || !ctx.puedeEditar) {
    if (!enEmision) avisar(ctx, clave, MENSAJE.sinPermiso, 'aviso');
    return Promise.resolve({ estado: 'sin_permiso', motivo: MENSAJE.sinPermiso });
  }
  if (trabajos.has(clave)) return trabajos.get(clave);

  const avance = (fase, pct) => { if (typeof alAvance === 'function') { try { alAvance(fase, pct); } catch (_) { /* nada */ } } };
  const reintentar = () => { guardarPdfDeVersion({ ctx, informeId, version: n, origen: 'versiones', alAvance }); };

  // 2 · en curso (lo ven «Versiones», «Volver al parque» y la guardia de la página)
  if (ctx.pdfEnCurso) ctx.pdfEnCurso.add(clave);
  let trabajo = null;
  trabajo = (async () => {
    await null;   // el trabajo queda anotado en `trabajos` antes de empezar
    let avisoFinal = false;
    /** Aviso final del trabajo (misma clave) y su resultado. */
    const fin = (resultado, texto, tipo = 'error', ms = 0, conReintentar = false) => {
      if (texto) {
        const d = avisar(ctx, clave, texto, tipo, ms);
        if (conReintentar) ponerReintentar(d, reintentar);
        avisoFinal = true;
      }
      return resultado;
    };
    try {
      avisar(ctx, clave, 'Guardando el PDF de la versión ' + n + '…', 'info', 0);

      // 3 · ¿ya hay un PDF de esta versión? (metas livianas; ≤ 50 lecturas, normalmente 1–3)
      let repo;
      let metas;
      try {
        repo = await ctx.cargarGuardados();
        metas = await repo.listarDeInforme(informeId, { limite: G.TOPES_GUARDADOS.deInforme });
      } catch (err) {
        console.warn('[informe-brigada] PDF guardados de la versión:', err);
        const motivo = 'No se pudo revisar si el PDF de la versión ' + n + ' ya estaba guardado: ' + textoError(err);
        return fin({ estado: 'error', codigo: 'red', motivo }, motivo, 'error', 0, true);
      }
      const s = G.siguienteReemplazo(Array.isArray(metas) ? metas : [], n) || {};
      if (s.vigente) {
        preparados.delete(clave);
        return fin({ estado: 'ya_estaba', meta: s.vigente }, 'El PDF de la versión ' + n + ' ya estaba guardado.', 'info', 7000);
      }
      if (s.agotado) return fin({ estado: 'error', codigo: 'reemplazos', motivo: MENSAJE.agotado }, MENSAJE.agotado, 'aviso', 0);
      const reemplazo = Number(s.reemplazo) || 0;

      // 4 · armar (salvo que ya esté armado de un intento anterior)
      let p = preparados.get(clave);
      if (!p) {
        let g;
        try {
          g = await generarPdfDeVersion({ ctx, informeId, version: n, alAvance, exigirEmisor: true });
        } catch (err) {
          const motivo = textoError(err);
          const codigo = err && err.codigoPdf ? err.codigoPdf : 'pintor';
          if (!(err && err.codigoPdf)) console.warn('[informe-brigada] PDF de la versión:', err);
          if (err && err.estadoPdf === 'sin_permiso') {
            if (enEmision) return { estado: 'sin_permiso', motivo };
            return fin({ estado: 'sin_permiso', motivo }, motivo, 'aviso', 9000);
          }
          return fin({ estado: 'error', codigo, motivo }, motivo, (err && err.tipoAviso) || 'error', 0, !!(err && err.reintentar));
        }
        p = { bytes: g.bytes, huella: g.huella, tamano: g.tamano, nombre: g.nombre, informe: g.informe, versionDoc: g.versionDoc,
          avisos: g.avisos, aid: ctx.dep.rutas.nuevoIdArchivo(), reemplazo, subido: false };
        preparados.set(clave, p);
      } else if (p.reemplazo !== reemplazo) {
        // La cadena cambió entre intentos (un administrador retiró uno): otro gid, otra ruta; se sube de nuevo.
        p.reemplazo = reemplazo;
        p.aid = ctx.dep.rutas.nuevoIdArchivo();
        p.subido = false;
      }

      // 5 · el plan (la meta exacta que la regla revisa)
      let plan;
      try {
        plan = G.planGenerado({ informe: p.informe, versionDoc: p.versionDoc, aid: p.aid, huella: p.huella, tamano: p.tamano,
          reemplazo: p.reemplazo, almacen: repo.modo === 'local' ? 'local' : 'storage' });
      } catch (err) {
        preparados.delete(clave);
        const motivo = 'El PDF de la versión ' + n + ' no se guardó: ' + textoError(err);
        return fin({ estado: 'error', codigo: err && err.codigo === 'estado' ? 'estado' : 'pintor', motivo }, motivo, err && err.codigo === 'estado' ? 'info' : 'error', 0);
      }

      // 6 · subir los bytes (octet-stream, con su huella)
      if (!p.subido) {
        avance('subiendo', 0);
        try {
          await repo.subirBytes({ ruta: plan.ruta, bytes: p.bytes, huella: p.huella, alProgreso: (x) => avance('subiendo', x) });
        } catch (err) {
          console.warn('[informe-brigada] subir el PDF:', err);
          const motivo = 'No se pudo subir el PDF de la versión ' + n + ': ' + textoError(err);
          return fin({ estado: 'error', codigo: 'red', motivo }, motivo, 'error', 0, true);
        }
        p.subido = true;
      }

      // 7 · registrar la meta (transacción; si ya estaba, manda el primero guardado)
      avance('registrando');
      let r;
      try {
        r = await repo.crearGenerado(plan);
      } catch (err) {
        console.warn('[informe-brigada] registrar el PDF:', err);
        if (err && err.codigo === 'sin_permiso') {
          preparados.delete(clave);
          return fin({ estado: 'sin_permiso', motivo: textoError(err) }, textoError(err), 'aviso', 0);
        }
        const motivo = 'Se subió el PDF de la versión ' + n + ' pero no se pudo registrar: ' + textoError(err);
        return fin({ estado: 'error', codigo: 'red', motivo }, motivo, 'error', 0, true);
      }
      preparados.delete(clave);
      const meta = (r && r.meta) || null;
      if (r && r.yaEstaba && !(meta && meta.huella === p.huella)) {
        return fin({ estado: 'ya_estaba', meta }, 'Otra persona ya había guardado el PDF de esta versión.', 'info', 9000);
      }

      // 8 · listo. Si el PDF cambió caracteres (lo dicen los avisos del pintor), el aviso queda FIJO: el PDF guardado
      // ya no se corrige sin emitir otra versión y 9 s no alcanzan para leerlo (PDF-2).
      avance('listo');
      const avisos = p.avisos || [];
      const extra = avisos.length ? ' ' + avisos.join(' ') : '';
      return fin({ estado: 'guardado', meta, avisos },
        'PDF de la versión ' + n + ' guardado en la plataforma (' + G.tamanoLegible(p.tamano) + ').' + extra,
        avisos.length ? 'aviso' : 'ok', avisos.length ? 0 : 9000);
    } catch (err) {
      console.warn('[informe-brigada] guardar el PDF:', err);
      const motivo = 'No se pudo guardar el PDF de la versión ' + n + ': ' + textoError(err);
      return fin({ estado: 'error', codigo: 'red', motivo }, motivo, 'error', 0, true);
    } finally {
      // 9
      if (ctx.pdfEnCurso) ctx.pdfEnCurso.delete(clave);
      if (trabajos.get(clave) === trabajo) trabajos.delete(clave);
      if (!avisoFinal && typeof ctx.quitarAviso === 'function') ctx.quitarAviso('pdf-' + clave);
    }
  })();
  trabajos.set(clave, trabajo);
  return trabajo;
}

/* ── PDF de prueba (simulacro): se arma y se muestra; nada se sube ni se escribe ── */

/**
 * Pasos 4a–4i (sin exigir quién emitió: no escribe nada) y abre el PDF en la pestaña que se
 * abrió en el clic (`ventanaNueva`, que ya dice «Preparando el PDF…») o lo descarga como
 * 'PRUEBA - …'. Si falla, cierra esa pestaña y avisa.
 * @returns {Promise<{ estado: 'listo'|'error', motivo?: string }>}
 */
export async function verPdfDePrueba({ ctx, informeId, version, ventanaNueva = null }) {
  const n = Number(version);
  const clave = 'prueba-' + claveDe(informeId, n);
  let avisoFinal = false;
  try {
    avisar(ctx, clave, 'Preparando el PDF de prueba de la versión ' + n + ' (no se guarda)…', 'info', 0);
    const g = await generarPdfDeVersion({ ctx, informeId, version: n });
    const blob = new Blob([g.bytes], { type: 'application/pdf' });
    if (ventanaNueva) {
      if (!ventanaNueva.closed) {
        const url = URL.createObjectURL(blob);
        ventanaNueva.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'PRUEBA - ' + g.nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    if (g.avisos.length) {
      avisar(ctx, clave, 'PDF de prueba de la versión ' + n + ' listo (no se guardó). ' + g.avisos.join(' '), 'info', 9000);
      avisoFinal = true;
    }
    return { estado: 'listo' };
  } catch (err) {
    if (ventanaNueva) { try { ventanaNueva.close(); } catch (_) { /* ya estaba cerrada */ } }
    if (!(err && err.codigoPdf)) console.warn('[informe-brigada] PDF de prueba:', err);
    const motivo = err && err.codigoPdf === 'fuente' ? MENSAJE.fuentePrueba : textoError(err);
    avisar(ctx, clave, 'El PDF de prueba de la versión ' + n + ' no se pudo armar: ' + motivo, (err && err.tipoAviso) || 'error', 0);
    avisoFinal = true;
    return { estado: 'error', motivo };
  } finally {
    if (!avisoFinal && ctx && typeof ctx.quitarAviso === 'function') ctx.quitarAviso('pdf-' + clave);
  }
}
