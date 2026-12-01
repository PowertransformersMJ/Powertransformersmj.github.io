
/* eslint-disable */
// ============================================================================
// Generador de Acta de Conciliación de Acción · suministro de accesorios
// Contrato 4125000143 · CONSORCIO PLS - RCO ↔ AFINIA (CARIBEMAR DE LA COSTA S.A.S. E.S.P.)
// Fuente de los datos contractuales: comunicación de aceptación de oferta 4125000143
// (consecutivo __SGM_DATO_01__ del __SGM_DATO_13__). Formato del Word, datos administrativos y firmante: acta
// modelo real PLS-RCO de __SGM_DATO_18__ (zona __SGM_DATO_55__). Arquitectura conservada del generador
// anterior: React 18 UMD + Babel standalone + JSZip + SheetJS, todo corre en el navegador.
// ============================================================================
const { useState, useMemo, useEffect, useRef, useCallback } = React;

const CONTRATO = window.APP_DATA.contrato;
const CATALOGO = window.APP_DATA.catalogo;
const OTS = window.APP_DATA.ots;
const SUBESTACIONES = window.APP_DATA.subestacionesCatalogo || [];

// ============================================================================
// CONSTANTES
// ============================================================================
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_LOWER = MESES.map(m => m.toLowerCase());
const PENDIENTE = 'PENDIENTE';

// Procedencia de las OT: inventario de matrículas/OT (210) conservado byte a byte del generador anterior.
// Las 5 OT del acta modelo PLS-RCO (__SGM_DATO_19__) coinciden con él. Se precargan y son editables.
const OT_NOTA_FUENTE = "OT del inventario de transformadores (las del acta modelo PLS-RCO de __SGM_DATO_18__ coinciden con este inventario). Edítala si el suministro se imputa a otra OT.";

// Frase de alcance por ítem del catálogo (ids 1–25). Estilo del acta modelo PLS-RCO: los 4 tipos de motoventilador
// se agrupan en "__SGM_DATO_24__"; "__SGM_DATO_30__"; "__SGM_DATO_31__".
const ALCANCE_FRASES = {
  1:  "__SGM_DATO_22__",
  2:  "__SGM_DATO_23__",
  3:  "__SGM_DATO_24__",
  4:  "__SGM_DATO_24__",
  5:  "__SGM_DATO_24__",
  6:  "__SGM_DATO_24__",
  7:  "__SGM_DATO_25__",
  8:  "__SGM_DATO_26__",
  9:  "__SGM_DATO_27__",
  10: "__SGM_DATO_28__",  // literal del PDF: "__SGM_DATO_46__" (con espacio)
  11: "__SGM_DATO_29__",
  12: "__SGM_DATO_30__",
  13: "__SGM_DATO_31__",
  14: "__SGM_DATO_32__",
  15: "__SGM_DATO_33__",
  16: "__SGM_DATO_34__",
  17: "__SGM_DATO_35__",
  18: "__SGM_DATO_36__",
  19: "__SGM_DATO_37__",
  20: "__SGM_DATO_38__",
  21: "__SGM_DATO_39__",
  22: "__SGM_DATO_40__",
  23: "__SGM_DATO_41__",
  24: "__SGM_DATO_42__",
  25: "__SGM_DATO_43__"
};

// Datos administrativos del acta: no figuran en la comunicación de aceptación; se tomaron del acta modelo
// PLS-RCO (__SGM_DATO_18__). Se precargan desde APP_DATA.contrato y son editables en el Paso 3 (solo memoria).
const CAMPOS_ADMIN = [
  { key: 'nit',                 id: 'nit',        label: 'NIT' },
  { key: 'codigoProveedor',     id: 'codprov',    label: 'Código proveedor' },
  { key: 'centroCosto',         id: 'ceco',       label: 'Centro de costo' },
  { key: 'reservaPresupuestal', id: 'reserva',    label: 'Reserva presupuestal' },
  { key: 'cuentaContable',      id: 'cuenta',     label: 'Cuenta contable' },
  { key: 'firmanteNombre',      id: 'firmante',   label: 'Responsable contratista · nombre' },
  { key: 'firmanteCc',          id: 'ccfirmante', label: 'Responsable contratista · CC' }
];

// ============================================================================
// HELPERS · NÚMEROS Y DINERO (centavos enteros, formato manual es-CO)
// ============================================================================
const pad2 = n => String(n).padStart(2, '0');

// Acepta coma o punto como separador decimal ("12,5" ó "12.5"); sin separador de miles.
const parseNum = (v) => {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
};

const agruparMiles = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// fmtMoney(__SGM_DATO_07__) → "__SGM_DATO_08__" (miles con ".", decimales con ",", siempre 2).
// No depende de toLocaleString. En UI y Word se antepone "$ ".
const fmtMoney = (cents) => {
  const c = Math.round(Number(cents) || 0);
  const abs = Math.abs(c);
  return `${c < 0 ? '-' : ''}${agruparMiles(String(Math.floor(abs / 100)))},${pad2(abs % 100)}`;
};
const fmtEntero = n => agruparMiles(String(Math.round(Number(n) || 0)));
// Formato del acta Word (como el acta modelo: "$ __SGM_DATO_09__"): sin decimales cuando el valor es de pesos
// enteros (el acta usa 2 decimales en todos sus montos si alguno tiene centavos; ver generateDocx). Nunca redondea.
const fmtMoneyActa = (cents) => {
  const c = Math.round(Number(cents) || 0);
  return c % 100 === 0 ? `${c < 0 ? '-' : ''}${agruparMiles(String(Math.abs(c) / 100))}` : fmtMoney(c);
};

const precioCents = precio => Math.round(Number(precio) * 100);
// subCents = Math.round(precioCents × qty). Una cantidad inválida (≤ 0, o no entera en UND) aporta 0.
const subtotalCents = (it) => {
  if (errorCantidad(it.qty, it.unidad)) return 0;
  return Math.round(precioCents(it.precio) * parseNum(it.qty));
};
const totalTrafoCents = t => (t.items || []).reduce((s, it) => s + subtotalCents(it), 0);

// Porcentaje del total sobre el valor inicial estimado del contrato: "__SGM_DATO_48__"
const fmtPctValorInicial = (cents) => {
  const base = Number(CONTRATO.valorInicial) * 100;
  if (!base) return '—';
  return (cents / base * 100).toFixed(2).replace('.', ',');
};

// Cantidades: > 0 siempre; en UND deben ser enteras. Mts y Kg admiten decimales (máximo 3).
const MSG_CANT_POSITIVA = 'Cantidad debe ser mayor que 0';
const MSG_CANT_UND = 'Cantidad entera para ítems en UND';
const MSG_CANT_DECIMALES = 'Máximo 3 decimales';
const MAX_DECIMALES_CANT = 3;
// En es-CO el punto es separador de miles: "1.500" o "1.000" digitados se leerían como 1,5 y 1
// (error de 1000×). Un valor con forma de miles agrupados con punto se rechaza por ambiguo;
// "1.5" y "12.5" siguen siendo decimales.
const MSG_CANT_AMBIGUA = 'Valor ambiguo: no use punto de miles; use coma decimal (p. ej. 1500 o 1,5)';
const esMilesConPunto = (qty) => typeof qty === 'string' && /^[1-9]\d{0,2}(\.\d{3})+$/.test(qty.trim());
// Nº de decimales tal como se digitaron ("2,500" → 3; "12,5" → 1; 4 → 0). Para números (p. ej. tras
// «Sumar 1») se cuentan los de su representación decimal, también si JS la escribe en notación exponencial.
const decimalesDigitados = (qty) => {
  if (typeof qty === 'number') {
    if (!isFinite(qty)) return 0;
    const [mant, exp] = String(qty).toLowerCase().split('e');
    return Math.max(0, (mant.split('.')[1] || '').length - Number(exp || 0));
  }
  const m = /^\d*[.,](\d*)$/.exec(String(qty == null ? '' : qty).trim());
  return m ? m[1].length : 0;
};
const errorCantidad = (qty, unidad) => {
  if (esMilesConPunto(qty)) return MSG_CANT_AMBIGUA;
  const n = parseNum(qty);
  if (!isFinite(n) || n <= 0) return MSG_CANT_POSITIVA;
  if (unidad === 'UND' && !Number.isInteger(n)) return MSG_CANT_UND;
  if (decimalesDigitados(qty) > MAX_DECIMALES_CANT) return MSG_CANT_DECIMALES;
  return null;
};
// «Sumar 1» (ítem ya facturado en el trafo): suma exacta sobre una cantidad válida, con coma decimal si
// no es entera ("2,5" → "3,5"). Una cantidad vacía o no numérica pasa a 1 (como antes). Una cantidad
// ambigua ("1.500") o con más de 3 decimales no se reinterpreta: queda igual, con su mensaje de error.
const sumarUnoCantidad = (qty, unidad) => {
  const n = parseNum(qty);
  if (!isFinite(n)) return 1;
  const err = errorCantidad(qty, unidad);
  if (err === MSG_CANT_AMBIGUA || err === MSG_CANT_DECIMALES) return qty;
  const r = Math.round((n + 1) * 1000) / 1000; // ≤ 3 decimales: exacto
  return Number.isInteger(r) ? r : String(r).replace('.', ',');
};
// Cantidad con coma decimal para el Word, con los decimales EXACTOS digitados (sin redondear, para que
// la cantidad impresa reproduzca el subtotal): 12.5 → "12,5"; "2,3333333" → "2,3333333"; 4 → "4"
const fmtQty = (qty) => {
  const n = parseNum(qty);
  if (!isFinite(n)) return String(qty == null ? '' : qty);
  if (Number.isInteger(n)) return String(n);
  let s = typeof qty === 'number' ? String(qty) : String(qty).trim().replace(',', '.');
  if (/e/i.test(s)) s = n.toFixed(12); // defensivo: un número en notación exponencial
  const partes = s.split('.');
  const ent = partes[0].replace(/^0+(?=\d)/, '') || '0';
  const dec = (partes[1] || '').replace(/0+$/, '');
  return dec ? `${ent},${dec}` : ent;
};

// ============================================================================
// HELPERS · FECHAS (nunca se construye un Date desde el string ISO: en UTC-5 cae el día
// anterior). Se parsea por partes y los días calendario se cuentan con Date.UTC.
// ============================================================================
const parseISO = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d); // fecha local construida por partes
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return { y, m: mo, d };
};
const isoToDDMMYYYY = (iso) => { const p = parseISO(iso); return p ? `${pad2(p.d)}/${pad2(p.m)}/${p.y}` : ''; };
const isoToDDMMYY = (iso) => { const p = parseISO(iso); return p ? `${pad2(p.d)}/${pad2(p.m)}/${String(p.y).slice(-2)}` : ''; };
const periodoDe = (iso) => { const p = parseISO(iso); return p ? `${p.y}-${pad2(p.m)}` : ''; };
const utcDia = p => Date.UTC(p.y, p.m - 1, p.d);
// Días calendario entre dos fechas ISO (hasta − desde)
const diasEntre = (isoDesde, isoHasta) => {
  const a = parseISO(isoDesde), b = parseISO(isoHasta);
  if (!a || !b) return null;
  return Math.round((utcDia(b) - utcDia(a)) / 86400000);
};
const sumarDiasISO = (iso, n) => {
  const p = parseISO(iso);
  if (!p) return '';
  const dt = new Date(utcDia(p) + n * 86400000);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
};

// Control del plazo de entrega por pedido (__SGM_DATO_47__ desde la notificación de la orden).
// Solo informativo: UI, Resumen y Excel.
const calcularPlazo = (fechaNotificacionISO, fechaEntregaFinISO) => {
  const limite = Number(CONTRATO.plazoEntregaPedidoDias);
  if (!parseISO(fechaNotificacionISO)) {
    return { estado: 'sin-notificacion', texto: `Sin fecha de notificación de la orden de pedido: plazo de ${limite} días sin verificar` };
  }
  const venceISO = sumarDiasISO(fechaNotificacionISO, limite);
  if (!parseISO(fechaEntregaFinISO)) {
    return { estado: 'sin-entrega', venceISO, texto: `Orden notificada el ${isoToDDMMYYYY(fechaNotificacionISO)} · vence ${isoToDDMMYYYY(venceISO)} (${limite} días); falta la fecha de entrega fin` };
  }
  const dias = diasEntre(fechaNotificacionISO, fechaEntregaFinISO);
  if (dias < 0) {
    return { estado: 'error', dias, venceISO, texto: `La fecha de entrega fin (${isoToDDMMYYYY(fechaEntregaFinISO)}) es anterior a la notificación de la orden (${isoToDDMMYYYY(fechaNotificacionISO)})` };
  }
  if (dias <= limite) {
    return { estado: 'dentro', dias, venceISO, texto: `Dentro del plazo contractual: ${dias} de ${limite} días (vence ${isoToDDMMYYYY(venceISO)})` };
  }
  const atraso = dias - limite;
  return { estado: 'fuera', dias, atraso, venceISO, texto: `Fuera de plazo: ${dias} días — ${atraso} ${atraso === 1 ? 'día' : 'días'} de atraso (venció ${isoToDDMMYYYY(venceISO)})` };
};

// ============================================================================
// HELPERS · TEXTO
// ============================================================================
const valOPend = (v) => { const s = String(v == null ? '' : v).trim(); return s || PENDIENTE; };
const sanitizeFilename = s => String(s).replace(/[\/\\:*?"<>|]/g, '_');

// Escapa XML y elimina caracteres de control no permitidos en XML 1.0
const escapeXml = s => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')
  // Llaves como referencias numéricas (Word las muestra igual): así un texto del usuario con "{{"
  // no se confunde con los marcadores {{...}} de la plantilla.
  .replace(/\{/g, '&#123;')
  .replace(/\}/g, '&#125;');

const normalize = s => {
  if (!s) return '';
  return s.toString().trim().toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036F]/g, '')
    .replace(/[?]/g, 'N').replace(/[()]/g, '');
};

const contarOcurrencias = (texto, sub) => texto.split(sub).length - 1;

// ============================================================================
// TRANSFORMADORES DEL ACTA
// ============================================================================
// Campos planos (flujo lineal Pasos 1-3). Al entrar al Paso 4 se migran a trafosFacturados[].
const PLANO_VACIO = {
  matricula: '', tipoMatricula: '',
  subestacion: '', zona: '', departamento: '',
  ot: '', otInventario: '',
  municipio: '', codigoMunicipio: '', municipioManual: false,
  sn: '', mva: '', snInventario: '', mvaInventario: '',
  items: []
};

const trafoDesdePlano = (s) => ({
  matricula: s.matricula, tipoMatricula: s.tipoMatricula,
  subestacion: s.subestacion, zona: s.zona, departamento: s.departamento,
  ot: s.ot, otInventario: s.otInventario,
  municipio: s.municipio, codigoMunicipio: s.codigoMunicipio,
  sn: s.sn, mva: s.mva, snInventario: s.snInventario, mvaInventario: s.mvaInventario,
  items: s.items || []
});

// Lista normalizada de trafos del acta:
// - si state.trafosFacturados está poblado, se usa directamente (Paso 4);
// - si no, lista de 1 elemento desde los campos planos (Pasos 1-3).
const getTrafosLista = (state) => {
  if ((state.trafosFacturados || []).length > 0) return state.trafosFacturados;
  if (!state.matricula) return [];
  return [trafoDesdePlano(state)];
};
// Igual que getTrafosLista, pensado para mutaciones del Paso 4 ("migrar al escribir").
const listaBase = s => getTrafosLista(s);
const conTrafos = (s, trafos) => ({ ...s, ...PLANO_VACIO, trafosFacturados: trafos });

const calcularTotalActa = state => getTrafosLista(state).reduce((s, t) => s + totalTrafoCents(t), 0);

const txt = v => String(v == null ? '' : v).trim();

// Campos obligatorios de cada trafo para poder generar (la OT vacía NO bloquea: sale PENDIENTE).
// Código DANE de municipio: exactamente 5 dígitos (así están los 206 del inventario y los 153 del catálogo)
const daneValido = (c) => /^\d{5}$/.test(txt(c));
const faltantesTrafo = (t) => {
  const f = [];
  if (!txt(t.subestacion)) f.push('subestación');
  if (!txt(t.municipio)) f.push('municipio');
  if (!txt(t.codigoMunicipio)) f.push('cód. DANE');
  else if (!daneValido(t.codigoMunicipio)) f.push('cód. DANE de 5 dígitos');
  if (!txt(t.sn)) f.push('SN');
  if (!(parseNum(txt(t.mva)) > 0)) f.push('MVA > 0');
  return f;
};

// ============================================================================
// UBICACIÓN DEL TRANSFORMADOR (subestación → municipio / cód. DANE)
// ============================================================================
const mismoTexto = (a, b) => normalize(a) === normalize(b);
const INVENTARIO_POR_MATRICULA = new Map(OTS.map(o => [o.matricula, o]));

// Entrada del catálogo de subestaciones cuyo nombre coincide EXACTAMENTE con el texto escrito
// (sin distinguir mayúsculas ni tildes). El catálogo no tiene nombres repetidos; si dos nombres
// normalizados coincidieran, ninguno se toma como exacto (null).
const SUBESTACION_POR_NOMBRE = (() => {
  const m = new Map();
  for (const s of SUBESTACIONES) {
    const k = normalize(s.subestacion);
    m.set(k, m.has(k) ? null : s);
  }
  return m;
})();
const subestacionExacta = (nombre) => {
  const q = normalize(nombre);
  return q ? (SUBESTACION_POR_NOMBRE.get(q) || null) : null;
};

// Municipio y cód. DANE que corresponden a un nombre de subestación: los del catálogo de subestaciones
// o, si es la subestación que el inventario asigna a esa matrícula, los del inventario.
const ubicacionConocida = (nombreSub, matricula) => {
  const e = subestacionExacta(nombreSub);
  if (e) return { subestacion: e.subestacion, municipio: e.municipio, codigoMunicipio: e.codigo, delCatalogo: true };
  const inv = INVENTARIO_POR_MATRICULA.get(matricula);
  if (inv && txt(inv.subestacion) && mismoTexto(inv.subestacion, nombreSub) && txt(inv.municipio) && txt(inv.codigo_municipio)) {
    return { subestacion: inv.subestacion, municipio: txt(inv.municipio), codigoMunicipio: txt(inv.codigo_municipio), delCatalogo: false };
  }
  return null;
};

// ¿El municipio y el cód. DANE del trafo son exactamente los de la ubicación conocida u?
const ubicacionCoincide = (t, u) => !!u && mismoTexto(t.municipio, u.municipio) && txt(t.codigoMunicipio) === txt(u.codigoMunicipio);

// Al reescribir la subestación (Paso 1 especiales y «Editar datos» del Paso 4): el municipio y el
// cód. DANE que venían de la subestación ANTERIOR (catálogo o inventario), o que estaban vacíos, se
// reemplazan por los de la subestación nueva si su nombre coincide exactamente con una conocida, o se
// limpian. Los digitados a mano se conservan (si no coinciden con el catálogo se muestra un aviso).
const ubicacionAlCambiarSubestacion = (t, nuevaSub) => {
  const vacia = !txt(t.municipio) && !txt(t.codigoMunicipio);
  if (!vacia && !ubicacionCoincide(t, ubicacionConocida(t.subestacion, t.matricula))) return {};
  const u = ubicacionConocida(nuevaSub, t.matricula);
  return u ? { municipio: u.municipio, codigoMunicipio: u.codigoMunicipio } : { municipio: '', codigoMunicipio: '' };
};

// Aviso (no bloquea: puede ser una colisión de nombre): la subestación escrita es conocida, pero el
// municipio / cód. DANE del trafo no son los que le corresponden.
const avisoUbicacion = (t) => {
  const u = ubicacionConocida(t.subestacion, t.matricula);
  if (!u || (!txt(t.municipio) && !txt(t.codigoMunicipio)) || ubicacionCoincide(t, u)) return null;
  const fuente = u.delCatalogo ? 'el catálogo de subestaciones' : 'el inventario de transformadores';
  const accion = u.delCatalogo ? 'Verifica los datos o elige la subestación de la lista para usar los del catálogo.' : 'Verifica los datos.';
  return `Según ${fuente}, ${u.subestacion} corresponde a ${u.municipio} (cód. DANE ${u.codigoMunicipio}), pero este transformador tiene ${txt(t.municipio) || '—'} (cód. DANE ${txt(t.codigoMunicipio) || '—'}). ${accion}`;
};

// ============================================================================
// ALCANCE
// ============================================================================
// Une frases al estilo del acta: "A", "A Y B", "A, B Y C"
const unirConY = (xs) => xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} Y ${xs[xs.length - 1]}`;

// Alcance propuesto (formato del acta modelo PLS-RCO, __SGM_DATO_18__):
// "SUMINISTRO DE ACCESORIOS PARA TRANSFORMADORES DE POTENCIA EN LA ZONA <ZONA>, SUMINISTRO DE <A>, <B> Y <C>."
// Zonas: las de los transformadores del acta, en orden ("EN LAS ZONAS X Y Z" si hay varias; se omite si ninguna tiene zona).
const generarAlcancePropuesto = (trafos) => {
  if (!trafos || trafos.length === 0) return '';
  const seen = new Set();
  const frases = [];
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      const frase = ALCANCE_FRASES[it.id] || String(it.desc || '').toUpperCase().replace(/\.\s*$/, '');
      if (frase && !seen.has(frase)) { seen.add(frase); frases.push(frase); }
    }
  }
  if (frases.length === 0) return '';
  const zonas = [];
  for (const t of trafos) { const z = txt(t.zona).toUpperCase(); if (z && !zonas.includes(z)) zonas.push(z); }
  const enZona = zonas.length === 0 ? '' : (zonas.length === 1 ? ` EN LA ZONA ${zonas[0]}` : ` EN LAS ZONAS ${unirConY(zonas)}`);
  return `SUMINISTRO DE ACCESORIOS PARA TRANSFORMADORES DE POTENCIA${enZona}, SUMINISTRO DE ${unirConY(frases)}.`;
};

// Alcance FINAL (única función usada por el preview del Paso 3, el Word y el Excel): el texto del alcance tal
// cual, como en el acta modelo (sin detalle de matrícula/SN/MVA: las OT de la tabla identifican cada trafo).
// Saltos de línea y espacios repetidos → un espacio (el Word los muestra así); puntos/espacios finales → un punto.
const construirAlcanceFinal = (alcanceLibre) => {
  const base = String(alcanceLibre || '').replace(/\s+/g, ' ').trim().replace(/[\s.]+$/, '');
  return base ? `${base}.` : '';
};

// ============================================================================
// VALIDACIONES DEL ACTA
// ============================================================================
// Errores de los datos del Paso 3 (fechas, notificación, SN/MVA del principal, alcance)
const erroresDatosActa = (state) => {
  const e = {};
  if (!parseISO(state.fechaActa)) e.fechaActa = 'Requerido';
  if (!parseISO(state.fechaEntregaInicio)) e.fechaEntregaInicio = 'Requerido';
  if (!parseISO(state.fechaEntregaFin)) e.fechaEntregaFin = 'Requerido';
  if (!e.fechaEntregaInicio && !e.fechaEntregaFin && state.fechaEntregaFin < state.fechaEntregaInicio) {
    e.fechaEntregaFin = 'La entrega fin no puede ser anterior a la entrega inicio';
  }
  if (txt(state.fechaNotificacionPedido)) {
    if (!parseISO(state.fechaNotificacionPedido)) e.fechaNotificacionPedido = 'Fecha inválida';
    else if (!e.fechaEntregaFin && state.fechaEntregaFin < state.fechaNotificacionPedido) {
      e.fechaNotificacionPedido = 'La entrega fin es anterior a la notificación de la orden de pedido';
    }
  }
  const principal = getTrafosLista(state)[0];
  if (!principal || !txt(principal.sn)) e.sn = 'Requerido';
  if (!principal || !(parseNum(txt(principal.mva)) > 0)) e.mva = 'Debe ser número > 0';
  if (!state.alcance || state.alcance.trim().length < 30) e.alcance = 'El alcance debe tener al menos 30 caracteres';
  return e;
};

const ETIQUETAS_ERRORES = {
  fechaActa: 'Fecha del acta',
  fechaEntregaInicio: 'Fecha de entrega inicio',
  fechaEntregaFin: 'Fecha de entrega fin',
  fechaNotificacionPedido: 'Fecha de notificación de la orden',
  alcance: 'Alcance del suministro'
};

// Motivos que bloquean la generación (Paso 4)
const problemasGeneracion = (state) => {
  const p = [];
  const trafos = getTrafosLista(state);
  if (trafos.length === 0) p.push('No hay transformadores en el acta.');
  for (const t of trafos) {
    const f = faltantesTrafo(t);
    if (f.length) p.push(`${t.matricula}: falta ${f.join(', ')} (usa «Editar datos»).`);
    if ((t.items || []).length === 0) p.push(`${t.matricula}: no tiene ítems facturados.`);
    const malas = (t.items || []).filter(it => errorCantidad(it.qty, it.unidad));
    if (malas.length) p.push(`${t.matricula}: cantidad inválida en ${malas.map(it => `ítem #${it.id} (${errorCantidad(it.qty, it.unidad)})`).join(', ')}.`);
  }
  const e = erroresDatosActa(state);
  for (const k of Object.keys(ETIQUETAS_ERRORES)) {
    if (e[k]) p.push(`Paso 3 · ${ETIQUETAS_ERRORES[k]}: ${e[k]}.`);
  }
  return p;
};

// Campos que saldrán PENDIENTE en el acta (no bloquean)
const camposPendientes = (state) => {
  const list = [];
  if (!txt(state.pedido)) list.push('Nº de orden de pedido');
  const a = state.admin || {};
  for (const c of CAMPOS_ADMIN) if (!txt(a[c.key])) list.push(c.label);
  const trafos = getTrafosLista(state);
  // Zona y departamento del encabezado del Word salen del transformador principal (el primero)
  const principal = trafos[0];
  if (principal && !txt(principal.zona)) list.push(`Zona de ${principal.matricula} (transformador principal)`);
  if (principal && !txt(principal.departamento)) list.push(`Departamento de ${principal.matricula} (transformador principal)`);
  for (const t of trafos) if (!txt(t.ot)) list.push(`OT de ${t.matricula}`);
  return list;
};

// Huella de todo lo que entra al Word y al Excel. Si cambia después de generar, los archivos que
// quedaron en memoria ya no corresponden a lo que se ve y no se ofrecen para re-descarga.
const huellaActa = (state) => JSON.stringify({
  trafos: getTrafosLista(state).map(t => ({
    matricula: t.matricula, subestacion: t.subestacion, zona: t.zona, departamento: t.departamento,
    ot: t.ot, municipio: t.municipio, codigoMunicipio: t.codigoMunicipio, sn: t.sn, mva: t.mva,
    // qty normalizada como texto con punto decimal: 4 (número) y "4" (tecleado), o "12,5" y "12.5", producen el mismo Word
    items: (t.items || []).map(it => ({ id: it.id, desc: it.desc, unidad: it.unidad, precio: it.precio,
      qty: String(it.qty == null ? '' : it.qty).trim().replace(',', '.') }))
  })),
  alcance: state.alcance,
  fechaActa: state.fechaActa, fechaEntregaInicio: state.fechaEntregaInicio, fechaEntregaFin: state.fechaEntregaFin,
  pedido: state.pedido, fechaNotificacionPedido: state.fechaNotificacionPedido,
  admin: state.admin || {}
});

// ============================================================================
// .DOCX (plantilla con tokens {{...}}, en el navegador vía JSZip)
// ============================================================================
const base64ToUint8 = b64 => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
};

const DOCX_TOKENS_UNICOS = ['FECHA_ACTA', 'TITULO', 'INTRO_PREFIJO', 'PROVEEDOR_INTRO', 'ALCANCE', 'FECHA_ENTREGA',
  'ZONA', 'DEPARTAMENTO', 'PROVEEDOR', 'NIT', 'COD_PROVEEDOR', 'CONTRATO', 'PEDIDO', 'CENTRO_COSTO', 'RESERVA',
  'CUENTA_CONTABLE', 'PERIODO', 'TOTAL_LABEL', 'TOTAL', 'FIRMANTE_CONTRATISTA', 'CC_CONTRATISTA'];
const DOCX_TOKENS_FILA = ['ROW_DESC', 'ROW_OT', 'ROW_COD_MUN', 'ROW_MUNICIPIO', 'ROW_TOTAL'];

const reemplazarToken = (xml, token, valor) => xml.split(`{{${token}}}`).join(escapeXml(valor));

// ── Bloque de firmas (SPEC D4) ───────────────────────────────────────────────────────────────────────────
// Filas desde la que contiene «Firman responsables:» hasta la que contiene «CC.:»: <w:cantSplit/> en <w:trPr>
// (la fila no se parte entre páginas) y <w:keepNext/> en los párrafos de todas esas filas menos la última
// (cada fila se mantiene con la siguiente). Es la técnica estándar de Word para que un grupo de filas de una
// tabla pase completo a la página siguiente cuando no cabe.
const FIRMAS_INICIO = 'Firman responsables:';
const FIRMAS_FIN = 'CC.:';
// Hijos de <w:trPr> que el esquema OOXML (CT_TrPrBase) escribe antes de <w:cantSplit/>
const TRPR_ANTES_DE_CANTSPLIT = ['cnfStyle', 'divId', 'gridBefore', 'gridAfter', 'wBefore', 'wAfter'];
const textoDeXml = frag => (frag.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');

const filaConCantSplit = (fila) => {
  const m = /<w:trPr>([\s\S]*?)<\/w:trPr>/.exec(fila);
  if (m) {
    let hijos = m[1].replace(/<w:cantSplit(?:\s[^>]*)?\/>/g, '');
    let pos = 0;
    const reHijo = /<w:(\w+)(?:\s[^>]*)?\/>/g;
    let h;
    while ((h = reHijo.exec(hijos))) if (TRPR_ANTES_DE_CANTSPLIT.includes(h[1])) pos = h.index + h[0].length;
    hijos = hijos.slice(0, pos) + '<w:cantSplit/>' + hijos.slice(pos);
    return fila.slice(0, m.index) + '<w:trPr>' + hijos + '</w:trPr>' + fila.slice(m.index + m[0].length);
  }
  if (fila.includes('<w:trPr/>')) return fila.replace('<w:trPr/>', '<w:trPr><w:cantSplit/></w:trPr>');
  // Sin <w:trPr>: va después de <w:tblPrEx> (si lo hay) y antes de la primera celda (orden de CT_Row)
  const abre = /^<w:tr(?:\s[^>]*)?>/.exec(fila)[0];
  const resto = fila.slice(abre.length);
  const ex = /^<w:tblPrEx>[\s\S]*?<\/w:tblPrEx>/.exec(resto);
  const corte = ex ? ex[0].length : 0;
  return abre + resto.slice(0, corte) + '<w:trPr><w:cantSplit/></w:trPr>' + resto.slice(corte);
};

const filaConKeepNext = (fila) => {
  let out = '', cursor = 0, parrafos = 0;
  const reP = /<w:p(?:\s[^>]*)?\/?>/g; // <w:p> / <w:p ...> / <w:p .../> (no <w:pPr>, <w:proofErr>, …)
  let m;
  while ((m = reP.exec(fila))) {
    const tag = m[0];
    const finTag = m.index + tag.length;
    out += fila.slice(cursor, m.index);
    cursor = finTag;
    parrafos++;
    if (tag.endsWith('/>')) { out += tag.slice(0, -2) + '><w:pPr><w:keepNext/></w:pPr></w:p>'; continue; }
    out += tag;
    const resto = fila.slice(finTag);
    if (resto.startsWith('<w:pPr/>')) { out += '<w:pPr><w:keepNext/></w:pPr>'; cursor += '<w:pPr/>'.length; continue; }
    if (resto.startsWith('<w:pPr>')) {
      const cierre = resto.indexOf('</w:pPr>');
      let inner = resto.slice('<w:pPr>'.length, cierre).replace(/<w:keepNext(?:\s[^>]*)?\/>/g, '');
      const estilo = /^<w:pStyle(?:\s[^>]*)?\/>/.exec(inner); // CT_PPrBase: pStyle, keepNext, keepLines, …
      const k = estilo ? estilo[0].length : 0;
      inner = inner.slice(0, k) + '<w:keepNext/>' + inner.slice(k);
      out += '<w:pPr>' + inner + '</w:pPr>';
      cursor = finTag + cierre + '</w:pPr>'.length;
      continue;
    }
    out += '<w:pPr><w:keepNext/></w:pPr>';
  }
  out += fila.slice(cursor);
  return { xml: out, parrafos };
};

function protegerBloqueFirmas(xml) {
  const filas = [];
  const reTr = /<w:tr[\s>][\s\S]*?<\/w:tr>/g;
  let m;
  while ((m = reTr.exec(xml))) filas.push({ ini: m.index, fin: m.index + m[0].length, xml: m[0], texto: textoDeXml(m[0]) });
  const conInicio = filas.map((f, i) => f.texto.includes(FIRMAS_INICIO) ? i : -1).filter(i => i >= 0);
  if (conInicio.length !== 1) throw new Error(`Plantilla Word inválida: se esperaba 1 fila con «${FIRMAS_INICIO}» (bloque de firmas) y hay ${conInicio.length}.`);
  const iIni = conInicio[0];
  const conFin = filas.map((f, i) => i > iIni && f.texto.includes(FIRMAS_FIN) ? i : -1).filter(i => i >= 0);
  if (conFin.length !== 1) throw new Error(`Plantilla Word inválida: se esperaba 1 fila con «${FIRMAS_FIN}» después de «${FIRMAS_INICIO}» y hay ${conFin.length}.`);
  const iFin = conFin[0];
  const bloque = filas.slice(iIni, iFin + 1);
  // Estructuras que este procedimiento no contempla (tablas anidadas, control de cambios)
  if (bloque.some(f => /<w:tbl[\s>]|<w:(?:trPr|pPr)Change[\s>]/.test(f.xml))) {
    throw new Error('Plantilla Word inválida: el bloque de firmas contiene tablas anidadas o control de cambios.');
  }
  const contar = (s, re) => (s.match(re) || []).length;
  let out = '', cursor = 0, parrafosKeep = 0;
  bloque.forEach((f, k) => {
    let fila = filaConCantSplit(f.xml);
    const conKeep = k < bloque.length - 1;
    if (conKeep) {
      const r = filaConKeepNext(fila);
      fila = r.xml;
      parrafosKeep += r.parrafos;
      if (r.parrafos === 0 || contar(fila, /<w:keepNext\/>/g) !== r.parrafos) {
        throw new Error(`Validación del bloque de firmas falló: fila ${k + 1} con ${r.parrafos} párrafos y ${contar(fila, /<w:keepNext\/>/g)} keepNext.`);
      }
    }
    // Validación: exactamente 1 cantSplit por fila del bloque
    if (contar(fila, /<w:cantSplit\/>/g) !== 1 || !/<w:trPr>[\s\S]*<w:cantSplit\/>[\s\S]*<\/w:trPr>/.test(fila)) {
      throw new Error(`Validación del bloque de firmas falló: la fila ${k + 1} no quedó con <w:cantSplit/> en <w:trPr>.`);
    }
    out += xml.slice(cursor, f.ini) + fila;
    cursor = f.fin;
  });
  out += xml.slice(cursor);
  return { xml: out, filas: bloque.length, parrafosKeep };
}

// ── Encabezado de las páginas 2 en adelante (hallazgo E2E-R1-01) ─────────────────────────────────────────
// El logo AFINIA del encabezado de la plantilla es una imagen flotante (wp:anchor «Imagen 1», wrapNone, delante
// del texto). Su caja baja hasta 2775 twips (1,93") desde el borde de la hoja: párrafo del encabezado a 708 twips
// (w:pgMar w:header), desplazamiento vertical −434975 EMU y alto 1747520 EMU (1 twip = 635 EMU). El cuerpo empieza
// hacia los 1726 twips (1,20"), porque los dos párrafos del encabezado (estilo Normal: 11 pt, interlineado 1,15 y
// 10 pt después; ≈509 twips cada uno) lo empujan por debajo del margen superior de 1417 twips. En la página 1 no
// estorba (a su lado solo va «Cartagena, …»), pero cuando la tabla sigue en la página 2 el logo tapa las columnas
// Municipio y Totales y, con 10–11 filas, el TOTAL del acta.
// Corrección, con mecanismos estándar de Word (<w:titlePg/>, primera página distinta):
//  · Página 1: el encabezado ORIGINAL de la plantilla, sin cambios.
//  · Páginas 2+: una copia de ese encabezado (mismas imágenes, en la misma posición) con un párrafo separador de
//    alto exacto al final. El cuerpo empieza entonces en ≈ 708 + 2 × 509 + 1200 ≈ 2926 twips (2,03"), debajo de la
//    caja del logo (2775 twips); aun con la altura mínima de esos dos párrafos (10 pt después + 1,15 × 11 pt
//    ≈ 453 twips cada uno, sin la métrica de la fuente) queda en ≥ 2814 twips. build/assemble.py recalcula esta
//    cuenta con la geometría de la plantilla y detiene el ensamble si deja de cumplirse.
//  · Pie: con titlePg la página 1 necesita su propio pie; se usa una copia idéntica del pie original (el texto del
//    membrete no cambia, SPEC D3).
// Las copias llevan identificadores nuevos (w14:paraId, wp14:anchorId, wp:docPr, o:spid) para no repetir los del original.
const HDR_SEPARADOR_TWIPS = 1200;
const CT_HEADER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
const CT_FOOTER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
const REL_HEADER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header';
const REL_FOOTER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
// Hijos de <w:sectPr> que el esquema OOXML (CT_SectPr) escribe después de <w:titlePg/>
const SECTPR_DESPUES_DE_TITLEPG = ['textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange'];

const atributoXml = (tag, nombre) => {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

// Identificadores únicos en todo el paquete: w14:paraId / w14:textId / wp14:anchorId (8 dígitos hex < 0x80000000,
// como exige Word), wp:docPr (entero) y o:spid (formas VML «_x0000_sNNNN»).
const crearGeneradorIds = (partesXml) => {
  const hex = new Set(), docPr = [0], spid = [1024];
  for (const x of partesXml) {
    for (const m of x.matchAll(/(?:w14:paraId|w14:textId|wp14:anchorId)="([0-9A-Fa-f]{8})"/g)) hex.add(m[1].toUpperCase());
    for (const m of x.matchAll(/<wp:docPr\s[^>]*?\bid="(\d+)"/g)) docPr.push(Number(m[1]));
    for (const m of x.matchAll(/o:spid="_x0000_s(\d+)"/g)) spid.push(Number(m[1]));
  }
  let sigDocPr = Math.max(...docPr) + 1, sigSpid = Math.max(...spid) + 1;
  return {
    hex: () => {
      let id;
      do {
        id = '01234567'[Math.floor(Math.random() * 8)];
        for (let i = 0; i < 7; i++) id += '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
      } while (id === '00000000' || hex.has(id));
      hex.add(id);
      return id;
    },
    docPr: () => sigDocPr++,
    spid: () => sigSpid++
  };
};

// Copia de un encabezado/pie con identificadores nuevos. Cada w14:paraId / wp14:anchorId distinto recibe uno nuevo
// (las repeticiones internas, como mc:Choice/mc:Fallback del cuadro de texto del pie, siguen emparejadas); cada
// wp:docPr recibe un número nuevo y cada o:spid distinto, uno nuevo. w14:textId no identifica el párrafo y se conserva.
const parteConIdsNuevos = (parte, ids) => {
  const mapaHex = new Map(), mapaSpid = new Map();
  return parte
    .replace(/(w14:paraId|wp14:anchorId)="([0-9A-Fa-f]{8})"/g, (m, attr, v) => {
      const k = `${attr}|${v.toUpperCase()}`;
      if (!mapaHex.has(k)) mapaHex.set(k, ids.hex());
      return `${attr}="${mapaHex.get(k)}"`;
    })
    .replace(/(<wp:docPr\s[^>]*?\bid=")\d+"/g, (m, pre) => `${pre}${ids.docPr()}"`)
    .replace(/o:spid="_x0000_s(\d+)"/g, (m, n) => {
      if (!mapaSpid.has(n)) mapaSpid.set(n, ids.spid());
      return `o:spid="_x0000_s${mapaSpid.get(n)}"`;
    });
};

// Recibe el document.xml final (texto) y devuelve el nuevo; agrega al zip las partes copiadas y actualiza
// word/_rels/document.xml.rels y [Content_Types].xml.
async function encabezadoPaginasSiguientes(zip, xml, ids) {
  const invalida = (msg) => new Error(`Plantilla Word inválida (encabezado de las páginas siguientes): ${msg}`);
  const leer = async (nombre) => {
    const f = zip.file(nombre);
    if (!f) throw invalida(`falta la parte ${nombre}.`);
    return f.async('string');
  };

  // 1) Una sola sección, con un encabezado y un pie «default» y sin primera página distinta
  const secciones = xml.match(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g) || [];
  if (secciones.length !== 1) throw invalida(`se esperaba 1 sección (<w:sectPr>) y hay ${secciones.length}.`);
  const sect = secciones[0];
  const refs = sect.match(/<w:(?:header|footer)Reference\b[^>]*\/>/g) || [];
  const hRefs = refs.filter(r => r.startsWith('<w:headerReference'));
  const fRefs = refs.filter(r => r.startsWith('<w:footerReference'));
  if (hRefs.length !== 1 || fRefs.length !== 1 || atributoXml(hRefs[0], 'w:type') !== 'default' ||
      atributoXml(fRefs[0], 'w:type') !== 'default' || /<w:titlePg\b/.test(sect)) {
    throw invalida('se esperaba una sección con un solo encabezado y un solo pie (tipo "default") y sin primera página distinta.');
  }
  const hId = atributoXml(hRefs[0], 'r:id'), fId = atributoXml(fRefs[0], 'r:id');

  // 2) Partes de destino según las relaciones del documento
  const RELS = 'word/_rels/document.xml.rels', CT = '[Content_Types].xml';
  let rels = await leer(RELS);
  const relaciones = rels.match(/<Relationship\b[^>]*\/>/g) || [];
  const destino = (id, tipo) => {
    const r = relaciones.filter(x => atributoXml(x, 'Id') === id);
    const t = r.length === 1 ? atributoXml(r[0], 'Target') : null;
    if (!t || atributoXml(r[0], 'Type') !== tipo || atributoXml(r[0], 'TargetMode') || !/^[\w.-]+\.xml$/.test(t)) {
      throw invalida(`la relación ${id} no apunta a una parte interna de tipo ${tipo.split('/').pop()}.`);
    }
    return t;
  };
  const hParte = destino(hId, REL_HEADER), fParte = destino(fId, REL_FOOTER);
  const hXml = await leer(`word/${hParte}`), fXml = await leer(`word/${fParte}`);
  let ct = await leer(CT);
  if (!ct.includes(`PartName="/word/${hParte}" ContentType="${CT_HEADER}"`) || !ct.includes(`PartName="/word/${fParte}" ContentType="${CT_FOOTER}"`)) {
    throw invalida(`[Content_Types].xml no declara ${hParte} y ${fParte}.`);
  }

  // 3) Copias: encabezado + separador (páginas 2+) y pie idéntico (página 1)
  const CIERRE_HDR = '</w:hdr>';
  if (contarOcurrencias(hXml, CIERRE_HDR) !== 1) throw invalida(`${hParte} no termina en ${CIERRE_HDR}.`);
  const libre = (prefijo) => { let n = 1; while (zip.file(`word/${prefijo}${n}.xml`)) n++; return `${prefijo}${n}.xml`; };
  const hNueva = libre('header'), fNueva = libre('footer');
  const idSeparador = /\sxmlns:w14="/.test(hXml) ? ` w14:paraId="${ids.hex()}" w14:textId="77777777"` : '';
  const separador = `<w:p${idSeparador}><w:pPr><w:spacing w:before="0" w:after="0" w:line="${HDR_SEPARADOR_TWIPS}" w:lineRule="exact"/></w:pPr></w:p>`;
  const hCopia = parteConIdsNuevos(hXml, ids).replace(CIERRE_HDR, () => separador + CIERRE_HDR);
  const fCopia = parteConIdsNuevos(fXml, ids);
  zip.file(`word/${hNueva}`, hCopia);
  zip.file(`word/${fNueva}`, fCopia);
  for (const [orig, copia] of [[hParte, hNueva], [fParte, fNueva]]) {
    const r = zip.file(`word/_rels/${orig}.rels`); // imágenes del membrete (rutas relativas a word/, válidas para la copia)
    if (r) zip.file(`word/_rels/${copia}.rels`, await r.async('string'));
  }

  // 4) Relaciones y tipos de contenido de las partes nuevas
  const usados = new Set(relaciones.map(x => atributoXml(x, 'Id')));
  const nuevoRid = () => { let n = 1; while (usados.has(`rId${n}`)) n++; usados.add(`rId${n}`); return `rId${n}`; };
  const hRid = nuevoRid(), fRid = nuevoRid();
  if (contarOcurrencias(rels, '</Relationships>') !== 1 || contarOcurrencias(ct, '</Types>') !== 1) throw invalida('relaciones o tipos de contenido mal formados.');
  rels = rels.replace('</Relationships>', () =>
    `<Relationship Id="${hRid}" Type="${REL_HEADER}" Target="${hNueva}"/><Relationship Id="${fRid}" Type="${REL_FOOTER}" Target="${fNueva}"/></Relationships>`);
  ct = ct.replace('</Types>', () =>
    `<Override PartName="/word/${hNueva}" ContentType="${CT_HEADER}"/><Override PartName="/word/${fNueva}" ContentType="${CT_FOOTER}"/></Types>`);
  zip.file(RELS, rels);
  zip.file(CT, ct);

  // 5) Sección: páginas 2+ con la copia del encabezado y el pie original; página 1 con el encabezado original y la copia del pie
  let nueva = sect;
  for (const r of refs) nueva = nueva.replace(r, '');
  const apertura = /^<w:sectPr\b[^>]*>/.exec(nueva)[0];
  nueva = apertura +
    `<w:headerReference w:type="default" r:id="${hRid}"/><w:footerReference w:type="default" r:id="${fId}"/>` +
    `<w:headerReference w:type="first" r:id="${hId}"/><w:footerReference w:type="first" r:id="${fRid}"/>` +
    nueva.slice(apertura.length);
  let pos = nueva.lastIndexOf('</w:sectPr>');
  for (const hijo of SECTPR_DESPUES_DE_TITLEPG) {
    const m = new RegExp(`<w:${hijo}\\b`).exec(nueva);
    if (m && m.index < pos) pos = m.index;
  }
  nueva = nueva.slice(0, pos) + '<w:titlePg/>' + nueva.slice(pos);
  const out = xml.replace(sect, () => nueva);

  // 6) Validaciones
  const falla = (msg) => new Error(`Validación del encabezado de las páginas siguientes falló: ${msg}`);
  const anclas = s => contarOcurrencias(s, '<wp:anchor ');
  if (anclas(hCopia) !== anclas(hXml) || anclas(fCopia) !== anclas(fXml)) throw falla('las copias no conservan las imágenes del membrete.');
  if (textoDeXml(hCopia) !== textoDeXml(hXml) || textoDeXml(fCopia) !== textoDeXml(fXml)) throw falla('las copias no conservan el texto del membrete.');
  if (contarOcurrencias(hCopia, `w:line="${HDR_SEPARADOR_TWIPS}" w:lineRule="exact"`) !== 1) throw falla('falta el separador del encabezado.');
  const sectFinal = (out.match(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g) || []);
  const refsFinal = sectFinal.length === 1 ? (sectFinal[0].match(/<w:(?:header|footer)Reference\b[^>]*\/>/g) || []) : [];
  const esperadas = [['header', 'default', hRid], ['footer', 'default', fId], ['header', 'first', hId], ['footer', 'first', fRid]];
  if (refsFinal.length !== 4 || esperadas.some(([c, t, id], i) => !refsFinal[i].startsWith(`<w:${c}Reference`) ||
      atributoXml(refsFinal[i], 'w:type') !== t || atributoXml(refsFinal[i], 'r:id') !== id) ||
      contarOcurrencias(sectFinal[0], '<w:titlePg/>') !== 1) {
    throw falla('la sección no quedó con encabezado y pie de primera página (titlePg).');
  }
  if (typeof DOMParser !== 'undefined') {
    for (const [nombre, s] of [[hNueva, hCopia], [fNueva, fCopia], [RELS, rels], [CT, ct]]) {
      const d = new DOMParser().parseFromString(s, 'application/xml');
      if (d.getElementsByTagName('parsererror').length > 0) throw falla(`${nombre} no es XML bien formado.`);
    }
  }
  return out;
}

// Textos fijos del acta modelo PLS-RCO (__SGM_DATO_18__): la intro nombra a la contratante "CARIBE MAR DE LA COSTA S.A.S E.S.P."
const CONTRATANTE_ACTA = 'CARIBE MAR DE LA COSTA S.A.S E.S.P.';
// "Suministro de <descripción del catálogo>" salvo que la descripción ya empiece así (ítems 1 y 2)
const descripcionActa = (desc) => {
  const d = String(desc || '').replace(/\.\s*$/, '').trim();
  return /^suministro de /i.test(d) ? d : `Suministro de ${d}`;
};
// Periodo facturado = mes calendario completo de la fecha de servicio inicial: "__SGM_DATO_14__ - __SGM_DATO_15__"
const diasDelMes = (y, m) => [31, ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const periodoFacturado = (f) => {
  const ultimo = diasDelMes(f.y, f.m); // aritmética pura (sin Date: nada que ver con zonas horarias)
  const yy = String(f.y).slice(-2);
  return `01/${pad2(f.m)}/${yy} - ${pad2(ultimo)}/${pad2(f.m)}/${yy}`;
};

// Word exige un párrafo entre la última tabla y <w:sectPr>. En la plantilla es un párrafo vacío Tahoma 8 pt con el
// espaciado del estilo Normal (10 pt después, interlineado 1,15): si la tabla llena justo la página, ese párrafo
// cae solo en una página 2 en blanco (con membrete). Se deja en 1 pt exacto, sin espaciado y oculto.
function minimizarParrafoFinal(xml) {
  const CIERRE = '</w:tbl>';
  const finTabla = xml.lastIndexOf(CIERRE);
  const sect = finTabla < 0 ? -1 : xml.indexOf('<w:sectPr', finTabla);
  if (finTabla < 0 || sect < 0) throw new Error('Plantilla Word inválida: no se encontró el final de la tabla principal.');
  const entre = xml.substring(finTabla + CIERRE.length, sect);
  const m = /^<w:p\b([^>]*)>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?<\/w:p>$/.exec(entre);
  if (!m) throw new Error('Plantilla Word inválida: tras la tabla principal se esperaba un único párrafo vacío.');
  const nuevo = `<w:p${m[1]}><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>` +
    `<w:rPr><w:vanish/><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>`;
  return xml.substring(0, finTabla + CIERRE.length) + nuevo + xml.substring(sect);
}

// ============================================================================
// CONTENIDO DEL ACTA — una sola fuente para el .docx y la vista previa (mismos textos, carácter por carácter)
// ============================================================================
function construirContenidoActa(p) {
  const trafos = p.trafos || [];
  if (trafos.length === 0) throw new Error('No hay transformadores en el acta.');
  const principal = trafos[0];
  const admin = p.admin || {};
  const fa = parseISO(p.fechaActaISO);
  const fi = parseISO(p.fechaEntregaInicioISO);
  const ff = parseISO(p.fechaEntregaFinISO);
  if (!fa || !fi || !ff) throw new Error('Fechas del acta incompletas o inválidas (fecha del acta y fechas de entrega).');

  // Montos del acta como el modelo ("$ __SGM_DATO_09__", sin decimales). Si algún subtotal tiene centavos (p. ej. __SGM_DATO_49__
  // flujo $ __SGM_DATO_08__), TODOS los montos del acta van con 2 decimales para mantener un formato uniforme y exacto.
  const conCentavos = trafos.some(t => (t.items || []).some(it => subtotalCents(it) % 100 !== 0));
  const fmtActa = (c) => conCentavos ? fmtMoney(c) : fmtMoneyActa(c);

  const filas = [];
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      // Defensa: la UI ya bloquea cantidades inválidas; aquí se garantiza que la cantidad impresa y el subtotal cuadren
      const errQty = errorCantidad(it.qty, it.unidad);
      if (errQty) throw new Error(`Cantidad inválida en ${t.matricula}, ítem #${it.id}: ${errQty}.`);
      filas.push({
        matricula: t.matricula,
        // Cada ítem relaciona la matrícula del transformador (formato del generador TYS: "TR_<matrícula>: …")
        desc: `TR_${t.matricula}: ${descripcionActa(it.desc)} (X${fmtQty(it.qty)} ${it.unidad})`,
        ot: valOPend(t.ot),
        cod: txt(t.codigoMunicipio),
        mun: txt(t.municipio),
        total: `$ ${fmtActa(subtotalCents(it))}`
      });
    }
  }
  if (filas.length === 0) throw new Error('No hay ítems facturados en ningún transformador del acta.');

  const mesIdx = fi.m - 1;
  const mesCap = MESES[mesIdx];
  const yyyy = fi.y;
  const totalCents = trafos.reduce((s, t) => s + totalTrafoCents(t), 0);
  const valores = {
    FECHA_ACTA: `Cartagena, ${pad2(fa.d)} de ${MESES[fa.m - 1]} ${fa.y}.`,
    TITULO: `ACTA DE CONCILIACIÓN DE ACCIÓN DE ${mesCap.toUpperCase()} DE ${yyyy}`,
    INTRO_PREFIJO: `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${MESES_LOWER[mesIdx]} del ${yyyy}, por parte de ${CONTRATANTE_ACTA} con `,
    PROVEEDOR_INTRO: CONTRATO.contratista,
    ALCANCE: p.alcanceFinal,
    FECHA_ENTREGA: `${isoToDDMMYYYY(p.fechaEntregaInicioISO)} – ${isoToDDMMYYYY(p.fechaEntregaFinISO)}`,
    ZONA: valOPend(principal.zona),
    DEPARTAMENTO: valOPend(principal.departamento),
    PROVEEDOR: CONTRATO.contratista,
    NIT: valOPend(admin.nit),
    COD_PROVEEDOR: valOPend(admin.codigoProveedor),
    CONTRATO: CONTRATO.numero,
    PEDIDO: valOPend(p.pedido),
    CENTRO_COSTO: valOPend(admin.centroCosto),
    RESERVA: valOPend(admin.reservaPresupuestal),
    CUENTA_CONTABLE: valOPend(admin.cuentaContable),
    // Mes calendario completo del servicio, como el acta modelo (servicio __SGM_DATO_17__–__SGM_DATO_16__ → periodo __SGM_DATO_14__ - __SGM_DATO_15__)
    PERIODO: periodoFacturado(fi),
    TOTAL_LABEL: `Total facturado mes de ${MESES_LOWER[mesIdx]} de ${yyyy}  $ ${fmtActa(totalCents)} SIN IVA`,
    TOTAL: `$ ${fmtActa(totalCents)}`,
    FIRMANTE_CONTRATISTA: valOPend(admin.firmanteNombre),
    CC_CONTRATISTA: valOPend(admin.firmanteCc)
  };
  return { valores, filas, totalCents, conCentavos };
}

async function generateDocx(p) {
  // Textos del acta (los mismos que muestra la vista previa)
  const contenido = p.contenido || construirContenidoActa(p);

  // 1) Cargar plantilla y verificar que cada token aparece exactamente 1 vez
  const zip = await JSZip.loadAsync(base64ToUint8(window.APP_DATA.templateB64));
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('La plantilla Word no contiene word/document.xml.');
  let xml = await docFile.async('string');

  const todos = [...DOCX_TOKENS_UNICOS, ...DOCX_TOKENS_FILA];
  for (const t of todos) {
    const c = contarOcurrencias(xml, `{{${t}}}`);
    if (c !== 1) throw new Error(`Plantilla Word inválida: el marcador {{${t}}} aparece ${c} ${c === 1 ? 'vez' : 'veces'} (se esperaba exactamente 1).`);
  }
  const desconocidos = Array.from(new Set(xml.match(/\{\{[^{}]*\}\}/g) || [])).filter(m => !todos.includes(m.slice(2, -2)));
  if (desconocidos.length) throw new Error(`Plantilla Word inválida: marcadores no reconocidos ${desconocidos.join(', ')}.`);

  // 1b) Bloque de firmas: que no se parta entre páginas (se marca sobre la plantilla, antes de insertar datos)
  xml = protegerBloqueFirmas(xml).xml;
  // 1c) Párrafo vacío obligatorio tras la tabla principal: se reduce a 1 pt sin espaciado para que no empuje una
  //     página en blanco cuando la tabla llena justo la página (hallazgos N4 / E2E-R1-02)
  xml = minimizarParrafoFinal(xml);

  // 2) Fila plantilla = el <w:tr ...>...</w:tr> que contiene {{ROW_DESC}}; clonarla por cada trafo × ítem
  const posRow = xml.indexOf('{{ROW_DESC}}');
  const rowStart = xml.lastIndexOf('<w:tr ', posRow);
  const rowEndIdx = xml.indexOf('</w:tr>', posRow);
  if (rowStart < 0 || rowEndIdx < 0) throw new Error('Plantilla Word inválida: no se encontró la fila de ítems.');
  const rowEnd = rowEndIdx + '</w:tr>'.length;
  const rowTpl = xml.substring(rowStart, rowEnd);
  if ((rowTpl.match(/<w:tr[\s>]/g) || []).length !== 1) throw new Error('Plantilla Word inválida: la fila de ítems no es una fila simple.');
  for (const t of DOCX_TOKENS_FILA) {
    if (!rowTpl.includes(`{{${t}}}`)) throw new Error(`Plantilla Word inválida: {{${t}}} no está en la fila de ítems.`);
  }
  const trAntes = (xml.match(/<w:tr[\s>]/g) || []).length;

  // w14:paraId / w14:textId nuevos y únicos (< 0x80000000, como exige Word), sin repetir ninguno del paquete
  // (documento, encabezado, pie, notas); el mismo generador sirve para las copias del membrete (paso 4b)
  const otrasPartes = await Promise.all(Object.keys(zip.files)
    .filter(n => /^word\/[^/]+\.xml$/.test(n) && n !== 'word/document.xml')
    .map(n => zip.file(n).async('string')));
  const ids = crearGeneradorIds([xml, ...otrasPartes]);
  const nuevoId = ids.hex;

  // Cada fila de ítem con <w:cantSplit/>: no se parte entre páginas (pasa completa, como en la vista previa)
  const rowTplAtomica = filaConCantSplit(rowTpl);
  if ((rowTplAtomica.match(/<w:cantSplit\/>/g) || []).length !== 1) throw new Error('Validación estructural falló: la fila de ítems no quedó con <w:cantSplit/>.');
  const filas = contenido.filas.map(f => {
    let row = rowTplAtomica
      .replace(/w14:paraId="[0-9A-Fa-f]+"/g, () => `w14:paraId="${nuevoId()}"`)
      .replace(/w14:textId="[0-9A-Fa-f]+"/g, () => `w14:textId="${nuevoId()}"`);
    row = reemplazarToken(row, 'ROW_DESC', f.desc);
    row = reemplazarToken(row, 'ROW_OT', f.ot);
    row = reemplazarToken(row, 'ROW_COD_MUN', f.cod);
    row = reemplazarToken(row, 'ROW_MUNICIPIO', f.mun);
    row = reemplazarToken(row, 'ROW_TOTAL', f.total);
    return row;
  });
  if (filas.length === 0) throw new Error('No hay ítems facturados en ningún transformador del acta.');
  const bloque = filas.join('');
  xml = xml.substring(0, rowStart) + bloque + xml.substring(rowEnd);
  const trInsertadas = (bloque.match(/<w:tr[\s>]/g) || []).length;
  const trDespues = (xml.match(/<w:tr[\s>]/g) || []).length;
  if (trInsertadas !== filas.length || trDespues !== trAntes - 1 + filas.length) {
    throw new Error(`Validación estructural falló: se insertaron ${trInsertadas} filas para ${filas.length} ítems.`);
  }

  // 3) Tokens únicos
  const valores = contenido.valores;
  for (const t of DOCX_TOKENS_UNICOS) {
    const c = contarOcurrencias(xml, `{{${t}}}`);
    if (c !== 1) throw new Error(`Reemplazo falló: {{${t}}} aparece ${c} veces.`);
    xml = reemplazarToken(xml, t, valores[t]);
  }

  // 4) No debe quedar ningún marcador
  if (xml.includes('{{')) {
    const resto = (xml.match(/\{\{[^{}]{0,40}\}?\}?/g) || []).slice(0, 5).join(', ');
    throw new Error(`Quedaron marcadores sin reemplazar en el Word: ${resto}`);
  }
  // 4b) Páginas 2+ con un encabezado cuyo cuerpo empieza debajo del logo; la página 1 conserva el de la plantilla
  xml = await encabezadoPaginasSiguientes(zip, xml, ids);
  // 5) document.xml debe seguir siendo XML bien formado tras clonar filas, marcar el bloque de firmas y ajustar la sección
  //    (DOMParser existe en todo navegador; solo falta si este código se ejecuta fuera de él, p. ej. en pruebas)
  if (typeof DOMParser !== 'undefined') {
    const parseado = new DOMParser().parseFromString(xml, 'application/xml');
    if (parseado.getElementsByTagName('parsererror').length > 0) {
      throw new Error('Validación estructural falló: el document.xml generado no es XML bien formado.');
    }
  }

  zip.file('word/document.xml', xml);
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  return { blob, totalCents: contenido.totalCents, filas: filas.length };
}

// ============================================================================
// .XLSX RESUMEN (SheetJS) — todas las filas trafo × ítem
// ============================================================================
// Filas del resumen (una sola fuente para el .xlsx y la vista previa del Excel)
function construirResumenExcel(p) {
  const trafos = p.trafos || [];
  const a = p.admin || {};

  const aoa = [
    [`Acta de Conciliación de Acción (suministro de accesorios) PLS-RCO / AFINIA – Contrato ${CONTRATO.numero}`],
    [],
    ['Contrato', CONTRATO.numero],
    ['Solicitud de oferta', CONTRATO.solicitudOferta],
    ['Objeto', CONTRATO.objeto],
    ['Proveedor', CONTRATO.contratista],
    ['NIT', valOPend(a.nit)],
    ['Código proveedor', valOPend(a.codigoProveedor)],
    ['Orden de pedido', valOPend(p.pedido)],
    ['Fecha notificación pedido', parseISO(p.fechaNotificacionPedido) ? isoToDDMMYYYY(p.fechaNotificacionPedido) : PENDIENTE],
    ['Fecha de entrega', `${isoToDDMMYYYY(p.fechaEntregaInicioISO)} – ${isoToDDMMYYYY(p.fechaEntregaFinISO)}`],
    ['Plazo de entrega', p.plazoTexto || ''],
    ['Lugar de entrega', CONTRATO.lugarEntrega],
    ['Centro de costo', valOPend(a.centroCosto)],
    ['Reserva presupuestal', valOPend(a.reservaPresupuestal)],
    ['Cuenta contable', valOPend(a.cuentaContable)],
    ['Fecha del acta', isoToDDMMYYYY(p.fechaActaISO)],
    ['Periodo (AAAA-MM)', periodoDe(p.fechaEntregaInicioISO)],
    ['Nº transformadores', trafos.length],
    ['Alcance (final)', p.alcanceFinal || '']
  ];
  aoa.push([]);
  aoa.push(['Matrícula', 'Subestación', 'OT', 'ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)']);

  const primera = aoa.length + 1; // fila Excel (1-indexada) del primer ítem
  const subs = [];
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      const errQty = errorCantidad(it.qty, it.unidad);
      if (errQty) throw new Error(`Cantidad inválida en ${t.matricula}, ítem #${it.id}: ${errQty}.`);
      aoa.push([t.matricula, txt(t.subestacion), valOPend(t.ot), it.id, it.desc, it.unidad,
                parseNum(it.qty), precioCents(it.precio) / 100, null]);
      subs.push(subtotalCents(it));
    }
  }
  if (subs.length === 0) throw new Error('No hay ítems para el resumen en Excel.');
  const ultima = aoa.length;
  const filaTotal = ultima + 1;
  aoa.push(['', '', '', '', '', '', '', 'TOTAL', null]);
  const totalCents = subs.reduce((s, c) => s + c, 0);
  return { aoa, subs, primera, ultima, filaTotal, totalCents };
}

function generateXLSX(p) {
  const FMT = '"$" #,##0.00';
  const { aoa, subs, primera, ultima, filaTotal, totalCents } = p.resumen || construirResumenExcel(p);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = primera; r <= ultima; r++) {
    ws[`H${r}`] = { ...ws[`H${r}`], z: FMT };
    ws[`I${r}`] = { t: 'n', f: `ROUND(H${r}*G${r},2)`, v: subs[r - primera] / 100, z: FMT };
  }
  ws[`I${filaTotal}`] = { t: 'n', f: `SUM(I${primera}:I${ultima})`, v: totalCents / 100, z: FMT };

  ws['!cols'] = [
    { wch: 26 },  // A: Matrícula / etiquetas
    { wch: 24 },  // B: Subestación / valores
    { wch: 14 },  // C: OT
    { wch: 8 },   // D: ItemID
    { wch: 46 },  // E: Descripción
    { wch: 8 },   // F: Unidad
    { wch: 10 },  // G: Cantidad
    { wch: 22 },  // H: Precio unitario
    { wch: 22 }   // I: Subtotal
  ];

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
    case 'edit': return <svg {...props}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>;
    default: return null;
  }
};

const SinDato = ({ children }) => <span style={{color:'var(--ink-mute)',fontStyle:'italic'}}>{children || '— sin dato —'}</span>;
const BadgePendiente = ({ texto }) => <span className="badge-pend">{texto || PENDIENTE}</span>;

// ============================================================================
// HEADER
// ============================================================================
function Header({ admin }) {
  const a = admin || {};
  return (
    <header className="app-header">
      <div className="brand-row">
        <div className="brand">
          <span className="eyebrow">Generador automático</span>
          <h1>Acta de <em>Conciliación</em></h1>
          <span className="sub">Contrato {CONTRATO.numero} · Suministro de elementos y accesorios para transformadores de potencia · PLS-RCO ↔ AFINIA</span>
        </div>
        <div className="ctx-card" data-testid="datos-contrato">
          <div className="ctx-title">Datos del contrato</div>
          <dl className="ctx-grid">
            <dt>Proveedor</dt><dd>{CONTRATO.contratista}</dd>
            <dt>Contrato</dt><dd>{CONTRATO.numero}</dd>
            <dt>Solicitud</dt><dd>{CONTRATO.solicitudOferta}</dd>
            <dt>Valor inicial</dt><dd>$ {fmtEntero(CONTRATO.valorInicial)}</dd>
            <dt>Plazo</dt><dd>{CONTRATO.plazoEjecucionDias} d</dd>
            <dt>Entrega por pedido</dt><dd>{CONTRATO.plazoEntregaPedidoDias} d</dd>
            <dt>Lugar de entrega</dt><dd>{CONTRATO.lugarEntrega}</dd>
            <dt>NIT</dt><dd>{txt(a.nit) ? a.nit : <BadgePendiente/>}</dd>
            <dt>Cód. proveedor</dt><dd>{txt(a.codigoProveedor) ? a.codigoProveedor : <BadgePendiente/>}</dd>
          </dl>
        </div>
      </div>
    </header>
  );
}

// ============================================================================
// STEPPER
// ============================================================================
// alcanzado: paso máximo ya alcanzado aunque no esté "completado" (el Paso 4 cuando el acta está en
// edición allí); así se puede volver a él desde el stepper.
function Stepper({ current, completed, alcanzado = 0, onJump }) {
  const steps = [
    { id: 1, label: 'Transformador' },
    { id: 2, label: 'Ítems facturados' },
    { id: 3, label: 'Datos del acta' },
    { id: 4, label: 'Resumen y descarga' },
  ];
  const tope = Math.max(current, alcanzado, ...completed);
  return (
    <div className="stepper">
      {steps.map((s, idx) => {
        const cls = current === s.id ? 'is-current' : completed.includes(s.id) ? 'is-done' : (s.id > tope) ? 'is-locked' : '';
        return (
          <React.Fragment key={s.id}>
            <div className={`step ${cls}`} data-testid={`step-${s.id}`} onClick={() => { if (cls !== 'is-locked') onJump(s.id); }}>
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
// OT EDITABLE (Pasos 1 y 4)
// ============================================================================
function BadgesOT({ ot, otInventario }) {
  const actual = txt(ot);
  const inv = txt(otInventario);
  return (
    <>
      {inv && actual === inv && <span className="badge-inv" data-testid="badge-ot-inventario">✓ OT del inventario</span>}
      {actual !== inv && (actual || inv) && <span className="badge-inv" data-testid="badge-ot-editada">OT editada</span>}
      {!actual && <span className="badge-pend">sin OT · saldrá PENDIENTE</span>}
    </>
  );
}

function CampoOT({ id, testid, value, inventario, onChange, conNota = true }) {
  return (
    <div className="field" style={{marginBottom:0}}>
      <label htmlFor={id}>OT / OTA <BadgesOT ot={value} otInventario={inventario}/></label>
      <input id={id} data-testid={testid} type="text" className="mono" value={value || ''}
             onChange={e => onChange(e.target.value)}
             placeholder="Nº de OT / OTA a la que se imputa el suministro" autoComplete="off"/>
      {conNota && txt(inventario) && <span className="hint">{OT_NOTA_FUENTE}</span>}
      {conNota && !txt(inventario) && <span className="hint">Sin OT en el inventario. Si la dejas vacía, el acta sale con OT PENDIENTE.</span>}
    </div>
  );
}

// ============================================================================
// STEP 1 — TRANSFORMADOR
// ============================================================================

// Sub-componente: campos editables para matrículas RESPALDO y TRAFO-MOVIL
function CamposEspecialesMatricula({ state, setState, tipoMat }) {
  const [subQuery, setSubQuery] = useState(state.subestacion || '');
  const [showSubList, setShowSubList] = useState(false);
  const [activeSubIdx, setActiveSubIdx] = useState(0);

  const subMatches = useMemo(() => {
    const q = normalize(subQuery);
    if (!q || q.length < 2) return [];
    return SUBESTACIONES
      .filter(s => normalize(s.subestacion).includes(q))
      .slice(0, 15);
  }, [subQuery]);

  const selectSub = useCallback((sub) => {
    setState(s => ({
      ...s,
      subestacion: sub.subestacion,
      municipio: sub.municipio,
      codigoMunicipio: sub.codigo,
      // Autocompletar zona/depto solo si el catálogo los trae; si no, se preservan los valores actuales.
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
    const v = val.toUpperCase();
    // Municipio / cód. DANE de la subestación anterior no se arrastran (ver ubicacionAlCambiarSubestacion)
    setState(s => ({ ...s, subestacion: v, ...ubicacionAlCambiarSubestacion(s, v) }));
  };
  const avisoUb = avisoUbicacion(state);

  const tipoLabel = tipoMat === 'respaldo' ? 'matrícula comodín' : 'transformador móvil';
  const explicacion = tipoMat === 'respaldo'
    ? 'Esta matrícula es un comodín — digita manualmente la ubicación, potencia y serial del transformador al que se destina el suministro.'
    : 'Este transformador es móvil — su potencia y serial son fijos del equipo, pero la subestación donde se encuentra cambia. Digita la ubicación correspondiente al periodo facturado.';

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
          <div style={{minWidth:0}}>
            <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Matrícula seleccionada</div>
            <div className="big" style={{fontSize: tipoMat === 'trafo_movil' ? 14 : 18}}>{state.matricula}</div>
          </div>
        </div>

        <div style={{marginBottom:14}}>
          <CampoOT id="ot" testid="ot-paso1" value={state.ot} inventario={state.otInventario}
                   onChange={v => setState(s => ({...s, ot: v}))}/>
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
                       data-testid={`sub-opt-${m.subestacion}`}
                       onMouseDown={() => selectSub(m)} onMouseEnter={() => setActiveSubIdx(i)}>
                    <span className="ta-mat">{m.subestacion}</span>
                    <span className="ta-sub">
                      {m.zona && m.departamento
                        ? `${m.zona} · ${m.departamento} · ${m.municipio} · DANE ${m.codigo}`
                        : `${m.municipio} · DANE ${m.codigo} · zona/depto manual`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <span className="hint">Si seleccionas una de la lista (o escribes su nombre exacto), se autocompletan municipio y código DANE; si cambias la subestación, los que venían del catálogo se actualizan o se limpian. Si no aparece (o es una colisión de nombre), escríbela libre y digita los demás campos manualmente.</span>
          {avisoUb && (
            <div className="alert alert-warn" data-testid="aviso-ubicacion-paso1" style={{marginTop:8,marginBottom:0,fontSize:12.5}}>
              <Icon name="alert"/>
              <div style={{minWidth:0}}>{avisoUb}</div>
            </div>
          )}
        </div>

        <div className="row-2" style={{marginBottom:14}}>
          <div className="field" style={{marginBottom:0}}>
            <label htmlFor="zona-libre">Zona</label>
            <input id="zona-libre" type="text" value={state.zona || ''}
                   onChange={e => setState(s => ({...s, zona: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_52__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label htmlFor="depto-libre">Departamento</label>
            <input id="depto-libre" type="text" value={state.departamento || ''}
                   onChange={e => setState(s => ({...s, departamento: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_53__..."/>
          </div>
        </div>

        <div className="row-2">
          <div className="field" style={{marginBottom:0}}>
            <label htmlFor="mun-libre">Municipio</label>
            <input id="mun-libre" type="text" value={state.municipio || ''}
                   onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_54__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label htmlFor="dane-libre">Código DANE</label>
            <input id="dane-libre" type="text" className="mono" inputMode="numeric" maxLength={5} value={state.codigoMunicipio || ''}
                   onChange={e => setState(s => ({...s, codigoMunicipio: e.target.value.replace(/\D/g, '')}))}
                   placeholder="5 dígitos"/>
            {txt(state.codigoMunicipio) && !daneValido(state.codigoMunicipio) && <span className="field-error">El código DANE debe tener 5 dígitos</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Step1Transformador({ state, setState, onNext }) {
  const [query, setQuery] = useState(state.matricula || '');
  const [showList, setShowList] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  const matches = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    return OTS
      .filter(o => normalize(o.matricula).includes(q) || normalize(o.subestacion).includes(q))
      .slice(0, 30);
  }, [query]);

  const selectMatch = useCallback((ot) => {
    const tipo = ot.tipo || 'normal';
    setState(s => ({
      ...s,
      matricula: ot.matricula,
      tipoMatricula: tipo,
      // Matrículas normales: arrastrar todo del inventario. Especiales: ubicación editable vacía.
      subestacion: tipo === 'normal' ? (ot.subestacion || '') : '',
      zona: tipo === 'normal' ? (ot.zona || '') : '',
      departamento: tipo === 'normal' ? (ot.departamento || '') : '',
      ot: ot.ot || '',
      otInventario: ot.ot || '',
      municipio: tipo === 'normal' ? (ot.municipio || '') : '',
      codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
      municipioManual: tipo === 'normal' ? (ot.municipio == null || ot.municipio === '') : true,
      // SN y MVA: arrastrar para normal y trafo_movil; vacío para respaldo
      sn: ot.sn || '',
      mva: (ot.mva != null) ? String(ot.mva) : '',
      snInventario: ot.sn || '',
      mvaInventario: (ot.mva != null) ? String(ot.mva) : ''
    }));
    setQuery(ot.matricula);
    setShowList(false);
  }, [setState]);

  const onKey = (e) => {
    if (!showList || matches.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => Math.min(i+1, matches.length-1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => Math.max(i-1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); selectMatch(matches[activeIdx]); }
    else if (e.key === 'Escape') setShowList(false);
  };

  const isSelected = !!state.matricula;
  const tipoMat = state.tipoMatricula || 'normal';
  const isEspecial = tipoMat !== 'normal';

  // Validación condicional para "Continuar" (la OT no es obligatoria: si falta sale PENDIENTE)
  let canContinue = false;
  if (isSelected) {
    if (tipoMat === 'normal') {
      canContinue = !!state.subestacion && !!state.municipio && daneValido(state.codigoMunicipio);
    } else {
      // trafo_movil y respaldo: subestación + zona + depto + municipio + cód DANE (5 dígitos)
      canContinue = !!state.subestacion && !!state.zona && !!state.departamento && !!state.municipio && daneValido(state.codigoMunicipio);
    }
  }

  const nNormales = OTS.filter(o => (o.tipo || 'normal') === 'normal').length;

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 1 / 4</div>
        <h2>Selección del transformador</h2>
        <p>Escribe la matrícula o el nombre de la subestación. Los demás datos se completan automáticamente desde el inventario de {OTS.length} matrículas ({nNormales} transformadores fijos). La OT precargada debe validarse.</p>
      </div>

      <div className="field">
        <label htmlFor="mat">Matrícula del transformador</label>
        <div className="typeahead">
          <input
            id="mat" ref={inputRef} type="text" className="mono"
            placeholder="Ej. __SGM_DATO_20__, __SGM_DATO_21__, __SGM_DATO_50__, RESPALDO, TRAFO-MOVIL..."
            value={query}
            onChange={e => { setQuery(e.target.value); setShowList(true); setActiveIdx(0); }}
            onFocus={() => setShowList(true)}
            onBlur={() => setTimeout(() => setShowList(false), 150)}
            onKeyDown={onKey}
            autoComplete="off"
          />
          {showList && query && (
            <div className="typeahead-list">
              {matches.length === 0 ? (
                <div className="typeahead-empty">Ninguna matrícula coincide. Verifica la escritura.</div>
              ) : matches.map((m, i) => (
                <div key={m.matricula} className={`typeahead-item ${i === activeIdx ? 'is-active' : ''}`}
                     data-testid={`mat-opt-${m.matricula}`}
                     onMouseDown={() => selectMatch(m)} onMouseEnter={() => setActiveIdx(i)}>
                  <span className="ta-mat">{m.matricula}</span>
                  <span className="ta-sub">
                    {m.tipo === 'respaldo' ? 'COMODÍN — todos los campos editables' :
                     m.tipo === 'trafo_movil' ? `MÓVIL — ${m.mva} MVA, SN ${m.sn} (subestación libre)` :
                     `${m.subestacion} · ${m.zona} · ${m.departamento}`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {isSelected && tipoMat === 'normal' && (
        <div className="resolved">
          <div className="res-mat">
            <div style={{minWidth:0}}>
              <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Matrícula resuelta</div>
              <div className="big">{state.matricula}</div>
            </div>
            <div style={{ textAlign: 'right', minWidth:0 }}>
              <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Subestación</div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600, fontSize: 16 }}>{state.subestacion}</div>
            </div>
          </div>
          <dl className="res-grid">
            <div><dt>Zona</dt><dd>{state.zona}</dd></div>
            <div><dt>Departamento</dt><dd>{state.departamento}</dd></div>
            <div><dt>Municipio</dt><dd>{state.municipio || <SinDato>— pendiente —</SinDato>}</dd></div>
            <div><dt>Serial (SN)</dt><dd>{state.sn || <SinDato/>}</dd></div>
            <div><dt>Potencia</dt><dd>{state.mva ? `${state.mva} MVA` : <SinDato/>}</dd></div>
            <div><dt>Cód. DANE</dt><dd>{state.codigoMunicipio || <SinDato>— pendiente —</SinDato>}</dd></div>
          </dl>
          <div style={{marginTop:14,paddingTop:14,borderTop:'1px dashed var(--accent-2-soft)'}}>
            <CampoOT id="ot" testid="ot-paso1" value={state.ot} inventario={state.otInventario}
                     onChange={v => setState(s => ({...s, ot: v}))}/>
          </div>
        </div>
      )}

      {isSelected && tipoMat === 'normal' && state.municipioManual && (
        <div style={{ marginTop: 18 }}>
          <div className="alert alert-warn">
            <Icon name="alert"/>
            <div>
              <strong>La subestación {state.subestacion} no tiene municipio resuelto en el catálogo.</strong> Ingrésalos manualmente (verificados contra el SUI / DANE).
            </div>
          </div>
          <div className="row-2">
            <div className="field">
              <label htmlFor="mun-manual">Municipio</label>
              <input id="mun-manual" type="text" value={state.municipio || ''} onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}/>
            </div>
            <div className="field">
              <label htmlFor="dane-manual">Código DANE del municipio</label>
              <input id="dane-manual" type="text" className="mono" inputMode="numeric" maxLength={5} value={state.codigoMunicipio || ''} onChange={e => setState(s => ({...s, codigoMunicipio: e.target.value.replace(/\D/g, '')}))}/>
              {txt(state.codigoMunicipio) && !daneValido(state.codigoMunicipio) && <span className="field-error">El código DANE debe tener 5 dígitos</span>}
            </div>
          </div>
        </div>
      )}

      {isSelected && tipoMat === 'normal' && !state.municipioManual && (
        <div style={{ marginTop: 14 }}>
          <div className="alert alert-info">
            <Icon name="check"/>
            <div>
              <strong>Ubicación autocompletada desde el inventario.</strong> Cód. DANE municipio <span className="mono">{state.codigoMunicipio}</span>. Si necesitas modificar el SN o la potencia (ej. transformador reemplazado), podrás editarlos en el Paso 3.
            </div>
          </div>
        </div>
      )}

      {isSelected && isEspecial && (
        // key: al pasar de una matrícula especial a otra se remonta y el texto local de la subestación
        // (subQuery) se reinicia con el estado (evita mostrar una subestación que ya no está en el estado)
        <CamposEspecialesMatricula key={state.matricula} state={state} setState={setState} tipoMat={tipoMat}/>
      )}

      <div className="btn-row right">
        <button className="btn btn-primary" data-testid="next-1" disabled={!canContinue} onClick={onNext}>
          Continuar <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// Mensaje de la confirmación de «Nueva acta» (descarta el acta en edición)
const MSG_DESCARTAR_ACTA = 'Se descartarán los transformadores, los ítems, las fechas, la orden de pedido y el alcance del acta en edición. Los datos administrativos se conservan. Esta acción no se puede deshacer.';

// Aviso de los Pasos 1 y 2 cuando el acta ya se está editando en el Paso 4
function AvisoEdicionPaso4({ paso, onIrPaso4, onNuevaActa }) {
  const [confirmar, setConfirmar] = useState(false);
  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso {paso} / 4</div>
        <h2>{paso === 1 ? 'Selección del transformador' : 'Selección de ítems facturados'}</h2>
      </div>
      <div className="alert alert-info" data-testid="aviso-paso4" style={{marginBottom:0}}>
        <Icon name="info"/>
        <div>
          <strong>El acta ya está en edición en el Paso 4 (transformadores e ítems se editan allí).</strong>
          <div style={{marginTop:4}}>Para cambiar transformadores, sus datos o los ítems facturados usa el Paso 4. Si quieres empezar otra acta desde cero, usa «Nueva acta».</div>
        </div>
      </div>
      <div className="btn-row">
        <button className="btn btn-ghost" type="button" data-testid="nueva-acta" onClick={() => setConfirmar(true)}>Nueva acta</button>
        <button className="btn btn-primary" type="button" data-testid="ir-paso-4" onClick={onIrPaso4}>Ir al Paso 4 <Icon name="arrow-right"/></button>
      </div>
      {confirmar && (
        <ConfirmModal
          title="Descartar el acta en edición"
          message={MSG_DESCARTAR_ACTA}
          confirmLabel="Sí, empezar una nueva acta"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => { setConfirmar(false); onNuevaActa(); }}
          onCancel={() => setConfirmar(false)}
        />
      )}
    </div>
  );
}

// ============================================================================
// STEP 2 — ÍTEMS
// ============================================================================
function Step2Items({ state, setState, onNext, onBack }) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = normalize(search);
    if (!q) return CATALOGO;
    return CATALOGO.filter(it =>
      normalize(it.desc).includes(q) ||
      String(it.id).includes(q) ||
      normalize(it.unidad).includes(q)
    );
  }, [search]);

  const isSelected = id => !!state.items.find(i => i.id === id);

  const toggle = (it) => {
    if (isSelected(it.id)) {
      setState(s => ({ ...s, items: s.items.filter(i => i.id !== it.id) }));
    } else {
      setState(s => ({ ...s, items: [...s.items, { id: it.id, desc: it.desc, unidad: it.unidad, precio: it.precio, qty: 1 }] }));
    }
  };

  const updateQty = (id, qty) => {
    setState(s => ({ ...s, items: s.items.map(i => i.id === id ? { ...i, qty } : i) }));
  };

  const totalCents = state.items.reduce((sum, it) => sum + subtotalCents(it), 0);
  const hayInvalidas = state.items.some(i => errorCantidad(i.qty, i.unidad));
  const canContinue = state.items.length > 0 && !hayInvalidas;

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 2 / 4</div>
        <h2>Selección de ítems facturados</h2>
        <p>Catálogo del contrato ({CATALOGO.length} ítems · valores unitarios sin IVA según la comunicación de aceptación). Selecciona los ítems suministrados y digita las cantidades: deben ser mayores que 0; los ítems en UND solo admiten cantidades enteras (Mts y Kg admiten hasta 3 decimales, con coma decimal y sin punto de miles). El alcance del acta se propondrá con base en estos ítems.</p>
      </div>

      <div className="items-search">
        <Icon name="search"/>
        <input type="text" data-testid="buscar-item" placeholder="Buscar por descripción, código o unidad (ej. __SGM_DATO_51__...)"
               value={search} onChange={e => setSearch(e.target.value)}/>
      </div>

      <div className="items-list">
        {filtered.length === 0 ? (
          <div className="selected-empty">Ningún ítem coincide con la búsqueda.</div>
        ) : filtered.map(it => (
          <div key={it.id} className={`item-row ${isSelected(it.id) ? 'is-selected' : ''}`}>
            <div className="item-id">{it.id}</div>
            <div className="item-desc">
              {it.desc}
              <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:2,fontFamily:"'JetBrains Mono', monospace"}}>
                {it.unidad} · <strong style={{color:'var(--accent)'}}>$ {fmtMoney(precioCents(it.precio))}</strong> c/u
              </div>
            </div>
            <div className="item-unidad">{it.unidad}</div>
            <div className="item-precio">$ {fmtMoney(precioCents(it.precio))}</div>
            <div className="item-action">
              <button type="button" data-testid={`add-item-${it.id}`} onClick={() => toggle(it)}>
                {isSelected(it.id) ? <><Icon name="x" size={12}/> Quitar</> : <><Icon name="plus" size={12}/> Agregar</>}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="selected-table">
        <div className="selected-head">
          <div>ID</div><div>Descripción</div><div style={{ textAlign: 'center' }}>Cantidad</div>
          <div style={{ textAlign: 'right' }}>Precio Unit.</div><div style={{ textAlign: 'right' }}>Subtotal</div><div></div>
        </div>
        {state.items.length === 0 ? (
          <div className="selected-empty">No hay ítems seleccionados todavía. Usa "Agregar" en la lista superior.</div>
        ) : state.items.map(it => {
          const err = errorCantidad(it.qty, it.unidad);
          return (
            <div key={it.id} className="selected-row" style={err ? {background:'#FFF6F6'} : {}}>
              <div className="sel-id" data-label="ID"># {it.id}</div>
              <div className="sel-desc" data-label="Descripción">{it.desc}<br/><span style={{ color: 'var(--ink-mute)', fontSize: 11.5 }}>{it.unidad} · $ {fmtMoney(precioCents(it.precio))} c/u</span></div>
              <div data-label="Cantidad">
                <input type="text" inputMode="decimal" className="qty" data-testid={`qty-${it.id}`}
                       aria-invalid={err ? 'true' : 'false'}
                       value={it.qty} onChange={e => updateQty(it.id, e.target.value)}/>
              </div>
              <div className="sel-precio" data-label="Precio">$ {fmtMoney(precioCents(it.precio))}</div>
              <div className="sel-sub" data-label="Subtotal">$ {fmtMoney(subtotalCents(it))}</div>
              <div className="sel-remove" data-label="">
                <button type="button" title="Quitar ítem" onClick={() => toggle(it)}><Icon name="trash" size={14}/></button>
              </div>
              {err && <span className="field-error qty-error" data-testid={`qty-error-${it.id}`}>{err}</span>}
            </div>
          );
        })}
        {state.items.length > 0 && (
          <div className="selected-total">
            <span className="lbl">Total {state.items.length} {state.items.length === 1 ? 'ítem' : 'ítems'}</span>
            <span className="val">$ {fmtMoney(totalCents)}</span>
          </div>
        )}
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" data-testid="back-2" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" data-testid="next-2" disabled={!canContinue} onClick={onNext}>
          Continuar a datos del acta <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 3 — DATOS DEL ACTA
// ============================================================================
function PlazoChip({ plazo }) {
  const cls = plazo.estado === 'dentro' ? 'chip chip-ok'
    : (plazo.estado === 'fuera' || plazo.estado === 'error') ? 'chip chip-bad'
    : 'chip chip-neutral';
  return <span className={cls} data-testid="plazo-chip" data-estado={plazo.estado}>{plazo.texto}</span>;
}

function Step3Datos({ state, setState, onNext, onBack }) {
  const [intentado, setIntentado] = useState(false);
  const trafos = getTrafosLista(state);
  const principal = trafos[0] || {};
  const hayItems = trafos.some(t => (t.items || []).length > 0);

  // Auto-proponer alcance al entrar a este paso si está vacío y hay ítems seleccionados
  useEffect(() => {
    const ts = getTrafosLista(state);
    if (!state.alcance && ts.some(t => (t.items || []).length > 0)) {
      const propuesto = generarAlcancePropuesto(ts);
      setState(s => ({ ...s, alcance: propuesto, alcanceAutoGen: propuesto }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const regenerarAlcance = () => {
    setState(s => {
      const propuesto = generarAlcancePropuesto(getTrafosLista(s));
      return { ...s, alcance: propuesto, alcanceAutoGen: propuesto };
    });
  };

  // SN/MVA del transformador principal: si trafosFacturados está poblado se edita trafosFacturados[0]
  const setPrincipal = (patch) => setState(s => {
    if ((s.trafosFacturados || []).length > 0) {
      const nuevos = [...s.trafosFacturados];
      nuevos[0] = { ...nuevos[0], ...patch };
      return { ...s, trafosFacturados: nuevos };
    }
    return { ...s, ...patch };
  });
  const setAdmin = (key, value) => setState(s => ({ ...s, admin: { ...(s.admin || {}), [key]: value } }));
  const setCampo = (key) => (e) => { const v = e.target.value; setState(s => ({ ...s, [key]: v })); };

  const alcanceFueEditado = state.alcance && state.alcanceAutoGen && state.alcance !== state.alcanceAutoGen;
  const errors = intentado ? erroresDatosActa(state) : {};
  const submit = () => {
    setIntentado(true);
    const e = erroresDatosActa(state);
    if (Object.keys(e).length === 0) onNext();
  };

  const pInicio = parseISO(state.fechaEntregaInicio);
  const plazo = calcularPlazo(state.fechaNotificacionPedido, state.fechaEntregaFin);
  const errorNotificacion = errors.fechaNotificacionPedido || (plazo.estado === 'error' ? 'La entrega fin es anterior a la notificación de la orden de pedido' : null);
  const alcanceFinal = txt(state.alcance) ? construirAlcanceFinal(state.alcance, trafos) : '';
  const admin = state.admin || {};
  const snInv = txt(principal.snInventario), mvaInv = txt(principal.mvaInventario);
  const snAct = principal.sn || '', mvaAct = principal.mva == null ? '' : String(principal.mva);

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 3 / 4</div>
        <h2>Datos del acta</h2>
        <p>El periodo facturado es el mes calendario de la fecha del servicio. El plazo de entrega se controla contra los {CONTRATO.plazoEntregaPedidoDias} días calendario de la comunicación de aceptación. El alcance se propone con base en los ítems seleccionados — puedes editarlo libremente.</p>
      </div>

      <div className="resumen-section">
        <h3>Fechas</h3>
        <div className="row-2">
          <div className="field">
            <label htmlFor="fa">Fecha del acta</label>
            <input id="fa" data-testid="fa" type="date" value={state.fechaActa || ''} onChange={setCampo('fechaActa')}/>
            {errors.fechaActa && <span className="field-error">{errors.fechaActa}</span>}
          </div>
          <div className="field">
            <label htmlFor="periodo">Periodo derivado</label>
            <input id="periodo" data-testid="periodo" type="text" disabled
                   value={pInicio ? `${MESES_LOWER[pInicio.m - 1]} de ${pInicio.y}  (${periodoDe(state.fechaEntregaInicio)})` : '— Selecciona la fecha de entrega inicio —'}
                   style={{ background: 'var(--bg)', color: 'var(--ink-soft)' }}/>
            <span className="hint">Mes calendario completo de la fecha del servicio · inicio (en el Word: Periodo Facturado 01/MM/AA - último día).</span>
          </div>
        </div>
        <div className="row-2">
          <div className="field">
            <label htmlFor="fsi">Fecha del servicio (entrega) · inicio</label>
            <input id="fsi" data-testid="fsi" type="date" value={state.fechaEntregaInicio || ''} onChange={setCampo('fechaEntregaInicio')}/>
            {errors.fechaEntregaInicio && <span className="field-error">{errors.fechaEntregaInicio}</span>}
          </div>
          <div className="field">
            <label htmlFor="fsf">Fecha del servicio (entrega) · fin</label>
            <input id="fsf" data-testid="fsf" type="date" value={state.fechaEntregaFin || ''} onChange={setCampo('fechaEntregaFin')}/>
            {errors.fechaEntregaFin && <span className="field-error">{errors.fechaEntregaFin}</span>}
          </div>
        </div>
      </div>

      <div className="resumen-section">
        <h3>Orden de pedido</h3>
        <div className="row-2">
          <div className="field">
            <label htmlFor="pedido">Nº orden de pedido (SAP) {!txt(state.pedido) && <BadgePendiente/>}</label>
            <input id="pedido" data-testid="pedido" type="text" className="mono" value={state.pedido || ''}
                   onChange={setCampo('pedido')} placeholder="Opcional — si queda vacío sale PENDIENTE" autoComplete="off"/>
            {txt(CONTRATO.pedido) && <span className="hint">Precargado del acta modelo PLS-RCO (__SGM_DATO_18__): {CONTRATO.pedido}. Cámbialo si la orden de pedido es otra.</span>}
          </div>
          <div className="field">
            <label htmlFor="fnp">Fecha de notificación de la orden</label>
            <input id="fnp" data-testid="fnp" type="date" value={state.fechaNotificacionPedido || ''} onChange={setCampo('fechaNotificacionPedido')}/>
            {errorNotificacion && <span className="field-error">{errorNotificacion}</span>}
            <span className="hint">Opcional. Plazo de entrega de cada pedido: {CONTRATO.plazoEntregaPedidoDias} días calendario desde la notificación de la orden (comunicación de aceptación).</span>
          </div>
        </div>
        <div style={{marginTop:-4,marginBottom:6}}>
          <PlazoChip plazo={plazo}/>
        </div>
        <span className="hint" style={{fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic'}}>Control informativo: se muestra en el resumen y en el Excel y no bloquea la generación, salvo que la entrega fin sea anterior a la notificación (fechas incoherentes).</span>
      </div>

      <div className="resumen-section">
        <h3>Transformador principal{principal.matricula ? ` · ${principal.matricula}` : ''}</h3>
        <div className="row-2">
          <div className="field">
            <label htmlFor="sn">
              Serial (SN)
              {snInv && snAct === snInv && <span className="badge-inv">✓ del inventario</span>}
              {snInv && snAct !== snInv && snAct !== '' && <span className="badge-edit">modificado</span>}
            </label>
            <input id="sn" data-testid="sn" type="text" className="mono" value={snAct}
                   onChange={e => setPrincipal({ sn: e.target.value })}
                   placeholder="Ej. __SGM_DATO_12__"/>
            {errors.sn && <span className="field-error">{errors.sn}</span>}
            {snInv && snAct !== snInv && snAct !== '' && (
              <span className="hint" style={{color:'var(--bad)',fontStyle:'normal'}}>
                Sobreescribiste el valor del inventario ({snInv}). Verifica si el transformador fue reemplazado físicamente.
              </span>
            )}
          </div>
          <div className="field">
            <label htmlFor="mva">
              Potencia nominal (MVA)
              {mvaInv && mvaAct === mvaInv && <span className="badge-inv">✓ del inventario</span>}
              {mvaInv && mvaAct !== mvaInv && mvaAct !== '' && <span className="badge-edit">modificado</span>}
            </label>
            <input id="mva" data-testid="mva" type="text" inputMode="decimal" className="mono" value={mvaAct}
                   onChange={e => setPrincipal({ mva: e.target.value })}
                   placeholder="Ej. 20 ó 12.5"/>
            {errors.mva && <span className="field-error">{errors.mva}</span>}
            {mvaInv && mvaAct !== mvaInv && mvaAct !== '' && (
              <span className="hint" style={{color:'var(--bad)',fontStyle:'normal'}}>
                Sobreescribiste el valor del inventario ({mvaInv} MVA). Verifica que sea correcto.
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="resumen-section">
        <h3>Alcance del suministro</h3>
        <div className="field">
          <label htmlFor="alc" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}>
            <span>
              Alcance del suministro
              {state.alcanceAutoGen && !alcanceFueEditado && <span className="badge-inv">✓ propuesto desde ítems</span>}
              {alcanceFueEditado && <span className="badge-edit">editado</span>}
            </span>
            {hayItems && (
              <button type="button" className="btn btn-ghost" data-testid="regenerar-alcance"
                      style={{padding:'5px 10px',fontSize:11.5,letterSpacing:0,textTransform:'none',fontWeight:500}}
                      onClick={regenerarAlcance}>
                <Icon name="sparkle" size={12}/> Regenerar desde ítems
              </button>
            )}
          </label>
          <textarea id="alc" data-testid="alc" rows={4} value={state.alcance || ''}
                    onChange={setCampo('alcance')}
                    placeholder="Ej. SUMINISTRO DE ELEMENTOS Y ACCESORIOS PARA TRANSFORMADORES DE POTENCIA: __SGM_DATO_23__, __SGM_DATO_33__."/>
          {errors.alcance && <span className="field-error">{errors.alcance}</span>}
          <span className="hint">Formato del acta modelo: «SUMINISTRO DE ACCESORIOS PARA TRANSFORMADORES DE POTENCIA EN LA ZONA …, SUMINISTRO DE …». No se concatenan matrículas: la OT de cada fila identifica el transformador.</span>
        </div>

        {alcanceFinal && (
          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            <Icon name="info"/>
            <div style={{minWidth:0}}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Alcance final que aparecerá en el acta:</div>
              <div style={{ fontSize: 12.5, lineHeight: 1.5, overflowWrap:'anywhere' }} data-testid="alcance-final">{alcanceFinal}</div>
            </div>
          </div>
        )}
      </div>

      <div className="resumen-section" style={{marginBottom:0}}>
        <h3>Datos administrativos</h3>
        <div className="alert alert-info">
          <Icon name="info"/>
          <div>Precargados del acta modelo PLS-RCO (__SGM_DATO_18__, zona __SGM_DATO_55__); no figuran en la comunicación de aceptación. Son editables; si alguno queda vacío, el acta sale con PENDIENTE.</div>
        </div>
        <div className="row-3">
          {CAMPOS_ADMIN.slice(0, 3).map(c => (
            <div className="field" key={c.key}>
              <label htmlFor={c.id}>{c.label} {!txt(admin[c.key]) && <BadgePendiente/>}</label>
              <input id={c.id} data-testid={c.id} type="text" className="mono" value={admin[c.key] || ''}
                     onChange={e => setAdmin(c.key, e.target.value)} autoComplete="off"/>
            </div>
          ))}
        </div>
        <div className="row-2">
          {CAMPOS_ADMIN.slice(3, 5).map(c => (
            <div className="field" key={c.key}>
              <label htmlFor={c.id}>{c.label} {!txt(admin[c.key]) && <BadgePendiente/>}</label>
              <input id={c.id} data-testid={c.id} type="text" className="mono" value={admin[c.key] || ''}
                     onChange={e => setAdmin(c.key, e.target.value)} autoComplete="off"/>
            </div>
          ))}
        </div>
        <div className="row-2">
          {CAMPOS_ADMIN.slice(5, 7).map(c => (
            <div className="field" key={c.key}>
              <label htmlFor={c.id}>{c.label} {!txt(admin[c.key]) && <BadgePendiente/>}</label>
              <input id={c.id} data-testid={c.id} type="text" value={admin[c.key] || ''}
                     onChange={e => setAdmin(c.key, e.target.value)} autoComplete="off"/>
              {c.key === 'firmanteNombre' && <span className="hint">Como en el acta modelo. La comunicación de aceptación lo nombra __SGM_DATO_02__ (Representante Legal).</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" data-testid="back-3" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" data-testid="next-3" onClick={submit}>Continuar <Icon name="arrow-right"/></button>
      </div>
      {intentado && Object.keys(errors).length > 0 && (
        <div className="field-error" style={{textAlign:'right'}}>Revisa los campos marcados antes de continuar.</div>
      )}
    </div>
  );
}

// ============================================================================
// STEP 4 — COMPONENTES DE EDICIÓN (multi-trafo, multi-ítem)
// ============================================================================

// Selector de transformadores embebido — agrega trafos al acta desde el Paso 4.
// Bloquea matrículas que ya están en el acta marcándolas como "YA EN EL ACTA".
function TrafoSelectorEmbed({ existingMatriculas, onAdd, onCancel }) {
  const [search, setSearch] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const matches = useMemo(() => {
    const q = normalize(search);
    if (!q) return OTS.slice(0, 30);
    return OTS.filter(o =>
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
    <div style={{ marginTop: 12, padding: '14px 16px', background: '#F0F5FA', border: '1px solid #B8D2E5', borderRadius: 6 }}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
        <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--accent)',fontWeight:700}}>
          Agregar transformador al acta
        </div>
        <button onClick={onCancel} type="button" title="Cerrar"
                style={{background:'transparent',border:'none',color:'var(--ink-mute)',cursor:'pointer',padding:4,borderRadius:4,display:'flex'}}>
          <Icon name="x" size={14}/>
        </button>
      </div>

      <div className="typeahead">
        <input type="text" className="mono" data-testid="buscar-trafo"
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
                   data-testid={`trafo-opt-${m.matricula}`}
                   style={yaEnActa ? {opacity:0.5,cursor:'not-allowed'} : {}}
                   onMouseEnter={() => setActiveIdx(i)}
                   onMouseDown={e => { e.preventDefault(); if (!yaEnActa) onAdd(m); }}>
                <span className="ta-mat">{m.matricula}</span>
                <span className="ta-sub">
                  {m.tipo === 'respaldo' ? 'COMODÍN — todos los campos editables' :
                   m.tipo === 'trafo_movil' ? `MÓVIL — ${m.mva} MVA, SN ${m.sn}` :
                   `${m.subestacion} · ${m.zona} · ${m.departamento} · ${m.municipio || '—'}`}
                </span>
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
        Selecciona un transformador para agregarlo al acta. Si es especial (RESPALDO/MÓVIL), completa su ubicación, SN y MVA con «Editar datos».
      </div>
    </div>
  );
}

// Selector de ítems embebido — agrega ítems a un trafo desde el Paso 4.
// Si el ítem ya está en ese trafo, suma 1 a la cantidad existente.
function ItemSelectorEmbed({ existingIds, onAdd, onCancel }) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = normalize(search);
    if (!q) return CATALOGO.slice(0, 50);
    return CATALOGO.filter(it =>
      normalize(it.desc).includes(q) ||
      String(it.id).includes(q) ||
      normalize(it.unidad || '').includes(q)
    );
  }, [search]);

  return (
    <div style={{ marginTop: 12, padding: '14px 16px', background: '#FEFAF0', border: '1px solid #F0DDA0', borderRadius: 6 }}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
        <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--accent-2)',fontWeight:700}}>
          Agregar ítem al transformador
        </div>
        <button onClick={onCancel} type="button" title="Cerrar"
                style={{background:'transparent',border:'none',color:'var(--ink-mute)',cursor:'pointer',padding:4,borderRadius:4,display:'flex'}}>
          <Icon name="x" size={14}/>
        </button>
      </div>

      <div className="items-search" style={{marginBottom:10}}>
        <Icon name="search"/>
        <input type="text" placeholder="Buscar ítem por descripción, código o unidad (ej. __SGM_DATO_51__...)"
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
                <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:2,fontFamily:"'JetBrains Mono', monospace"}}>
                  {it.unidad} · <strong style={{color:'var(--accent)'}}>$ {fmtMoney(precioCents(it.precio))}</strong> c/u
                </div>
              </div>
              <div className="item-unidad">{it.unidad}</div>
              <div className="item-precio">$ {fmtMoney(precioCents(it.precio))}</div>
              <div className="item-action">
                <button onClick={() => onAdd(it)} type="button" data-testid={`add-item-${it.id}`}>
                  <Icon name="plus" size={12}/> {yaFacturado ? 'Sumar 1' : 'Agregar'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{marginTop:8,fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic'}}>
        Selecciona un ítem para agregarlo. Si ya está facturado en este trafo, sumará 1 a la cantidad existente.
      </div>
    </div>
  );
}

// Formulario "Editar datos" de un transformador del acta (Paso 4)
function TrafoEditForm({ idx, t, onPatch, onClose }) {
  const [subFocus, setSubFocus] = useState(false);
  const subMatches = useMemo(() => {
    const q = normalize(t.subestacion || '');
    if (q.length < 2) return [];
    return SUBESTACIONES.filter(s => normalize(s.subestacion).includes(q)).slice(0, 8);
  }, [t.subestacion]);
  // La lista se oculta solo si la subestación ya quedó resuelta: el texto es el nombre exacto de la única
  // coincidencia Y municipio / cód. DANE son los del catálogo. Si no, la sugerencia sigue a la vista.
  const entradaExacta = subestacionExacta(t.subestacion);
  const exacta = subMatches.length === 1 && subMatches[0] === entradaExacta
    && ubicacionCoincide(t, { municipio: entradaExacta.municipio, codigoMunicipio: entradaExacta.codigo });
  const mvaTxt = t.mva == null ? '' : String(t.mva);
  // Al reescribir la subestación: autocompletar (nombre exacto) o limpiar municipio / DANE heredados
  const onSubChange = (e) => {
    const v = e.target.value.toUpperCase();
    onPatch(prev => ({ subestacion: v, ...ubicacionAlCambiarSubestacion(prev, v) }));
  };

  return (
    <div className="trafo-edit" data-testid={`trafo-edit-${idx}`}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:12,flexWrap:'wrap'}}>
        <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--accent)',fontWeight:700,minWidth:0,overflowWrap:'anywhere'}}>
          Editar datos · <span className="mono" style={{letterSpacing:0}}>{t.matricula}</span>
        </div>
        <button type="button" className="btn btn-ghost" data-testid={`edit-trafo-${idx}-listo`}
                style={{padding:'5px 12px',fontSize:12}} onClick={onClose}>
          <Icon name="check" size={12}/> Listo
        </button>
      </div>

      <div className="row-3">
        <div className="field">
          <label htmlFor={`trafo-${idx}-ot`}>OT / OTA <BadgesOT ot={t.ot} otInventario={t.otInventario}/></label>
          <input id={`trafo-${idx}-ot`} data-testid={`trafo-${idx}-ot`} type="text" className="mono"
                 value={t.ot || ''} onChange={e => onPatch({ ot: e.target.value })} autoComplete="off"/>
        </div>
        <div className="field">
          <label htmlFor={`trafo-${idx}-sn`}>Serial (SN)</label>
          <input id={`trafo-${idx}-sn`} data-testid={`trafo-${idx}-sn`} type="text" className="mono"
                 value={t.sn || ''} onChange={e => onPatch({ sn: e.target.value })} autoComplete="off"/>
        </div>
        <div className="field">
          <label htmlFor={`trafo-${idx}-mva`}>Potencia (MVA)</label>
          <input id={`trafo-${idx}-mva`} data-testid={`trafo-${idx}-mva`} type="text" inputMode="decimal" className="mono"
                 value={mvaTxt} onChange={e => onPatch({ mva: e.target.value })} placeholder="Ej. 12.5" autoComplete="off"/>
        </div>
      </div>
      <div className="hint" style={{fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic',marginTop:-8,marginBottom:14}}>
        {txt(t.otInventario) ? OT_NOTA_FUENTE : 'Sin OT en el inventario. Si la dejas vacía, el acta sale con OT PENDIENTE.'}
      </div>

      <div className="field">
        <label htmlFor={`trafo-${idx}-sub`}>Subestación</label>
        <input id={`trafo-${idx}-sub`} data-testid={`trafo-${idx}-sub`} type="text" autoComplete="off"
               value={t.subestacion || ''}
               onChange={onSubChange}
               onFocus={() => setSubFocus(true)}
               onBlur={() => setTimeout(() => setSubFocus(false), 150)}
               style={{textTransform:'uppercase'}}/>
        {subFocus && subMatches.length > 0 && !exacta && (
          <div className="sub-sugerencias">
            {subMatches.map(s => (
              <div key={s.subestacion} className="typeahead-item" data-testid={`sub-opt-${idx}-${s.subestacion}`}
                   onMouseDown={e => { e.preventDefault(); onPatch({ subestacion: s.subestacion, municipio: s.municipio, codigoMunicipio: s.codigo }); setSubFocus(false); }}>
                <span className="ta-mat">{s.subestacion}</span>
                <span className="ta-sub">{s.municipio} · DANE {s.codigo}</span>
              </div>
            ))}
          </div>
        )}
        <span className="hint">Si eliges una subestación de la lista (o escribes su nombre exacto) se completan municipio y código DANE del catálogo; si cambias la subestación, los que venían del catálogo se actualizan o se limpian. Zona y departamento no están en el catálogo: verifícalos a mano.</span>
      </div>

      <div className="row-2">
        <div className="field">
          <label htmlFor={`trafo-${idx}-zona`}>Zona</label>
          <input id={`trafo-${idx}-zona`} data-testid={`trafo-${idx}-zona`} type="text" autoComplete="off"
                 value={t.zona || ''} onChange={e => onPatch({ zona: e.target.value.toUpperCase() })}/>
        </div>
        <div className="field">
          <label htmlFor={`trafo-${idx}-depto`}>Departamento</label>
          <input id={`trafo-${idx}-depto`} data-testid={`trafo-${idx}-depto`} type="text" autoComplete="off"
                 value={t.departamento || ''} onChange={e => onPatch({ departamento: e.target.value.toUpperCase() })}/>
        </div>
      </div>
      {idx === 0 && (
        <div className="hint" style={{fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic',marginTop:-8,marginBottom:14}}>
          Zona y departamento del transformador principal (el primero) salen en el encabezado del acta; si quedan vacíos salen PENDIENTE.
        </div>
      )}
      <div className="row-2">
        <div className="field" style={{marginBottom:0}}>
          <label htmlFor={`trafo-${idx}-mun`}>Municipio</label>
          <input id={`trafo-${idx}-mun`} data-testid={`trafo-${idx}-mun`} type="text" autoComplete="off"
                 value={t.municipio || ''} onChange={e => onPatch({ municipio: e.target.value.toUpperCase() })}/>
        </div>
        <div className="field" style={{marginBottom:0}}>
          <label htmlFor={`trafo-${idx}-dane`}>Cód. DANE</label>
          <input id={`trafo-${idx}-dane`} data-testid={`trafo-${idx}-dane`} type="text" className="mono" autoComplete="off"
                 inputMode="numeric" maxLength={5}
                 value={t.codigoMunicipio || ''} onChange={e => onPatch({ codigoMunicipio: e.target.value.replace(/\D/g, '') })}
                 placeholder="5 dígitos"/>
          {txt(t.codigoMunicipio) && !daneValido(t.codigoMunicipio) && <span className="field-error">El código DANE debe tener 5 dígitos</span>}
        </div>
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
        <div style={{padding:'16px 28px 22px',display:'flex',justifyContent:'flex-end',gap:10,flexWrap:'wrap'}}>
          <button className="btn btn-ghost" type="button" onClick={onCancel}>
            {cancelLabel || 'Cancelar'}
          </button>
          <button type="button" onClick={onConfirm} data-testid="confirmar"
                  className={danger ? 'btn' : 'btn btn-primary'}
                  style={danger ? {background:'#B23A3A',color:'#fff',border:'none'} : {}}>
            <Icon name={danger ? 'trash' : 'check'}/> {confirmLabel || 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Modal de revisión del alcance — textarea editable + botón Autogenerar.
function AlcancePreviewModal({ state, onAprobar, onCerrar, generating }) {
  const trafos = getTrafosLista(state);
  const alcanceCalculado = generarAlcancePropuesto(trafos);

  const [textoActual, setTextoActual] = useState(state.alcance || alcanceCalculado);
  const totalActa = calcularTotalActa(state);
  const totalFilas = trafos.reduce((s, t) => s + (t.items || []).length, 0);
  const esAutogenerado = textoActual === alcanceCalculado;
  const textoValido = textoActual.trim().length >= 30;
  const alcanceFinal = construirAlcanceFinal(textoActual, trafos);

  return (
    <div onClick={onCerrar} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1000,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20
    }}>
      <div onClick={e => e.stopPropagation()} data-testid="modal-alcance" style={{
        background:'#fff',borderRadius:10,maxWidth:680,width:'100%',maxHeight:'90vh',overflowY:'auto',
        boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'22px 28px 14px',borderBottom:'1px solid var(--line)'}}>
          <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:700,marginBottom:6}}>
            Alcance del acta · Suministro
          </div>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:22,fontWeight:500,letterSpacing:'-0.01em',margin:0,color:'var(--ink)'}}>
            Revisa el alcance antes de la vista previa
          </h2>
        </div>

        <div style={{padding:'20px 28px'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8,flexWrap:'wrap',gap:8}}>
            <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:700}}>
              {esAutogenerado ? 'Alcance auto-generado' : 'Alcance editado por el usuario'}
            </div>
            <button type="button" onClick={() => setTextoActual(alcanceCalculado)}
                    disabled={esAutogenerado}
                    title={esAutogenerado ? 'El alcance ya está sincronizado con la fórmula automática' : 'Sobrescribir el texto actual con el alcance generado automáticamente'}
                    style={{
                      padding:'5px 12px',fontSize:11.5,fontWeight:600,
                      background: esAutogenerado ? 'var(--bg)' : 'var(--accent-2)',
                      color: esAutogenerado ? 'var(--ink-mute)' : '#fff',
                      border:'1px solid', borderColor: esAutogenerado ? 'var(--line)' : 'var(--accent-2)',
                      borderRadius:5,
                      cursor: esAutogenerado ? 'default' : 'pointer',
                      display:'flex',alignItems:'center',gap:5
                    }}>
              <Icon name="sparkle" size={11}/> Autogenerar
            </button>
          </div>
          <textarea
            value={textoActual}
            data-testid="alcance-modal"
            onChange={e => setTextoActual(e.target.value)}
            rows={Math.max(3, Math.min(10, textoActual.split('\n').length + 2))}
            style={{
              width:'100%',padding:'14px 16px',
              background: esAutogenerado ? '#FEFAF0' : '#FFFFFF',
              border:'1px solid', borderColor: esAutogenerado ? '#F0DDA0' : 'var(--line)',
              borderLeft:'3px solid var(--accent-2)',
              borderRadius:'0 6px 6px 0',fontSize:13.5,lineHeight:1.55,color:'var(--ink)',
              fontStyle: esAutogenerado ? 'italic' : 'normal',
              fontFamily:'inherit',resize:'vertical',boxSizing:'border-box'
            }}
          />
          {!textoValido && <div className="field-error">El alcance debe tener al menos 30 caracteres.</div>}
          <div style={{marginTop:6,fontSize:11,color:'var(--ink-mute)',fontStyle:'italic'}}>
            Puedes editar este texto directamente. Si modificas algún ítem o transformador después, presiona <strong>Autogenerar</strong> para actualizar.
          </div>

          <div style={{marginTop:12,padding:'10px 14px',background:'var(--bg)',borderLeft:'3px solid var(--accent-2)',borderRadius:'0 6px 6px 0',fontSize:12.5,color:'var(--ink-soft)',lineHeight:1.5,overflowWrap:'anywhere'}}>
            <div style={{fontSize:10.5,letterSpacing:'0.12em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:600,marginBottom:4}}>Así quedará en el acta</div>
            {alcanceFinal}
          </div>

          <div style={{marginTop:18,display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,fontSize:12.5}}>
            <div style={{padding:'10px 14px',background:'var(--bg)',borderRadius:6}}>
              <div style={{fontSize:10.5,letterSpacing:'0.12em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:600,marginBottom:4}}>Transformadores</div>
              <div style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{trafos.length}</div>
            </div>
            <div style={{padding:'10px 14px',background:'var(--bg)',borderRadius:6}}>
              <div style={{fontSize:10.5,letterSpacing:'0.12em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:600,marginBottom:4}}>Filas en la tabla</div>
              <div style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{totalFilas} {totalFilas === 1 ? 'fila' : 'filas'}</div>
            </div>
          </div>

          <div style={{marginTop:12,padding:'12px 16px',background:'var(--accent)',color:'#fff',borderRadius:6,
                       display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}>
            <span style={{fontSize:11.5,letterSpacing:'0.14em',textTransform:'uppercase',fontWeight:600,opacity:0.9}}>Total estimado</span>
            <span style={{fontFamily:"'JetBrains Mono', monospace",fontSize:18,fontWeight:600}}>$ {fmtMoney(totalActa)}</span>
          </div>

          {trafos.length > 1 && (
            <details style={{marginTop:14,fontSize:12,color:'var(--ink-soft)'}}>
              <summary style={{cursor:'pointer',fontWeight:600,padding:'6px 0'}}>Ver lista de transformadores ({trafos.length})</summary>
              <div style={{marginTop:6,paddingLeft:16}}>
                {trafos.map((t, i) => (
                  <div key={t.matricula+'-'+i} style={{padding:'4px 0',borderBottom:i < trafos.length - 1 ? '1px dashed var(--line)' : 'none',display:'flex',gap:10,fontSize:12,flexWrap:'wrap'}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600,color:'var(--accent)',minWidth:24}}>{i+1}.</span>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{t.matricula}</span>
                    <span style={{color:'var(--ink-mute)'}}>{t.subestacion} · {t.municipio} · OT {valOPend(t.ot)}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        <div style={{padding:'18px 28px 24px',borderTop:'1px solid var(--line)',display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <button className="btn btn-ghost" type="button" onClick={onCerrar}>
            <Icon name="arrow-left"/> Volver al resumen
          </button>
          <button className="btn btn-primary" type="button" data-testid="aprobar" disabled={!textoValido || generating} onClick={() => onAprobar(textoActual)}>
            <Icon name="check"/> {generating ? 'Preparando vista previa...' : 'Aprobar y ver vista previa'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// VISTA PREVIA ANTES DE EXPORTAR
// ============================================================================
// Hojas tamaño carta con el membrete real de la plantilla (cabecera y pie renderizados por build/render_membrete.py)
// y el MISMO contenido que se escribe en el .docx (construirContenidoActa). La tabla replica la rejilla de la
// plantilla (twips) y la paginación imita la del Word: las filas fluyen (cada una indivisible, <w:cantSplit/>) y el
// bloque de firmas no se parte. Alturas con las reglas de Word: interlineado sencillo = (winAscent+winDescent)/em de
// la fuente (Tahoma 1,207; Calibri 1,2207), 1,15 en los párrafos de cabecera, 12 pt después, márgenes de celda 0/70
// twips, alto mínimo de fila = w:trHeight y +1 pt del borde. Calibrado contra LibreOffice con la Tahoma de Wine
// (métricas de Windows) sin la celda fantasma de <w:gridAfter> (qa/final/VP/calib).
const VP = {
  anchoIn: 8.5, altoIn: 11,
  cuerpo1In: 1.20,            // inicio del cuerpo en la página 1
  cuerpoNIn: 2.03,            // inicio del cuerpo en páginas 2+ (encabezado con separador, ver HDR_SEPARADOR_TWIPS)
  limiteIn: 10.0,             // fin del área útil (margen inferior de la plantilla)
  grid: [2583, 2265, 678, 635, 607, 1080, 1535, 1674, 160]  // columnas de la tabla de la plantilla (twips)
};
const twIn = tw => `${(tw / 1440).toFixed(4)}in`;
const PX_POR_IN = 96;

// Filas de datos de la tabla (antes del bloque de firmas). Cada celda: [span, contenido, clases]
function filasDatosActa(c) {
  const v = c.valores;
  const B = ({ children }) => <b>{children}</b>;
  const filas = [
    { k: 'alc', alto: 664, celdas: [[8, <><B>Alcance del Servicio: </B><br/>{v.ALCANCE}</>]] },
    { k: 'fec', alto: 289, celdas: [[8, <><B>Fecha del Servicio:</B> {v.FECHA_ENTREGA}</>, 'm']] },
    { k: 'zon', alto: 289, celdas: [[5, <><B>Zona: </B>{v.ZONA}</>, 'm'], [3, <><B>Departamento:</B> {v.DEPARTAMENTO}</>, 'm']] },
    { k: 'pro', alto: 289, celdas: [[1, <><B>Proveedor:</B> {v.PROVEEDOR}</>, 'm'], [4, <><B>Nit: </B>{v.NIT}</>, 'm'], [3, <><B>Código Proveedor</B>: {v.COD_PROVEEDOR}</>, 'm']] },
    { k: 'con', alto: 289, celdas: [[1, <><B>Contrato No: </B>{v.CONTRATO}</>, 'm'], [4, <><B>Pedido: </B>{v.PEDIDO}</>, 'm'], [3, <><B>Centro de Costo:</B> {v.CENTRO_COSTO}</>, 'm']] },
    { k: 'res', alto: 289, celdas: [[3, <><B>Reserva Presupuestal No: </B>{v.RESERVA}</>, 'm'], [5, <><B>Cuenta Contable:</B> {v.CUENTA_CONTABLE}</>, 'm']] },
    { k: 'per', alto: 289, celdas: [[8, <><B>Periodo Facturado: </B>{v.PERIODO}</>, 'm']] },
    { k: 'cab', alto: 422, celdas: [[2, <B>Descripción</B>, 'm'], [3, <B>OTA / OT</B>, 'c m'], [1, <B>COD Municipio</B>, 'c m'], [1, <B>Municipio</B>, 'c m'], [1, <B>Totales</B>, 'c m']] }
  ];
  c.filas.forEach((f, i) => filas.push({ k: `it${i}`, alto: 346, item: true,
    celdas: [[2, f.desc], [3, f.ot, 'c'], [1, f.cod, 'c g'], [1, f.mun, 'c g'], [1, f.total, 'c']] }));
  filas.push({ k: 'tot', alto: 289, celdas: [[7, <B>{v.TOTAL_LABEL}</B>, 'm'], [1, <B>{v.TOTAL}</B>, 'c m']] });
  // Fila vacía de la plantilla entre el TOTAL y «Firman responsables:»: no pertenece al bloque de firmas (en el
  // Word no lleva keepNext), así que fluye con la tabla y puede quedarse al pie de la hoja anterior
  filas.push({ k: 'esp', alto: 289, sin: true, celdas: [] });
  return filas;
}

function FilaActa({ fila, medir }) {
  if (fila.sin) return <tr style={{height: twIn(fila.alto)}} data-medir={medir}><td colSpan={9} className="vp-sin"></td></tr>;
  return (
    <tr style={{height: twIn(fila.alto)}} data-medir={medir}>
      {fila.celdas.map(([span, contenido, cls], i) => (
        <td key={i} colSpan={span} className={`vp-td ${(cls || '').split(' ').map(x => x ? 'vp-' + x : '').join(' ')}`}>{contenido}</td>
      ))}
      <td className="vp-after"></td>
    </tr>
  );
}

// Bloque de firmas (se mide y se ubica entero: nunca se parte entre hojas)
function BloqueFirmas({ c, medir }) {
  const M = window.APP_DATA.membrete || {};
  const g = M.geometria || {};
  const v = c.valores;
  return (
    <tbody data-medir={medir}>
      <tr style={{height: twIn(289)}}><td colSpan={9} className="vp-sin vp-firman">Firman responsables:</td></tr>
      <tr style={{height: twIn(302)}}><td colSpan={9} className="vp-sin"></td></tr>
      <tr style={{height: twIn(843)}}>
        <td className="vp-td vp-firma-caja"></td>
        <td colSpan={4} className="vp-td vp-firma-caja vp-c">
          {M.firma && <img src={M.firma} alt="Firma" style={{width: `${g.firmaAnchoIn || 1.5}in`, height: `${g.firmaAltoIn || 0.46}in`, display:'block', margin:'-0.12in auto 0'}}/>}
        </td>
        <td colSpan={3} className="vp-td vp-firma-caja"></td>
        <td className="vp-after"></td>
      </tr>
      <tr style={{height: twIn(302)}}>
        <td className="vp-td vp-firma-txt"><b>Responsable Contratista.</b></td>
        <td colSpan={4} className="vp-td vp-firma-txt"><b>__SGM_DATO_44__.</b></td>
        <td colSpan={3} className="vp-td vp-firma-txt"><b>__SGM_DATO_45__.</b></td>
        <td className="vp-after"></td>
      </tr>
      <tr style={{height: twIn(302)}}>
        <td className="vp-td vp-firma-txt"><b>Nombre: </b>{v.FIRMANTE_CONTRATISTA}</td>
        <td colSpan={4} className="vp-td vp-firma-txt"><b>Nombre: </b>__SGM_DATO_03__</td>
        <td colSpan={3} className="vp-td vp-firma-txt"><b>Nombre: </b>__SGM_DATO_04__</td>
        <td className="vp-after"></td>
      </tr>
      <tr style={{height: twIn(317)}}>
        <td className="vp-td vp-firma-txt vp-firma-fin"><b>CC.: </b>{v.CC_CONTRATISTA}</td>
        <td colSpan={4} className="vp-td vp-firma-txt vp-firma-fin"><b>CC.: </b>__SGM_DATO_05__</td>
        <td colSpan={3} className="vp-td vp-firma-txt vp-firma-fin"><b>CC.: </b>__SGM_DATO_06__</td>
        <td className="vp-after"></td>
      </tr>
    </tbody>
  );
}

const ColgroupActa = () => <colgroup>{VP.grid.map((w, i) => <col key={i} style={{width: twIn(w)}}/>)}</colgroup>;

function EncabezadoTextoActa({ c, medir }) {
  const v = c.valores;
  return (
    <div className="vp-texto" data-medir={medir}>
      <div className="vp-fecha">{v.FECHA_ACTA}</div>
      <div className="vp-titulo">{v.TITULO}</div>
      <div className="vp-intro">{v.INTRO_PREFIJO}<b>{v.PROVEEDOR_INTRO}</b>, donde se aprueban los siguientes valores de factura.</div>
    </div>
  );
}

// Reparte encabezado, filas y firmas en hojas, con las alturas medidas (pulgadas)
function paginarActa(hEnc, hFilas, hFirmas) {
  const hojas = [];
  let hoja = { enc: true, filas: [], firmas: false };
  let y = VP.cuerpo1In + hEnc;
  hFilas.forEach((h, i) => {
    if (y + h > VP.limiteIn && (hoja.filas.length > 0 || hojas.length > 0)) {
      hojas.push(hoja); hoja = { enc: false, filas: [], firmas: false }; y = VP.cuerpoNIn;
    }
    hoja.filas.push(i); y += h;
  });
  if (y + hFirmas > VP.limiteIn) { hojas.push(hoja); hoja = { enc: false, filas: [], firmas: true }; }
  else hoja.firmas = true;
  hojas.push(hoja);
  return hojas;
}

function VistaPreviaActa({ contenido }) {
  const M = window.APP_DATA.membrete || {};
  const filas = useMemo(() => filasDatosActa(contenido), [contenido]);
  const medidorRef = useRef(null);
  const marcoRef = useRef(null);
  const [hojas, setHojas] = useState(null);
  const [zoom, setZoom] = useState(1);

  // 1) Medir en un contenedor oculto con el mismo CSS y 2) paginar
  React.useLayoutEffect(() => {
    const raiz = medidorRef.current;
    if (!raiz) return;
    const alto = el => el ? el.getBoundingClientRect().height / PX_POR_IN : 0;
    const hEnc = alto(raiz.querySelector('[data-medir="enc"]'));
    const hFilas = filas.map((f, i) => alto(raiz.querySelector(`[data-medir="f${i}"]`)));
    const hFirmas = alto(raiz.querySelector('[data-medir="firmas"]'));
    setHojas(paginarActa(hEnc, hFilas, hFirmas));
  }, [filas]);

  // Ajuste al ancho disponible (sin afectar la medición, que se hace a escala 1)
  useEffect(() => {
    const ajustar = () => {
      const w = marcoRef.current ? marcoRef.current.clientWidth : 0;
      if (w) setZoom(Math.min(1, (w - 8) / (VP.anchoIn * PX_POR_IN)));
    };
    ajustar();
    window.addEventListener('resize', ajustar);
    return () => window.removeEventListener('resize', ajustar);
  }, []);

  return (
    <div ref={marcoRef} className="vp-marco">
      <div ref={medidorRef} className="vp-medidor" aria-hidden="true">
        <EncabezadoTextoActa c={contenido} medir="enc"/>
        <table className="vp-tabla"><ColgroupActa/>
          <tbody>{filas.map((f, i) => <FilaActa key={f.k} fila={f} medir={`f${i}`}/>)}</tbody>
          <BloqueFirmas c={contenido} medir="firmas"/>
        </table>
      </div>
      {hojas && (
        <div style={{zoom}}>
          {hojas.map((h, n) => (
            <div key={n}>
              <div className="vp-hoja" data-testid={`hoja-${n + 1}`}>
                {M.cabecera && <img className="vp-cab" src={M.cabecera} alt=""/>}
                {M.pie && <img className="vp-pie" src={M.pie} alt=""/>}
                <div className="vp-cuerpo" style={{top: `${n === 0 ? VP.cuerpo1In : VP.cuerpoNIn}in`}}>
                  {h.enc && <EncabezadoTextoActa c={contenido}/>}
                  {(h.filas.length > 0 || h.firmas) && (
                    <table className="vp-tabla"><ColgroupActa/>
                      {h.filas.length > 0 && <tbody>{h.filas.map(i => <FilaActa key={filas[i].k} fila={filas[i]}/>)}</tbody>}
                      {h.firmas && <BloqueFirmas c={contenido}/>}
                    </table>
                  )}
                </div>
              </div>
              <div className="vp-num">Hoja {n + 1} de {hojas.length}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function VistaPreviaExcel({ resumen }) {
  const { aoa, subs, primera, ultima, totalCents } = resumen;
  const meta = aoa.slice(2, primera - 3);
  const cab = aoa[primera - 2] || [];
  const items = aoa.slice(primera - 1, ultima);
  const dinero = cents => `$ ${fmtMoney(cents)}`;
  return (
    <div className="vp-excel" data-testid="vp-excel">
      <div className="vp-excel-titulo">{aoa[0] && aoa[0][0]}</div>
      <table className="vp-xtabla vp-xmeta"><tbody>
        {meta.map((r, i) => <tr key={i}><th>{r[0]}</th><td>{r[1] == null ? '' : String(r[1])}</td></tr>)}
      </tbody></table>
      <div className="vp-xscroll">
        <table className="vp-xtabla">
          <thead><tr>{cab.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>
            {items.map((r, i) => (
              <tr key={i}>
                <td className="mono">{r[0]}</td><td>{r[1]}</td><td className="mono">{r[2]}</td><td className="mono vp-c">{r[3]}</td>
                <td>{r[4]}</td><td className="vp-c">{r[5]}</td><td className="mono vp-r">{fmtQty(r[6])}</td>
                <td className="mono vp-r">{dinero(Math.round(Number(r[7]) * 100))}</td>
                <td className="mono vp-r"><b>{dinero(subs[i])}</b></td>
              </tr>
            ))}
            <tr className="vp-xtotal"><td colSpan={8} className="vp-r"><b>TOTAL</b></td><td className="mono vp-r"><b>{dinero(totalCents)}</b></td></tr>
          </tbody>
        </table>
      </div>
      <div className="hint" style={{marginTop:8}}>En el archivo, Subtotal = ROUND(Precio × Cantidad; 2) y TOTAL = SUMA(...), con formato $ #.##0,00.</div>
    </div>
  );
}

function VistaPreviaModal({ previa, onExportar, onCerrar, exportando }) {
  const [tab, setTab] = useState('word');
  const c = previa.contenido;
  return (
    <div className="vp-overlay" onClick={onCerrar}>
      <div className="vp-modal" data-testid="vista-previa" onClick={e => e.stopPropagation()}>
        <div className="vp-head">
          <div>
            <div className="kicker" style={{marginBottom:4}}>Vista previa antes de exportar</div>
            <h2 style={{margin:0,fontFamily:"'Fraunces',Georgia,serif",fontWeight:500,fontSize:22}}>{c.valores.TITULO}</h2>
            <div className="vp-sub">
              <span className="mono">{previa.baseFilename}.docx</span> · <span className="mono">Resumen_{previa.baseFilename}.xlsx</span>
              {' · '}{c.filas.length} {c.filas.length === 1 ? 'fila' : 'filas'} · total <b className="mono">{c.valores.TOTAL}</b>
            </div>
          </div>
          <button type="button" className="vp-x" onClick={onCerrar} title="Cerrar"><Icon name="x"/></button>
        </div>
        <div className="vp-tabs" role="tablist">
          <button type="button" role="tab" data-testid="tab-word" className={tab === 'word' ? 'is-on' : ''} onClick={() => setTab('word')}><Icon name="doc" size={14}/> Acta (Word)</button>
          <button type="button" role="tab" data-testid="tab-excel" className={tab === 'excel' ? 'is-on' : ''} onClick={() => setTab('excel')}><Icon name="sheet" size={14}/> Resumen (Excel)</button>
        </div>
        <div className="vp-body">
          {tab === 'word' ? <VistaPreviaActa contenido={c}/> : <VistaPreviaExcel resumen={previa.resumen}/>}
        </div>
        <div className="vp-foot">
          <div className="hint" style={{flex:'1 1 260px'}}>Mismo contenido que los archivos que se exportarán. La paginación es aproximada a la de Word.</div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'flex-end'}}>
            <button type="button" className="btn btn-ghost" data-testid="volver-editar" onClick={onCerrar}><Icon name="arrow-left"/> Volver a editar</button>
            <button type="button" className="btn btn-ghost" data-testid="exportar-word" disabled={exportando} onClick={() => onExportar('word')}><Icon name="doc"/> Solo Word</button>
            <button type="button" className="btn btn-ghost" data-testid="exportar-excel" disabled={exportando} onClick={() => onExportar('excel')}><Icon name="sheet"/> Solo Excel</button>
            <button type="button" className="btn btn-primary" data-testid="exportar" disabled={exportando} onClick={() => onExportar('ambos')}><Icon name="download"/> {exportando ? 'Exportando…' : 'Exportar Word y Excel'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 4 — RESUMEN, EDICIÓN Y DESCARGA
// ============================================================================
function Step4Resumen({ state, setState, onBack, onReset }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [generated, setGenerated] = useState(null);
  // UI state local
  const [selectorOpenIdx, setSelectorOpenIdx] = useState(null); // trafo con el selector de ítems abierto
  const [trafoConfirmDelete, setTrafoConfirmDelete] = useState(null); // índice pendiente de confirmar eliminación
  const [showAddTrafo, setShowAddTrafo] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [editando, setEditando] = useState({}); // { [matricula]: true } formularios "Editar datos" abiertos
  const [confirmNueva, setConfirmNueva] = useState(false); // confirmar «Nueva acta» con cambios sin descargar
  const [previa, setPrevia] = useState(null);       // archivos listos + contenido para la vista previa (aún sin exportar)
  const [exportando, setExportando] = useState(false);

  // Migración inicial: si llegamos con campos planos (Pasos 1-3) y trafosFacturados vacío, se migra.
  useEffect(() => {
    setState(s => ((s.trafosFacturados || []).length === 0 && s.matricula && (s.items || []).length > 0)
      ? conTrafos(s, [trafoDesdePlano(s)])
      : s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trafosLista = getTrafosLista(state);
  const isMulti = trafosLista.length > 1;
  const total = calcularTotalActa(state);
  const totalFilas = trafosLista.reduce((s, t) => s + (t.items || []).length, 0);
  const problemas = problemasGeneracion(state);
  const pendientes = camposPendientes(state);
  const plazo = calcularPlazo(state.fechaNotificacionPedido, state.fechaEntregaFin);
  const alcanceFinal = construirAlcanceFinal(state.alcance, trafosLista);
  const admin = state.admin || {};
  // Archivos generados vigentes solo si nada de lo que entra al Word/Excel cambió desde la generación
  const huellaActual = huellaActa(state);
  const descargasVigentes = !!(success && generated && generated.huella === huellaActual);
  const actaCambio = !!(success && generated && generated.huella !== huellaActual);

  const fechaActaDDMMYYYY = isoToDDMMYYYY(state.fechaActa);
  const fechaEntregaTexto = `${isoToDDMMYYYY(state.fechaEntregaInicio)} – ${isoToDDMMYYYY(state.fechaEntregaFin)}`;
  const periodoStr = periodoDe(state.fechaEntregaInicio);
  const matFilename = trafosLista.length > 0
    ? (isMulti ? `${trafosLista[0].matricula}+${trafosLista.length - 1}` : trafosLista[0].matricula)
    : 'sin_matricula';
  const baseFilename = `Acta_PLSRCO_${sanitizeFilename(matFilename)}_${periodoStr}`;

  // ──────────────────────────────────────────────────────────────────
  // HANDLERS DE EDICIÓN IN-PLACE (operan sobre la lista normalizada)
  // ──────────────────────────────────────────────────────────────────
  const mutarTrafo = (trafoIdx, fn) => {
    setState(s => {
      const nuevos = [...listaBase(s)];
      if (!nuevos[trafoIdx]) return s;
      nuevos[trafoIdx] = fn(nuevos[trafoIdx]);
      return conTrafos(s, nuevos);
    });
  };

  const updateItemQty = (trafoIdx, itemId, newQty) =>
    mutarTrafo(trafoIdx, t => ({ ...t, items: t.items.map(it => it.id === itemId ? { ...it, qty: newQty } : it) }));

  const removeItem = (trafoIdx, itemId) =>
    mutarTrafo(trafoIdx, t => ({ ...t, items: t.items.filter(it => it.id !== itemId) }));

  // patch: objeto, o función (trafo actual → objeto) cuando el cambio depende del valor vigente
  const patchTrafo = (trafoIdx, patch) => mutarTrafo(trafoIdx, t => ({ ...t, ...(typeof patch === 'function' ? patch(t) : patch) }));

  // Agregar ítem a trafo. Si ya existe en ese trafo, suma 1 a la cantidad.
  const addItemToTrafo = (trafoIdx, catItem) => {
    mutarTrafo(trafoIdx, t => {
      const ya = (t.items || []).find(it => it.id === catItem.id);
      if (ya) {
        return { ...t, items: t.items.map(it => it.id !== catItem.id ? it : { ...it, qty: sumarUnoCantidad(it.qty, it.unidad) }) };
      }
      return { ...t, items: [...(t.items || []), { id: catItem.id, desc: catItem.desc, unidad: catItem.unidad, precio: catItem.precio, qty: 1 }] };
    });
    setSelectorOpenIdx(null);
  };

  const removeTrafo = (trafoIdx) => {
    setState(s => {
      const nuevos = [...listaBase(s)];
      nuevos.splice(trafoIdx, 1);
      return conTrafos(s, nuevos);
    });
    setTrafoConfirmDelete(null);
    setSelectorOpenIdx(null);
  };

  // Agregar nuevo trafo del inventario. Auto-abre el selector de ítems del trafo recién agregado.
  const addTrafoFromCatalog = (ot) => {
    const tipo = ot.tipo || 'normal';
    const nuevoIdx = trafosLista.length;
    setState(s => {
      const nuevoTrafo = {
        matricula: ot.matricula, tipoMatricula: tipo,
        subestacion: tipo === 'normal' ? (ot.subestacion || '') : '',
        zona: tipo === 'normal' ? (ot.zona || '') : '',
        departamento: tipo === 'normal' ? (ot.departamento || '') : '',
        ot: ot.ot || '', otInventario: ot.ot || '',
        municipio: tipo === 'normal' ? (ot.municipio || '') : '',
        codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
        sn: ot.sn || '',
        mva: (ot.mva != null) ? String(ot.mva) : '',
        snInventario: ot.sn || '',
        mvaInventario: (ot.mva != null) ? String(ot.mva) : '',
        items: []
      };
      return conTrafos(s, [...listaBase(s), nuevoTrafo]);
    });
    setShowAddTrafo(false);
    setTimeout(() => setSelectorOpenIdx(nuevoIdx), 50);
  };

  // Prepara el Word y el Excel EN MEMORIA y abre la vista previa; nada se descarga hasta «Exportar».
  const prepararVistaPrevia = async (alcanceLibre) => {
    // No se borra la exportación anterior: si la vista previa se cierra sin exportar, sigue disponible su re-descarga
    setGenerating(true); setError(null); setPrevia(null);
    try {
      if (typeof JSZip === 'undefined') throw new Error('JSZip no se cargó. Verifica tu conexión a internet o recarga la página.');
      if (typeof XLSX === 'undefined') throw new Error('SheetJS (XLSX) no se cargó. Verifica tu conexión a internet o recarga la página.');

      const st = { ...state, alcance: alcanceLibre };
      const bloqueos = problemasGeneracion(st);
      if (bloqueos.length) throw new Error(`Hay datos incompletos: ${bloqueos.join(' ')}`);

      const trafos = getTrafosLista(st);
      const payload = {
        trafos,
        alcanceFinal: construirAlcanceFinal(alcanceLibre, trafos),
        fechaActaISO: st.fechaActa,
        fechaEntregaInicioISO: st.fechaEntregaInicio,
        fechaEntregaFinISO: st.fechaEntregaFin,
        pedido: st.pedido,
        fechaNotificacionPedido: st.fechaNotificacionPedido,
        admin: st.admin || {},
        plazoTexto: calcularPlazo(st.fechaNotificacionPedido, st.fechaEntregaFin).texto
      };
      // Una sola fuente de contenido para los archivos y la vista previa
      const contenido = construirContenidoActa(payload);
      const resumen = construirResumenExcel(payload);
      const docxResult = await generateDocx({ ...payload, contenido });
      const xlsxBlob = generateXLSX({ ...payload, resumen });
      setPrevia({ docxBlob: docxResult.blob, xlsxBlob, contenido, resumen, baseFilename, huella: huellaActa(st) });
    } catch (e) {
      console.error('Error al preparar el acta:', e);
      setError(e.message || 'Error desconocido al preparar el acta.');
    } finally {
      setGenerating(false);
      setShowPreview(false);
    }
  };

  // Exporta (descarga) exactamente los archivos mostrados en la vista previa
  const exportar = async (que) => {
    if (!previa || exportando) return;
    setExportando(true);
    try {
      if (que !== 'excel') downloadBlob(previa.docxBlob, `${previa.baseFilename}.docx`);
      if (que === 'ambos') await new Promise(r => setTimeout(r, 1200));
      if (que !== 'word') downloadBlob(previa.xlsxBlob, `Resumen_${previa.baseFilename}.xlsx`);
      setGenerated({ docxBlob: previa.docxBlob, xlsxBlob: previa.xlsxBlob, baseFilename: previa.baseFilename, huella: previa.huella });
      setSuccess(true);
      setPrevia(null);
    } finally {
      setExportando(false);
    }
  };

  // Aprobar el alcance desde el modal y preparar la vista previa con ese mismo texto
  const handleAprobarAlcance = (textoFinal) => {
    if (generating) return;
    setState(s => ({ ...s, alcance: textoFinal, alcanceAutoGen: textoFinal === generarAlcancePropuesto(getTrafosLista(s)) ? textoFinal : s.alcanceAutoGen }));
    prepararVistaPrevia(textoFinal);
  };

  // Re-descarga solo si los archivos en memoria corresponden al acta que se ve
  const reDownloadDocx = () => { if (generated && generated.huella === huellaActa(state)) downloadBlob(generated.docxBlob, `${generated.baseFilename}.docx`); };
  const reDownloadXlsx = () => { if (generated && generated.huella === huellaActa(state)) downloadBlob(generated.xlsxBlob, `Resumen_${generated.baseFilename}.xlsx`); };
  // «Nueva acta» tras generar: directa si lo descargado corresponde a lo que se ve; si hubo cambios
  // posteriores (aún no descargados), se pide confirmación.
  const pedirNuevaActa = () => { if (descargasVigentes) onReset(); else setConfirmNueva(true); };

  const chip = (texto, color) => (
    <span style={{padding:'2px 8px',background:color,color:'#fff',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>{texto}</span>
  );

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 4 / 4</div>
        <h2>Resumen, edición y generación</h2>
        <p>Revisa cada transformador y sus ítems. Puedes editar cantidades, eliminar/agregar ítems o transformadores y completar los datos de cada transformador con «Editar datos» antes de generar.</p>
      </div>

      <div className="resumen-section">
        <h3>{isMulti ? `Transformadores (${trafosLista.length})` : 'Transformador y ítems facturados'}</h3>
        <div style={{display:'flex',flexDirection:'column',gap:10}}>
          {isMulti && (
            <div style={{padding:'10px 14px',background:'var(--bg)',border:'1px dashed var(--line)',borderRadius:6,fontSize:12.5,color:'var(--ink-soft)',fontStyle:'italic'}}>
              Esta acta cubre <strong>{trafosLista.length} transformadores</strong>. La tabla del Word tendrá <strong>{totalFilas} fila{totalFilas !== 1 ? 's' : ''}</strong> en total.
            </div>
          )}
          {!isMulti && trafosLista.length === 1 && (
            <div style={{padding:'10px 14px',background:'var(--bg)',border:'1px dashed var(--line)',borderRadius:6,fontSize:12.5,color:'var(--ink-soft)',fontStyle:'italic'}}>
              Revisa los ítems facturados antes de generar. Puedes editar cantidades, eliminar/agregar ítems, o agregar otro transformador al acta.
            </div>
          )}

          {trafosLista.map((t, trafoIdx) => {
            const subtotal = totalTrafoCents(t);
            const existingIds = (t.items || []).map(it => it.id);
            const hayInvalidas = (t.items || []).some(it => errorCantidad(it.qty, it.unidad));
            const faltan = faltantesTrafo(t);
            const avisoUb = avisoUbicacion(t);
            const abierto = !!editando[t.matricula];
            const otActual = txt(t.ot);
            return (
              <div key={t.matricula} data-testid={`trafo-card-${trafoIdx}`} style={{padding:'14px 16px',background:'#fff',border:'1px solid var(--line)',borderRadius:6,minWidth:0}}>
                <div className="trafo-card-head">
                  <div style={{flex:'1 1 240px',minWidth:0}}>
                    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                      {isMulti && <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--accent)',fontSize:13.5}}>{trafoIdx+1}.</span>}
                      <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,fontSize:13.5,overflowWrap:'anywhere'}}>{t.matricula}</span>
                      {chip(`OT ${otActual || PENDIENTE}`, otActual ? 'var(--accent-2)' : '#B23A3A')}
                      <BadgesOT ot={t.ot} otInventario={t.otInventario}/>
                      {txt(t.sn) && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>SN {t.sn}</span>}
                      {txt(t.mva) && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>{t.mva} MVA</span>}
                    </div>
                    <div style={{fontSize:11.5,color:'var(--ink-mute)',marginTop:3}}>
                      {t.subestacion || '—'} · {t.zona || '—'} · {t.departamento || '—'} · {t.municipio || '—'} {t.codigoMunicipio ? `(${t.codigoMunicipio})` : ''}
                    </div>
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--ink)',fontSize:14}} data-testid={`subtotal-trafo-${trafoIdx}`}>$ {fmtMoney(subtotal)}</span>
                    <button type="button" data-testid={`edit-trafo-${trafoIdx}`}
                            onClick={() => setEditando(e => ({ ...e, [t.matricula]: true }))}
                            title="Editar OT, SN, MVA y ubicación de este transformador"
                            style={{background: abierto ? 'var(--bg-alt)' : 'transparent',border:'1px solid var(--line)',color:'var(--accent)',cursor:'pointer',padding:'5px 9px',borderRadius:5,display:'flex',alignItems:'center',gap:4,fontSize:11.5,fontWeight:600,fontFamily:'inherit'}}>
                      <Icon name="edit" size={12}/> {abierto ? 'Editando datos' : 'Editar datos'}
                    </button>
                    {trafosLista.length > 1 && (
                      <button onClick={() => setTrafoConfirmDelete(trafoIdx)} type="button" data-testid={`delete-trafo-${trafoIdx}`}
                              title="Eliminar este transformador del acta"
                              style={{background:'transparent',border:'1px solid #E5C9C9',color:'#B23A3A',cursor:'pointer',padding:'5px 9px',borderRadius:5,display:'flex',alignItems:'center',gap:4,fontSize:11.5,fontWeight:600,fontFamily:'inherit'}}>
                        <Icon name="trash" size={12}/> Eliminar
                      </button>
                    )}
                  </div>
                </div>

                {faltan.length > 0 && (
                  <div data-testid={`faltan-trafo-${trafoIdx}`} style={{marginBottom:10,padding:'8px 12px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:4,color:'#9B3A3A',fontSize:12}}>
                    Faltan datos obligatorios: <strong>{faltan.join(', ')}</strong>. Complétalos con «Editar datos».
                  </div>
                )}

                {avisoUb && (
                  <div data-testid={`aviso-ubicacion-${trafoIdx}`} style={{marginBottom:10,padding:'8px 12px',background:'#FEF7E0',border:'1px solid #F0DDA0',borderRadius:4,color:'#7C5A00',fontSize:12}}>
                    {avisoUb}
                  </div>
                )}

                {abierto && (
                  <TrafoEditForm idx={trafoIdx} t={t}
                                 onPatch={patch => patchTrafo(trafoIdx, patch)}
                                 onClose={() => setEditando(e => { const n = { ...e }; delete n[t.matricula]; return n; })}/>
                )}

                {(t.items || []).length === 0 ? (
                  <div style={{marginTop:10,padding:'14px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:5,color:'#9B3A3A',fontSize:12,fontStyle:'italic'}}>
                    Este transformador no tiene ítems facturados. Agrega al menos uno para poder generar el acta.
                  </div>
                ) : (
                  <div className="selected-table" style={{marginTop:12}}>
                    <div className="selected-head">
                      <div>ID</div>
                      <div>Descripción</div>
                      <div style={{textAlign:'center'}}>Cantidad</div>
                      <div style={{textAlign:'right'}}>Precio Unit.</div>
                      <div style={{textAlign:'right'}}>Subtotal</div>
                      <div></div>
                    </div>
                    {(t.items || []).map((it, itemIdx) => {
                      const err = errorCantidad(it.qty, it.unidad);
                      return (
                        <div key={`${it.id}-${itemIdx}`} className="selected-row" style={err ? {background:'#FFF6F6'} : {}}>
                          <div className="sel-id" data-label="ID"># {it.id}</div>
                          <div className="sel-desc" data-label="Descripción">
                            {it.desc}
                            <br/><span style={{color:'var(--ink-mute)',fontSize:11.5}}>{it.unidad} · $ {fmtMoney(precioCents(it.precio))} c/u</span>
                          </div>
                          <div data-label="Cantidad">
                            <input type="text" inputMode="decimal" className="qty" data-testid={`qty-${trafoIdx}-${it.id}`}
                                   aria-invalid={err ? 'true' : 'false'}
                                   value={it.qty} onChange={e => updateItemQty(trafoIdx, it.id, e.target.value)}/>
                          </div>
                          <div className="sel-precio" data-label="Precio">$ {fmtMoney(precioCents(it.precio))}</div>
                          <div className="sel-sub" data-label="Subtotal">$ {fmtMoney(subtotalCents(it))}</div>
                          <div className="sel-remove" data-label="">
                            <button onClick={() => removeItem(trafoIdx, it.id)} type="button" title="Eliminar este ítem">
                              <Icon name="trash" size={14}/>
                            </button>
                          </div>
                          {err && <span className="field-error qty-error" data-testid={`qty-error-${trafoIdx}-${it.id}`}>{err}</span>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {selectorOpenIdx === trafoIdx ? (
                  <ItemSelectorEmbed
                    existingIds={existingIds}
                    onAdd={(catItem) => addItemToTrafo(trafoIdx, catItem)}
                    onCancel={() => setSelectorOpenIdx(null)}
                  />
                ) : (
                  <div style={{marginTop:10,display:'flex',justifyContent:'flex-end'}}>
                    <button onClick={() => setSelectorOpenIdx(trafoIdx)} type="button" data-testid={`open-items-${trafoIdx}`}
                            className="btn btn-ghost"
                            style={{padding:'6px 12px',fontSize:12,borderColor:'var(--accent-2)',color:'var(--accent-2)'}}>
                      <Icon name="plus" size={12}/> Agregar ítem a este transformador
                    </button>
                  </div>
                )}

                {hayInvalidas && (
                  <div style={{marginTop:8,padding:'8px 12px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:4,color:'#9B3A3A',fontSize:11.5}}>
                    Hay ítems con cantidad inválida (mayor que 0; entera en UND; máximo 3 decimales; sin punto de miles). Corrige antes de generar.
                  </div>
                )}
              </div>
            );
          })}

          {/* Botón / selector embebido para agregar transformador al acta */}
          {showAddTrafo ? (
            <TrafoSelectorEmbed
              existingMatriculas={trafosLista.map(t => t.matricula)}
              onAdd={addTrafoFromCatalog}
              onCancel={() => setShowAddTrafo(false)}
            />
          ) : (
            <div style={{marginTop:4,display:'flex',justifyContent:'center'}}>
              <button onClick={() => setShowAddTrafo(true)} type="button" data-testid="add-trafo"
                      className="btn btn-ghost"
                      style={{padding:'8px 16px',fontSize:12.5,borderColor:'var(--accent)',color:'var(--accent)',borderStyle:'dashed'}}>
                <Icon name="plus" size={13}/> Agregar transformador al acta
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="resumen-section">
        <h3>Fechas y periodo</h3>
        <dl className="resumen-grid">
          <dt>Fecha del acta</dt><dd>{fechaActaDDMMYYYY || '—'}</dd>
          <dt>Fecha del servicio (entrega)</dt><dd>{fechaEntregaTexto}</dd>
          <dt>Periodo</dt><dd>{periodoStr || '—'}</dd>
        </dl>
      </div>

      <div className="resumen-section">
        <h3>Orden de pedido y plazo de entrega</h3>
        <dl className="resumen-grid">
          <dt>Nº orden de pedido</dt><dd>{txt(state.pedido) ? state.pedido : <BadgePendiente/>}</dd>
          <dt>Fecha de notificación</dt><dd>{isoToDDMMYYYY(state.fechaNotificacionPedido) || '—'}</dd>
          <dt>Lugar de entrega</dt><dd className="long">{CONTRATO.lugarEntrega}</dd>
        </dl>
        <div style={{marginTop:10}}><PlazoChip plazo={plazo}/></div>
      </div>

      <div className="resumen-section">
        <h3>Datos administrativos</h3>
        <dl className="resumen-grid" data-testid="resumen-admin">
          {CAMPOS_ADMIN.map(c => (
            <React.Fragment key={c.key}>
              <dt>{c.label}</dt><dd>{txt(admin[c.key]) ? admin[c.key] : <BadgePendiente/>}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>

      <div className="resumen-section">
        <h3>Alcance final</h3>
        <div className="resumen-alcance" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}} data-testid="resumen-alcance">{alcanceFinal}</div>
      </div>

      <div className="resumen-total-banner" data-testid="total-acta">
        <div style={{minWidth:0}}>
          <div className="lbl">Total facturado SIN IVA</div>
          <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 2 }}>
            {isMulti
              ? `${trafosLista.length} transformador(es) · ${totalFilas} fila(s) en la tabla del Word`
              : `${(trafosLista[0]?.items || []).length} ítem(s) · ${trafosLista[0]?.matricula || ''}`}
          </div>
          <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }} data-testid="pct-valor-inicial">
            equivale al {fmtPctValorInicial(total)} % del valor inicial estimado del contrato
          </div>
        </div>
        <div className="val">$ {fmtMoney(total)}</div>
      </div>

      {pendientes.length > 0 && (
        <div className="alert alert-warn" data-testid="pendientes" style={{marginTop:18}}>
          <Icon name="alert"/>
          <div>
            <strong>Estos campos saldrán como PENDIENTE en el acta:</strong> {pendientes.join(' · ')}.
            <div style={{fontSize:12,marginTop:4}}>No bloquean la generación. Complétalos en el Paso 3 (orden de pedido y datos administrativos) o con «Editar datos» (OT, zona y departamento) si ya los tienes.</div>
          </div>
        </div>
      )}

      {problemas.length > 0 && (
        <div className="alert alert-error" data-testid="bloqueos" style={{marginTop: pendientes.length > 0 ? 0 : 18}}>
          <Icon name="alert"/>
          <div>
            <strong>No se puede generar todavía:</strong>
            <ul className="lista-compacta">
              {problemas.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-error" data-testid="error-generacion">
          <Icon name="alert"/>
          <div><strong>Error al generar:</strong> {error}</div>
        </div>
      )}

      {actaCambio && (
        <div className="alert alert-warn" data-testid="acta-cambio">
          <Icon name="alert"/>
          <div>
            <strong>El acta cambió después de la última generación.</strong> Los archivos generados ({generated.baseFilename}) ya no corresponden a lo que ves, por eso no se ofrecen para descargar. Usa «Vista previa y re-exportar» para revisar y exportar la versión actualizada.
          </div>
        </div>
      )}

      {descargasVigentes && (
        <div className="alert alert-success" data-testid="exito" style={{flexDirection:'column',alignItems:'stretch',gap:14}}>
          <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
            <Icon name="check"/>
            <div>
              <strong>Acta exportada correctamente.</strong> El Word y el Excel quedan listos en memoria.
              <div style={{fontSize:11.5,marginTop:6,opacity:0.85,lineHeight:1.5}}>
                Si exportaste solo uno, o si tu navegador bloqueó una de las descargas (Chrome y Edge a veces bloquean descargas múltiples), usa los botones de abajo.
              </div>
            </div>
          </div>
          <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:4}}>
            <button className="btn btn-primary" onClick={reDownloadDocx} type="button" data-testid="descargar-docx">
              <Icon name="doc"/> <span className="fname">Descargar Word ({generated.baseFilename}.docx)</span>
            </button>
            <button className="btn btn-primary" onClick={reDownloadXlsx} type="button" data-testid="descargar-xlsx" style={{background:'var(--good)',borderColor:'var(--good)'}}>
              <Icon name="sheet"/> <span className="fname">Descargar Excel (Resumen_{generated.baseFilename}.xlsx)</span>
            </button>
          </div>
        </div>
      )}

      <div className="btn-row" style={{flexWrap:'wrap'}}>
        <button className="btn btn-ghost" data-testid="back-4" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent:'flex-end' }}>
          {problemas.length > 0 && !descargasVigentes && (
            <span style={{fontSize:11.5,color:'#9B3A3A',fontStyle:'italic'}}>
              Completa los datos marcados antes de generar
            </span>
          )}
          {success && <button className="btn btn-ghost" data-testid="nueva-acta" onClick={pedirNuevaActa}>Nueva acta</button>}
          <button className="btn btn-primary" data-testid="generar" disabled={generating || problemas.length > 0}
                  onClick={() => setShowPreview(true)}>
            {generating ? 'Preparando...' : (success ? <><Icon name="sparkle"/> Vista previa y re-exportar</> : <><Icon name="sparkle"/> Vista previa y exportar</>)}
          </button>
        </div>
      </div>

      {showPreview && (
        <AlcancePreviewModal
          state={state}
          generating={generating}
          onAprobar={handleAprobarAlcance}
          onCerrar={() => setShowPreview(false)}
        />
      )}

      {/* Vista previa del Word y del Excel antes de exportar (nada se descarga hasta «Exportar») */}
      {previa && (
        <VistaPreviaModal
          previa={previa}
          exportando={exportando}
          onExportar={exportar}
          onCerrar={() => setPrevia(null)}
        />
      )}

      {trafoConfirmDelete !== null && trafosLista[trafoConfirmDelete] && (
        <ConfirmModal
          title="Eliminar transformador del acta"
          message={
            <span>
              ¿Estás seguro de eliminar el transformador <strong>{trafosLista[trafoConfirmDelete].matricula}</strong> ({trafosLista[trafoConfirmDelete].subestacion || '—'}) y sus <strong>{(trafosLista[trafoConfirmDelete].items || []).length} ítem(s)</strong> facturados?
              <br/><br/>
              Esta acción no se puede deshacer. El total del acta se reducirá en <strong>$ {fmtMoney(totalTrafoCents(trafosLista[trafoConfirmDelete]))}</strong>.
            </span>
          }
          confirmLabel="Sí, eliminar"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => removeTrafo(trafoConfirmDelete)}
          onCancel={() => setTrafoConfirmDelete(null)}
        />
      )}

      {confirmNueva && (
        <ConfirmModal
          title="Descartar el acta en edición"
          message={`El acta tiene cambios posteriores a la última generación que no se han descargado. ${MSG_DESCARTAR_ACTA}`}
          confirmLabel="Sí, empezar una nueva acta"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => { setConfirmNueva(false); onReset(); }}
          onCancel={() => setConfirmNueva(false)}
        />
      )}
    </div>
  );
}

// ============================================================================
// APP
// ============================================================================
const adminInicial = () => ({
  nit: CONTRATO.nit || '',
  codigoProveedor: CONTRATO.codigoProveedor || '',
  centroCosto: CONTRATO.centroCosto || '',
  reservaPresupuestal: CONTRATO.reservaPresupuestal || '',
  cuentaContable: CONTRATO.cuentaContable || '',
  firmanteNombre: (CONTRATO.firmanteContratista && CONTRATO.firmanteContratista.nombre) || '',
  firmanteCc: (CONTRATO.firmanteContratista && CONTRATO.firmanteContratista.cc) || ''
});

const initialState = () => ({
  // transformador (campos planos para el flujo lineal de los Pasos 1-3)
  ...PLANO_VACIO,
  // datos del acta
  fechaActa: '', fechaEntregaInicio: '', fechaEntregaFin: '',
  pedido: CONTRATO.pedido || '', fechaNotificacionPedido: '',
  alcance: '', alcanceAutoGen: '',
  admin: adminInicial(),
  // trafosFacturados[]: lista normalizada multi-trafo (se puebla al entrar al Paso 4)
  trafosFacturados: []
});

function App() {
  const [step, setStep] = useState(1);
  const [completed, setCompleted] = useState([]);
  const [state, setState] = useState(initialState());

  const markCompleted = id => setCompleted(c => c.includes(id) ? c : [...c, id]);

  // Nueva acta: se reinicia todo excepto los datos administrativos del contratista (solo memoria).
  const reset = () => {
    setState(s => ({ ...initialState(), admin: { ...(s.admin || adminInicial()) } }));
    setStep(1);
    setCompleted([]);
  };

  // Si el alcance es el auto-generado (no editado), se mantiene sincronizado con los ítems.
  useEffect(() => {
    setState(s => {
      if (!s.alcance || s.alcance !== s.alcanceAutoGen) return s;
      const propuesto = generarAlcancePropuesto(getTrafosLista(s));
      if (!propuesto || propuesto === s.alcance) return s;
      return { ...s, alcance: propuesto, alcanceAutoGen: propuesto };
    });
  }, [state.items, state.trafosFacturados]);

  const enEdicionPaso4 = (state.trafosFacturados || []).length > 0;
  const irPaso4 = () => setStep(4);

  const nNormales = OTS.filter(o => (o.tipo || 'normal') === 'normal').length;
  const nMoviles = OTS.filter(o => o.tipo === 'trafo_movil').length;
  const nRespaldo = OTS.filter(o => o.tipo === 'respaldo').length;

  return (
    <div className="container">
      <Header admin={state.admin}/>
      <Stepper current={step} completed={completed} alcanzado={enEdicionPaso4 ? 4 : 0} onJump={setStep}/>
      {step === 1 && (enEdicionPaso4
        ? <AvisoEdicionPaso4 paso={1} onIrPaso4={irPaso4} onNuevaActa={reset}/>
        : <Step1Transformador state={state} setState={setState} onNext={() => { markCompleted(1); setStep(2); }}/>)}
      {step === 2 && (enEdicionPaso4
        ? <AvisoEdicionPaso4 paso={2} onIrPaso4={irPaso4} onNuevaActa={reset}/>
        : <Step2Items state={state} setState={setState} onNext={() => { markCompleted(2); setStep(3); }} onBack={() => setStep(1)}/>)}
      {step === 3 && <Step3Datos state={state} setState={setState} onNext={() => { markCompleted(3); setStep(4); }} onBack={() => setStep(2)}/>}
      {step === 4 && <Step4Resumen state={state} setState={setState} onBack={() => setStep(3)} onReset={reset}/>}

      <div className="footer-note">
        <div>Generador local · No se envía nada a la red · Toda la lógica corre en este navegador</div>
        <div style={{marginTop:6}}>Contrato <span className="footer-name">{CONTRATO.numero}</span> · {CONTRATO.contratista} · catálogo de {CATALOGO.length} ítems (comunicación {CONTRATO.comunicacion} del {CONTRATO.fechaComunicacion})</div>
        <div style={{marginTop:4}}>{OTS.length} matrículas indexadas ({nNormales} fijas + {nMoviles} trafos móviles + {nRespaldo} RESPALDO) · Plantilla AFINIA preservada</div>
        <div style={{marginTop:4,fontSize:11,opacity:0.75}}>Los transformadores móviles y RESPALDO permiten editar ubicación libremente; los fijos arrastran todo automáticamente.</div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);
