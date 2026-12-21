// ══════════════════════════════════════════════════════════════
// Informe de Mantenimiento Brigada · TODOS LOS INFORMES (pestaña de la página)
// ──────────────────────────────────────────────────────────────
// 99 §272. Una sola tabla con lo armado en SGM (los informes, con su PDF guardado)
// y lo subido hecho por fuera: buscador, filtros por origen y estado, «Mostrar
// retirados» y orden por columna con `aria-sort` (como el listado del parque).
//   · Cero lecturas al abrir la página: se lee la PRIMERA vez que se abre la pestaña
//     (informes de a 50, que bajan completos; archivos de a 200) y «Cargar más» pide la
//     página siguiente. Nunca se recorta en silencio: el pie dice cuánto hay cargado.
//   · Solo habla con el repositorio de guardados (`ctx.cargarGuardados()`) y, al volver de un
//     informe, lee ESE informe (`ctx.repo.obtener`); la lógica de filas, filtros y orden vive en
//     `domain/informe_brigada_guardados.js`.
// Un solo oyente de clic, delegado en el contenedor.
// ══════════════════════════════════════════════════════════════

import * as G from '../../domain/informe_brigada_guardados.js';
import { descargarGuardado, retirarGuardado } from './guardados.js';

const COLUMNAS = Object.freeze([
  { k: 'equipo', t: 'Equipo' },
  { k: 'titulo', t: 'Título / actividad' },
  { k: 'origen', t: 'Origen' },
  { k: 'estado', t: 'Estado' },
  { k: 'fecha', t: 'Fecha' },
  { k: null, t: 'Detalle', chica: true },
  { k: null, t: 'Acciones', oculta: true }
]);
const ESPERA_BUSCAR = 120;
const NO_DESCARGA = 'Lo descargan quienes arman informes y el administrador';

const textoError = (err) => String((err && err.message) || err || 'error sin detalle');

/**
 * @param {HTMLElement} cont
 * @param {{ ctx, alAbrirInforme: (id: string) => void }} opciones
 * @returns {{ alMostrar: () => Promise<void>, refrescar: () => Promise<void>, actualizarInforme: (id: string) => Promise<void>, destruir: () => void }}
 */
export function montarTodos(cont, { ctx, alAbrirInforme }) {
  const F = ctx.dep.formulario;
  const fmt = ctx.dep.formato;
  const esc = F.escaparHtml;
  const ORDENABLES = new Set(G.CLAVES_ORDEN_TODOS);
  const puedeDescargar = () => !!(ctx.puedeEditar || ctx.esAdmin);

  const datos = {
    informes: [], guardados: [],
    cursorInformes: null, cursorGuardados: null,
    hayMasInformes: false, hayMasGuardados: false,
    cargado: false, error: '', filas: [], porClave: new Map()
  };
  let cargando = null;
  let pidiendoMas = false;
  let vivo = true;
  let temporizador = null;
  const filtros = { texto: '', origen: 'todos', estado: '', mostrarRetirados: false };
  const orden = { clave: 'fecha', asc: false };

  const ths = COLUMNAS.map((c) => {
    const cls = c.chica ? ' class="ibr-ocultar-chico"' : '';
    if (c.oculta) return '<th' + cls + '><span class="ibr-sr">' + esc(c.t) + '</span></th>';
    if (!c.k || !ORDENABLES.has(c.k)) return '<th' + cls + ' scope="col">' + esc(c.t) + '</th>';
    return '<th' + cls + ' scope="col" data-k="' + esc(c.k) + '" tabindex="0">' + esc(c.t) + '<span data-flecha></span></th>';
  }).join('');

  cont.innerHTML = ''
    + (ctx.modo === 'local'
      ? '<div class="ibr-banda ibr-banda--aviso">Modo local: los archivos viven solo mientras esta página esté abierta; al recargar se pierden.</div>'
      : '')
    + '<div class="ibr-tabla-caja">'
    +   '<div class="ibr-tabla-barra">'
    +     '<h2 class="ibr-tabla-titulo">Todos los informes</h2>'
    +     '<input class="ibr-input" type="search" data-t="q" aria-label="Buscar en todos los informes" aria-describedby="ibrTodosSoloCargado" '
    +       'placeholder="Buscar matrícula, subestación, serie o título…">'
    +     '<select class="ibr-select" data-t="origen" aria-label="Filtrar por origen">'
    +       '<option value="todos">Todos</option><option value="sgm">Armados en SGM</option><option value="subidos">Subidos</option></select>'
    +     '<select class="ibr-select" data-t="estado" aria-label="Filtrar por estado del informe">'
    +       '<option value="">Todos los estados</option><option value="borrador">Borrador</option><option value="correccion">En corrección</option>'
    +       '<option value="emitido">Emitido</option><option value="anulado">Anulado</option></select>'
    +     '<label class="ibr-casilla"><input type="checkbox" data-t="retirados"> Mostrar retirados</label>'
    +     '<button type="button" class="ibr-btn" data-t-accion="actualizar">Actualizar</button>'
    +     '<span class="ibr-mini" id="ibrTodosSoloCargado" data-t="solo-cargado"></span>'
    +   '</div>'
    +   '<div class="ibr-tabla-scroll">'
    +     '<table class="ibr-parque"><thead><tr>' + ths + '</tr></thead><tbody data-t="tbody"></tbody></table>'
    +   '</div>'
    +   '<div class="ibr-tabla-pie" data-t="pie"></div>'
    + '</div>';

  const $ = (s) => cont.querySelector('[data-t="' + s + '"]');
  const tbody = $('tbody');
  const pie = $('pie');
  const N_COL = COLUMNAS.length;

  /* ── filas ── */
  const chip = (texto, clase = '') => '<span class="chip ' + esc(clase || '') + ' ibr-chip-chico">' + esc(texto) + '</span>';
  const boton = (accion, f, texto, extra = '') => '<button type="button" class="ibr-btn ibr-btn--chico' + extra + '" data-t-accion="' + accion + '" data-t-clave="' + esc(f.clave) + '">' + esc(texto) + '</button>';
  const retiradoDe = (f) => !!(f.meta && f.meta.estado === 'retirado');

  function fechaDe(f) {
    if (f.clase === 'informe') return f.fecha ? '<span title="Última actualización">' + esc(F.fechaHora(f.fecha)) + '</span>' : '—';
    const d = fmt.fechaDMA(f.fechaInforme) || f.fechaInforme || '';
    return d ? '<span title="Fecha del informe">' + esc(d) + '</span>' : '—';
  }

  function detalleDe(f) {
    const partes = [];
    if (f.clase === 'informe') {
      partes.push(Number(f.version) > 0 ? 'versión ' + f.version : 'sin emitir');
      if (f.pdf) partes.push('PDF ' + G.tamanoLegible(f.pdf.tamano));
    } else {
      if (Number(f.version) > 0) partes.push('versión ' + f.version);
      const t = G.TIPOS[f.tipo];
      if (t) partes.push(t.etiqueta);
      if (f.tamano) partes.push(G.tamanoLegible(f.tamano));
    }
    if (f.quien) partes.push(f.quien);
    return partes.join(' · ');
  }

  function accionesDe(f) {
    const out = [];
    const retirado = retiradoDe(f);
    const bajar = puedeDescargar() && (!retirado || ctx.esAdmin);
    if (f.clase === 'informe') {
      out.push(boton('abrir', f, 'Abrir'));
      if (f.pdf && f.pdf.estado === 'vigente') {
        if (puedeDescargar()) out.push(boton('descargar-pdf', f, 'Descargar PDF'));
        if (f.estadoPdf && f.estadoPdf.clave !== 'vigente') out.push(chip(f.estadoPdf.texto, f.estadoPdf.clase));
      }
    } else if (f.clase === 'subido') {
      if (bajar && f.tipo === 'pdf') out.push(boton('ver', f, 'Ver'));
      if (bajar) out.push(boton('descargar', f, 'Descargar'));
      if (ctx.esAdmin && !retirado) out.push(boton('retirar', f, 'Retirar', ' ibr-btn--peligro'));
    } else {
      if (f.informeId) out.push(boton('abrir', f, 'Abrir informe'));
      if (bajar) out.push(boton('descargar', f, 'Descargar PDF'));
      if (f.estadoPdf) out.push(chip(f.estadoPdf.texto, f.estadoPdf.clase));
    }
    if (f.clase !== 'informe' && !puedeDescargar()) out.push('<span class="ibr-mini">' + esc(NO_DESCARGA) + '</span>');
    return '<div class="ibr-todos-acciones">' + out.join('') + '</div>';
  }

  function filaHtml(f) {
    const et = G.etiquetaFila(f) || {};
    const retirado = retiradoDe(f);
    const nombre = f.meta ? G.nombreLimpio(f.meta.nombre, f.meta.tipo) : '';
    const motivo = retirado && f.meta.retiro && f.meta.retiro.motivo ? '<div class="ibr-mini">Motivo: ' + esc(f.meta.retiro.motivo) + '</div>' : '';
    return '<tr' + (retirado ? ' class="ibr-g-retirado"' : '') + '>'
      + '<td><span class="ibr-mono">' + esc(f.matricula || '—') + '</span>' + (f.subestacion ? '<div class="ibr-mini">' + esc(f.subestacion) + '</div>' : '') + '</td>'
      + '<td><b>' + esc(f.titulo || '—') + '</b>' + (nombre ? '<div class="ibr-mini">' + esc(nombre) + '</div>' : '')
      + (f.nota ? '<div class="ibr-mini">Nota: ' + esc(f.nota) + '</div>' : '') + '</td>'
      + '<td>' + chip(et.origen || '') + '</td>'
      + '<td>' + chip(et.estado || '', et.clase) + motivo + '</td>'
      + '<td>' + fechaDe(f) + '</td>'
      + '<td class="ibr-ocultar-chico"><span class="ibr-mini">' + esc(detalleDe(f)) + '</span></td>'
      + '<td>' + accionesDe(f) + '</td>'
      + '</tr>';
  }

  function pintarOrden() {
    cont.querySelectorAll('th[data-k]').forEach((th) => {
      const activa = th.getAttribute('data-k') === orden.clave;
      const flecha = th.querySelector('[data-flecha]');
      if (flecha) flecha.textContent = activa ? (orden.asc ? ' ▲' : ' ▼') : '';
      if (activa) th.setAttribute('aria-sort', orden.asc ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
  }

  function rehacerFilas() {
    datos.filas = G.filasTodos(datos.informes, datos.guardados) || [];
    datos.porClave = new Map(datos.filas.map((f) => [f.clave, f]));
  }

  function pintarPie(visibles) {
    const r = G.resumenTodos(datos.filas) || {};
    const archivos = (Number(r.subidos) || 0) + (Number(r.generados) || 0);
    let html = '<b>' + visibles + '</b> en la lista · ' + (Number(r.informes) || 0) + ' informes · ' + archivos + ' archivos ('
      + (Number(r.retirados) || 0) + ' retirados)';
    if (datos.hayMasInformes) html += ' <span class="chip chip--warn ibr-chip-chico">Se muestran los ' + datos.informes.length + ' informes creados más recientemente: puede haber más.</span>';
    if (datos.hayMasGuardados) html += ' <span class="chip chip--warn ibr-chip-chico">Se muestran los ' + datos.guardados.length + ' archivos más recientes: puede haber más.</span>';
    if (datos.hayMasInformes || datos.hayMasGuardados) {
      html += ' <button type="button" class="ibr-btn ibr-btn--chico" data-t-accion="mas"' + (pidiendoMas ? ' disabled' : '') + '>'
        + (pidiendoMas ? 'Cargando…' : 'Cargar más') + '</button>';
    }
    pie.innerHTML = html;
    const solo = $('solo-cargado');
    if (solo) solo.textContent = datos.hayMasInformes || datos.hayMasGuardados ? 'Busca solo en lo cargado' : '';
  }

  function pintar() {
    if (!vivo) return;
    if (datos.error && !datos.cargado) {
      tbody.innerHTML = '<tr><td colspan="' + N_COL + '"><div class="ibr-nota ibr-nota--error">No se pudieron leer los informes y archivos: '
        + esc(datos.error) + ' <button type="button" class="ibr-btn ibr-btn--chico" data-t-accion="reintentar">Reintentar</button></div></td></tr>';
      pie.textContent = '';
      return;
    }
    const visibles = G.ordenarTodos(G.filtrarTodos(datos.filas, filtros), { clave: orden.clave, asc: orden.asc }) || [];
    if (!datos.filas.length) {
      tbody.innerHTML = '<tr><td colspan="' + N_COL + '"><div class="ibr-nota">Todavía no hay informes ni archivos guardados.</div></td></tr>';
    } else if (!visibles.length) {
      tbody.innerHTML = '<tr><td colspan="' + N_COL + '"><div class="ibr-nota">Ninguna fila cumple el filtro actual.</div></td></tr>';
    } else {
      tbody.innerHTML = visibles.map(filaHtml).join('');
    }
    pintarPie(visibles.length);
    pintarOrden();
  }

  /* ── lecturas ── */
  function cargar() {
    if (cargando) return cargando;
    tbody.innerHTML = '<tr><td colspan="' + N_COL + '"><div class="ibr-nota">Leyendo los informes y archivos…</div></td></tr>';
    const p = (async () => {
      try {
        const repo = await ctx.cargarGuardados();
        const [pi, pg] = await Promise.all([
          repo.paginaInformes({ limite: G.TOPES_GUARDADOS.informesPagina }),
          repo.paginaGuardados({ limite: G.TOPES_GUARDADOS.lista })
        ]);
        datos.informes = (pi && Array.isArray(pi.filas)) ? pi.filas : [];
        datos.cursorInformes = (pi && pi.cursor) || null;
        datos.hayMasInformes = !!(pi && pi.hayMas);
        datos.guardados = (pg && Array.isArray(pg.filas)) ? pg.filas : [];
        datos.cursorGuardados = (pg && pg.cursor) || null;
        datos.hayMasGuardados = !!(pg && pg.hayMas);
        rehacerFilas();
        datos.cargado = true;
        datos.error = '';
      } catch (err) {
        console.warn('[informe-brigada] todos los informes:', err);
        datos.cargado = false;
        datos.error = textoError(err);
      }
      pintar();
    })();
    cargando = p;
    p.finally(() => { if (cargando === p) cargando = null; });
    return p;
  }

  /** Página siguiente de la(s) lista(s) que tienen más; lo nuevo se AGREGA (sin repetir ids). */
  async function cargarMas() {
    if (pidiendoMas || cargando || !(datos.hayMasInformes || datos.hayMasGuardados)) return;
    pidiendoMas = true;
    pintarPie(G.filtrarTodos(datos.filas, filtros).length);
    try {
      const repo = await ctx.cargarGuardados();
      const [pi, pg] = await Promise.all([
        datos.hayMasInformes && datos.cursorInformes
          ? repo.paginaInformes({ limite: G.TOPES_GUARDADOS.informesPagina, cursor: datos.cursorInformes }) : null,
        datos.hayMasGuardados && datos.cursorGuardados
          ? repo.paginaGuardados({ limite: G.TOPES_GUARDADOS.lista, cursor: datos.cursorGuardados }) : null
      ]);
      const juntar = (viejos, nuevos) => {
        const ids = new Set(viejos.map((x) => x && x.id));
        return viejos.concat((nuevos || []).filter((x) => x && !ids.has(x.id)));
      };
      if (pi) {
        datos.informes = juntar(datos.informes, pi.filas);
        datos.cursorInformes = pi.cursor || null;
        datos.hayMasInformes = !!pi.hayMas;
      } else if (datos.hayMasInformes && !datos.cursorInformes) datos.hayMasInformes = false;
      if (pg) {
        datos.guardados = juntar(datos.guardados, pg.filas);
        datos.cursorGuardados = pg.cursor || null;
        datos.hayMasGuardados = !!pg.hayMas;
      } else if (datos.hayMasGuardados && !datos.cursorGuardados) datos.hayMasGuardados = false;
      rehacerFilas();
    } catch (err) {
      console.warn('[informe-brigada] todos los informes (cargar más):', err);
      ctx.avisar('No se pudo cargar la página siguiente: ' + textoError(err), 'error', 0);
    } finally {
      pidiendoMas = false;
      pintar();
    }
  }

  /* ── eventos ── */
  const q = $('q');
  const alEscribir = (ev) => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => { filtros.texto = ev.target.value; pintar(); }, ESPERA_BUSCAR);
  };
  q.addEventListener('input', alEscribir);
  $('origen').addEventListener('change', (ev) => { filtros.origen = ev.target.value; pintar(); });
  $('estado').addEventListener('change', (ev) => { filtros.estado = ev.target.value; pintar(); });
  $('retirados').addEventListener('change', (ev) => { filtros.mostrarRetirados = !!ev.target.checked; pintar(); });

  const ordenarPor = (k) => {
    if (!ORDENABLES.has(k)) return;
    if (orden.clave === k) orden.asc = !orden.asc;
    else { orden.clave = k; orden.asc = k !== 'fecha'; }
    pintar();
  };

  function alClic(ev) {
    const th = ev.target.closest('th[data-k]');
    if (th && cont.contains(th)) { ordenarPor(th.getAttribute('data-k')); return; }
    const b = ev.target.closest('[data-t-accion]');
    if (!b || !cont.contains(b) || b.disabled) return;
    const accion = b.getAttribute('data-t-accion');
    if (accion === 'actualizar') { refrescar(); return; }
    if (accion === 'reintentar') { cargar(); return; }
    if (accion === 'mas') { cargarMas(); return; }
    const f = datos.porClave.get(b.getAttribute('data-t-clave'));
    if (!f) return;
    if (accion === 'abrir') { if (typeof alAbrirInforme === 'function' && f.informeId) alAbrirInforme(f.informeId); return; }
    // «Ver» y «Descargar» se llaman SIN esperar nada antes: la pestaña del PDF se abre dentro del clic.
    // Un doble clic no baja dos veces (PAN-4; descargarGuardado además ignora el mismo archivo mientras baja).
    if ((accion === 'ver' || accion === 'descargar' || accion === 'descargar-pdf') && ev.detail > 1) return;
    if (accion === 'ver') { descargarGuardado({ ctx, meta: f.meta, ver: true }); return; }
    if (accion === 'descargar') { descargarGuardado({ ctx, meta: f.meta }); return; }
    if (accion === 'descargar-pdf') { descargarGuardado({ ctx, meta: f.pdf || f.meta }); return; }
    if (accion === 'retirar') {
      retirarGuardado({ ctx, meta: f.meta }).then((nueva) => {
        if (!nueva || !vivo) return;
        datos.guardados = datos.guardados.map((m) => (m && m.id === nueva.id ? nueva : m));
        rehacerFilas();
        pintar();
        enfocarTrasRetirar(f.clave);
      });
    }
  }
  /**
   * El tbody se rehízo y el botón «Retirar» ya no existe (PAN-8): el foco vuelve a la fila del archivo (su primer
   * botón) o, si ya no se ve (los retirados están ocultos), a la casilla «Mostrar retirados».
   */
  function enfocarTrasRetirar(clave) {
    const enFila = [...tbody.querySelectorAll('[data-t-clave]')].find((x) => x.getAttribute('data-t-clave') === clave);
    const destino = enFila || $('retirados');
    if (destino && typeof destino.focus === 'function') destino.focus();
  }
  function alTecla(ev) {
    const th = ev.target.closest && ev.target.closest('th[data-k]');
    if (th && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); ordenarPor(th.getAttribute('data-k')); }
  }
  cont.addEventListener('click', alClic);
  cont.addEventListener('keydown', alTecla);

  /** Relee la primera página de las dos listas (lo agregado con «Cargar más» se descarta). Es el botón «Actualizar». */
  async function refrescar() {
    if (cargando) { try { await cargando; } catch (_) { /* se relee igual */ } }
    datos.cargado = false;
    await cargar();
  }

  /**
   * Al volver de un informe (SEG-2): relee SOLO ese informe (1 lectura) y sus PDF (`listarDeInforme`), no las dos
   * primeras páginas (hasta 50 informes completos y 200 metas por vuelta), y no pierde lo traído con «Cargar más».
   * Si la tabla todavía no se leyó, no hace nada (la primera apertura la lee entera).
   */
  async function actualizarInforme(id) {
    if (!id || !datos.cargado || cargando) return;
    try {
      const repo = await ctx.cargarGuardados();
      const [informe, pdfs] = await Promise.all([
        ctx.repo.obtener(id),
        repo.listarDeInforme(id, { limite: G.TOPES_GUARDADOS.deInforme })
      ]);
      const r = G.cambiarInformeEnTodos(datos, id, informe || null, pdfs);
      datos.informes = r.informes;
      datos.guardados = r.guardados;
      rehacerFilas();
    } catch (err) {
      console.warn('[informe-brigada] todos los informes (volver de un informe):', err);
      ctx.avisar('No se pudo poner al día ese informe en «Todos los informes»: ' + textoError(err) + ' Use «Actualizar».', 'aviso');
    }
    pintar();
  }

  return {
    /** La PRIMERA vez lee; las siguientes no relee (para eso está «Actualizar»). */
    alMostrar() {
      if (datos.cargado) return Promise.resolve();
      return cargar();
    },
    refrescar,
    actualizarInforme,
    destruir() {
      vivo = false;
      clearTimeout(temporizador);
      cont.removeEventListener('click', alClic);
      cont.removeEventListener('keydown', alTecla);
      cont.innerHTML = '';
    }
  };
}
