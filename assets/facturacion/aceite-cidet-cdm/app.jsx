

/* eslint-disable */
const { useState, useMemo, useEffect, useRef, useCallback } = React;

// ============================================================================
// HELPERS
// ============================================================================
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_LOWER = MESES.map(m => m.toLowerCase());

// Mapeo de ítems del catálogo a frases técnicas para el alcance del acta.
// Cada ítem se mapea a la acción que describe (lo que se hizo en campo/laboratorio), no a su descripción comercial.
// null = ítem logístico: se factura, pero no aporta frase al alcance.
const ALCANCE_FRASES = {
  1:  "__SGM_DATO_34__",
  2:  "__SGM_DATO_35__",
  3:  "__SGM_DATO_36__",
  4:  "__SGM_DATO_37__",
  5:  "__SGM_DATO_38__",
  6:  "__SGM_DATO_39__",
  7:  "__SGM_DATO_40__",
  8:  "__SGM_DATO_41__",
  9:  "__SGM_DATO_42__",
  10: "__SGM_DATO_42__",
  11: null,
  12: "__SGM_DATO_43__",
  13: "__SGM_DATO_44__",
  14: "__SGM_DATO_45__"
};

// La toma de muestra (mano de obra / material) encabeza el alcance; el resto sigue el orden del catálogo.
const ordenAlcance = id => (id === 9 || id === 10) ? 0 : id;

// El alcance de las actas UT CIDET CDM es de mantenimiento predictivo
const TIPO_ALCANCE = 'Mantenimiento predictivo';

// Por departamento salen dos actas, cada una solo con sus ítems:
//  - CIDET (laboratorio): análisis de aceite, ítems 1-8 y 12.
//  - CDM (toma de muestras): __SGM_DATO_61__.
const LABORATORIO_CIDET = { departamento: '__SGM_DATO_66__', municipio: '__SGM_DATO_67__' };

const TIPOS_ACTA = {
  CIDET: { items: [1, 2, 3, 4, 5, 6, 7, 8, 12], etiqueta: 'análisis de aceite' },
  CDM:   { items: [9, 10, 11, 13, 14],           etiqueta: 'toma de muestras' }
};

// Nombre de archivo como en Liquidacion/__SGM_DATO_64__, con mes y año: "ACTA DE CONCILIACIÓN CDM __SGM_DATO_65__ __SGM_DATO_19__"
const nombreActa = (tipo, depto, mes, anio) => tipo === 'CDM'
  ? `ACTA DE CONCILIACIÓN CDM ${depto} ${mes} ${anio}`
  : `ACTA DE CONCILIACIÓN ${depto} CIDET ${mes} ${anio}`;

// Datos del contratista que se imprimen en la plantilla Word (encabezado y firmas).
// Proveedor, NIT, código, contrato, pedido, centro de costo, reserva, cuenta y firmante: tal como aparecen
// en las actas UT CIDET CDM aprobadas en __SGM_DATO_64__ (Liquidacion/__SGM_DATO_64__/UT CIDET CDM).
// Se editan en el Paso 3 y quedan recordados en este navegador.
const CONTRATO_DEFAULT = {
  proveedor: 'UNIÓN TEMPORAL CIDET CDM',
  nit: '__SGM_DATO_01__',
  codigoProveedor: '__SGM_DATO_07__',
  contrato: '4125000086',
  pedido: '__SGM_DATO_05__',
  centroCosto: '__SGM_DATO_08__',
  reserva: '__SGM_DATO_06__',
  cuentaContable: '__SGM_DATO_09__',
  firmanteNombre: '__SGM_DATO_03__',
  firmanteCC: '__SGM_DATO_02__'
};

const CAMPOS_CONTRATO = [
  { key: 'proveedor',       label: 'Proveedor (razón social)', req: true },
  { key: 'nit',             label: 'NIT',                      req: true, mono: true },
  { key: 'codigoProveedor', label: 'Código proveedor',         req: true, mono: true },
  { key: 'contrato',        label: 'Contrato No.',             req: true, mono: true },
  { key: 'pedido',          label: 'Pedido',                   req: true, mono: true },
  { key: 'centroCosto',     label: 'Centro de costo',          req: true, mono: true },
  { key: 'reserva',         label: 'Reserva presupuestal',     mono: true },
  { key: 'cuentaContable',  label: 'Cuenta contable',          req: true, mono: true },
  { key: 'firmanteNombre',  label: 'Firmante contratista · nombre' },
  { key: 'firmanteCC',      label: 'Firmante contratista · CC', mono: true }
];

// v2: los datos del contrato se alinearon con las actas __SGM_DATO_64__; lo guardado antes se descarta
const CONTRATO_STORAGE_KEY = 'actaAnalisisAceite.contrato.v2';

const loadContrato = () => {
  try {
    const raw = localStorage.getItem(CONTRATO_STORAGE_KEY);
    // Los campos guardados vacíos toman el valor por defecto (p. ej. el firmante, agregado después)
    if (raw) {
      const llenos = Object.entries(JSON.parse(raw)).filter(([, v]) => String(v || '').trim());
      return { ...CONTRATO_DEFAULT, ...Object.fromEntries(llenos) };
    }
  } catch (e) {}
  return { ...CONTRATO_DEFAULT };
};

// Trafos del acta con sus ítems: se sincronizan con la selección del Paso 1 y se editan en los pasos 2 y 4.
const getTrafosLista = (state) => state.trafosFacturados || [];

// Clave de subestación. Incluye el departamento porque el inventario repite nombres (PUEBLO NUEVO, VALENCIA).
const claveSub = t => `${t.departamento || ''}|${t.subestacion || ''}`;

// Valores distintos de un campo en la lista de trafos, unidos para el encabezado ("__SGM_DATO_54__").
const valoresUnicos = (trafos, campo) => [...new Set((trafos || []).map(t => t[campo]).filter(Boolean))].join(' / ');

// Registro del inventario → transformador del acta (sin ítems).
const trafoDesdeInventario = o => ({
  matricula: o.matricula, tipoMatricula: o.tipo || 'normal',
  subestacion: o.subestacion || '', zona: o.zona || '', departamento: o.departamento || '',
  ot: o.ot, municipio: o.municipio || '', codigoMunicipio: o.codigo_municipio || '',
  sn: o.sn || '', mva: (o.mva != null) ? String(o.mva) : '',
  // Trafo fijo sin municipio/DANE en el inventario (hoy solo __SGM_DATO_32__): se digitan en el Paso 1
  ubicacionManual: (o.tipo || 'normal') === 'normal' && (!o.municipio || !o.codigo_municipio)
});

// TPT (transformadores de puesta a tierra) asociados a cada transformador de potencia.
const TPTS_POR_TRAFO = window.APP_DATA.tpts.reduce((m, p) => ({ ...m, [p.trafo]: [...(m[p.trafo] || []), p] }), {});

// TPT → equipo del acta. No tiene OT propia: se factura con la OT y la ubicación de su transformador.
const tptDesdeInventario = p => {
  const trafo = window.APP_DATA.ots.find(o => o.matricula === p.trafo);
  return {
    matricula: p.matricula, tipoMatricula: 'tpt', trafoAsociado: p.trafo,
    subestacion: trafo.subestacion || '', zona: trafo.zona || '', departamento: trafo.departamento || '',
    ot: trafo.ot, municipio: trafo.municipio || '', codigoMunicipio: trafo.codigo_municipio || '',
    sn: p.serie || '', mva: String(p.kva), unidadPotencia: 'kVA'
  };
};

// Un transformador del inventario con sus TPT asociados: los TPT entran incluidos y se pueden excluir.
const equiposDe = o => [trafoDesdeInventario(o), ...(TPTS_POR_TRAFO[o.matricula] || []).map(tptDesdeInventario)];

// Los TPT se miden en kVA; los transformadores de potencia, en MVA.
const unidadPotencia = t => t.unidadPotencia || 'MVA';

// Inventario fijo agrupado por departamento y subestación (cada subestación lleva su zona; ninguna
// mezcla zonas). RESPALDO y móviles no tienen ubicación fija: se agregan desde "Por transformador".
const INVENTARIO_POR_DEPTO = (() => {
  const deptos = {};
  for (const o of window.APP_DATA.ots) {
    if ((o.tipo || 'normal') !== 'normal') continue;
    const subs = deptos[o.departamento] = deptos[o.departamento] || {};
    const sub = subs[o.subestacion] = subs[o.subestacion] || {
      subestacion: o.subestacion, municipio: o.municipio, zona: o.zona, departamento: o.departamento, trafos: []
    };
    sub.trafos.push(o);
  }
  const out = {};
  for (const d of Object.keys(deptos).sort()) {
    out[d] = Object.values(deptos[d]).sort((a, b) => a.subestacion.localeCompare(b.subestacion, 'es'));
  }
  return out;
})();

// Todas las subestaciones fijas, en orden alfabético, y las zonas que existen en ellas.
const SUBESTACIONES = Object.values(INVENTARIO_POR_DEPTO).flat()
  .sort((a, b) => a.subestacion.localeCompare(b.subestacion, 'es') || a.departamento.localeCompare(b.departamento, 'es'));
const ZONAS = [...new Set(SUBESTACIONES.map(s => s.zona))].sort();

// Reglas de ítems del contrato:
// - Cada transformador que entra al acta arranca con estos ítems (cantidad 1):
//   físico-químico, __SGM_DATO_62__ y __SGM_DATO_49__.
const ITEMS_POR_DEFECTO = [1, 2, 13];
// - Cada físico-químico o cromatografía es una muestra; mano de obra y material se cobran por muestra.
const ITEMS_QUE_GENERAN_MUESTRA = [1, 2];
const ITEMS_POR_MUESTRA = [9, 10];
// - El transporte se cobra una sola vez por subestación, sin importar cuántos trafos tenga.
const ITEM_TRANSPORTE = 11;
// Ítems que calcula el generador: no se agregan a mano.
const ITEMS_AUTOMATICOS = [...ITEMS_POR_MUESTRA, ITEM_TRANSPORTE];

const itemDelCatalogo = (id, qty) => {
  const c = window.APP_DATA.catalogo.find(x => x.id === id);
  return { id: c.id, desc: c.desc, unidad: c.unidad, precio: c.precio, qty };
};

const contarMuestras = items => (items || [])
  .filter(it => ITEMS_QUE_GENERAN_MUESTRA.includes(it.id))
  .reduce((n, it) => n + (Number(it.qty) || 0), 0);

// Aplica las reglas automáticas a los trafos del acta: los agrupa por subestación, ajusta mano de
// obra y material al número de muestras de cada trafo (salvo cantidad fijada a mano) y deja un
// solo __SGM_DATO_51__, en su primer trafo.
const normalizarActa = trafos => {
  const orden = new Map();
  trafos.forEach(t => { if (!orden.has(claveSub(t))) orden.set(claveSub(t), orden.size); });
  const subsConTransporte = new Set();
  return [...trafos]
    .sort((a, b) => orden.get(claveSub(a)) - orden.get(claveSub(b)))
    .map(t => {
      let items = (t.items || []).filter(it => it.id !== ITEM_TRANSPORTE);
      const muestras = contarMuestras(items);
      for (const id of ITEMS_POR_MUESTRA) {
        const actual = items.find(it => it.id === id);
        if (actual && actual.manual) continue;
        items = items.filter(it => it.id !== id);
        if (muestras > 0) items.push(itemDelCatalogo(id, muestras));
      }
      if (!subsConTransporte.has(claveSub(t))) {
        subsConTransporte.add(claveSub(t));
        items.push(itemDelCatalogo(ITEM_TRANSPORTE, 1));
      }
      return { ...t, items: items.sort((a, b) => a.id - b.id) };
    });
};

// Lleva la selección del Paso 1 al acta: los trafos que ya estaban conservan sus ítems
// y los nuevos arrancan con los ítems por defecto.
const sincronizarActa = (seleccion, actuales) => normalizarActa(seleccion.map(t => {
  const previo = (actuales || []).find(x => x.matricula === t.matricula);
  return { ...t, items: previo ? previo.items : ITEMS_POR_DEFECTO.map(id => itemDelCatalogo(id, 1)) };
}));

const calcularTotalActa = (state) => {
  const trafos = getTrafosLista(state);
  return trafos.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + Math.round(it.precio * Number(it.qty || 0)), 0)
  , 0);
};

// Actas a generar: por departamento, una CIDET y una CDM, cada una solo con sus ítems
// (si un departamento no tiene ítems de un tipo, esa acta no sale).
const armarActas = trafos => {
  const actas = [];
  for (const depto of [...new Set(trafos.map(t => t.departamento))].sort()) {
    const delDepto = trafos.filter(t => t.departamento === depto);
    for (const tipo of ['CIDET', 'CDM']) {
      const ids = TIPOS_ACTA[tipo].items;
      const conItems = delDepto
        .map(t => ({ ...t, items: (t.items || []).filter(it => ids.includes(it.id)) }))
        .filter(t => t.items.length > 0);
      if (!conItems.length) continue;
      actas.push({
        tipo, depto, trafos: conItems,
        total: calcularTotalActa({ trafosFacturados: conItems }),
        filas: conItems.reduce((n, t) => n + t.items.length, 0)
      });
    }
  }
  return actas;
};

// Generar el alcance propuesto a partir de la lista completa de trafos+items.
// Fórmula: "<TIPO> SOBRE TRANSFORMADOR DE POTENCIA: <frases>." y luego en el Word
// se concatena la matrícula+SN+MVA del primer trafo (multi-trafo: detalles de cada uno).
const generarAlcancePropuesto = (trafos, tipo) => {
  if (!trafos || trafos.length === 0) return '';
  // Recolectar frases únicas: primero la toma de muestra, luego el orden del catálogo
  const items = trafos.flatMap(t => t.items || [])
    .sort((a, b) => ordenAlcance(a.id) - ordenAlcance(b.id));
  const seen = new Set();
  const acciones = [];
  for (const it of items) {
    const frase = (it.id in ALCANCE_FRASES)
      ? ALCANCE_FRASES[it.id]
      : (it.desc || '').toUpperCase().replace(/\.\s*$/, '');
    if (frase && !seen.has(frase)) { seen.add(frase); acciones.push(frase); }
  }
  const encabezado = `${tipo.toUpperCase()} SOBRE TRANSFORMADOR DE POTENCIA`;
  return acciones.length ? `${encabezado}: ${acciones.join(', ')}.` : `${encabezado}.`;
};

// Alcance como queda en el acta: frases + matrícula, SN y potencia de cada equipo (con uno solo, también su subestación)
const alcanceConEquipos = (alcance, trafos) => {
  const base = alcance.trim().replace(/\.$/, '');
  if (trafos.length > 1) {
    return `${base}. ${trafos.map(t => `${t.matricula} SN. ${t.sn || '-'} ${t.mva || '-'} ${unidadPotencia(t)}`).join(' / ')}`;
  }
  const t = trafos[0];
  return `${base}. ${t.matricula} SN. ${t.sn} ${t.mva} ${unidadPotencia(t)} - ${t.subestacion}`;
};

const formatCOP = n => {
  if (n == null || isNaN(n)) return '0';
  // Punto como separador de miles, sin decimales (formato Colombia)
  return Math.round(n).toLocaleString('es-CO', { maximumFractionDigits: 0 }).replace(/,/g, '.');
};

const formatPrecio = n => {
  // Para mostrar precios unitarios: con dos decimales si los tiene
  if (n == null || isNaN(n)) return '0';
  const isInt = Math.abs(n - Math.round(n)) < 0.001;
  return n.toLocaleString('es-CO', {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: 2
  });
};

const parseDateDDMMYYYY = s => {
  if (!s) return null;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = new Date(+yyyy, +mm - 1, +dd);
  if (d.getFullYear() != +yyyy || d.getMonth() != (+mm - 1) || d.getDate() != +dd) return null;
  return d;
};

const isoToDDMMYYYY = iso => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const ddmmyyyyToISO = s => {
  const d = parseDateDDMMYYYY(s);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

// "YYYY-MM-DD" → Date en hora local. new Date(iso) lo toma como UTC y en Colombia (UTC-5)
// el día 1 retrocede al mes anterior, corriendo el periodo un mes.
const isoToLocalDate = iso => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
};

const sanitizeFilename = s => s.replace(/[\/\\:*?"<>|]/g, '_');

const escapeXml = s => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

// Id aleatorio para w14:paraId / w14:textId (Word exige valores menores que 0x80000000)
const randomHex8 = () => Math.floor(Math.random() * 0x7FFFFFFF).toString(16).toUpperCase().padStart(8, '0');

const normalize = s => {
  if (!s) return '';
  return s.toString().trim().toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[?]/g, 'N').replace(/[()]/g, '');
};

// ============================================================================
// .DOCX GENERATION (browser-side via JSZip)
// ============================================================================
const base64ToUint8 = b64 => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
};

async function generateDocx(payload) {
  const {
    matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio,
    sn, mva, alcanceLibre,
    fechaActaDDMMYYYY, fechaServicioDDMMYYYY,
    contrato: c, // datos del contratista (encabezado y firmas)
    items // [{id, desc, unidad, qty, precio, subtotal}] (legacy single-trafo)
  } = payload;

  // En multi-trafo: cada trafo tiene su propia lista de items.
  // payload.trafosFacturados = [{matricula, ot, items:[...], ...}, ...]
  // Si no viene (compatibilidad), usar el trafo principal con los items globales.
  const trafosFact = (payload.trafosFacturados && payload.trafosFacturados.length > 0)
    ? payload.trafosFacturados
    : [{ matricula, ot, subestacion, zona, departamento, municipio, codigoMunicipio,
         sn, mva, items: items || [] }];
  const isMulti = trafosFact.length > 1;
  const principal = trafosFact[0];

  // Decodificar template
  const tplBytes = base64ToUint8(window.APP_DATA.templateB64);
  const zip = await JSZip.loadAsync(tplBytes);
  let xml = await zip.file('word/document.xml').async('string');

  // ---- DERIVACIONES ----
  const fa = parseDateDDMMYYYY(fechaActaDDMMYYYY);
  const [fsiStr, fsfStr] = fechaServicioDDMMYYYY.split(/[–-]/).map(s => s.trim());
  const fsi = parseDateDDMMYYYY(fsiStr);
  const fsf = parseDateDDMMYYYY(fsfStr);

  const mesIdx = fsi.getMonth();
  const mesUpper = MESES[mesIdx].toUpperCase();
  const mesLower = MESES_LOWER[mesIdx];
  const yyyy = fsi.getFullYear();

  const headerDate = `Cartagena, ${fa.getDate()} de ${MESES[fa.getMonth()]} ${fa.getFullYear()}.`;
  const titleStr = `ACTA DE CONCILIACIÓN DE ACCIÓN DE ${mesUpper} DE ${yyyy}`;
  const introStr = `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${mesLower} del ${yyyy}, por parte de `;
  const fechaServicioStrXml = ` ${fsiStr} – ${fsfStr}`; // espacio inicial preservado
  const periodoFactStr = `${String(fsi.getDate()).padStart(2,'0')}/${String(fsi.getMonth()+1).padStart(2,'0')}/${String(yyyy).slice(-2)} - ${String(fsf.getDate()).padStart(2,'0')}/${String(fsf.getMonth()+1).padStart(2,'0')}/${String(fsf.getFullYear()).slice(-2)}`;

  // Alcance final: en single-trafo concatena matrícula+SN+MVA del trafo único.
  // En multi-trafo, lista los N trafos con sus respectivos SN/MVA en una sola línea.
  let alcanceFinal;
  if (isMulti) {
    const trafosStr = trafosFact.map(t =>
      `${t.matricula} SN. ${t.sn || '-'} ${t.mva || '-'} ${unidadPotencia(t)}`
    ).join(' / ');
    alcanceFinal = `${alcanceLibre.trim().replace(/\.$/, '')}. ${trafosStr} `;
  } else {
    alcanceFinal = `${alcanceLibre.trim().replace(/\.$/, '')}. ${principal.matricula} SN. ${principal.sn} ${principal.mva} ${unidadPotencia(principal)} `;
  }

  // Total = suma de todos los items de todos los trafos
  const total = trafosFact.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + Math.round(it.precio * Number(it.qty)), 0)
  , 0);
  const totalFmt = formatCOP(total);
  const totalLabel = `Total facturado mes de ${mesLower} de ${yyyy}   $ ${totalFmt} SIN IVA`;

  // Subestación a mostrar en cabecera "- __SGM_DATO_53__": en multi-trafo, si todos comparten subestación
  // mostramos esa; si no, mostramos la del primer trafo con un sufijo "y otros".
  const subestaciones = [...new Set(trafosFact.map(t => t.subestacion).filter(Boolean))];
  const subestacionDisplay = (subestaciones.length === 1)
    ? subestaciones[0]
    : `${principal.subestacion} y otros`;
  // Varios departamentos o zonas en la misma acta: se listan todos en el encabezado
  const zonaDisplay = valoresUnicos(trafosFact, 'zona');
  const departamentoDisplay = valoresUnicos(trafosFact, 'departamento');
  const esCidet = String(payload.tipoActa || '').startsWith('CIDET');

  // ---- REEMPLAZOS DE CABECERA Y CAMPOS ÚNICOS ----
  const replacements = [
    [`<w:t>Cartagena, __SGM_DATO_20__.</w:t>`, `<w:t>${escapeXml(headerDate)}</w:t>`, 1],
    [`<w:t>ACTA DE CONCILIACIÓN DE ACCIÓN DE __SGM_DATO_21__</w:t>`, `<w:t>${escapeXml(titleStr)}</w:t>`, 1],
    [`<w:t xml:space="preserve">Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de __SGM_DATO_22__, por parte de </w:t>`, `<w:t xml:space="preserve">${escapeXml(introStr)}</w:t>`, 1],
    [`<w:t xml:space="preserve">__SGM_DATO_23__ SN. __SGM_DATO_18__ __SGM_DATO_24__ </w:t>`, `<w:t xml:space="preserve">${escapeXml(alcanceFinal)}</w:t>`, 1],
    [`<w:t>- __SGM_DATO_53__</w:t>`, `<w:t>- ${escapeXml(subestacionDisplay)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_25__ – __SGM_DATO_26__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioStrXml)}</w:t>`, 1],
    ...(esCidet ? [
      [`<w:t xml:space="preserve">Departamento: </w:t>`, `<w:t xml:space="preserve">Municipio: </w:t>`, 1],
      [`<w:t xml:space="preserve">Zona: </w:t>`, `<w:t xml:space="preserve">Departamento: </w:t>`, 1],
    ] : []),
    [`<w:t>__SGM_DATO_55__</w:t>`, `<w:t>${escapeXml(esCidet ? LABORATORIO_CIDET.departamento : zonaDisplay)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_56__</w:t>`, `<w:t>${escapeXml(esCidet ? LABORATORIO_CIDET.municipio : departamentoDisplay)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_27__ - __SGM_DATO_28__</w:t>`, `<w:t>${escapeXml(periodoFactStr)}</w:t>`, 1],
    [`<w:t>Total facturado mes de __SGM_DATO_29__   $ __SGM_DATO_10__ SIN IVA</w:t>`, `<w:t>${escapeXml(totalLabel)}</w:t>`, 1],
    [`<w:t>$ __SGM_DATO_10__</w:t>`, `<w:t>$ ${totalFmt}</w:t>`, 1],
    // Datos del contratista (la plantilla trae los de CDM G1)
    [`<w:t>CDM MANTENIMIENTO Y SERVICIOS LTDA</w:t>`, `<w:t>${escapeXml(c.proveedor)}</w:t>`, 2],
    [`<w:t>__SGM_DATO_11__</w:t>`, `<w:t>${escapeXml(c.nit)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_12__</w:t>`, `<w:t>${escapeXml(c.codigoProveedor)}</w:t>`, 1],
    [`<w:t>4124000154 G1</w:t>`, `<w:t>${escapeXml(c.contrato)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_13__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(c.pedido)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_08__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(c.centroCosto)}</w:t>`, 1],
    [`<w:t xml:space="preserve">__SGM_DATO_14__ </w:t>`, `<w:t xml:space="preserve">${escapeXml(c.reserva)} </w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_09__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(c.cuentaContable)}</w:t>`, 1],
    [`<w:t xml:space="preserve">__SGM_DATO_04__ </w:t>`, `<w:t xml:space="preserve">${escapeXml(c.firmanteNombre)} </w:t>`, 1],
    [`<w:t>__SGM_DATO_02__</w:t>`, `<w:t>${escapeXml(c.firmanteCC)}</w:t>`, 1],
  ];

  for (const [oldStr, newStr, expected] of replacements) {
    const cnt = xml.split(oldStr).length - 1;
    if (cnt !== expected) {
      throw new Error(`Reemplazo falló: esperaba ${expected}, encontró ${cnt} → ${oldStr.slice(0, 80)}`);
    }
    xml = xml.split(oldStr).join(newStr);
  }

  // ---- TABLA DE ÍTEMS: GENERAR (suma trafos × items) FILAS DESDE TEMPLATE ----
  const firstItemMarker = `__SGM_DATO_30__. (X__SGM_DATO_31__)`;
  // Prefijo común al texto de la plantilla y al rótulo final ("Total facturado $X SIN IVA")
  const totalRowMarker = `Total facturado `;
  const firstItemPos = xml.indexOf(firstItemMarker);
  const totalRowPos = xml.indexOf(totalRowMarker);

  const blockStart = xml.lastIndexOf('<w:tr ', firstItemPos);
  const blockEnd = xml.lastIndexOf('<w:tr ', totalRowPos);

  if (blockStart < 0 || blockEnd < 0 || blockStart >= blockEnd) {
    throw new Error('No se pudo localizar el bloque de filas de ítems');
  }

  const firstRowEnd = xml.indexOf('</w:tr>', firstItemPos) + '</w:tr>'.length;
  const rowTemplate = xml.substring(blockStart, firstRowEnd);

  // Iterar TRAFOS × ITEMS, prefijando "TR_<MAT>:" cuando hay multi-trafo.
  // Cada fila usa la OT, código municipio y municipio del trafo correspondiente.
  const newRowsArr = [];
  let totalRows = 0;
  // Reemplazo con ASERCIÓN: verifica que el marcador de la fila-plantilla exista ANTES de
  // sustituirlo. Así detectamos una plantilla que cambió (marcador ausente o partido en runs)
  // SIN inspeccionar el texto de SALIDA, porque un ítem real puede reproducir literalmente el
  // texto de la plantilla (p. ej. "__SGM_DATO_30__" a __SGM_DATO_31__) y
  // esa coincidencia es legítima, NO un error.
  const assertReplace = (str, needle, replacement, campo) => {
    if (str.indexOf(needle) === -1) {
      throw new Error(`No se encontró el marcador de "${campo}" en la fila-plantilla. La plantilla base (word/document.xml) cambió; regenera la plantilla o revisa los marcadores.`);
    }
    return str.split(needle).join(replacement);
  };
  for (const t of trafosFact) {
    for (const it of (t.items || [])) {
      let row = rowTemplate;
      row = row.replace(/w14:paraId="[A-F0-9]+"/g, () => `w14:paraId="${randomHex8()}"`);
      row = row.replace(/w14:textId="[A-F0-9]+"/g, () => `w14:textId="${randomHex8()}"`);
      const prefixTrafo = isMulti ? `TR_${t.matricula}: ` : '';
      const itemDescStr = `${prefixTrafo}${it.desc.replace(/\.\s*$/, '')}. (X${it.qty} ${it.unidad})`;
      const subFmt = formatCOP(it.precio * Number(it.qty));
      row = assertReplace(row, '<w:t>__SGM_DATO_30__. (X__SGM_DATO_31__)</w:t>', `<w:t>${escapeXml(itemDescStr)}</w:t>`, 'descripción');
      row = assertReplace(row, '<w:t>__SGM_DATO_15__</w:t>', `<w:t>${escapeXml(String(t.ot ?? ''))}</w:t>`, 'OT');
      row = assertReplace(row, '<w:t>__SGM_DATO_57__</w:t>', `<w:t>${escapeXml(String(t.codigoMunicipio ?? ''))}</w:t>`, 'código municipio');
      row = assertReplace(row, '<w:t>__SGM_DATO_53__</w:t>', `<w:t>${escapeXml(t.municipio || '')}</w:t>`, 'municipio');
      row = assertReplace(row, '<w:t>$ __SGM_DATO_16__</w:t>', `<w:t>$ ${subFmt}</w:t>`, 'subtotal');
      newRowsArr.push(row);
      totalRows++;
    }
  }

  if (totalRows === 0) {
    throw new Error('No hay ítems facturados en ningún transformador del acta.');
  }

  const newRows = newRowsArr.join('\n      ');
  const newBlockLength = newRows.length;
  xml = xml.substring(0, blockStart) + newRows + xml.substring(blockEnd);

  // Validación estructural
  const newBlockResult = xml.substring(blockStart, blockStart + newBlockLength);
  const trMatches = newBlockResult.match(/<w:tr\s/g);
  const trCount = trMatches ? trMatches.length : 0;
  if (trCount !== totalRows) {
    throw new Error(`Validación estructural falló: bloque tiene ${trCount} filas vs ${totalRows} esperadas.`);
  }

  // NOTA: Se ELIMINÓ la validación que buscaba las descripciones del template en el XML de
  // salida. Producía FALSOS POSITIVOS: las tres descripciones "sentinela" (__SGM_DATO_46__
  // __SGM_DATO_63__, __SGM_DATO_47__, __SGM_DATO_48__) son servicios REALES del catálogo.
  // Cuando un acta factura, por ejemplo, __SGM_DATO_46__ __SGM_DATO_63__ a __SGM_DATO_31__, el texto generado
  // coincide carácter por carácter con el marcador de la plantilla, y esta validación abortaba
  // una generación que en realidad era CORRECTA. La sustitución real ya queda garantizada por
  // assertReplace() en cada fila (exige el marcador presente antes de sustituir) y por la
  // validación estructural de conteo de filas (trCount === totalRows) de arriba.

  // ---- ESCRIBIR Y RETORNAR ----
  zip.file('word/document.xml', xml);
  const outBlob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { blob: outBlob, total };
}

function generateXLSX(payload) {
  const { matricula, subestacion, ot, municipio, codigoMunicipio,
          sn, mva, fechaActaDDMMYYYY, fechaServicioDDMMYYYY, alcanceFinal,
          tipoActa, periodoStr, trafosFacturados, contrato: c } = payload;
  const esCidet = String(tipoActa || '').startsWith('CIDET');

  // Layout del .xlsx:
  //   Filas de metadatos del acta (clave/valor)
  //   Cabecera de la tabla de ítems
  //   Una fila por (trafo × ítem), igual que la tabla del Word
  //   Última fila: TOTAL con fórmula =SUM
  const meta = [
    [`Acta de Conciliación ${c.proveedor}/AFINIA – Contrato ${c.contrato}`, ''],
    ['', ''],
    ['Matrícula', matricula],
    ['Subestación', subestacion],
    ['Zona', valoresUnicos(trafosFacturados, 'zona')],
    ['Departamento', esCidet ? LABORATORIO_CIDET.departamento : valoresUnicos(trafosFacturados, 'departamento')],
    ['Municipio', esCidet ? LABORATORIO_CIDET.municipio : municipio],
    ['Cód. Municipio', Number(codigoMunicipio)],
    ['OT', Number(ot)],
    ['Serial (SN)', sn],
    ['Potencia (MVA)', Number(mva)],
    ['Fecha del acta', fechaActaDDMMYYYY],
    ['Fecha del servicio', fechaServicioDDMMYYYY],
    ['Periodo (YYYY-MM)', periodoStr || ''],
    ['Tipo de acta', tipoActa || ''],
    ['Contrato', c.contrato],
    ['Pedido', c.pedido],
    ['Proveedor', c.proveedor],
    ['NIT', c.nit],
    ['', ''],
    ['Alcance', alcanceFinal || '']
  ];
  const alcanceRowIdx = meta.length - 1; // 0-indexed

  // Construir la matriz AOA (Array of Arrays)
  const aoa = [...meta];
  aoa.push(['', '']);
  aoa.push(['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT', 'Matrícula']);

  const firstItemRow = aoa.length + 1; // 1-indexed donde inicia el primer ítem
  for (const t of trafosFacturados) {
    for (const it of (t.items || [])) {
      const qty = Number(it.qty);
      aoa.push([it.id, it.desc, it.unidad, qty, it.precio, Math.round(it.precio * qty), Number(t.ot), t.matricula]);
    }
  }
  const lastItemRow = aoa.length;
  const totalRow = lastItemRow + 1;
  aoa.push(['', '', '', '', 'TOTAL', null, '', '']);

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Sustituir el subtotal por fórmula =E*D y el TOTAL por =SUM(F<first>:F<last>)
  for (let r = firstItemRow; r <= lastItemRow; r++) {
    const cellRef = XLSX.utils.encode_cell({ r: r - 1, c: 5 }); // columna F (0-indexed = 5)
    const priceRef = XLSX.utils.encode_cell({ r: r - 1, c: 4 });
    const qtyRef = XLSX.utils.encode_cell({ r: r - 1, c: 3 });
    ws[cellRef] = { t: 'n', f: `${priceRef}*${qtyRef}`, z: '"$" #,##0' };
    // Formato numérico del precio unitario (col E) y cantidad (col D)
    ws[priceRef] = { ...ws[priceRef], z: '"$" #,##0.00' };
    ws[qtyRef] = { ...ws[qtyRef], z: '#,##0' };
  }
  const totalCellRef = XLSX.utils.encode_cell({ r: totalRow - 1, c: 5 });
  ws[totalCellRef] = {
    t: 'n',
    f: `SUM(F${firstItemRow}:F${lastItemRow})`,
    z: '"$" #,##0'
  };

  // Anchos de columna (A más ancha para que los metadatos se lean bien)
  ws['!cols'] = [
    { wch: 22 },   // A: ItemID / clave
    { wch: 60 },   // B: Descripción / valor
    { wch: 10 },   // C: Unidad
    { wch: 12 },   // D: Cantidad
    { wch: 22 },   // E: Precio
    { wch: 20 },   // F: Subtotal
    { wch: 16 },   // G: OT
    { wch: 18 }    // H: Matrícula
  ];

  // Wrap del alcance
  const alcanceCellRef = XLSX.utils.encode_cell({ r: alcanceRowIdx, c: 1 });
  if (ws[alcanceCellRef]) ws[alcanceCellRef].s = { alignment: { wrapText: true, vertical: 'top' } };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen Acta');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 100);
};

// ============================================================================
// ICONS (inline SVG)
// ============================================================================
const Icon = ({ name, size = 16 }) => {
  const props = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  switch (name) {
    case 'search': return <svg {...props}><circle cx="11" cy="11" r="7"/><path d="m21 21-3.5-3.5"/></svg>;
    case 'check': return <svg {...props}><path d="M20 6 9 17l-5-5"/></svg>;
    case 'x': return <svg {...props}><path d="M18 6 6 18M6 6l12 12"/></svg>;
    case 'plus': return <svg {...props}><path d="M12 5v14M5 12h14"/></svg>;
    case 'arrow-right': return <svg {...props}><path d="M5 12h14M13 6l6 6-6 6"/></svg>;
    case 'arrow-left': return <svg {...props}><path d="M19 12H5M11 18l-6-6 6-6"/></svg>;
    case 'download': return <svg {...props}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>;
    case 'alert': return <svg {...props}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"/></svg>;
    case 'info': return <svg {...props}><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>;
    case 'doc': return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>;
    case 'sheet': return <svg {...props}><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>;
    case 'sparkle': return <svg {...props}><path d="m12 3-1.9 5.7-5.7 1.9 5.7 1.9 1.9 5.7 1.9-5.7 5.7-1.9-5.7-1.9z"/></svg>;
    case 'trash': return <svg {...props}><path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
    case 'lock': return <svg {...props}><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>;
    default: return null;
  }
};

// ============================================================================
// HEADER
// ============================================================================


function Header({ contrato: c }) {
  return (
    <header className="app-header">
      <div className="brand-row">
        <div className="brand">
          <span className="eyebrow">Generador automático</span>
          <h1>Acta de <em>Conciliación</em></h1>
          <span className="sub">Contrato {c.contrato || '—'} · Toma de muestras y ensayos de aceites dieléctricos · {c.proveedor || '—'} ↔ AFINIA</span>
        </div>
        <div className="ctx-card">
          <div className="ctx-title">Datos del contrato · editables en el paso 3</div>
          <dl className="ctx-grid">
            <dt>Proveedor</dt><dd>{c.proveedor || '—'}</dd>
            <dt>NIT</dt><dd>{c.nit || '—'}</dd>
            <dt>Cód. Proveedor</dt><dd>{c.codigoProveedor || '—'}</dd>
            <dt>Pedido</dt><dd>{c.pedido || '—'}</dd>
            <dt>Centro Costo</dt><dd>{c.centroCosto || '—'}</dd>
            <dt>Cuenta Contable</dt><dd>{c.cuentaContable || '—'}</dd>
          </dl>
        </div>
      </div>
    </header>
  );
}

// ============================================================================
// STEPPER
// ============================================================================
function Stepper({ current, completed, onJump }) {
  const steps = [
    { id: 1, label: 'Transformadores' },
    { id: 2, label: 'Ítems facturados' },
    { id: 3, label: 'Datos del acta' },
    { id: 4, label: 'Resumen y descarga' },
  ];
  return (
    <div className="stepper">
      {steps.map((s, idx) => {
        const cls = current === s.id ? 'is-current' : completed.includes(s.id) ? 'is-done' : (s.id > Math.max(current, ...completed)) ? 'is-locked' : '';
        return (
          <React.Fragment key={s.id}>
            <div className={`step ${cls}`} onClick={() => { if (cls !== 'is-locked') onJump(s.id); }}>
              <span className="step-num">{completed.includes(s.id) && current !== s.id ? <Icon name="check" size={14}/> : s.id}</span>
              <span className="step-label">{s.label}</span>
            </div>
            {idx < steps.length - 1 && <span className="step-arrow">→</span>}
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ============================================================================
// PASO 1 — SELECCIÓN DE TRANSFORMADORES
// ============================================================================

// Sub-componente: campos editables para matrículas RESPALDO y TRAFO-MOVIL
function CamposEspecialesMatricula({ state, setState, tipoMat }) {
  const [subQuery, setSubQuery] = useState(state.subestacion || '');
  const [showSubList, setShowSubList] = useState(false);
  const [activeSubIdx, setActiveSubIdx] = useState(0);

  const subMatches = useMemo(() => {
    const q = normalize(subQuery);
    if (!q || q.length < 2) return [];
    return (window.APP_DATA.subestacionesCatalogo || [])
      .filter(s => normalize(s.subestacion).includes(q))
      .slice(0, 15);
  }, [subQuery]);

  const selectSub = useCallback((sub) => {
    setState(s => ({
      ...s,
      subestacion: sub.subestacion,
      municipio: sub.municipio,
      codigoMunicipio: sub.codigo,
      // Autocompletar zona/depto solo si están disponibles (143 de 153 subs los tienen)
      // Si la sub tiene colisión de nombre (PUEBLO NUEVO, VALENCIA) o no tiene trafos asignados,
      // zona/depto vienen como null y se preservan los valores actuales del estado.
      ...(sub.zona ? { zona: sub.zona } : {}),
      ...(sub.departamento ? { departamento: sub.departamento } : {})
    }));
    setSubQuery(sub.subestacion);
    setShowSubList(false);
  }, [setState]);

  const onSubKey = (e) => {
    if (!showSubList || subMatches.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveSubIdx(i => Math.min(i+1, subMatches.length-1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveSubIdx(i => Math.max(i-1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); selectSub(subMatches[activeSubIdx]); }
    else if (e.key === 'Escape') setShowSubList(false);
  };

  const handleSubChange = (val) => {
    setSubQuery(val);
    setShowSubList(true);
    setActiveSubIdx(0);
    // Si el usuario está escribiendo libre (no eligió de la lista), limpiar municipio
    setState(s => ({...s, subestacion: val.toUpperCase()}));
  };

  const tipoLabel = tipoMat === 'respaldo' ? 'matrícula comodín' : 'transformador móvil';
  const explicacion = tipoMat === 'respaldo'
    ? 'Esta matrícula es un comodín — necesitas digitar manualmente la ubicación, potencia y serial del transformador instalado en el momento del servicio.'
    : 'Este transformador es móvil — su potencia y serial son fijos del equipo, pero la subestación donde prestó servicio cambia. Digita la ubicación correspondiente al periodo facturado.';

  return (
    <div style={{ marginTop: 18 }}>
      <div className="alert alert-info" style={{marginBottom:16}}>
        <Icon name="info"/>
        <div>
          <strong>Estás trabajando con una {tipoLabel}.</strong> {explicacion}
          {tipoMat === 'trafo_movil' && (
            <div style={{marginTop:6,fontSize:12.5}}>
              Datos fijos del equipo: <span className="mono">SN {state.snInventario}</span> · <span className="mono">{state.mvaInventario} MVA</span>
            </div>
          )}
        </div>
      </div>

      <div className="resolved" style={{background:'linear-gradient(135deg,#FAF6EE 0%,#F5EFDD 100%)'}}>
        <div className="res-mat" style={{borderBottomColor:'#E8DDC0'}}>
          <div>
            <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Matrícula seleccionada</div>
            <div className="big" style={{fontSize: tipoMat === 'trafo_movil' ? 14 : 18}}>{state.matricula}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>OT</div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600, fontSize: 14 }}>{state.ot}</div>
          </div>
        </div>

        <div className="field" style={{marginBottom:14}}>
          <label htmlFor="sub-libre">Subestación</label>
          <div className="typeahead">
            <input
              id="sub-libre" type="text"
              placeholder="Empieza a escribir el nombre de la subestación..."
              value={subQuery}
              onChange={e => handleSubChange(e.target.value)}
              onFocus={() => setShowSubList(true)}
              onBlur={() => setTimeout(() => setShowSubList(false), 150)}
              onKeyDown={onSubKey}
              autoComplete="off"
              style={{textTransform:'uppercase'}}
            />
            {showSubList && subQuery && subMatches.length > 0 && (
              <div className="typeahead-list">
                {subMatches.map((m, i) => (
                  <div key={m.subestacion} className={`typeahead-item ${i === activeSubIdx ? 'is-active' : ''}`}
                       onMouseDown={() => selectSub(m)} onMouseEnter={() => setActiveSubIdx(i)}>
                    <span className="ta-mat">{m.subestacion}</span>
                    <span className="ta-sub">
                      {m.zona && m.departamento
                        ? `${m.zona} · ${m.departamento} · ${m.municipio} · DANE ${m.codigo}`
                        : `${m.municipio} · DANE ${m.codigo} · ⚠ zona/depto no auto`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <span className="hint">Si seleccionas una de la lista, se autocompletan zona, departamento, municipio y código DANE. Si no aparece (o es una colisión de nombre), escríbela libre y digita los demás campos manualmente.</span>
        </div>

        <div className="row-2" style={{marginBottom:14}}>
          <div className="field" style={{marginBottom:0}}>
            <label>Zona</label>
            <input type="text" value={state.zona || ''}
                   onChange={e => setState(s => ({...s, zona: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_58__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Departamento</label>
            <input type="text" value={state.departamento || ''}
                   onChange={e => setState(s => ({...s, departamento: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_59__..."/>
          </div>
        </div>

        <div className="row-2">
          <div className="field" style={{marginBottom:0}}>
            <label>Municipio</label>
            <input type="text" value={state.municipio || ''}
                   onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_60__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Código DANE</label>
            <input type="text" className="mono" value={state.codigoMunicipio || ''}
                   onChange={e => setState(s => ({...s, codigoMunicipio: e.target.value.replace(/\D/g, '')}))}
                   placeholder="5 dígitos"/>
          </div>
        </div>
      </div>
    </div>
  );
}

// Por zona y departamento: primero la zona, luego el departamento ("Todos" = toda la zona).
// Al marcar una subestación entran todas sus matrículas; luego se quitan una a una.
function SelectorZonaDepartamento({ seleccionadas, agregar, quitar, inicial }) {
  const [zona, setZona] = useState(inicial.zona || '');
  const [depto, setDepto] = useState(inicial.departamento || '');
  const [filtro, setFiltro] = useState('');

  const contar = (z, d) => SUBESTACIONES.filter(s => (!z || s.zona === z) && (!d || s.departamento === d)).length;
  const deptosZona = Object.keys(INVENTARIO_POR_DEPTO).filter(d => contar(zona, d) > 0);

  // Al cambiar de zona se conserva el departamento solo si tiene subestaciones en ella
  const cambiarZona = z => {
    setZona(z);
    if (depto && contar(z, depto) === 0) setDepto('');
  };

  const subs = useMemo(() => {
    const q = normalize(filtro);
    return SUBESTACIONES.filter(s =>
      (!zona || s.zona === zona) && (!depto || s.departamento === depto) &&
      (!q || normalize(s.subestacion).includes(q) || normalize(s.municipio || '').includes(q)));
  }, [zona, depto, filtro]);

  const tptsDe = o => TPTS_POR_TRAFO[o.matricula] || [];
  const tptsSub = s => s.trafos.reduce((k, o) => k + tptsDe(o).length, 0);
  // Matrículas de una subestación: sus transformadores y los TPT asociados
  const matsDe = s => s.trafos.flatMap(o => [o.matricula, ...tptsDe(o).map(p => p.matricula)]);
  const marcada = s => matsDe(s).some(m => seleccionadas.has(m));
  const nTrafos = subs.reduce((n, s) => n + s.trafos.length, 0);
  const nTpts = subs.reduce((n, s) => n + tptsSub(s), 0);
  const nElegidos = subs.reduce((n, s) => n + matsDe(s).filter(m => seleccionadas.has(m)).length, 0);
  const todasMarcadas = subs.length > 0 && subs.every(marcada);

  const toggleSub = s => marcada(s)
    ? quitar(matsDe(s))
    : agregar(s.trafos.flatMap(equiposDe));
  // Marcar un transformador trae sus TPT; quitarlo también los quita
  const toggleTrafo = o => seleccionadas.has(o.matricula)
    ? quitar([o.matricula, ...tptsDe(o).map(p => p.matricula)])
    : agregar(equiposDe(o));
  const toggleTpt = p => seleccionadas.has(p.matricula)
    ? quitar([p.matricula])
    : agregar([tptDesdeInventario(p)]);
  // "Seleccionar todas" no reactiva matrículas que se quitaron a mano de una subestación ya marcada
  const toggleTodas = () => todasMarcadas
    ? quitar(subs.flatMap(matsDe))
    : agregar(subs.filter(s => !marcada(s)).flatMap(s => s.trafos.flatMap(equiposDe)));

  return (
    <div>
      <div className="row-3">
        <div className="field">
          <label htmlFor="zona">Zona</label>
          <select id="zona" value={zona} onChange={e => cambiarZona(e.target.value)}>
            <option value="">Todas las zonas · {contar('', '')} subestaciones</option>
            {ZONAS.map(z => (
              <option key={z} value={z}>{z} · {contar(z, '')} subestaciones</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="depto">Departamento</label>
          <select id="depto" value={depto} onChange={e => setDepto(e.target.value)}>
            <option value="">{zona ? `Todos los de ${zona}` : 'Todos'} · {contar(zona, '')} subestaciones</option>
            {deptosZona.map(d => (
              <option key={d} value={d}>{d} · {contar(zona, d)} subestaciones</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filtro-sub">Filtrar subestaciones</label>
          <input id="filtro-sub" type="text" value={filtro} autoComplete="off"
                 placeholder="Nombre o municipio..."
                 onChange={e => setFiltro(e.target.value)}/>
        </div>
      </div>

      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,marginBottom:8,flexWrap:'wrap'}}>
        <span style={{fontSize:12,color:'var(--ink-mute)'}}>
          {subs.length} subestaciones · {nTrafos} transformadores{nTpts > 0 ? ` y ${nTpts} TPT` : ''} · {nElegidos} seleccionados
        </span>
        <button type="button" className="btn btn-ghost" style={{padding:'5px 12px',fontSize:12}}
                onClick={toggleTodas} disabled={subs.length === 0}>
          {todasMarcadas ? 'Quitar todas' : 'Seleccionar todas'}
        </button>
      </div>

      <div className="items-list" style={{maxHeight:420}}>
        {subs.length === 0 ? (
          <div className="selected-empty">Ninguna subestación coincide con los filtros.</div>
        ) : subs.map(s => {
          const on = marcada(s);
          return (
            <div key={`${s.departamento}|${s.subestacion}`} className={`sub-row ${on ? 'is-selected' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => toggleSub(s)} aria-label={s.subestacion} style={{marginTop:3}}/>
              <div style={{flex:1,minWidth:0}}>
                <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap',cursor:'pointer'}}
                     onClick={() => toggleSub(s)}>
                  <span style={{fontWeight:600,color:'var(--ink)'}}>{s.subestacion}</span>
                  <span style={{fontSize:12,color:'var(--ink-mute)'}}>
                    {[!depto && s.departamento, s.municipio || 'sin municipio',
                      `${s.trafos.length} ${s.trafos.length === 1 ? 'trafo' : 'trafos'}`,
                      tptsSub(s) > 0 && `${tptsSub(s)} TPT`].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {on && (
                  <div>
                    {s.trafos.map(o => {
                      const sel = seleccionadas.has(o.matricula);
                      return (
                        <React.Fragment key={o.matricula}>
                          <button type="button" className={`chip ${sel ? 'on' : ''}`}
                                  title={sel ? 'Quitar del acta' : 'Agregar al acta'} onClick={() => toggleTrafo(o)}>
                            <Icon name={sel ? 'check' : 'plus'} size={11}/> {o.matricula}
                          </button>
                          {tptsDe(o).map(p => {
                            const incluido = seleccionadas.has(p.matricula);
                            return (
                              <button key={p.matricula} type="button" className={`chip tpt ${incluido ? 'on' : ''}`}
                                      title={`${incluido ? 'Excluir' : 'Incluir'} el TPT asociado a ${o.matricula}`}
                                      onClick={() => toggleTpt(p)}>
                                <Icon name={incluido ? 'check' : 'plus'} size={11}/> {p.matricula}
                              </button>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Por transformador: búsqueda puntual en todo el inventario, incluidos RESPALDO y trafos móviles.
function SelectorTransformador({ seleccionadas, agregar }) {
  const [query, setQuery] = useState('');
  const [borrador, setBorrador] = useState(null); // RESPALDO o móvil mientras se digita su ubicación

  const matches = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    // Los TPT también se buscan por su matrícula, su subestación o la matrícula de su transformador
    const tpts = window.APP_DATA.tpts.map(p => ({ ...p, tipo: 'tpt' }));
    return [...window.APP_DATA.ots, ...tpts].filter(o =>
      normalize(o.matricula).includes(q) ||
      normalize(o.subestacion || '').includes(q) ||
      normalize(o.municipio || '').includes(q) ||
      normalize(o.trafo || '').includes(q)
    ).slice(0, 30);
  }, [query]);

  const elegir = o => {
    if (o.tipo === 'tpt') { agregar([tptDesdeInventario(o)]); return; }
    if ((o.tipo || 'normal') === 'normal') { agregar(equiposDe(o)); return; }
    // RESPALDO y móviles: la ubicación (y en RESPALDO también SN y MVA) se digita a mano
    setBorrador({
      ...trafoDesdeInventario(o),
      snInventario: o.sn || '', mvaInventario: (o.mva != null) ? String(o.mva) : ''
    });
  };

  const borradorCompleto = !!borrador && !!borrador.subestacion && !!borrador.zona && !!borrador.departamento
    && !!borrador.municipio && !!borrador.codigoMunicipio && !!String(borrador.sn || '').trim() && +borrador.mva > 0;

  const agregarBorrador = () => {
    const { snInventario, mvaInventario, ...trafo } = borrador;
    agregar([trafo]);
    setBorrador(null);
  };

  return (
    <div>
      <div className="field">
        <label htmlFor="mat">Matrícula, subestación o municipio</label>
        <input id="mat" type="text" className="mono" value={query} autoComplete="off"
               placeholder="Ej. __SGM_DATO_33__, __SGM_DATO_53__, RESPALDO, TRAFO-MOVIL..."
               onChange={e => setQuery(e.target.value)}/>
      </div>

      {query && (
        <div className="items-list" style={{maxHeight:320}}>
          {matches.length === 0 ? (
            <div className="selected-empty">Ninguna matrícula coincide. Verifica la escritura.</div>
          ) : matches.map(o => {
            const ya = seleccionadas.has(o.matricula);
            const tipo = o.tipo || 'normal';
            return (
              <div key={o.matricula} className="item-row" style={{gridTemplateColumns:'minmax(0,1fr) auto',opacity: ya ? 0.6 : 1}}>
                <div>
                  <span className="mono" style={{fontWeight:600}}>{o.matricula}</span>
                  <span style={{marginLeft:10,fontSize:12,color:'var(--ink-mute)'}}>
                    {tipo === 'tpt' ? `TPT asociado a ${o.trafo} · ${o.subestacion} · ${o.kva} kVA` :
                     tipo === 'respaldo' ? 'COMODÍN — ubicación, SN y potencia a mano' :
                     tipo === 'trafo_movil' ? `MÓVIL — ${o.mva} MVA, SN ${o.sn} · ubicación a mano` :
                     `${o.subestacion} · ${o.zona} · ${o.departamento}`}
                  </span>
                </div>
                <div className="item-action">
                  <button type="button" disabled={ya} onClick={() => elegir(o)}>
                    {ya ? <><Icon name="check" size={12}/> En el acta</> : <><Icon name="plus" size={12}/> Agregar</>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {borrador && (
        <div style={{marginTop:6}}>
          <CamposEspecialesMatricula key={borrador.matricula} state={borrador} setState={setBorrador} tipoMat={borrador.tipoMatricula}/>
          {borrador.tipoMatricula === 'respaldo' && (
            <div className="row-2" style={{marginTop:14}}>
              <div className="field">
                <label htmlFor="sn-borrador">Serial (SN)</label>
                <input id="sn-borrador" type="text" className="mono" value={borrador.sn || ''} placeholder="Ej. __SGM_DATO_17__"
                       onChange={e => { const v = e.target.value; setBorrador(b => ({ ...b, sn: v })); }}/>
              </div>
              <div className="field">
                <label htmlFor="mva-borrador">Potencia nominal (MVA)</label>
                <input id="mva-borrador" type="text" className="mono" value={borrador.mva || ''} placeholder="Ej. 2 ó 6.5"
                       onChange={e => { const v = e.target.value; setBorrador(b => ({ ...b, mva: v })); }}/>
              </div>
            </div>
          )}
          <div className="btn-row right" style={{marginTop:8}}>
            <button type="button" className="btn btn-ghost" onClick={() => setBorrador(null)}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={!borradorCompleto} onClick={agregarBorrador}>
              <Icon name="plus"/> Agregar al acta
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Step1Seleccion({ state, setState, onNext }) {
  const modo = state.modoSeleccion || 'dep';
  const seleccion = state.seleccion || [];
  const seleccionadas = useMemo(() => new Set(seleccion.map(t => t.matricula)), [seleccion]);

  // Cada cambio de selección se lleva al acta: los trafos nuevos reciben los ítems por defecto
  const conSeleccion = (s, seleccion) => ({ ...s, seleccion, trafosFacturados: sincronizarActa(seleccion, s.trafosFacturados) });
  const agregar = trafos => setState(s => {
    const actual = s.seleccion || [];
    return conSeleccion(s, [...actual, ...trafos.filter(t => !actual.some(x => x.matricula === t.matricula))]);
  });
  const quitar = mats => setState(s => conSeleccion(s, (s.seleccion || []).filter(t => !mats.includes(t.matricula))));
  const actualizar = (mat, cambios) => setState(s =>
    conSeleccion(s, (s.seleccion || []).map(t => t.matricula === mat ? { ...t, ...cambios } : t)));

  // Resumen agrupado por subestación
  const grupos = [];
  for (const t of seleccion) {
    const k = claveSub(t);
    let g = grupos.find(x => x.k === k);
    if (!g) grupos.push(g = { k, subestacion: t.subestacion, departamento: t.departamento, trafos: [] });
    g.trafos.push(t);
  }
  const deptos = valoresUnicos(seleccion, 'departamento');
  const nTptSel = seleccion.filter(t => t.tipoMatricula === 'tpt').length;
  const nTrafosSel = seleccion.length - nTptSel;
  // Los campos siguen visibles mientras se digitan; solo se exige que queden llenos
  const ubicacionManual = seleccion.filter(t => t.ubicacionManual);
  const canContinue = seleccion.length > 0 && ubicacionManual.every(t => t.municipio && t.codigoMunicipio);
  // Al volver al Paso 1, los filtros arrancan en la zona y el departamento del primer trafo fijo elegido
  const primero = seleccion.find(t => t.tipoMatricula === 'normal') || {};

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 1 / 4</div>
        <h2>Selección de transformadores</h2>
        <p>Filtra por zona y departamento y marca subestaciones, o busca transformadores puntuales. Los TPT asociados entran incluidos y se excluyen con su botón punteado. Matrícula, OT, ubicación, SN y potencia salen del inventario de {window.APP_DATA.ots.length} transformadores.</p>
      </div>

      <div className="seg">
        <button type="button" className={modo === 'dep' ? 'on' : ''}
                onClick={() => setState(s => ({ ...s, modoSeleccion: 'dep' }))}>Por zona y departamento</button>
        <button type="button" className={modo === 'trafo' ? 'on' : ''}
                onClick={() => setState(s => ({ ...s, modoSeleccion: 'trafo' }))}>Por transformador</button>
      </div>

      {modo === 'dep'
        ? <SelectorZonaDepartamento seleccionadas={seleccionadas} agregar={agregar} quitar={quitar}
                                    inicial={{ zona: primero.zona, departamento: primero.departamento }}/>
        : <SelectorTransformador seleccionadas={seleccionadas} agregar={agregar}/>}

      <div className="resolved" style={{marginTop:20}}>
        <div className="res-mat" style={{marginBottom: seleccion.length ? 6 : 10}}>
          <div>
            <div style={{fontSize:10.5,letterSpacing:'0.16em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:600}}>Seleccionados</div>
            <div className="big" style={{fontSize:16}}>
              {grupos.length} {grupos.length === 1 ? 'subestación' : 'subestaciones'} · {nTrafosSel} {nTrafosSel === 1 ? 'transformador' : 'transformadores'}{nTptSel > 0 ? ` · ${nTptSel} TPT` : ''}
            </div>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',justifyContent:'flex-end'}}>
            {deptos && <span style={{fontSize:12,color:'var(--ink-soft)'}}>{deptos}</span>}
            {seleccion.length > 0 && (
              <button type="button" className="btn btn-ghost" style={{padding:'5px 10px',fontSize:12}}
                      onClick={() => setState(s => conSeleccion(s, []))}>
                <Icon name="trash" size={12}/> Quitar todo
              </button>
            )}
          </div>
        </div>
        {seleccion.length === 0 ? (
          <div style={{fontSize:13,color:'var(--ink-mute)',fontStyle:'italic'}}>
            Filtra por zona o departamento y marca subestaciones; sus matrículas se agregan solas.
          </div>
        ) : grupos.map(g => (
          <div key={g.k} className="grupo-sub">
            <button type="button" className="grupo-x" title={`Quitar ${g.subestacion}`}
                    onClick={() => quitar(g.trafos.map(t => t.matricula))}>
              <Icon name="x" size={12}/>
            </button>
            <span style={{fontWeight:600,minWidth:150}}>{g.subestacion}</span>
            <span style={{fontSize:11.5,color:'var(--ink-mute)'}}>{g.departamento}</span>
            <span className="mono" style={{fontSize:12,color:'var(--ink-soft)'}}>{g.trafos.map(t => t.matricula).join(' · ')}</span>
          </div>
        ))}
      </div>

      {ubicacionManual.map(t => (
        <div key={t.matricula} style={{marginTop:16}}>
          <div className={`alert ${t.municipio && t.codigoMunicipio ? 'alert-info' : 'alert-warn'}`}>
            <Icon name="alert"/>
            <div>
              <strong>{t.matricula} ({t.subestacion}) no tiene municipio en el inventario.</strong> Ingrésalo con su código DANE para poder continuar.
            </div>
          </div>
          <div className="row-2">
            <div className="field">
              <label>Municipio</label>
              <input type="text" value={t.municipio || ''}
                     onChange={e => actualizar(t.matricula, { municipio: e.target.value.toUpperCase() })}/>
            </div>
            <div className="field">
              <label>Código DANE del municipio</label>
              <input type="text" className="mono" value={t.codigoMunicipio || ''}
                     onChange={e => actualizar(t.matricula, { codigoMunicipio: e.target.value.replace(/\D/g, '') })}/>
            </div>
          </div>
        </div>
      ))}

      <div className="btn-row right">
        <button className="btn btn-primary" disabled={!canContinue} onClick={onNext}>
          Continuar a ítems <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// PASO 3 — DATOS DEL ACTA
// ============================================================================
function Step3Datos({ state, setState, onNext, onBack }) {
  const [errors, setErrors] = useState({});
  const trafos = getTrafosLista(state);
  // SN y MVA de cada trafo: vienen del inventario (RESPALDO, del Paso 1) y se pueden corregir aquí
  const sinDatosTecnicos = trafos.filter(t => !String(t.sn || '').trim() || !(+t.mva > 0));
  const [snAbierto] = useState(() => sinDatosTecnicos.length > 0 || trafos.length <= 3);
  // Se guarda en la selección y en el acta, para que ambas coincidan
  const actualizarTrafo = (matricula, cambios) => setState(s => ({
    ...s,
    seleccion: (s.seleccion || []).map(t => t.matricula === matricula ? { ...t, ...cambios } : t),
    trafosFacturados: (s.trafosFacturados || []).map(t => t.matricula === matricula ? { ...t, ...cambios } : t)
  }));
  const actas = armarActas(trafos);

  const validate = () => {
    const e = {};
    if (!state.fechaActa) e.fechaActa = 'Requerido';
    if (!state.fechaServicioInicio) e.fechaServicioInicio = 'Requerido';
    if (!state.fechaServicioFin) e.fechaServicioFin = 'Requerido';
    if (state.fechaServicioInicio && state.fechaServicioFin && state.fechaServicioFin < state.fechaServicioInicio) {
      e.fechaServicioFin = 'Fin no puede ser anterior al inicio';
    }
    if (sinDatosTecnicos.length > 0) e.trafos = `Falta SN o potencia (mayor que 0) en: ${sinDatosTecnicos.map(t => t.matricula).join(', ')}`;
    for (const f of CAMPOS_CONTRATO) {
      if (f.req && !String(state.contrato[f.key] || '').trim()) e[`c_${f.key}`] = 'Requerido';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = () => { if (validate()) onNext(); };

  // Preview del periodo derivado
  const previewPeriodo = useMemo(() => {
    if (!state.fechaServicioInicio) return null;
    const d = isoToLocalDate(state.fechaServicioInicio);
    return { mes: MESES_LOWER[d.getMonth()], year: d.getFullYear(), periodo: `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` };
  }, [state.fechaServicioInicio]);

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 3 / 4</div>
        <h2>Datos del acta</h2>
        <p>El mes de las actas sale de la fecha de inicio del servicio. El alcance de cada acta se arma solo con sus ítems y las matrículas de sus equipos.</p>
      </div>

      <div className="row-2">
        <div className="field">
          <label htmlFor="fa">Fecha del acta</label>
          <input id="fa" type="date" value={state.fechaActa || ''} onChange={e => setState(s => ({...s, fechaActa: e.target.value}))}/>
          {errors.fechaActa && <span className="field-error">{errors.fechaActa}</span>}
        </div>
        <div className="field">
          <label>Periodo derivado</label>
          <input type="text" disabled value={previewPeriodo ? `${previewPeriodo.mes} de ${previewPeriodo.year}  (${previewPeriodo.periodo})` : '— Selecciona fecha del servicio —'} style={{ background: 'var(--bg)', color: 'var(--ink-soft)' }}/>
          <span className="hint">Calculado automáticamente desde la primera fecha de servicio.</span>
        </div>
      </div>

      <div className="row-2">
        <div className="field">
          <label htmlFor="fsi">Fecha del servicio · inicio</label>
          <input id="fsi" type="date" value={state.fechaServicioInicio || ''} onChange={e => setState(s => ({...s, fechaServicioInicio: e.target.value}))}/>
          {errors.fechaServicioInicio && <span className="field-error">{errors.fechaServicioInicio}</span>}
        </div>
        <div className="field">
          <label htmlFor="fsf">Fecha del servicio · fin</label>
          <input id="fsf" type="date" value={state.fechaServicioFin || ''} onChange={e => setState(s => ({...s, fechaServicioFin: e.target.value}))}/>
          {errors.fechaServicioFin && <span className="field-error">{errors.fechaServicioFin}</span>}
        </div>
      </div>

      <details className="field" open={snAbierto}>
        <summary style={{cursor:'pointer',fontSize:11.5,fontWeight:600,letterSpacing:'0.12em',textTransform:'uppercase',color:'var(--ink-mute)'}}>
          Serial y potencia por transformador ({trafos.length})
        </summary>
        <span className="hint" style={{display:'block',margin:'6px 0 8px'}}>
          Vienen del inventario. Cámbialos solo si el transformador fue reemplazado físicamente.
        </span>
        <div className="items-list" style={{maxHeight:320}}>
          {trafos.map(t => (
            <div key={t.matricula} className="sn-row">
              <div>
                <span className="mono" style={{fontWeight:600}}>{t.matricula}</span>
                <br/><span style={{fontSize:11.5,color:'var(--ink-mute)'}}>{t.subestacion}{t.tipoMatricula === 'tpt' ? ` · TPT de ${t.trafoAsociado} (kVA)` : ''}</span>
              </div>
              <input type="text" className="mono" value={t.sn || ''} placeholder="SN" aria-label={`SN de ${t.matricula}`}
                     onChange={e => actualizarTrafo(t.matricula, { sn: e.target.value })}/>
              <input type="text" className="mono" value={t.mva || ''} placeholder={unidadPotencia(t)} aria-label={`${unidadPotencia(t)} de ${t.matricula}`}
                     onChange={e => actualizarTrafo(t.matricula, { mva: e.target.value })}/>
            </div>
          ))}
        </div>
        {errors.trafos && <span className="field-error">{errors.trafos}</span>}
      </details>

      <div className="field">
        <label>Alcance de cada acta</label>
        <div style={{display:'flex',flexDirection:'column',gap:8}}>
          {actas.map(a => (
            <div key={a.tipo + a.depto} className="resumen-alcance" style={{fontStyle:'normal'}}>
              <span className="mono" style={{fontSize:11,fontWeight:600,color:'var(--ink)'}}>{a.tipo} · {a.depto}</span>
              <br/>{alcanceConEquipos(generarAlcancePropuesto(a.trafos, TIPO_ALCANCE), a.trafos)}
            </div>
          ))}
        </div>
        <span className="hint">Frases de los ítems de cada acta, seguidas de la matrícula, el SN y la potencia de cada equipo.</span>
      </div>

      <div className="resumen-section" style={{ marginTop: 28, marginBottom: 0 }}>
        <h3>Datos del contrato y firmante</h3>
        <p style={{ margin: '0 0 14px', fontSize: 12.5, color: 'var(--ink-mute)', fontStyle: 'italic' }}>
          Van al encabezado y a las firmas de las dos actas (CIDET y CDM). Se guardan en este navegador para las próximas actas.
          La reserva presupuestal puede quedar vacía si se diligencia a mano.
        </p>
        <div className="row-3">
          {CAMPOS_CONTRATO.map(f => (
            <div key={f.key} className="field" style={f.key === 'proveedor' ? { gridColumn: '1 / -1' } : {}}>
              <label htmlFor={`c-${f.key}`}>{f.label}</label>
              <input id={`c-${f.key}`} type="text" className={f.mono ? 'mono' : ''}
                     value={state.contrato[f.key] || ''}
                     onChange={e => { const v = e.target.value; setState(s => ({ ...s, contrato: { ...s.contrato, [f.key]: v } })); }}/>
              {errors[`c_${f.key}`] && <span className="field-error">{errors[`c_${f.key}`]}</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" onClick={submit}>Continuar <Icon name="arrow-right"/></button>
      </div>
    </div>
  );
}

// ============================================================================
// PASO 2 — ÍTEMS POR TRANSFORMADOR
// ============================================================================
// Cada trafo llega con sus ítems por defecto (ITEMS_POR_DEFECTO + reglas de normalizarActa) y
// aquí se ajusta matrícula por matrícula, o en bloque con "Agregar a todos" / "Quitar de todos".
function Step2Items({ state, setState, onNext, onBack }) {
  const trafos = getTrafosLista(state);
  const total = calcularTotalActa(state);
  const filas = trafos.reduce((n, t) => n + (t.items || []).length, 0);
  const manuales = window.APP_DATA.catalogo.filter(c => !ITEMS_AUTOMATICOS.includes(c.id));
  const [itemMasivo, setItemMasivo] = useState(String(manuales[0].id));
  const tieneItem = t => (t.items || []).some(it => it.id === +itemMasivo);
  const enTodos = trafos.length > 0 && trafos.every(tieneItem);
  const enAlguno = trafos.some(tieneItem);

  const aplicarATodos = agregar => setState(s => ({
    ...s,
    trafosFacturados: normalizarActa((s.trafosFacturados || []).map(t => {
      const items = t.items || [];
      const id = +itemMasivo;
      if (!agregar) return { ...t, items: items.filter(it => it.id !== id) };
      return items.some(it => it.id === id) ? t : { ...t, items: [...items, itemDelCatalogo(id, 1)] };
    }))
  }));

  const valido = trafos.length > 0
    && trafos.every(t => (t.items || []).length > 0 && (t.items || []).every(it => Number(it.qty) > 0));

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 2 / 4</div>
        <h2>Ítems por transformador</h2>
        <p>Cada transformador arranca con __SGM_DATO_52__, __SGM_DATO_62__ y __SGM_DATO_49__. Mano de obra y __SGM_DATO_50__ se calculan solos (una muestra por cada físico-químico o cromatografía) y el transporte se cobra una vez por subestación. Ajusta cada matrícula o aplica un ítem a todas.</p>
      </div>

      <div className="masivo">
        <div className="field" style={{marginBottom:0,flex:1,minWidth:220}}>
          <label htmlFor="item-masivo">Ítem para todos los transformadores</label>
          <select id="item-masivo" value={itemMasivo} onChange={e => setItemMasivo(e.target.value)}>
            {manuales.map(c => (
              <option key={c.id} value={c.id}>{c.id}. {c.desc.length > 70 ? `${c.desc.slice(0, 70)}…` : c.desc}</option>
            ))}
          </select>
        </div>
        <button type="button" className="btn btn-ghost" disabled={enTodos} onClick={() => aplicarATodos(true)}>
          <Icon name="plus" size={13}/> Agregar a todos
        </button>
        <button type="button" className="btn btn-ghost" disabled={!enAlguno} onClick={() => aplicarATodos(false)}>
          <Icon name="trash" size={13}/> Quitar de todos
        </button>
      </div>

      <EditorTrafos state={state} setState={setState}/>

      <div className="resumen-total-banner" style={{marginTop:20}}>
        <div>
          <div className="lbl">Total sin IVA</div>
          <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 2 }}>
            {trafos.length} transformador(es) · {filas} fila(s) en la tabla del Word
          </div>
        </div>
        <div className="val">$ {formatCOP(total)}</div>
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" disabled={!valido} onClick={onNext}>
          Continuar a datos del acta <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 4 — RESUMEN Y DESCARGA
// ============================================================================
// ============================================================================
// COMPONENTES PARA EDICIÓN EN STEP 4 (multi-trafo, multi-item)
// ============================================================================

// Selector de transformadores embebido — para agregar trafos al acta desde Step 4.
// Bloquea matrículas que ya están en el acta (existingMatriculas) marcándolas como "YA EN EL ACTA".
function TrafoSelectorEmbed({ existingMatriculas, onAdd, onCancel }) {
  const [search, setSearch] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const matches = useMemo(() => {
    const q = normalize(search);
    // Solo trafos fijos: RESPALDO y móviles piden ubicación manual y se agregan en el Paso 1
    const all = window.APP_DATA.ots.filter(o => (o.tipo || 'normal') === 'normal');
    if (!q) return all.slice(0, 30);
    return all.filter(o =>
      normalize(o.matricula).includes(q) ||
      (o.subestacion && normalize(o.subestacion).includes(q)) ||
      (o.municipio && normalize(o.municipio).includes(q))
    ).slice(0, 30);
  }, [search]);

  const onKey = (e) => {
    if (matches.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => Math.min(i+1, matches.length-1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => Math.max(i-1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const m = matches[activeIdx];
      if (m && !existingMatriculas.includes(m.matricula)) onAdd(m);
    } else if (e.key === 'Escape') onCancel();
  };

  return (
    <div style={{
      marginTop: 12, padding: '14px 16px',
      background: '#F0F5FA', border: '1px solid #B8D2E5', borderRadius: 6
    }}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
        <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--accent)',fontWeight:700}}>
          Agregar transformador al acta
        </div>
        <button onClick={onCancel} type="button"
                style={{background:'transparent',border:'none',color:'var(--ink-mute)',cursor:'pointer',padding:4,borderRadius:4,display:'flex'}}>
          <Icon name="x" size={14}/>
        </button>
      </div>

      <div className="typeahead">
        <input type="text" className="mono"
               placeholder="Buscar matrícula, subestación o municipio..."
               value={search} autoFocus
               onChange={e => { setSearch(e.target.value); setActiveIdx(0); }}
               onKeyDown={onKey}/>
        <div className="typeahead-list" style={{position:'static',marginTop:6,maxHeight:280}}>
          {matches.length === 0 ? (
            <div className="typeahead-empty">Ningún transformador coincide.</div>
          ) : matches.map((m, i) => {
            const yaEnActa = existingMatriculas.includes(m.matricula);
            return (
              <div key={m.matricula}
                   className={`typeahead-item ${i === activeIdx ? 'is-active' : ''}`}
                   style={yaEnActa ? {opacity:0.5,cursor:'not-allowed'} : {}}
                   onMouseEnter={() => setActiveIdx(i)}
                   onMouseDown={e => { e.preventDefault(); if (!yaEnActa) onAdd(m); }}>
                <span className="ta-mat">{m.matricula}</span>
                <span className="ta-sub">{m.subestacion} · {m.zona} · {m.departamento} · {m.municipio || '—'}</span>
                {yaEnActa && (
                  <span style={{marginLeft:8,padding:'1px 6px',background:'#E5DDC9',color:'#7A6D52',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>
                    YA EN EL ACTA
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{marginTop:8,fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic'}}>
        Selecciona un transformador para agregarlo al acta. RESPALDO y trafos móviles se agregan en el Paso 1, donde se digita su ubicación.
      </div>
    </div>
  );
}

// Selector de ítems embebido — para agregar ítems a un trafo desde Step 4.
// Si el ítem ya está en ese trafo, suma 1 a la cantidad existente (mismo comportamiento Applus).
function ItemSelectorEmbed({ existingIds, onAdd, onCancel }) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = normalize(search);
    // Mano de obra, material y transporte los calcula el generador
    const catalogo = window.APP_DATA.catalogo.filter(it => !ITEMS_AUTOMATICOS.includes(it.id));
    if (!q) return catalogo;
    return catalogo.filter(it =>
      normalize(it.desc).includes(q) ||
      String(it.id).includes(q) ||
      normalize(it.unidad || '').includes(q)
    );
  }, [search]);

  return (
    <div style={{
      marginTop: 12, padding: '14px 16px',
      background: '#FEFAF0', border: '1px solid #F0DDA0', borderRadius: 6
    }}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
        <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--accent-2)',fontWeight:700}}>
          Agregar ítem al transformador
        </div>
        <button onClick={onCancel} type="button"
                style={{background:'transparent',border:'none',color:'var(--ink-mute)',cursor:'pointer',padding:4,borderRadius:4,display:'flex'}}>
          <Icon name="x" size={14}/>
        </button>
      </div>

      <div className="items-search" style={{marginBottom:10}}>
        <Icon name="search"/>
        <input type="text" placeholder="Buscar ítem por descripción, código o unidad..."
               value={search} autoFocus
               onChange={e => setSearch(e.target.value)}/>
      </div>

      <div className="items-list" style={{maxHeight:260,overflowY:'auto'}}>
        {filtered.length === 0 ? (
          <div className="selected-empty">Ningún ítem coincide.</div>
        ) : filtered.map(it => {
          const yaFacturado = existingIds.includes(it.id);
          return (
            <div key={it.id} className="item-row" style={yaFacturado ? {opacity: 0.7} : {}}>
              <div className="item-id">{it.id}</div>
              <div className="item-desc">
                {it.desc}
                {yaFacturado && (
                  <span style={{marginLeft:6,padding:'1px 6px',background:'#E5DDC9',color:'#7A6D52',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>
                    YA FACTURADO
                  </span>
                )}
              </div>
              <div className="item-unidad">{it.unidad}</div>
              <div className="item-precio">$ {formatPrecio(it.precio)}</div>
              <div className="item-action">
                <button onClick={() => onAdd(it)} type="button">
                  <Icon name="plus" size={12}/> {yaFacturado ? 'Sumar 1' : 'Agregar'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{marginTop:8,fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic'}}>
        Selecciona un ítem para agregarlo. Si ya está facturado en este trafo, sumará 1 a la cantidad existente. Mano de obra, __SGM_DATO_50__ y transporte se calculan solos.
      </div>
    </div>
  );
}

// Modal de confirmación para acciones destructivas (eliminar trafo)
function ConfirmModal({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, danger }) {
  return (
    <div onClick={onCancel} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1100,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'#fff',borderRadius:10,maxWidth:480,width:'100%',
        boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'24px 28px 18px',borderBottom:'1px solid var(--line)'}}>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:20,fontWeight:500,letterSpacing:'-0.01em',margin:0,color:'var(--ink)'}}>
            {title}
          </h2>
          <div style={{margin:'10px 0 0',color:'var(--ink-soft)',fontSize:13.5,lineHeight:1.55}}>
            {message}
          </div>
        </div>
        <div style={{padding:'16px 28px 22px',display:'flex',justifyContent:'flex-end',gap:10}}>
          <button className="btn btn-ghost" type="button" onClick={onCancel}>
            {cancelLabel || 'Cancelar'}
          </button>
          <button type="button" onClick={onConfirm}
                  className={danger ? 'btn' : 'btn btn-primary'}
                  style={danger ? {background:'#B23A3A',color:'#fff',border:'none'} : {}}>
            <Icon name={danger ? 'trash' : 'check'}/> {confirmLabel || 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// EDICIÓN DE TRANSFORMADORES E ÍTEMS (pasos 2 y 4)
// ============================================================================
// Toda modificación pasa por normalizarActa: mano de obra y material siguen el número de
// muestras y el transporte queda una sola vez por subestación.
function EditorTrafos({ state, setState }) {
  const [selectorAbierto, setSelectorAbierto] = useState(null); // matrícula con el selector de ítems abierto
  const [porEliminar, setPorEliminar] = useState(null);         // matrícula pendiente de confirmar eliminación
  const [showAddTrafo, setShowAddTrafo] = useState(false);

  const trafos = getTrafosLista(state);
  const isMulti = trafos.length > 1;
  const totalFilas = trafos.reduce((n, t) => n + (t.items || []).length, 0);
  const subtotalDe = t => (t.items || []).reduce((s, it) => s + Math.round(it.precio * Number(it.qty || 0)), 0);
  const trafoPorEliminar = trafos.find(t => t.matricula === porEliminar);

  const editarItems = (matricula, fn) => setState(s => ({
    ...s,
    trafosFacturados: normalizarActa((s.trafosFacturados || []).map(t =>
      t.matricula === matricula ? { ...t, items: fn(t.items || []) } : t))
  }));

  // Mano de obra o material editados a mano dejan de seguir el número de muestras
  const updateItemQty = (matricula, itemId, qty) => editarItems(matricula, items =>
    items.map(it => it.id === itemId
      ? { ...it, qty, ...(ITEMS_POR_MUESTRA.includes(itemId) ? { manual: true } : {}) }
      : it));
  const restaurarAutomatico = (matricula, itemId) => editarItems(matricula, items =>
    items.map(it => it.id === itemId ? { ...it, manual: false } : it));
  const removeItem = (matricula, itemId) => editarItems(matricula, items => items.filter(it => it.id !== itemId));
  // Si el ítem ya está en ese trafo, suma 1 a la cantidad
  const addItemToTrafo = (matricula, catItem) => {
    editarItems(matricula, items => items.some(it => it.id === catItem.id)
      ? items.map(it => it.id === catItem.id ? { ...it, qty: Number(it.qty) + 1 } : it)
      : [...items, itemDelCatalogo(catItem.id, 1)]);
    setSelectorAbierto(null);
  };

  // Quitar o agregar un trafo también actualiza la selección del Paso 1
  const removeTrafo = matricula => {
    setState(s => ({
      ...s,
      trafosFacturados: normalizarActa((s.trafosFacturados || []).filter(t => t.matricula !== matricula)),
      seleccion: (s.seleccion || []).filter(t => t.matricula !== matricula)
    }));
    setPorEliminar(null);
  };
  const addTrafoFromCatalog = ot => {
    setState(s => {
      const actual = s.seleccion || [];
      const seleccion = [...actual, ...equiposDe(ot).filter(e => !actual.some(x => x.matricula === e.matricula))];
      return { ...s, seleccion, trafosFacturados: sincronizarActa(seleccion, s.trafosFacturados) };
    });
    setShowAddTrafo(false);
  };

  return (
    <div style={{display:'flex',flexDirection:'column',gap:10}}>
      <div style={{padding:'10px 14px',background:'var(--bg)',border:'1px dashed var(--line)',borderRadius:6,fontSize:12.5,color:'var(--ink-soft)',fontStyle:'italic'}}>
        {isMulti
          ? <>Esta acta cubre <strong>{trafos.length} transformadores</strong>. La tabla del Word tendrá <strong>{totalFilas} fila{totalFilas !== 1 ? 's' : ''}</strong> en total.</>
          : 'Puedes editar cantidades, eliminar o agregar ítems, o agregar otro transformador al acta.'}
      </div>

      {trafos.map((t, trafoIdx) => {
        const muestras = contarMuestras(t.items);
        const existingIds = (t.items || []).map(it => it.id);
        const tieneItemsInvalidos = (t.items || []).some(it => !(Number(it.qty) > 0));
        return (
          <div key={t.matricula} style={{padding:'14px 16px',background:'#fff',border:'1px solid var(--line)',borderRadius:6}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10,marginBottom:10}}>
              <div style={{flex:1}}>
                <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                  {isMulti && <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--accent)',fontSize:13.5}}>{trafoIdx+1}.</span>}
                  <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,fontSize:13.5}}>{t.matricula}</span>
                  {t.tipoMatricula === 'tpt' && <span className="tag-tpt">TPT · asociado a {t.trafoAsociado}</span>}
                  <span style={{padding:'2px 8px',background:'var(--accent-2)',color:'#fff',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>
                    OT {t.ot}
                  </span>
                  {t.sn && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>SN {t.sn}</span>}
                  {t.mva && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>{t.mva} {unidadPotencia(t)}</span>}
                </div>
                <div style={{fontSize:11.5,color:'var(--ink-mute)',marginTop:3}}>
                  {t.subestacion} · {t.zona} · {t.departamento} · {t.municipio || '—'} {t.codigoMunicipio ? `(${t.codigoMunicipio})` : ''}
                </div>
              </div>
              <div style={{display:'flex',alignItems:'center',gap:10}}>
                <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--ink)',fontSize:14}}>$ {formatCOP(subtotalDe(t))}</span>
                {isMulti && (
                  <button onClick={() => setPorEliminar(t.matricula)} type="button"
                          title="Eliminar este transformador del acta"
                          style={{background:'transparent',border:'1px solid #E5C9C9',color:'#B23A3A',cursor:'pointer',padding:'5px 9px',borderRadius:5,display:'flex',alignItems:'center',gap:4,fontSize:11.5,fontWeight:600}}>
                    <Icon name="trash" size={12}/> Eliminar
                  </button>
                )}
              </div>
            </div>

            {(t.items || []).length === 0 ? (
              <div style={{padding:'14px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:5,color:'#9B3A3A',fontSize:12,fontStyle:'italic'}}>
                Este transformador no tiene ítems facturados. Agrega al menos uno para poder generar el acta.
              </div>
            ) : (
              <div className="selected-table" style={{borderTop:'1px dashed var(--line)',paddingTop:10}}>
                <div className="selected-head">
                  <div>ID</div>
                  <div>Descripción</div>
                  <div style={{textAlign:'center'}}>Cantidad</div>
                  <div style={{textAlign:'right'}}>Precio Unit.</div>
                  <div style={{textAlign:'right'}}>Subtotal</div>
                  <div></div>
                </div>
                {(t.items || []).map(it => {
                  const qtyNum = Number(it.qty);
                  const qtyValido = qtyNum > 0;
                  const sub = Math.round(it.precio * (qtyNum || 0));
                  const esTransporte = it.id === ITEM_TRANSPORTE;
                  const porMuestra = ITEMS_POR_MUESTRA.includes(it.id);
                  return (
                    <div key={it.id} className="selected-row" style={!qtyValido ? {background:'#FFF6F6'} : {}}>
                      <div className="sel-id" data-label="ID"># {it.id}</div>
                      <div className="sel-desc" data-label="Descripción">
                        {it.desc}
                        <br/><span style={{color:'var(--ink-mute)',fontSize:11.5}}>
                          {esTransporte ? 'Automático · una vez por subestación'
                            : porMuestra ? (it.manual
                                ? <>Cantidad fijada a mano · <button type="button" className="link-btn" onClick={() => restaurarAutomatico(t.matricula, it.id)}>volver a automático ({muestras})</button></>
                                : `Automático · ${muestras} ${muestras === 1 ? 'muestra' : 'muestras'} (físico-químico + cromatografía)`)
                            : `${it.unidad} · $ ${formatPrecio(it.precio)} c/u`}
                        </span>
                      </div>
                      <div data-label="Cantidad">
                        {esTransporte
                          ? <div className="mono" style={{textAlign:'center'}}>1</div>
                          : <input type="number" min="0" step="any" value={it.qty}
                                   onChange={e => updateItemQty(t.matricula, it.id, e.target.value === '' ? '' : Number(e.target.value))}/>}
                      </div>
                      <div className="sel-precio" data-label="Precio">$ {formatPrecio(it.precio)}</div>
                      <div className="sel-sub" data-label="Subtotal">$ {formatCOP(sub)}</div>
                      <div className="sel-remove" data-label="">
                        {esTransporte || porMuestra ? (
                          <span title="Ítem automático" style={{display:'flex',justifyContent:'center',color:'var(--ink-mute)'}}>
                            <Icon name="lock" size={13}/>
                          </span>
                        ) : (
                          <button onClick={() => removeItem(t.matricula, it.id)} type="button" title="Eliminar este ítem">
                            <Icon name="trash" size={14}/>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {selectorAbierto === t.matricula ? (
              <ItemSelectorEmbed
                existingIds={existingIds}
                onAdd={(catItem) => addItemToTrafo(t.matricula, catItem)}
                onCancel={() => setSelectorAbierto(null)}
              />
            ) : (
              <div style={{marginTop:10,display:'flex',justifyContent:'flex-end'}}>
                <button onClick={() => setSelectorAbierto(t.matricula)} type="button"
                        className="btn btn-ghost"
                        style={{padding:'6px 12px',fontSize:12,borderColor:'var(--accent-2)',color:'var(--accent-2)'}}>
                  <Icon name="plus" size={12}/> Agregar ítem a {t.matricula}
                </button>
              </div>
            )}

            {tieneItemsInvalidos && (
              <div style={{marginTop:8,padding:'8px 12px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:4,color:'#9B3A3A',fontSize:11.5}}>
                Hay ítems con cantidad inválida (debe ser mayor que 0). Corrige antes de continuar.
              </div>
            )}
          </div>
        );
      })}

      {showAddTrafo ? (
        <TrafoSelectorEmbed
          existingMatriculas={trafos.map(t => t.matricula)}
          onAdd={addTrafoFromCatalog}
          onCancel={() => setShowAddTrafo(false)}
        />
      ) : (
        <div style={{marginTop:4,display:'flex',justifyContent:'center'}}>
          <button onClick={() => setShowAddTrafo(true)} type="button"
                  className="btn btn-ghost"
                  style={{padding:'8px 16px',fontSize:12.5,borderColor:'var(--accent)',color:'var(--accent)',borderStyle:'dashed'}}>
            <Icon name="plus" size={13}/> Agregar transformador al acta
          </button>
        </div>
      )}

      {trafoPorEliminar && (
        <ConfirmModal
          title="Eliminar transformador del acta"
          message={
            <span>
              ¿Estás seguro de eliminar el transformador <strong>{trafoPorEliminar.matricula}</strong> ({trafoPorEliminar.subestacion || '—'}) y sus <strong>{(trafoPorEliminar.items || []).length} ítem(s)</strong> facturados?
              <br/><br/>
              Esta acción no se puede deshacer. El total del acta se reducirá en <strong>$ {formatCOP(subtotalDe(trafoPorEliminar))}</strong>
              {(trafoPorEliminar.items || []).some(it => it.id === ITEM_TRANSPORTE) && ' (el transporte de la subestación pasa a otro trafo de la misma subestación, si queda alguno)'}.
            </span>
          }
          confirmLabel="Sí, eliminar"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => removeTrafo(trafoPorEliminar.matricula)}
          onCancel={() => setPorEliminar(null)}
        />
      )}
    </div>
  );
}

function Step4Resumen({ state, setState, onBack, onReset }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [generated, setGenerated] = useState(null); // { archivos: [{ nombre, docx, xlsx, total }], zipBlob, zipNombre }

  const trafosLista = getTrafosLista(state);
  const isMulti = trafosLista.length > 1;
  const total = calcularTotalActa(state);
  const actas = armarActas(trafosLista);
  const inicio = isoToLocalDate(state.fechaServicioInicio);
  const mes = MESES[inicio.getMonth()].toUpperCase();
  const anio = inicio.getFullYear();
  const periodoStr = `${anio}-${String(inicio.getMonth()+1).padStart(2,'0')}`;

  // Validación: cada trafo debe tener al menos 1 ítem y todas las cantidades > 0
  const tieneItemsValidos = trafosLista.length > 0
    && trafosLista.every(t => (t.items || []).length > 0)
    && trafosLista.every(t => (t.items || []).every(it => Number(it.qty) > 0));

  const handleGenerate = async () => {
    setGenerating(true); setError(null); setGenerated(null);
    try {
      if (typeof JSZip === 'undefined') {
        throw new Error('JSZip no se cargó. Verifica tu conexión a internet o recarga la página.');
      }
      if (typeof XLSX === 'undefined') {
        throw new Error('SheetJS (XLSX) no se cargó. Verifica tu conexión a internet o recarga la página.');
      }
      const fechaActaDDMMYYYY = isoToDDMMYYYY(state.fechaActa);
      const fechaServicioDDMMYYYY = `${isoToDDMMYYYY(state.fechaServicioInicio)} - ${isoToDDMMYYYY(state.fechaServicioFin)}`;
      const archivos = [];
      for (const a of actas) {
        const nombre = sanitizeFilename(nombreActa(a.tipo, a.depto, mes, anio));
        const trafosActa = a.trafos.map(t => ({ ...t, items: t.items.map(i => ({ ...i, qty: Number(i.qty) })) }));
        const p = trafosActa[0];
        const alcance = generarAlcancePropuesto(trafosActa, TIPO_ALCANCE);
        const payload = {
          matricula: p.matricula, subestacion: p.subestacion, zona: p.zona, departamento: p.departamento,
          ot: p.ot, municipio: p.municipio, codigoMunicipio: p.codigoMunicipio, sn: p.sn, mva: p.mva,
          alcanceLibre: alcance, fechaActaDDMMYYYY, fechaServicioDDMMYYYY,
          items: p.items, trafosFacturados: trafosActa,
          alcanceFinal: alcanceConEquipos(alcance, trafosActa),
          tipoActa: `${a.tipo} · ${TIPOS_ACTA[a.tipo].etiqueta}`, periodoStr, contrato: state.contrato
        };
        const { blob: docx } = await generateDocx(payload);
        const xlsx = generateXLSX(payload);
        archivos.push({ nombre, docx, xlsx, total: a.total });
      }
      // Un solo .zip: los navegadores suelen bloquear varias descargas seguidas
      const zip = new JSZip();
      archivos.forEach(f => { zip.file(`${f.nombre}.docx`, f.docx); zip.file(`${f.nombre}.xlsx`, f.xlsx); });
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipNombre = `ACTAS UT CIDET CDM ${mes} ${anio}.zip`;
      downloadBlob(zipBlob, zipNombre);
      setGenerated({ archivos, zipBlob, zipNombre });
    } catch (e) {
      console.error('Error al generar las actas:', e);
      setError(e.message || 'Error desconocido al generar las actas.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 4 / 4</div>
        <h2>Resumen, edición y generación</h2>
        <p>Revisa cada trafo y sus ítems. Al generar salen dos actas por departamento, CIDET (análisis) y CDM (toma de muestras), en Word y Excel dentro de un solo .zip.</p>
      </div>

      <div className="resumen-section">
        <h3>{isMulti ? `Transformadores (${trafosLista.length})` : 'Transformador y ítems facturados'}</h3>
        <EditorTrafos state={state} setState={setState}/>
      </div>

      <div className="resumen-section">
        <h3>Actas a generar ({actas.length})</h3>
        <div style={{border:'1px solid var(--line)',borderRadius:8,background:'#fff'}}>
          {actas.map((a, i) => (
            <div key={a.tipo + a.depto} style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',padding:'10px 14px',borderTop: i ? '1px solid var(--line-soft)' : 'none'}}>
              <div style={{flex:1,minWidth:220}}>
                <div style={{fontWeight:600,fontSize:13}}>{nombreActa(a.tipo, a.depto, mes, anio)}</div>
                <div style={{fontSize:11.5,color:'var(--ink-mute)'}}>{TIPOS_ACTA[a.tipo].etiqueta} · {a.trafos.length} equipo(s) · {a.filas} filas</div>
              </div>
              <div className="mono" style={{fontWeight:600}}>$ {formatCOP(a.total)}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="resumen-section">
        <h3>Fechas y periodo</h3>
        <dl className="resumen-grid">
          <dt>Fecha del acta</dt><dd>{isoToDDMMYYYY(state.fechaActa)}</dd>
          <dt>Periodo facturado</dt><dd>{isoToDDMMYYYY(state.fechaServicioInicio)} - {isoToDDMMYYYY(state.fechaServicioFin)}</dd>
          <dt>Mes de las actas</dt><dd>{mes} {anio}</dd>
        </dl>
      </div>

      <div className="resumen-section">
        <h3>Contrato</h3>
        <dl className="resumen-grid">
          <dt>Proveedor</dt><dd>{state.contrato.proveedor}</dd>
          <dt>Contrato / Pedido</dt><dd>{state.contrato.contrato} / {state.contrato.pedido}</dd>
          <dt>Reserva presupuestal</dt><dd>{state.contrato.reserva || '— en blanco —'}</dd>
          <dt>Firmante contratista</dt><dd>{state.contrato.firmanteNombre ? `${state.contrato.firmanteNombre} · CC ${state.contrato.firmanteCC || '—'}` : '— en blanco —'}</dd>
        </dl>
      </div>

      <div className="resumen-total-banner">
        <div>
          <div className="lbl">Total facturado SIN IVA</div>
          <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 2 }}>
            {actas.length} acta(s) · {trafosLista.length} transformador(es)
          </div>
        </div>
        <div className="val">$ {formatCOP(total)}</div>
      </div>

      {error && (
        <div className="alert alert-error">
          <Icon name="alert"/>
          <div><strong>Error al generar:</strong> {error}</div>
        </div>
      )}

      {generated && (
        <div className="alert alert-success" style={{flexDirection:'column',alignItems:'stretch',gap:12}}>
          <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
            <Icon name="check"/>
            <div>
              <strong>Actas generadas.</strong> Se descargó {generated.zipNombre} con {generated.archivos.length * 2} archivos.
              <div style={{fontSize:11.5,marginTop:6,opacity:0.85,lineHeight:1.5}}>
                Si el navegador no lo descargó, usa los botones de abajo.
              </div>
            </div>
          </div>
          <div>
            <button className="btn btn-primary" type="button" onClick={() => downloadBlob(generated.zipBlob, generated.zipNombre)}>
              <Icon name="download"/> Descargar todo (.zip)
            </button>
          </div>
          {generated.archivos.map(f => (
            <div key={f.nombre} style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
              <span style={{flex:1,minWidth:220,fontSize:12.5}}>{f.nombre} · $ {formatCOP(f.total)}</span>
              <button className="btn btn-ghost" type="button" style={{padding:'5px 10px',fontSize:12}} onClick={() => downloadBlob(f.docx, `${f.nombre}.docx`)}>
                <Icon name="doc" size={13}/> Word
              </button>
              <button className="btn btn-ghost" type="button" style={{padding:'5px 10px',fontSize:12}} onClick={() => downloadBlob(f.xlsx, `${f.nombre}.xlsx`)}>
                <Icon name="sheet" size={13}/> Excel
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {!tieneItemsValidos && !generated && (
            <span style={{fontSize:11.5,color:'#9B3A3A',fontStyle:'italic'}}>
              Revisa ítems y cantidades antes de generar
            </span>
          )}
          {generated && <button className="btn btn-ghost" onClick={onReset}>Nueva acta</button>}
          <button className="btn btn-primary" disabled={generating || !tieneItemsValidos || actas.length === 0} onClick={handleGenerate}>
            {generating ? 'Generando...' : <><Icon name="sparkle"/> {generated ? 'Generar de nuevo' : `Generar ${actas.length} actas`}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// APP
// ============================================================================
const initialState = () => ({
  // Paso 1: modo de selección y transformadores elegidos (sin ítems)
  modoSeleccion: 'dep',
  seleccion: [],
  // datos
  fechaActa: '', fechaServicioInicio: '', fechaServicioFin: '',
  // trafosFacturados[]: trafos del acta con sus ítems (se sincroniza con la selección del Paso 1)
  trafosFacturados: [],
  // datos del contratista (persisten entre actas en este navegador)
  contrato: loadContrato()
});

function App() {
  const [step, setStep] = useState(1);
  const [completed, setCompleted] = useState([]);
  const [state, setState] = useState(initialState());

  // Recordar los datos del contrato para la próxima acta
  useEffect(() => {
    try { localStorage.setItem(CONTRATO_STORAGE_KEY, JSON.stringify(state.contrato)); } catch (e) {}
  }, [state.contrato]);

  const markCompleted = id => setCompleted(c => c.includes(id) ? c : [...c, id]);

  const reset = () => {
    setState(initialState());
    setStep(1);
    setCompleted([]);
  };

  return (
    <div className="container">
      <Header contrato={state.contrato}/>
      <Stepper current={step} completed={completed} onJump={setStep}/>
      {step === 1 && <Step1Seleccion state={state} setState={setState} onNext={() => { markCompleted(1); setStep(2); }}/>}
      {step === 2 && <Step2Items state={state} setState={setState} onNext={() => { markCompleted(2); setStep(3); }} onBack={() => setStep(1)}/>}
      {step === 3 && <Step3Datos state={state} setState={setState} onNext={() => { markCompleted(3); setStep(4); }} onBack={() => setStep(2)}/>}
      {step === 4 && <Step4Resumen state={state} setState={setState} onBack={() => setStep(3)} onReset={reset}/>}

      <div className="footer-note">
        <div>Generador local · No se envía nada a la red · Toda la lógica corre en este navegador</div>
        <div style={{marginTop:6}}>Contrato <span className="footer-name">{state.contrato.contrato || '—'}</span> · {window.APP_DATA.catalogo.length} ítems de análisis de aceite · {window.APP_DATA.ots.length} matrículas indexadas · {window.APP_DATA.tpts.length} TPT asociados · Plantilla AFINIA preservada</div>
        <div style={{marginTop:4,fontSize:11,opacity:0.75}}>Los transformadores móviles y RESPALDO permiten editar ubicación libremente; los fijos arrastran todo automáticamente.</div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);


