// ══════════════════════════════════════════════════════════════
// Informe de Mantenimiento Brigada · ARCHIVOS GUARDADOS (pantalla)
// ──────────────────────────────────────────────────────────────
// 99 §272. Tres piezas, sin tocar `selector.js` (se cuelgan de sus ganchos de DOM):
//   · en la ventana del equipo, la lista de sus archivos guardados (informes hechos por
//     fuera y PDF que arma SGM) y, para quien arma informes, «Cargar un informe hecho por fuera»;
//   · en «Versiones» (editor.js), el PDF guardado de cada versión emitida;
//   · ver o descargar un archivo con la sesión (nunca por enlace con token) y retirarlo
//     (solo el administrador, con motivo; nada se borra).
// La lógica (planes, nombres, estados) vive en `domain/informe_brigada_guardados.js`.
// Todo texto escrito por una persona pasa por `esc` (F.escaparHtml) o por textContent.
// ══════════════════════════════════════════════════════════════

import { confirmar, pedirTexto } from './selector.js';
import * as G from '../../domain/informe_brigada_guardados.js';

const NO_DESCARGA = 'Lo descargan quienes arman informes y el administrador';
const ACEPTA = '.pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword';
const BANDA_LOCAL = 'Modo local: los archivos viven solo mientras esta página esté abierta; al recargar se pierden.';
const YA_SUBIENDO = 'Ese archivo ya se está subiendo para este equipo desde esta página. Espere a que termine (el aviso dirá «Informe guardado»).';

let contador = 0;
/** Estado de cada ventana «Versiones» (un solo oyente delegado por ventana). */
const versionesPorVentana = new WeakMap();
/**
 * Cargas en curso en ESTA página, por 'matrícula|huella' (DAT-2): cerrar la ventana del equipo no corta la subida, y al
 * reabrirla y escoger el mismo archivo su meta todavía no existe (buscarPorHuella no lo ve). Vive en el módulo, no en la ventana.
 */
const cargasEnCurso = new Set();
/** Archivos bajando (por id): un doble clic en «Ver» o «Descargar» no los baja dos veces (PAN-4). */
const bajando = new Set();

/* ── utilidades ─────────────────────────────────────────────────────────── */

const textoError = (err) => String((err && err.message) || err || 'error sin detalle');
const puedeDescargar = (ctx) => !!(ctx && (ctx.puedeEditar || ctx.esAdmin));
const etiquetaTipo = (tipo) => (tipo === 'pdf' ? 'PDF' : 'Word');
const quienDe = (meta) => (meta && meta.subidoPor && meta.subidoPor.nombre) || 'una persona sin nombre de perfil';

function fechaCorta(ctx, f) {
  try { return ctx.dep.formato.fechaDMA(f) || String(f || ''); } catch (_) { return String(f || ''); }
}

function chip(esc, texto, clase = '', titulo = '') {
  return '<span class="chip ' + esc(clase || '') + ' ibr-chip-chico"' + (titulo ? ' title="' + esc(titulo) + '"' : '') + '>' + esc(texto) + '</span>';
}

/** Escribe «Preparando el PDF…» en la pestaña recién abierta (sin HTML de nadie). */
function escribirPreparando(w) {
  try {
    w.document.title = 'Preparando el PDF…';
    const p = w.document.createElement('p');
    p.textContent = 'Preparando el PDF…';
    p.style.font = '16px sans-serif';
    p.style.margin = '24px';
    w.document.body.appendChild(p);
  } catch (_) { /* la pestaña no dejó escribir: igual se usa */ }
}

function cerrarPestana(w) {
  if (!w) return;
  try { w.close(); } catch (_) { /* ya estaba cerrada */ }
}

/** Entrega el archivo al navegador (copia local de `exportar-word.js` → `descargar`). */
function entregar(blob, nombre) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ── ver, descargar, retirar ────────────────────────────────────────────── */

/**
 * Baja el archivo con la sesión (el repositorio comprueba tamaño, huella y tipo) y lo entrega.
 * `ver = true` en un PDF: lo abre en una pestaña nueva, que se abre EN EL CLIC (antes de cualquier
 * espera: si no, el navegador la bloquea) y muestra «Preparando el PDF…» mientras baja.
 */
export async function descargarGuardado({ ctx, meta, ver = false }) {
  const id = meta && meta.id;
  if (id && bajando.has(id)) {   // ya está bajando: ni otra pestaña ni otra descarga (cada una son hasta 50 MB)
    if (ctx && typeof ctx.avisar === 'function') ctx.avisar('Ese archivo ya se está bajando; espere un momento.', 'info', 4000);
    return;
  }
  if (id) bajando.add(id);
  const w = ver && meta && meta.tipo === 'pdf' ? window.open('', '_blank') : null;
  if (w) { w.opener = null; escribirPreparando(w); }
  try {
    if (!meta) throw new Error('No se encontró el archivo.');
    if (!puedeDescargar(ctx)) throw new Error(NO_DESCARGA + '.');
    const repo = await ctx.cargarGuardados();
    const r = await repo.descargar(meta);
    if (w) {
      if (w.closed) return;   // la cerró mientras bajaba: no se insiste
      const url = URL.createObjectURL(r.blob);
      w.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    entregar(r.blob, r.nombre || G.nombreDescarga(meta));
  } catch (err) {
    w && w.close();
    console.warn('[informe-brigada] bajar archivo guardado:', err);
    ctx.avisar('No se pudo ' + (ver ? 'abrir' : 'descargar') + ' el archivo: ' + textoError(err), 'error', 0);
  } finally {
    if (id) bajando.delete(id);
  }
}

/** Retira un archivo (solo administrador, con motivo). Devuelve la meta nueva o null (canceló o falló). */
export async function retirarGuardado({ ctx, meta }) {
  if (!ctx || !ctx.esAdmin || !meta) return null;
  const explicacion = 'El archivo no se borra: queda marcado «Retirado» con su motivo y sale de las listas (se ve con «Mostrar retirados»). Esto no se deshace.'
    + (meta.origen === 'generado' ? ' Después se puede guardar otro PDF de esta versión desde «Versiones» (hasta 9 veces).' : '');
  const motivo = await pedirTexto({
    titulo: 'Retirar el archivo', etiqueta: 'Motivo del retiro', minimo: G.TOPES_GUARDADOS.motivoMin, maximo: G.TOPES_GUARDADOS.motivoMax,
    peligro: true, boton: 'Retirar', explicacion, esc: ctx.dep.formulario.escaparHtml
  });
  if (motivo == null) return null;
  try {
    const repo = await ctx.cargarGuardados();
    const nueva = await repo.retirar(meta.id, motivo);
    ctx.avisar('Archivo retirado: ' + (meta.titulo || G.nombreLimpio(meta.nombre, meta.tipo)) + '.', 'ok');
    return nueva || null;
  } catch (err) {
    console.warn('[informe-brigada] retirar archivo:', err);
    ctx.avisar('No se pudo retirar el archivo: ' + textoError(err), 'error', 0);
    return null;
  }
}

/* ── ventana del equipo: «Archivos guardados» ───────────────────────────── */

/**
 * Agrega «Archivos guardados» a la ventana del equipo, debajo de «Informes de este equipo».
 * @param {{ el: HTMLElement, cuerpo: HTMLElement }} ventana  lo que devuelve `abrirSelector`
 * @returns {{ destruir: () => void }}
 */
export function montarArchivosDelEquipo(ventana, { ctx, equipo }) {
  const F = ctx.dep.formulario;
  const esc = F.escaparHtml;
  const matricula = String((equipo && equipo.matricula) || '').trim();
  const subestacion = String((equipo && equipo.subestacion) || '').trim();
  contador += 1;
  const id = 'ibrG' + contador;
  const actividades = Array.isArray(ctx.dep.plantilla && ctx.dep.plantilla.ACTIVIDADES) ? ctx.dep.plantilla.ACTIVIDADES : [];

  const sec = document.createElement('section');
  sec.className = 'ibr-guardados';
  sec.setAttribute('aria-label', 'Archivos guardados');
  sec.innerHTML = '<h3 class="ibr-sub">Archivos guardados</h3>'
    + (ctx.modo === 'local' ? '<div class="ibr-banda ibr-banda--aviso">' + esc(BANDA_LOCAL) + '</div>' : '')
    + '<div data-g="lista"><p class="ibr-nota">Leyendo los archivos…</p></div>'
    + (ctx.puedeEditar
      ? '<details class="ibr-g-cargar"><summary>Cargar un informe hecho por fuera (PDF o Word)</summary>'
        + '<div class="ibr-g-form">'
        +   '<div class="ibr-campo"><label class="ibr-campo-et" for="' + id + 'Archivo">Archivo (PDF o Word, hasta 50 MB)</label>'
        +     '<input type="file" class="ibr-input" id="' + id + 'Archivo" data-g="archivo" accept="' + esc(ACEPTA) + '"></div>'
        +   '<div class="ibr-campo"><label class="ibr-campo-et" for="' + id + 'Titulo">Título o actividad</label>'
        +     '<input type="text" class="ibr-input" id="' + id + 'Titulo" data-g="titulo" list="' + id + 'Actividades" maxlength="200" autocomplete="off">'
        +     '<datalist id="' + id + 'Actividades">' + actividades.map((a) => '<option value="' + esc(a) + '"></option>').join('') + '</datalist></div>'
        +   '<div class="ibr-campo"><label class="ibr-campo-et" for="' + id + 'Fecha">Fecha del informe</label>'
        +     '<input type="date" class="ibr-input" id="' + id + 'Fecha" data-g="fecha" max="' + esc(G.hoyColombia()) + '" required></div>'
        +   '<div class="ibr-campo"><label class="ibr-campo-et" for="' + id + 'Nota">Nota (opcional)</label>'
        +     '<textarea class="ibr-textarea" id="' + id + 'Nota" data-g="nota" rows="2" maxlength="500" aria-describedby="' + id + 'NotaAyuda"></textarea>'
        +     '<span class="ibr-ayuda" id="' + id + 'NotaAyuda">La nota la ve todo el equipo y no se borra: no escriba datos personales (cédulas, teléfonos).</span></div>'
        +   '<div><button type="button" class="ibr-btn ibr-btn--primario" data-g-accion="subir">Revisar y guardar</button></div>'
        +   '<p class="ibr-ayuda" role="status" aria-live="polite" data-g="estado"></p>'
        +   '<div data-g="progreso"></div>'
        + '</div></details>'
      : '');
  const ancla = ventana.cuerpo && ventana.cuerpo.querySelector('[data-s="lista"]');
  if (ancla) ancla.after(sec);
  else if (ventana.cuerpo) ventana.cuerpo.appendChild(sec);

  const $ = (s) => sec.querySelector('[data-g="' + s + '"]');
  const claveCarga = (huella) => matricula + '|' + huella;
  let metas = [];
  const informes = new Map();   // informeId → informe | null (no se pudo leer); sin clave = leyendo
  let verRetirados = false;
  let vivo = true;
  let subiendo = false;
  let pendiente = null;          // { repo, plan, prep, subido } de la subida que falló (para «Reintentar»)

  const abierta = () => vivo && sec.isConnected && !!(ventana.el && ventana.el.isConnected);

  /* lista */
  function itemHtml(m) {
    const retirado = m.estado === 'retirado';
    const tipo = '<span class="chip ibr-chip-chico ibr-chip-tipo" title="' + esc((G.TIPOS[m.tipo] && G.TIPOS[m.tipo].etiqueta) || '') + '">' + esc(etiquetaTipo(m.tipo)) + '</span>';
    let estado = '';
    if (retirado) estado = chip(esc, 'Retirado', 'chip--danger');
    else if (m.origen === 'generado') {
      if (!informes.has(m.informeId)) estado = chip(esc, 'Comprobando el estado del informe…');
      else {
        const e = G.estadoPdf(m, informes.get(m.informeId));
        if (e && e.clave !== 'vigente') estado = chip(esc, e.texto, e.clase);
      }
    }
    const datos = ['del ' + fechaCorta(ctx, m.fecha), G.tamanoLegible(m.tamano), G.nombreLimpio(m.nombre, m.tipo)];
    const origen = m.origen === 'generado'
      ? 'PDF de SGM · versión ' + m.version + ' · Guardado por ' + quienDe(m)
      : 'Subido por ' + quienDe(m);
    const hace = F.haceCuanto(m.en);
    const motivo = retirado && m.retiro
      ? '<div class="ibr-mini">Motivo del retiro: ' + esc(m.retiro.motivo || '') + (m.retiro.por && m.retiro.por.nombre ? ' (' + esc(m.retiro.por.nombre) + ')' : '') + '</div>'
      : '';
    const botones = [];
    if (puedeDescargar(ctx) && (!retirado || ctx.esAdmin)) {
      if (m.tipo === 'pdf') botones.push('<button type="button" class="ibr-btn ibr-btn--chico" data-g-accion="ver" data-g-id="' + esc(m.id) + '">Ver</button>');
      botones.push('<button type="button" class="ibr-btn ibr-btn--chico" data-g-accion="descargar" data-g-id="' + esc(m.id) + '">Descargar</button>');
    } else if (!puedeDescargar(ctx)) {
      botones.push('<span class="ibr-mini">' + esc(NO_DESCARGA) + '</span>');
    }
    if (ctx.esAdmin && !retirado) botones.push('<button type="button" class="ibr-btn ibr-btn--chico ibr-btn--peligro" data-g-accion="retirar" data-g-id="' + esc(m.id) + '">Retirar</button>');
    return '<li' + (retirado ? ' class="ibr-g-retirado"' : '') + '><div>' + tipo + ' <b>' + esc(m.titulo || '') + '</b> ' + estado
      + '<div class="ibr-mini">' + esc(datos.filter(Boolean).join(' · ')) + '</div>'
      + '<div class="ibr-mini">' + esc(origen) + (hace ? ' · ' + esc(hace) : '') + '</div>'
      + (m.nota ? '<div class="ibr-mini">Nota: ' + esc(m.nota) + '</div>' : '') + motivo + '</div>'
      + '<div class="ibr-todos-acciones">' + botones.join('') + '</div></li>';
  }

  function pintarLista() {
    if (!abierta()) return;
    const caja = $('lista');
    if (!caja) return;
    const vigentes = metas.filter((m) => m.estado !== 'retirado');
    const retirados = metas.filter((m) => m.estado === 'retirado');
    if (!metas.length) { caja.innerHTML = '<p class="ibr-tenue">Este equipo todavía no tiene archivos guardados.</p>'; return; }
    const visibles = verRetirados ? vigentes.concat(retirados) : vigentes;
    caja.innerHTML = (visibles.length
      ? '<ul class="ibr-sel-informes">' + visibles.map(itemHtml).join('') + '</ul>'
      : '<p class="ibr-tenue">No hay archivos vigentes.</p>')
      + (retirados.length
        ? '<p class="ibr-ayuda"><button type="button" class="ibr-enlace" data-g-accion="retirados" aria-expanded="' + (verRetirados ? 'true' : 'false') + '">'
          + (verRetirados ? 'Ocultar retirados' : 'Mostrar retirados (' + retirados.length + ')') + '</button></p>'
        : '')
      + (metas.length >= G.TOPES_GUARDADOS.deEquipo
        ? '<p class="ibr-ayuda">Se muestran ' + metas.length + ' archivos; vea todos en la pestaña «Todos los informes».</p>'
        : '');
  }

  /** Estado del informe de cada PDF generado (R1-3): una lectura por informe DISTINTO, en paralelo. */
  async function leerEstados() {
    const ids = [...new Set(metas.filter((m) => m.origen === 'generado' && m.estado !== 'retirado' && m.informeId).map((m) => m.informeId))]
      .filter((x) => !informes.has(x));
    if (!ids.length) return;
    await Promise.all(ids.map((x) => Promise.resolve()
      .then(() => ctx.repo.obtener(x))
      .then((inf) => { informes.set(x, inf || null); }, (err) => { console.warn('[informe-brigada] estado del informe de un PDF:', err); informes.set(x, null); })));
    pintarLista();
  }

  async function cargarLista() {
    const caja = $('lista');
    if (caja && abierta()) caja.innerHTML = '<p class="ibr-nota">Leyendo los archivos…</p>';
    try {
      const repo = await ctx.cargarGuardados();
      const lista = await repo.listarDeEquipo(matricula, { limite: G.TOPES_GUARDADOS.deEquipo });
      metas = Array.isArray(lista) ? lista : [];
      pintarLista();
      await leerEstados();
    } catch (err) {
      console.warn('[informe-brigada] archivos guardados del equipo:', err);
      const c = $('lista');
      if (c && abierta()) {
        c.innerHTML = '<div class="ibr-nota ibr-nota--error">No se pudieron leer los archivos guardados: ' + esc(textoError(err))
          + ' <button type="button" class="ibr-btn ibr-btn--chico" data-g-accion="reintentar-lista">Reintentar</button></div>';
      }
    }
  }

  /* formulario */
  function estadoForm(texto, tipo = '', { reintentar = false } = {}) {
    if (!abierta()) return;
    const p = $('estado');
    if (!p) return;
    p.className = tipo === 'mal' ? 'ibr-campo-error' : 'ibr-ayuda';
    p.textContent = texto || '';
    if (reintentar) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ibr-btn ibr-btn--chico';
      b.setAttribute('data-g-accion', 'reintentar-subida');
      b.textContent = 'Reintentar';
      p.appendChild(document.createTextNode(' '));
      p.appendChild(b);
    }
  }

  function progreso(f) {
    if (!abierta()) return;
    const caja = $('progreso');
    if (!caja) return;
    if (f === false) { caja.innerHTML = ''; return; }
    if (f == null) { caja.innerHTML = '<div class="ibr-progreso"><span class="ibr-prog-barra"><span class="ibr-prog-ind"></span></span> Registrando…</div>'; return; }
    const pct = Math.max(0, Math.min(100, Math.round((Number(f) || 0) * 100)));
    caja.innerHTML = '<div class="ibr-progreso"><span class="ibr-prog-barra"><span class="ibr-prog-val" style="transform:scaleX(' + (pct / 100) + ')"></span></span> Subiendo… ' + pct + ' %</div>';
  }

  function limpiarFormulario() {
    if (!abierta()) return;
    for (const k of ['archivo', 'titulo', 'fecha', 'nota']) { const c = $(k); if (c) c.value = ''; }
  }

  async function alGuardar(ev) {
    if (subiendo || ev.detail > 1) return;
    subiendo = true;
    const boton = sec.querySelector('[data-g-accion="subir"]');
    if (boton) boton.disabled = true;
    try {
      pendiente = null;
      const campo = $('archivo');
      const archivo = campo && campo.files && campo.files[0];
      const titulo = ($('titulo') && $('titulo').value) || '';
      const fecha = ($('fecha') && $('fecha').value) || '';
      const nota = (($('nota') && $('nota').value) || '').trim();
      const errores = [];
      if (!archivo) errores.push('Escoja el archivo del informe (PDF o Word).');
      const eFecha = G.errorFecha(fecha);
      if (eFecha) errores.push(eFecha);
      const eTitulo = G.errorTitulo(titulo);
      if (eTitulo) errores.push(eTitulo);
      if (nota.length > G.TOPES_GUARDADOS.nota) errores.push('La nota pasa de ' + G.TOPES_GUARDADOS.nota + ' caracteres.');
      if (errores.length) { estadoForm(errores.join(' '), 'mal'); return; }

      estadoForm('Revisando el archivo…');
      const repo = await ctx.cargarGuardados();
      const prep = await ctx.prepararArchivo(archivo, { nombre: archivo.name });
      if (cargasEnCurso.has(claveCarga(prep.huella))) { estadoForm(YA_SUBIENDO, 'aviso'); return; }
      estadoForm('Buscando si ya estaba guardado…');
      const dup = await repo.buscarPorHuella(prep.huella, { matricula });
      if (Array.isArray(dup) && dup.length) {
        const d = dup[0];
        const cuando = fechaCorta(ctx, G.fechaColombia(d.en)) || fechaCorta(ctx, d.fecha);
        estadoForm('Ya estaba guardado (subido' + (cuando ? ' el ' + cuando : '') + ' por ' + quienDe(d) + '). No se vuelve a subir.', 'aviso');
        return;
      }
      if (!abierta()) return;

      const tituloLimpio = G.normalizarTitulo(titulo);
      const ok = await confirmar({
        titulo: 'Guardar este informe en la plataforma', boton: 'Guardar', esc: ctx.dep.formulario.escaparHtml,
        texto: 'Archivo: ' + prep.nombre + ' (' + etiquetaTipo(prep.tipo) + ', ' + G.tamanoLegible(prep.tamano) + ')'
          + ' · Equipo: ' + matricula + (subestacion ? ' · ' + subestacion : '')
          + ' · Título: ' + tituloLimpio + ' · Fecha: ' + fechaCorta(ctx, fecha)
          + (nota ? ' · Nota: ' + nota : '')
          + '. Quedará guardado para verlo y descargarlo; no se borra (solo un administrador lo puede retirar, con motivo).'
      });
      if (!ok) { estadoForm(''); return; }
      if (cargasEnCurso.has(claveCarga(prep.huella))) { estadoForm(YA_SUBIENDO, 'aviso'); return; }

      const plan = G.planSubido({
        gid: G.nuevoIdGuardado(), aid: ctx.dep.rutas.nuevoIdArchivo(), equipo,
        tipo: prep.tipo, nombre: prep.nombre, tamano: prep.tamano, huella: prep.huella,
        titulo: tituloLimpio, fecha, nota, almacen: repo.modo === 'local' ? 'local' : 'storage'
      });
      await subirYRegistrar({ repo, plan, prep, subido: false });
    } catch (err) {
      console.warn('[informe-brigada] cargar un informe hecho por fuera:', err);
      progreso(false);
      if (abierta()) estadoForm(textoError(err), 'mal');
      else ctx.avisar('No se pudo guardar el archivo: ' + textoError(err), 'error', 0);
    } finally {
      subiendo = false;
      const b = sec.querySelector('[data-g-accion="subir"]');
      if (b) b.disabled = false;
    }
  }

  /** Pasos 6 y 7: subir los bytes (si no se subieron ya) y registrar la meta. */
  async function subirYRegistrar(t) {
    const { repo, plan, prep } = t;
    const clave = claveCarga(prep.huella);
    ctx.subidasEnCurso.add(plan.gid);
    cargasEnCurso.add(clave);
    try {
      if (!t.subido) {
        estadoForm('Subiendo el archivo…');
        progreso(0);
        try {
          await repo.subirBytes({ ruta: plan.ruta, bytes: prep.bytes, huella: prep.huella, alProgreso: (f) => progreso(f) });
        } catch (err) {
          pendiente = t;
          progreso(false);
          const texto = 'No se pudo subir: ' + textoError(err);
          if (abierta()) estadoForm(texto, 'mal', { reintentar: true });
          else ctx.avisar(texto + ' (el archivo de ' + matricula + ' no quedó guardado).', 'error', 0);
          return;
        }
        t.subido = true;
      }
      estadoForm('Registrando el archivo…');
      progreso(null);
      let r;
      try {
        // Otra pestaña u otra persona pudo registrar el MISMO archivo mientras se subía (DAT-2): se mira otra vez justo
        // antes de registrar. Si ya está (con otro id), no se registra una segunda meta; los bytes recién subidos quedan
        // sin meta (como un reintento perdido, SPEC §8.4). Si es ESTE mismo id, la respuesta anterior se perdió.
        const ya = (await repo.buscarPorHuella(prep.huella, { matricula })) || [];
        const otro = ya.find((d) => d && d.id !== plan.gid);
        if (otro) {
          pendiente = null;
          progreso(false);
          const cuando = fechaCorta(ctx, G.fechaColombia(otro.en)) || fechaCorta(ctx, otro.fecha);
          const texto = 'Ya estaba guardado (subido' + (cuando ? ' el ' + cuando : '') + ' por ' + quienDe(otro) + '). No se registra otra copia.';
          if (abierta()) { estadoForm(texto, 'aviso'); cargarLista(); } else ctx.avisar(texto, 'aviso');
          return;
        }
        r = ya.some((d) => d && d.id === plan.gid) ? { meta: ya.find((d) => d.id === plan.gid), yaEstaba: true } : await repo.crearSubido(plan);
      } catch (err) {
        pendiente = t;
        progreso(false);
        const texto = 'Se subió el archivo pero no se pudo registrar: ' + textoError(err);
        if (abierta()) estadoForm(texto, 'mal', { reintentar: true });
        else ctx.avisar(texto + ' Abra de nuevo la ventana de ' + matricula + ' y cárguelo otra vez.', 'error', 0);
        return;
      }
      pendiente = null;
      progreso(false);
      const meta = (r && r.meta) || null;
      const texto = 'Informe guardado: ' + ((meta && meta.titulo) || plan.datos.titulo) + ' (' + ((meta && meta.nombre) || plan.datos.nombre) + ').';
      ctx.avisar(texto, 'ok');
      if (abierta()) { limpiarFormulario(); estadoForm(texto); cargarLista(); }
    } finally {
      ctx.subidasEnCurso.delete(plan.gid);
      cargasEnCurso.delete(clave);
    }
  }

  async function alReintentarSubida(ev) {
    if (subiendo || ev.detail > 1 || !pendiente) return;
    subiendo = true;
    try {
      await subirYRegistrar(pendiente);
    } catch (err) {
      if (abierta()) estadoForm(textoError(err), 'mal');
    } finally {
      subiendo = false;
    }
  }

  /* eventos (un solo oyente, delegado en la sección) */
  function alClic(ev) {
    const b = ev.target.closest('[data-g-accion]');
    if (!b || !sec.contains(b) || b.disabled) return;
    const accion = b.getAttribute('data-g-accion');
    if (accion === 'subir') { alGuardar(ev); return; }
    if (accion === 'reintentar-subida') { alReintentarSubida(ev); return; }
    if (accion === 'reintentar-lista') { cargarLista(); return; }
    if (accion === 'retirados') { verRetirados = !verRetirados; pintarLista(); return; }
    const meta = metas.find((m) => m.id === b.getAttribute('data-g-id'));
    if (!meta) return;
    // «Ver» y «Descargar» se llaman SIN esperar nada antes: la pestaña se abre dentro del clic. Un doble clic no
    // baja dos veces (PAN-4).
    if ((accion === 'ver' || accion === 'descargar') && ev.detail > 1) return;
    if (accion === 'ver') { descargarGuardado({ ctx, meta, ver: true }); return; }
    if (accion === 'descargar') { descargarGuardado({ ctx, meta }); return; }
    if (accion === 'retirar') {
      retirarGuardado({ ctx, meta }).then((nueva) => {
        if (!nueva) return;
        metas = metas.map((m) => (m.id === nueva.id ? nueva : m));
        pintarLista();
        enfocarTrasRetirar(nueva.id);
      });
    }
  }
  /**
   * La lista se rehízo y el botón «Retirar» ya no existe (PAN-8): el foco vuelve al primer botón del archivo o, si ya
   * no se ve, a «Mostrar retirados» (y si no hay ninguno, a la sección).
   */
  function enfocarTrasRetirar(gid) {
    if (!abierta()) return;
    const enFila = [...sec.querySelectorAll('[data-g-id]')].find((x) => x.getAttribute('data-g-id') === gid);
    const destino = enFila || sec.querySelector('[data-g-accion="retirados"]');
    if (destino && typeof destino.focus === 'function') destino.focus();
  }
  sec.addEventListener('click', alClic);

  cargarLista();

  return {
    destruir() {
      vivo = false;
      sec.removeEventListener('click', alClic);
      sec.remove();
    }
  };
}

/* ── ventana «Versiones»: el PDF de cada versión emitida ────────────────── */

function htmlDeVersion(st, n) {
  const { ctx, informe } = st;
  const esc = ctx.dep.formulario.escaparHtml;
  const x = st.versiones.find((v) => Number(v && v.version) === n) || null;
  const s = G.siguienteReemplazo(st.metas, n) || {};
  const partes = [];
  if (s.vigente) {
    const m = s.vigente;
    partes.push(chip(esc, 'PDF guardado', 'chip--success'));
    const e = G.estadoPdf(m, informe);
    if (e && e.clave === 'anulado') partes.push(chip(esc, e.texto, e.clase));
    partes.push('<span class="ibr-mini">Guardado por ' + esc(quienDe(m)) + '</span>');
    if (puedeDescargar(ctx)) {
      partes.push('<button type="button" class="ibr-btn ibr-btn--chico" data-g-pdf="' + n + '" data-g-accion="ver-pdf">Ver</button>');
      partes.push('<button type="button" class="ibr-btn ibr-btn--chico" data-g-pdf="' + n + '" data-g-accion="descargar-pdf">Descargar PDF</button>');
    } else {
      partes.push('<span class="ibr-mini">' + esc(NO_DESCARGA) + '</span>');
    }
    return partes.join(' ');
  }
  const retirados = st.metas.filter((m) => m && m.origen === 'generado' && Number(m.version) === n && m.estado === 'retirado');
  if (retirados.length) {
    const ultimo = retirados.reduce((a, b) => ((Number(b.reemplazo) || 0) > (Number(a.reemplazo) || 0) ? b : a));
    partes.push(chip(esc, 'PDF retirado', 'chip--danger', (ultimo.retiro && ultimo.retiro.motivo) ? 'Motivo: ' + ultimo.retiro.motivo : ''));
  }
  if (ctx.pdfEnCurso && ctx.pdfEnCurso.has(informe.id + '_v' + n)) {
    partes.push('<span class="ibr-tenue">Guardando el PDF…</span>');
    return partes.join(' ');
  }
  if (!retirados.length) partes.push('<span class="ibr-tenue">Sin PDF guardado</span>');
  if (informe.estado === 'anulado') {
    partes.push(chip(esc, 'Informe anulado', 'chip--danger'));
    return partes.join(' ');
  }
  if (!ctx.puedeEditar) return partes.join(' ');
  const P = st.P;
  if (!P) {
    partes.push('<span class="ibr-mini">' + esc(st.errorP ? 'No se pudo cargar la parte de la página que arma el PDF.' : '') + '</span>');
    return partes.join(' ');
  }
  if (P.MODO_PDF !== 'publicado') {
    partes.push('<button type="button" class="ibr-btn ibr-btn--chico" data-g-pdf="' + n + '" data-g-accion="prueba">Ver PDF de prueba (no se guarda)</button>');
    return partes.join(' ');
  }
  if (s.agotado) {
    partes.push('<span class="ibr-mini">Esta versión ya tuvo 10 PDF retirados; si necesita otro, súbalo hecho por fuera.</span>');
    return partes.join(' ');
  }
  const emisor = x && x.emitidoPor && x.emitidoPor.uid;
  const puedeGuardar = (emisor && ctx.usuario && emisor === ctx.usuario.uid) || ctx.esAdmin;
  if (puedeGuardar) {
    partes.push('<button type="button" class="ibr-btn ibr-btn--chico ibr-btn--primario" data-g-pdf="' + n + '" data-g-accion="guardar">'
      + (retirados.length ? 'Guardar otro PDF en la plataforma' : 'Guardar PDF en la plataforma') + '</button>');
  } else {
    partes.push('<span class="ibr-mini">Su PDF lo guarda quien emitió la versión o el administrador.</span>');
  }
  return partes.join(' ');
}

function pintarVersionesGuardadas(el) {
  const st = versionesPorVentana.get(el);
  if (!st || !el.isConnected) return;
  for (const span of el.querySelectorAll('[data-pdf-version]')) {
    const n = Number(span.getAttribute('data-pdf-version'));
    try { span.innerHTML = htmlDeVersion(st, n); }
    catch (err) { console.warn('[informe-brigada] PDF de la versión', n, err); span.innerHTML = '<span class="ibr-tenue">No se pudo saber si hay PDF guardado</span>'; }
  }
}

function alClicVersiones(ev, el) {
  const b = ev.target.closest('[data-g-accion][data-g-pdf]');
  if (!b || !el.contains(b) || b.disabled) return;
  const st = versionesPorVentana.get(el);
  if (!st) return;
  const { ctx, informe } = st;
  const n = Number(b.getAttribute('data-g-pdf'));
  const accion = b.getAttribute('data-g-accion');
  if (accion === 'ver-pdf' || accion === 'descargar-pdf') {
    if (ev.detail > 1) return;   // un doble clic no baja dos veces (PAN-4)
    const s = G.siguienteReemplazo(st.metas, n) || {};
    if (s.vigente) descargarGuardado({ ctx, meta: s.vigente, ver: accion === 'ver-pdf' });
    return;
  }
  if (accion === 'prueba') {
    if (ev.detail > 1 || !st.P) return;
    // La pestaña se abre EN EL CLIC, antes de cualquier espera (si no, el navegador la bloquea).
    const w = window.open('', '_blank');
    if (w) { w.opener = null; escribirPreparando(w); }
    b.disabled = true;
    const texto = b.textContent;
    b.textContent = 'Preparando el PDF…';
    Promise.resolve()
      .then(() => st.P.verPdfDePrueba({ ctx, informeId: informe.id, version: n, ventanaNueva: w }))
      .then((r) => { if (!r || r.estado !== 'listo') cerrarPestana(w); }, (err) => {
        cerrarPestana(w);
        console.warn('[informe-brigada] PDF de prueba:', err);
        ctx.avisar('No se pudo armar el PDF de prueba: ' + textoError(err), 'error', 0);
      })
      .finally(() => { if (b.isConnected) { b.disabled = false; b.textContent = texto; } });
    return;
  }
  if (accion === 'guardar') {
    if (ev.detail > 1 || typeof ctx.guardarPdf !== 'function') return;
    b.disabled = true;
    const span = b.closest('[data-pdf-version]');
    if (span) span.innerHTML = '<span class="ibr-tenue">Guardando el PDF…</span>';
    Promise.resolve()
      .then(() => ctx.guardarPdf({ informeId: informe.id, version: n, origen: 'versiones' }))
      .catch((err) => { console.warn('[informe-brigada] guardar PDF:', err); })
      .then(() => { if (el.isConnected) pintarPdfEnVersiones({ ctx, ventana: { el }, informe, versiones: st.versiones }); });
  }
}

/**
 * Escribe en cada `[data-pdf-version="n"]` de la ventana «Versiones» el estado de su PDF.
 * UNA consulta (`listarDeInforme`). Nunca rechaza.
 */
export async function pintarPdfEnVersiones({ ctx, ventana, informe, versiones }) {
  try {
    const el = ventana && ventana.el;
    if (!el || !ctx || !informe || !informe.id) return;
    let st = versionesPorVentana.get(el);
    if (!st) {
      st = { metas: [], P: null, errorP: '' };
      versionesPorVentana.set(el, st);
      el.addEventListener('click', (ev) => alClicVersiones(ev, el));
    }
    st.ctx = ctx;
    st.informe = informe;
    st.versiones = Array.isArray(versiones) ? versiones : [];
    const esc = ctx.dep.formulario.escaparHtml;
    const spans = [...el.querySelectorAll('[data-pdf-version]')];
    if (!spans.length) return;
    for (const s of spans) s.innerHTML = '<span class="ibr-tenue">Buscando PDF…</span>';
    try {
      const repo = await ctx.cargarGuardados();
      const metas = await repo.listarDeInforme(informe.id, { limite: G.TOPES_GUARDADOS.deInforme });
      st.metas = Array.isArray(metas) ? metas : [];
    } catch (err) {
      console.warn('[informe-brigada] PDF guardados de las versiones:', err);
      if (el.isConnected) {
        for (const s of el.querySelectorAll('[data-pdf-version]')) {
          s.innerHTML = '<span class="ibr-tenue" title="' + esc(textoError(err)) + '">No se pudo saber si hay PDF guardado</span>';
        }
      }
      return;
    }
    // El modo del PDF (simulacro o publicado) solo hace falta si a quien arma le falta algún PDF.
    const falta = ctx.puedeEditar && informe.estado !== 'anulado'
      && spans.some((s) => !(G.siguienteReemplazo(st.metas, Number(s.getAttribute('data-pdf-version'))) || {}).vigente);
    if (falta && !st.P) {
      try { st.P = await ctx.dep.cargar('pdfGuardar'); st.errorP = ''; }
      catch (err) { console.warn('[informe-brigada] módulo del PDF:', err); st.P = null; st.errorP = textoError(err); }
    }
    pintarVersionesGuardadas(el);
  } catch (err) {
    console.warn('[informe-brigada] PDF en versiones:', err);
  }
}
