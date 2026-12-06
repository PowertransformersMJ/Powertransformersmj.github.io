



/* eslint-disable */
const { useState, useMemo, useEffect, useRef, useCallback } = React;

// ============================================================================
// HELPERS
// ============================================================================
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_LOWER = MESES.map(m => m.toLowerCase());

// Mapeo de ítems del catálogo a frases técnicas para el alcance del acta.
// Cada ítem se mapea a la acción que describe (lo que se hizo en campo), no a su descripción comercial.
const ALCANCE_FRASES = {
  1:  "__SGM_DATO_27__",
  2:  "__SGM_DATO_28__",
  3:  "__SGM_DATO_29__",
  4:  "__SGM_DATO_30__",
  5:  "__SGM_DATO_31__",
  6:  "__SGM_DATO_32__",
  7:  "__SGM_DATO_33__",
  8:  "__SGM_DATO_34__",
  9:  "__SGM_DATO_35__",
  10: "__SGM_DATO_36__",
  11: "__SGM_DATO_37__",
  12: "__SGM_DATO_38__",
  13: "__SGM_DATO_39__",
  14: "__SGM_DATO_40__",
  15: "__SGM_DATO_41__",
  16: "__SGM_DATO_42__",
  17: "__SGM_DATO_43__",
  18: "__SGM_DATO_44__",
  19: "__SGM_DATO_45__",
  20: "__SGM_DATO_46__",
  21: "__SGM_DATO_47__",
  22: "__SGM_DATO_48__",
  23: "__SGM_DATO_49__",
  24: "__SGM_DATO_50__",
  25: "__SGM_DATO_51__",
  26: "__SGM_DATO_52__",
  27: "__SGM_DATO_53__",
  28: "__SGM_DATO_54__",
  29: "__SGM_DATO_55__",
  30: "__SGM_DATO_56__",
  31: "__SGM_DATO_57__",
  32: "__SGM_DATO_58__",
  33: "__SGM_DATO_59__",
  34: "__SGM_DATO_60__",
  35: "__SGM_DATO_61__",
  36: "__SGM_DATO_62__",
  37: "__SGM_DATO_63__",
  38: "__SGM_DATO_64__",
  39: "__SGM_DATO_65__",
  40: "__SGM_DATO_66__",
  41: "__SGM_DATO_67__",
  42: "__SGM_DATO_68__",
  43: "__SGM_DATO_69__",
  44: "__SGM_DATO_70__",
  45: "__SGM_DATO_71__",
  46: "__SGM_DATO_72__"
};

// Tipos de servicio MOTOTRANSPORTAMOS (contrato de transporte/movilización, no de mantenimiento)
const TIPOS_MANTENIMIENTO = [
  'Traslado de transformador',
  'Movilización de equipos',
  'Maniobra con grúa',
  'Servicio de transporte'
];

// Obtener lista normalizada de trafos del acta.
const getTrafosLista = (state) => {
  if ((state.trafosFacturados || []).length > 0) {
    return state.trafosFacturados;
  }
  if (!state.matricula) return [];
  return [{
    matricula: state.matricula, tipoMatricula: state.tipoMatricula,
    subestacion: state.subestacion, zona: state.zona, departamento: state.departamento,
    ot: state.ot, municipio: state.municipio, codigoMunicipio: state.codigoMunicipio,
    sn: state.sn, mva: state.mva,
    items: state.items || []
  }];
};

const calcularTotalActa = (state) => {
  const trafos = getTrafosLista(state);
  return trafos.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + Math.round(it.precio) * Number(it.qty || 0), 0)
  , 0);
};

// Generar alcance propuesto. MOTO usa formato:
//   "<TIPO_SERVICIO>: <listado items>." y luego en el Word se concatena
//   matrícula+SN+MVA+SSEE del primer trafo (multi: lista de N).
const generarAlcancePropuesto = (trafos, tipo) => {
  if (!trafos || trafos.length === 0) return '';
  const seen = new Set();
  const acciones = [];
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      // Para MOTO el alcance reproduce la descripción del servicio en mayúsculas
      const frase = (it.desc || '').toUpperCase().replace(/\.\s*$/, '');
      if (!seen.has(frase)) { seen.add(frase); acciones.push(frase); }
    }
  }
  const tipoUpper = (tipo || 'Traslado de transformador').toUpperCase();
  return `${tipoUpper}: ${acciones.join(', ')}.`;
};

// formatCOP en TYS G2: formato con centavos $X.XXX.XXX,XX (a diferencia de CDM que usa entero)
const formatCOP = n => {
  if (n == null || isNaN(n)) return '0';
  // Sin decimales — redondeo matemático (,38 baja / ,50 sube)
  return Math.round(n).toLocaleString('es-CO', { maximumFractionDigits: 0 }).replace(/,/g, '.');
};

const formatPrecio = n => {
  if (n == null || isNaN(n)) return '0';
  // Sin decimales — redondeo matemático
  return Math.round(n).toLocaleString('es-CO', { maximumFractionDigits: 0 }).replace(/,/g, '.');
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

const randomHex8 = () => {
  let s = '';
  for (let i = 0; i < 8; i++) s += '0123456789ABCDEF'[Math.floor(Math.random()*16)];
  return s;
};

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
    items // [{id, desc, unidad, qty, precio, subtotal}] (legacy single-trafo)
  } = payload;

  // En multi-trafo: cada trafo tiene su propia lista de items.
  // payload.trafosFacturados = [{matricula, ot, items:[...], ...}, ...]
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

  // Cabecera del acta MOTOTRANSPORTAMOS: " Cartagena, DD de mes YYYY." (con espacio inicial y mes minúscula)
  const headerDate = ` Cartagena, ${String(fa.getDate()).padStart(2, '0')} de ${MESES_LOWER[fa.getMonth()]} ${fa.getFullYear()}.`;
  const titleStr = `ACTA DE CONCILIACIÓN DE ACCIÓN DE ${mesUpper} DE ${yyyy}`;
  const introStr = `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${mesLower} del ${yyyy}, por parte de CARIBE MAR DE LA COSTA S.A.S E.S.P. con MOTOTRANSPORTAMOS S.A.S. donde se aprueban los siguientes valores de factura.`;

  // Fecha del servicio: en MOTO, "Fecha del Servicio:" es BOLD separado, valor sin bold
  const fechaServicioValor = ` ${fsiStr} – ${fsfStr}`;
  // Periodo facturado MOTO: formato LARGO "DD/MM/YYYY - DD/MM/YYYY"
  const periodoFactValor = `${fsiStr} - ${fsfStr}`;

  // Alcance final: TYS G3 usa misma fórmula que G2: "matrícula SN. <sn> <mva> MVA SSEE <subestacion>"
  let alcanceFinal;
  if (isMulti) {
    const trafosStr = trafosFact.map(t =>
      `${t.matricula} SN. ${t.sn || '-'} ${t.mva || '-'} MVA SSEE ${t.subestacion || '-'}`
    ).join(' / ');
    alcanceFinal = `${alcanceLibre.trim().replace(/\.$/, '')}. ${trafosStr}.`;
  } else {
    alcanceFinal = `${alcanceLibre.trim().replace(/\.$/, '')}. ${principal.matricula} SN. ${principal.sn} ${principal.mva} MVA SSEE ${principal.subestacion}.`;
  }

  // Total = suma de todos los items × cantidad (formato decimal con centavos en MOTO)
  const total = trafosFact.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + Math.round(it.precio) * Number(it.qty || 0), 0)
  , 0);
  const totalFmt = formatCOP(total);
  // MOTO: "Total, facturado mes <mes minúscula> de <yyyy> $ <total> SIN IVA" (con coma! mes minúscula!)
  const totalLabel = `Total, facturado mes ${mesLower} de ${yyyy} $ ${totalFmt} SIN IVA`;
  const totalCellValue = `$ ${totalFmt}`;

  // Zona y Departamento en MOTO: ambos están en un solo nodo BOLD con label+valor pegados.
  // Reemplazamos el nodo entero (label + valor) preservando el bold.
  const zonaCompleta = `Zona: ${principal.zona || ''}`;
  const departamentoCompleto = `Departamento: ${principal.departamento || ''}`;

  // Intro: "Con fecha de acta..." — quedó dividido en 5 runs en la plantilla MOTO consolidada:
  //   [2] preserve "Con fecha de acta...por parte de " (no bold)
  //   [3] "CARIBE MAR DE LA COSTA S.A.S E.S.P" (BOLD)
  //   [4] preserve ". con " (no bold)
  //   [5] "MOTOTRANSPORTAMOS S.A.S." (BOLD)
  //   [6] preserve " donde se aprueban..." (no bold)
  // Solo reemplazo el primer fragmento que cambia con el mes/año dinámicamente
  const introPrefijo = `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${mesLower} del ${yyyy}, por parte de `;

  // ---- REEMPLAZOS DE CABECERA Y CAMPOS ÚNICOS (anchors específicos MOTO) ----
  // IMPORTANTE: en MOTO los labels "Fecha del Servicio:", "Periodo Facturado: ", "Pedido: ", "Nit: ", etc.
  // están en runs BOLD separados de los valores. Solo reemplazamos los VALORES.
  // Casos especiales:
  //   - Zona/Departamento: nodo entero bold (label+valor pegados) → reemplazamos nodo completo
  //   - Total cell "$ __SGM_DATO_06__" aparece 2 veces (label de fila Total + cell value) → lastIndexOf después de tabla
  //   - Contrato "4123000105" en plantilla → cambiarlo a 4125000067 del Excel
  const replacements = [
    // Cabecera: " Cartagena, __SGM_DATO_13__." (con espacio inicial!)
    [`<w:t xml:space="preserve"> Cartagena, __SGM_DATO_13__.</w:t>`, `<w:t xml:space="preserve">${escapeXml(headerDate)}</w:t>`, 1],
    // Título
    [`<w:t xml:space="preserve">ACTA DE CONCILIACIÓN DE ACCIÓN DE __SGM_DATO_14__</w:t>`, `<w:t xml:space="preserve">${escapeXml(titleStr)}</w:t>`, 1],
    // Intro fragmentado: solo cambia el primer fragmento (mes/año dinámico)
    [`<w:t xml:space="preserve">Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de __SGM_DATO_15__, por parte de </w:t>`, `<w:t xml:space="preserve">${escapeXml(introPrefijo)}</w:t>`, 1],
    // Alcance valor (sin tocar el label "Alcance del Servicio: " bold)
    [`<w:t xml:space="preserve">__SGM_DATO_16__ (__SGM_DATO_17__)</w:t>`, `<w:t xml:space="preserve">${escapeXml(alcanceFinal)}</w:t>`, 1],
    // Fecha del Servicio valor
    [`<w:t xml:space="preserve"> __SGM_DATO_18__ – __SGM_DATO_19__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioValor)}</w:t>`, 1],
    // Zona completa (label + valor pegados, todo bold en un solo nodo)
    [`<w:t xml:space="preserve">Zona: __SGM_DATO_77__</w:t>`, `<w:t xml:space="preserve">${escapeXml(zonaCompleta)}</w:t>`, 1],
    // Departamento completo (label + valor pegados)
    [`<w:t xml:space="preserve">Departamento: __SGM_DATO_78__</w:t>`, `<w:t xml:space="preserve">${escapeXml(departamentoCompleto)}</w:t>`, 1],
    // Contrato: cambiar 4123000105 → 4125000067
    [`<w:t>4123000105</w:t>`, `<w:t>4125000067</w:t>`, 1],
    // Periodo Facturado valor (formato largo en MOTO)
    [`<w:t xml:space="preserve">__SGM_DATO_18__ - __SGM_DATO_19__</w:t>`, `<w:t xml:space="preserve">${escapeXml(periodoFactValor)}</w:t>`, 1],
    // Total facturado label (BOLD, fila resaltada)
    [`<w:t xml:space="preserve">Total, facturado mes __SGM_DATO_20__ $ __SGM_DATO_06__ SIN IVA</w:t>`, `<w:t xml:space="preserve">${escapeXml(totalLabel)}</w:t>`, 1],
    // NOTA: el "$ __SGM_DATO_06__" como nodo aislado aparece 2 veces (label de fila Total + cell).
    // Lo reemplazamos DESPUÉS de procesar la tabla con lastIndexOf.
  ];

  for (const [oldStr, newStr, expected] of replacements) {
    const cnt = xml.split(oldStr).length - 1;
    if (cnt !== expected) {
      throw new Error(`Reemplazo falló: esperaba ${expected}, encontró ${cnt} → ${oldStr.slice(0, 80)}`);
    }
    xml = xml.split(oldStr).join(newStr);
  }

  // ---- TABLA DE ÍTEMS: GENERAR (suma trafos × items) FILAS DESDE TEMPLATE ----
  // El template MOTO tiene 5 filas de ejemplo. Usamos la PRIMERA (__SGM_DATO_21__ X__SGM_DATO_22__)
  // como template y borramos las otras 4 al insertar las filas reales.
  const firstItemMarker = `__SGM_DATO_21__ (X__SGM_DATO_22__)`;
  const totalRowMarker = `Total, facturado mes`;
  const firstItemPos = xml.indexOf(firstItemMarker);
  const totalRowPos = xml.indexOf(totalRowMarker);

  if (firstItemPos < 0 || totalRowPos < 0) {
    throw new Error(`No se encontraron marcadores de tabla. firstItem=${firstItemPos}, totalRow=${totalRowPos}`);
  }

  const blockStart = xml.lastIndexOf('<w:tr ', firstItemPos);
  const blockEnd = xml.lastIndexOf('<w:tr ', totalRowPos);

  if (blockStart < 0 || blockEnd < 0 || blockStart >= blockEnd) {
    throw new Error('No se pudo localizar el bloque de filas de ítems');
  }

  // Extraer SOLO la primera fila completa como template (las otras 4 filas del modelo se eliminan)
  const firstRowEnd = xml.indexOf('</w:tr>', firstItemPos) + '</w:tr>'.length;
  const rowTemplate = xml.substring(blockStart, firstRowEnd);

  // Iterar TRAFOS × ITEMS, prefijando "TR_<MAT>:" cuando hay multi-trafo.
  const newRowsArr = [];
  let totalRows = 0;
  for (const t of trafosFact) {
    for (const it of (t.items || [])) {
      let row = rowTemplate;
      row = row.replace(/w14:paraId="[A-F0-9]+"/g, () => `w14:paraId="${randomHex8()}"`);
      row = row.replace(/w14:textId="[A-F0-9]+"/g, () => `w14:textId="${randomHex8()}"`);
      const prefixTrafo = isMulti ? `TR_${t.matricula}: ` : '';
      // MOTO: la descripción incluye la cantidad y unidad (ej. "__SGM_DATO_21__ (X__SGM_DATO_22__)")
      const itemDescStr = `${prefixTrafo}${it.desc.replace(/\.\s*$/, '')} (X${it.qty} ${it.unidad})`;
      const subFmt = formatCOP(Math.round(it.precio) * Number(it.qty));
      const subFmtCell = `$ ${subFmt}`;
      row = row
        .replace('<w:t>__SGM_DATO_21__ (X__SGM_DATO_22__)</w:t>', `<w:t>${escapeXml(itemDescStr)}</w:t>`)
        .replace('<w:t>__SGM_DATO_10__</w:t>', `<w:t>${t.ot}</w:t>`)
        .replace('<w:t>__SGM_DATO_80__</w:t>', `<w:t>${t.codigoMunicipio || ''}</w:t>`)
        .replace('<w:t>__SGM_DATO_79__</w:t>', `<w:t>${escapeXml(t.municipio || '')}</w:t>`)
        .replace('<w:t>$ __SGM_DATO_07__</w:t>', `<w:t>${escapeXml(subFmtCell)}</w:t>`);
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

  // NOTA: NO validamos por strings del template original (descripciones ni subtotales)
  // porque pueden coincidir CASUALMENTE con datos reales del usuario. Por ejemplo:
  // - "__SGM_DATO_23__" es un ítem real del catálogo
  // - "$ __SGM_DATO_08__" puede ser el subtotal real de __SGM_DATO_24__ a $__SGM_DATO_09__
  // La validación estructural anterior (trCount === totalRows) ya garantiza que
  // las 5 filas template fueron reemplazadas correctamente.

  // Total cell value: el valor "$ __SGM_DATO_06__" como nodo aislado puede aparecer 2 veces:
  // (1) como subtotal de un ítem cuyo precio×qty resulte ser igual al template original
  // (2) como valor de la fila Total
  // Para evitar ambigüedad, hacemos replace SOLO sobre la última ocurrencia (que es la de la fila Total)
  // ya que la fila Total siempre va al final del documento.
  const totalCellOld = `<w:t>$ __SGM_DATO_06__</w:t>`;
  const lastIdx = xml.lastIndexOf(totalCellOld);
  if (lastIdx < 0) {
    throw new Error(`Total cell no encontrado: ${totalCellOld}`);
  }
  const totalCellNew = `<w:t>${escapeXml(totalCellValue)}</w:t>`;
  xml = xml.substring(0, lastIdx) + totalCellNew + xml.substring(lastIdx + totalCellOld.length);

  // En MOTO la plantilla ya tiene "__SGM_DATO_74__." quemado.
  // Unificamos al cargo canónico "...de Potencia AFINIA" igual que en TYS/CDM.
  const cargoOldXml = `<w:t>__SGM_DATO_74__.</w:t>`;
  const cargoNewXml = `<w:t>__SGM_DATO_73__.</w:t>`;
  if (xml.includes(cargoOldXml)) {
    xml = xml.replace(cargoOldXml, cargoNewXml);
  }

  // ---- ESCRIBIR Y RETORNAR ----
  zip.file('word/document.xml', xml);
  const outBlob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { blob: outBlob, total };
}

// Excel de un acta con VARIOS equipos (99 §246). Antes traía solo los ítems del primer equipo; el Word sí los traía
// todos. Ahora lista cada equipo con sus ítems, como la tabla del Word: las columnas A a G son las de un equipo y cada
// fila lleva además la matrícula, la subestación y el municipio de su equipo (su OT ya va en la columna G). El subtotal
// va escrito con la misma cuenta del Word (precio redondeado a pesos × cantidad) y el TOTAL es su suma: igual al del Word.
// (Una fórmula de Excel no sirve: ROUND de Excel y el redondeo del Word no dan lo mismo con algunos precios del catálogo.)
// Con un solo equipo NO se usa: generateXLSX sigue igual que antes.
function generateXLSXVarios(payload, trafos) {
  const { fechaActaDDMMYYYY, fechaServicioDDMMYYYY, alcanceFinal, tipoMantenimiento, periodoStr } = payload;
  const unicos = (k) => [...new Set(trafos.map(t => t[k]).filter(Boolean))].join(' / ');
  const meta = [
    ['Acta de Conciliación MOTOTRANSPORTAMOS/AFINIA – Contrato 4125000067', ''],
    ['', ''],
    ['Cantidad de transformadores', trafos.length],
    ['Zona', unicos('zona')],
    ['Departamento', unicos('departamento')],
    ['Fecha del acta', fechaActaDDMMYYYY],
    ['Fecha del servicio', fechaServicioDDMMYYYY],
    ['Periodo (YYYY-MM)', periodoStr || ''],
    ['Tipo de mantenimiento', tipoMantenimiento || ''],
    ['Contrato', '4125000067'],
    ['Proveedor', 'MOTOTRANSPORTAMOS S.A.S.'],
    ['', ''],
    ['Alcance', alcanceFinal || '']
  ];
  const alcanceRowIdx = meta.length - 1; // 0-indexed

  const aoa = [...meta];
  aoa.push(['', '']);
  aoa.push(['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT', 'Matrícula', 'Subestación', 'Municipio', 'Cód. Municipio']);

  const firstItemRow = aoa.length + 1; // 1-indexed donde inicia el primer ítem
  let total = 0;
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      const qty = Number(it.qty);
      const subtotal = Math.round(it.precio) * qty;
      total += subtotal;
      aoa.push([it.id, it.desc, it.unidad, qty, it.precio, subtotal, Number(t.ot),
                t.matricula, t.subestacion || '', t.municipio || '', t.codigoMunicipio ? Number(t.codigoMunicipio) : '']);
    }
  }
  const lastItemRow = aoa.length;
  const totalRow = lastItemRow + 1;
  aoa.push(['', '', '', '', 'TOTAL', null, '', '', '', '', '']);

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Formatos del subtotal (F), precio (E) y cantidad (D); TOTAL =SUM(F<first>:F<last>), con su valor
  for (let r = firstItemRow; r <= lastItemRow; r++) {
    const cellRef = XLSX.utils.encode_cell({ r: r - 1, c: 5 }); // columna F (0-indexed = 5)
    const priceRef = XLSX.utils.encode_cell({ r: r - 1, c: 4 });
    const qtyRef = XLSX.utils.encode_cell({ r: r - 1, c: 3 });
    ws[cellRef] = { ...ws[cellRef], z: '"$" #,##0' };
    ws[priceRef] = { ...ws[priceRef], z: '"$" #,##0.00' };
    ws[qtyRef] = { ...ws[qtyRef], z: '#,##0' };
  }
  const totalCellRef = XLSX.utils.encode_cell({ r: totalRow - 1, c: 5 });
  ws[totalCellRef] = {
    t: 'n',
    v: total,
    f: `SUM(F${firstItemRow}:F${lastItemRow})`,
    z: '"$" #,##0'
  };

  ws['!cols'] = [
    { wch: 22 },   // A: ItemID / clave
    { wch: 60 },   // B: Descripción / valor
    { wch: 10 },   // C: Unidad
    { wch: 12 },   // D: Cantidad
    { wch: 22 },   // E: Precio
    { wch: 20 },   // F: Subtotal
    { wch: 16 },   // G: OT
    { wch: 18 },   // H: Matrícula
    { wch: 22 },   // I: Subestación
    { wch: 18 },   // J: Municipio
    { wch: 14 }    // K: Cód. Municipio
  ];

  // Wrap del alcance
  const alcanceCellRef = XLSX.utils.encode_cell({ r: alcanceRowIdx, c: 1 });
  if (ws[alcanceCellRef]) ws[alcanceCellRef].s = { alignment: { wrapText: true, vertical: 'top' } };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen Acta');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function generateXLSX(payload) {
  // 2 o más equipos: el Excel con todos (99 §246). Con uno, lo de abajo, sin cambios.
  if ((payload.trafosFacturados || []).length > 1) return generateXLSXVarios(payload, payload.trafosFacturados);
  const { matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio,
          sn, mva, fechaActaDDMMYYYY, fechaServicioDDMMYYYY, items, alcanceFinal,
          tipoMantenimiento, periodoStr } = payload;

  // Layout del .xlsx (replica el formato de la primera entrega manual):
  //   Filas 1-17: metadatos del acta (clave/valor)
  //   Fila 19: cabecera de la tabla de ítems
  //   Filas 20+: ítems facturados
  //   Última fila: TOTAL con fórmula =SUM
  const meta = [
    ['Acta de Conciliación MOTOTRANSPORTAMOS/AFINIA – Contrato 4125000067', ''],
    ['', ''],
    ['Matrícula', matricula],
    ['Subestación', subestacion],
    ['Zona', zona],
    ['Departamento', departamento],
    ['Municipio', municipio],
    ['Cód. Municipio', Number(codigoMunicipio)],
    ['OT', Number(ot)],
    ['Serial (SN)', sn],
    ['Potencia (MVA)', Number(mva)],
    ['Fecha del acta', fechaActaDDMMYYYY],
    ['Fecha del servicio', fechaServicioDDMMYYYY],
    ['Periodo (YYYY-MM)', periodoStr || ''],
    ['Tipo de mantenimiento', tipoMantenimiento || ''],
    ['Contrato', '4125000067'],
    ['Proveedor', 'MOTOTRANSPORTAMOS S.A.S.'],
    ['', ''],
    ['Alcance', alcanceFinal || '']
  ];

  // Construir la matriz AOA (Array of Arrays)
  const aoa = [...meta];
  aoa.push(['', '']);
  const headerRowIdx = aoa.length; // 1-indexed para Excel
  aoa.push(['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']);

  const firstItemRow = aoa.length + 1; // 1-indexed donde inicia el primer ítem
  for (const it of items) {
    const qty = Number(it.qty);
    aoa.push([it.id, it.desc, it.unidad, qty, it.precio, Math.round(it.precio) * qty, Number(ot)]);
  }
  const lastItemRow = aoa.length;
  const totalRow = lastItemRow + 1;
  aoa.push(['', '', '', '', 'TOTAL', null, '']);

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

  // Anchos de columna
  ws['!cols'] = [
    { wch: 10 },   // A: ItemID
    { wch: 60 },   // B: Descripción
    { wch: 10 },   // C: Unidad
    { wch: 12 },   // D: Cantidad
    { wch: 22 },   // E: Precio
    { wch: 20 },   // F: Subtotal
    { wch: 16 }    // G: OT
  ];
  // Ajustar ancho de las primeras 2 columnas para que metadatos se vean bien
  ws['!cols'][0] = { wch: 22 };
  ws['!cols'][1] = { wch: 60 };

  // Wrap del alcance (fila 19)
  const alcanceCellRef = XLSX.utils.encode_cell({ r: 18, c: 1 });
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
    default: return null;
  }
};

// ============================================================================
// HEADER
// ============================================================================


function Header() {
  return (
    <header className="app-header">
      <div className="brand-row">
        <div className="brand">
          <span className="eyebrow">Generador automático</span>
          <h1>Acta de <em>Conciliación</em></h1>
          <span className="sub">Contrato 4125000067 · Traslado y movilización de transformadores · MOTOTRANSPORTAMOS ↔ AFINIA</span>
        </div>
        <div className="ctx-card">
          <div className="ctx-title">Datos fijos del contrato</div>
          <dl className="ctx-grid">
            <dt>Proveedor</dt><dd>MOTOTRANSPORTAMOS S.A.S.</dd>
            <dt>NIT</dt><dd>__SGM_DATO_01__</dd>
            <dt>Cód. Proveedor</dt><dd>__SGM_DATO_02__</dd>
            <dt>Pedido</dt><dd>__SGM_DATO_03__</dd>
            <dt>Centro Costo</dt><dd>__SGM_DATO_04__</dd>
            <dt>Cuenta Contable</dt><dd>__SGM_DATO_05__</dd>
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
    { id: 1, label: 'Transformador' },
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
    return (window.APP_DATA.subestacionesCatalogo || [])
      .filter(s => normalize(s.subestacion).includes(q))
      .slice(0, 15);
  }, [subQuery]);

  // Mapa subestación normalizada → {zona, departamento} construido desde las matrículas
  // NORMALES del inventario. Permite autocompletar zona/depto cuando el usuario digita
  // una subestación en RESPALDO/TRAFO-MOVIL, ya que en subestacionesCatalogo NO hay zona/depto.
  const subZonaMap = useMemo(() => {
    const map = {};
    const ots = (window.APP_DATA && window.APP_DATA.ots) || [];
    for (const o of ots) {
      if (o.tipo === 'normal' && o.subestacion && o.zona && o.departamento) {
        const key = normalize(o.subestacion);
        if (!map[key]) {
          map[key] = { zona: o.zona, departamento: o.departamento };
        }
      }
    }
    return map;
  }, []);

  const selectSub = useCallback((sub) => {
    // Buscar zona/depto desde el mapa derivado del inventario de matrículas normales
    const lookup = subZonaMap[normalize(sub.subestacion)] || {};
    setState(s => ({
      ...s,
      subestacion: sub.subestacion,
      municipio: sub.municipio,
      codigoMunicipio: sub.codigo,
      // Autocompletar zona/depto:
      // (1) si la sub viene del catálogo con zona/depto explícitos, usar esos
      // (2) si no, derivar desde matrículas normales que comparten subestación
      // (3) si no hay info, preservar los valores actuales del estado
      ...(sub.zona ? { zona: sub.zona } : (lookup.zona ? { zona: lookup.zona } : {})),
      ...(sub.departamento ? { departamento: sub.departamento } : (lookup.departamento ? { departamento: lookup.departamento } : {}))
    }));
    setSubQuery(sub.subestacion);
    setShowSubList(false);
  }, [setState, subZonaMap]);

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
    // Autocompletar zona/depto si lo que el usuario digita coincide exactamente con
    // alguna subestación del inventario (case-insensitive)
    const lookup = subZonaMap[normalize(val)];
    setState(s => ({
      ...s,
      subestacion: val.toUpperCase(),
      ...(lookup && lookup.zona ? { zona: lookup.zona } : {}),
      ...(lookup && lookup.departamento ? { departamento: lookup.departamento } : {})
    }));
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
                   placeholder="Ej. __SGM_DATO_82__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Departamento</label>
            <input type="text" value={state.departamento || ''}
                   onChange={e => setState(s => ({...s, departamento: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_83__..."/>
          </div>
        </div>

        <div className="row-2">
          <div className="field" style={{marginBottom:0}}>
            <label>Municipio</label>
            <input type="text" value={state.municipio || ''}
                   onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_84__..."/>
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

function Step1Transformador({ state, setState, onNext }) {
  const [query, setQuery] = useState(state.matricula || '');
  const [showList, setShowList] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  const matches = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    const list = window.APP_DATA.ots
      .filter(o => normalize(o.matricula).includes(q) || normalize(o.subestacion).includes(q))
      .slice(0, 30);
    return list;
  }, [query]);

  const selectMatch = useCallback((ot) => {
    const tipo = ot.tipo || 'normal';
    setState(s => ({
      ...s,
      matricula: ot.matricula,
      tipoMatricula: tipo,
      // Para matrículas normales: arrastrar todo del inventario
      // Para especiales: dejar campos editables vacíos (subestación, zona, depto, municipio)
      subestacion: tipo === 'normal' ? (ot.subestacion || '') : '',
      zona: tipo === 'normal' ? (ot.zona || '') : '',
      departamento: tipo === 'normal' ? (ot.departamento || '') : '',
      ot: ot.ot,
      municipio: tipo === 'normal' ? (ot.municipio || '') : '',
      codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
      municipioManual: tipo === 'normal' ? (ot.municipio == null) : true,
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

  // Validación condicional para "Continuar"
  let canContinue = false;
  if (isSelected) {
    if (tipoMat === 'normal') {
      canContinue = !!state.subestacion && !!state.municipio && !!state.codigoMunicipio;
    } else if (tipoMat === 'trafo_movil') {
      // Necesita: subestación + zona + depto + municipio + cód DANE (SN y MVA vienen del inventario)
      canContinue = !!state.subestacion && !!state.zona && !!state.departamento && !!state.municipio && !!state.codigoMunicipio;
    } else if (tipoMat === 'respaldo') {
      // Necesita TODO: subestación + zona + depto + municipio + cód DANE (SN y MVA se piden en Paso 3)
      canContinue = !!state.subestacion && !!state.zona && !!state.departamento && !!state.municipio && !!state.codigoMunicipio;
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 1 / 4</div>
        <h2>Selección del transformador</h2>
        <p>Escribe la matrícula o el nombre de la subestación. Los demás datos se completan automáticamente desde la base de 209 transformadores del contrato.</p>
      </div>

      <div className="field">
        <label htmlFor="mat">Matrícula del transformador</label>
        <div className="typeahead">
          <input
            id="mat" ref={inputRef} type="text" className="mono"
            placeholder="Ej. __SGM_DATO_25__, __SGM_DATO_26__, __SGM_DATO_81__, RESPALDO, TRAFO-MOVIL..."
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
            <div>
              <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Matrícula resuelta</div>
              <div className="big">{state.matricula}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--ink-mute)', fontWeight: 600 }}>Subestación</div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600, fontSize: 16 }}>{state.subestacion}</div>
            </div>
          </div>
          <dl className="res-grid">
            <div><dt>Zona</dt><dd>{state.zona}</dd></div>
            <div><dt>Departamento</dt><dd>{state.departamento}</dd></div>
            <div><dt>OT</dt><dd>{state.ot}</dd></div>
            <div><dt>Serial (SN)</dt><dd>{state.sn || <span style={{color:'var(--ink-mute)',fontStyle:'italic'}}>— sin dato —</span>}</dd></div>
            <div><dt>Potencia</dt><dd>{state.mva ? `${state.mva} MVA` : <span style={{color:'var(--ink-mute)',fontStyle:'italic'}}>— sin dato —</span>}</dd></div>
            <div><dt>Municipio</dt><dd>{state.municipio || <span style={{color:'var(--ink-mute)',fontStyle:'italic'}}>— pendiente —</span>}</dd></div>
          </dl>
        </div>
      )}

      {isSelected && tipoMat === 'normal' && state.municipioManual && (
        <div style={{ marginTop: 18 }}>
          <div className="alert alert-warn">
            <Icon name="alert"/>
            <div>
              <strong>La subestación {state.subestacion} no tiene municipio resuelto en el catálogo.</strong> Por favor ingrésalos manualmente — los confirmaste contra el SUI / DANE.
            </div>
          </div>
          <div className="row-2">
            <div className="field">
              <label>Municipio</label>
              <input type="text" value={state.municipio || ''} onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}/>
            </div>
            <div className="field">
              <label>Código DANE del municipio</label>
              <input type="text" className="mono" value={state.codigoMunicipio || ''} onChange={e => setState(s => ({...s, codigoMunicipio: e.target.value.replace(/\D/g, '')}))}/>
            </div>
          </div>
        </div>
      )}

      {isSelected && tipoMat === 'normal' && !state.municipioManual && (
        <div style={{ marginTop: 14 }}>
          <div className="alert alert-info">
            <Icon name="check"/>
            <div>
              <strong>Todo autocompletado desde el inventario.</strong> Cód. DANE municipio <span className="mono">{state.codigoMunicipio}</span>. Si necesitas modificar el SN o la potencia (ej. transformador reemplazado), podrás editarlos en el siguiente paso.
            </div>
          </div>
        </div>
      )}

      {isSelected && isEspecial && (
        <CamposEspecialesMatricula state={state} setState={setState} tipoMat={tipoMat}/>
      )}

      <div className="btn-row right">
        <button className="btn btn-primary" disabled={!canContinue} onClick={onNext}>
          Continuar <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 2 — DATOS DEL ACTA
// ============================================================================
function Step3Datos({ state, setState, onNext, onBack }) {
  const [errors, setErrors] = useState({});

  // Auto-proponer alcance al entrar a este step si está vacío y hay ítems seleccionados
  useEffect(() => {
    const trafos = getTrafosLista(state);
    if (!state.alcance && trafos.some(t => (t.items || []).length > 0)) {
      const tipo = state.tipoMantenimiento || 'Traslado de transformador';
      const propuesto = generarAlcancePropuesto(trafos, tipo);
      setState(s => ({ ...s, alcance: propuesto, alcanceAutoGen: propuesto }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const regenerarAlcance = () => {
    const tipo = state.tipoMantenimiento || 'Traslado de transformador';
    const trafos = getTrafosLista(state);
    const propuesto = generarAlcancePropuesto(trafos, tipo);
    setState(s => ({ ...s, alcance: propuesto, alcanceAutoGen: propuesto }));
  };

  const cambiarTipo = (nuevoTipo) => {
    // Si el alcance está auto-generado (no editado por el usuario), regenerar con nuevo tipo
    setState(s => {
      const nuevoState = { ...s, tipoMantenimiento: nuevoTipo };
      if (s.alcance === s.alcanceAutoGen) {
        const trafos = getTrafosLista(s);
        const propuesto = generarAlcancePropuesto(trafos, nuevoTipo);
        nuevoState.alcance = propuesto;
        nuevoState.alcanceAutoGen = propuesto;
      }
      return nuevoState;
    });
  };

  const alcanceFueEditado = state.alcance && state.alcanceAutoGen && state.alcance !== state.alcanceAutoGen;

  const validate = () => {
    const e = {};
    if (!state.fechaActa) e.fechaActa = 'Requerido';
    if (!state.fechaServicioInicio) e.fechaServicioInicio = 'Requerido';
    if (!state.fechaServicioFin) e.fechaServicioFin = 'Requerido';
    if (state.fechaServicioInicio && state.fechaServicioFin && state.fechaServicioFin < state.fechaServicioInicio) {
      e.fechaServicioFin = 'Fin no puede ser anterior al inicio';
    }
    if (!state.sn || !state.sn.trim()) e.sn = 'Requerido';
    if (!state.mva || isNaN(+state.mva) || +state.mva <= 0) e.mva = 'Debe ser número > 0';
    if (!state.alcance || state.alcance.trim().length < 30) e.alcance = 'El alcance debe tener al menos 30 caracteres';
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

  const alcanceConSufijo = state.alcance && state.matricula
    ? `${state.alcance.trim().replace(/\.$/, '')}. ${state.matricula} SN. ${state.sn || '____'} ${state.mva || '_'} MVA - ${state.subestacion}`
    : '';

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 3 / 4</div>
        <h2>Datos del acta</h2>
        <p>El periodo se deriva automáticamente de la fecha de servicio. El alcance se propone con base en los ítems seleccionados — puedes editarlo libremente.</p>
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

      <div className="row-2">
        <div className="field">
          <label htmlFor="sn">
            Serial (SN)
            {state.snInventario && state.sn === state.snInventario && (
              <span className="badge-inv">✓ del inventario</span>
            )}
            {state.snInventario && state.sn !== state.snInventario && state.sn !== '' && (
              <span className="badge-edit">modificado</span>
            )}
          </label>
          <input id="sn" type="text" className="mono" value={state.sn || ''}
                 onChange={e => setState(s => ({...s, sn: e.target.value}))}
                 placeholder="Ej. __SGM_DATO_11__"/>
          {errors.sn && <span className="field-error">{errors.sn}</span>}
          {state.snInventario && state.sn !== state.snInventario && state.sn !== '' && (
            <span className="hint" style={{color:'var(--bad)',fontStyle:'normal'}}>
              Sobreescribiste el valor del inventario ({state.snInventario}). Verifica si el transformador fue reemplazado físicamente.
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="mva">
            Potencia nominal (MVA)
            {state.mvaInventario && state.mva === state.mvaInventario && (
              <span className="badge-inv">✓ del inventario</span>
            )}
            {state.mvaInventario && state.mva !== state.mvaInventario && state.mva !== '' && (
              <span className="badge-edit">modificado</span>
            )}
          </label>
          <input id="mva" type="text" className="mono" value={state.mva || ''}
                 onChange={e => setState(s => ({...s, mva: e.target.value}))}
                 placeholder="Ej. 2 ó 6.5"/>
          {errors.mva && <span className="field-error">{errors.mva}</span>}
          {state.mvaInventario && state.mva !== state.mvaInventario && state.mva !== '' && (
            <span className="hint" style={{color:'var(--bad)',fontStyle:'normal'}}>
              Sobreescribiste el valor del inventario ({state.mvaInventario} MVA). Verifica que sea correcto.
            </span>
          )}
        </div>
      </div>

      <div className="field">
        <label>Tipo de mantenimiento</label>
        <select value={state.tipoMantenimiento || 'Traslado de transformador'}
                onChange={e => cambiarTipo(e.target.value)}>
          {TIPOS_MANTENIMIENTO.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <span className="hint">Define el encabezado del alcance del acta. Si el alcance no fue editado, se regenera automáticamente al cambiar el tipo.</span>
      </div>

      <div className="field">
        <label htmlFor="alc" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
          <span>
            Alcance del servicio
            {state.alcanceAutoGen && !alcanceFueEditado && <span className="badge-inv">✓ propuesto desde ítems</span>}
            {alcanceFueEditado && <span className="badge-edit">editado</span>}
          </span>
          {state.items && state.items.length > 0 && (
            <button type="button" className="btn btn-ghost"
                    style={{padding:'5px 10px',fontSize:11.5,letterSpacing:0,textTransform:'none',fontWeight:500}}
                    onClick={regenerarAlcance}>
              <Icon name="sparkle" size={12}/> Regenerar desde ítems
            </button>
          )}
        </label>
        <textarea id="alc" rows={4} value={state.alcance || ''}
                  onChange={e => setState(s => ({...s, alcance: e.target.value}))}
                  placeholder="Ej. MANTENIMIENTO SOBRE TRANSFORMADOR DE POTENCIA, ACCIONES CORRECTIVAS MAYORES __SGM_DATO_75__, ..."/>
        {errors.alcance && <span className="field-error">{errors.alcance}</span>}
        <span className="hint">Al alcance se le concatenará automáticamente: <span className="mono">{state.matricula} SN. &lt;SN&gt; &lt;MVA&gt; MVA - {state.subestacion}</span></span>
      </div>

      {alcanceConSufijo && (
        <div className="alert alert-info" style={{ marginBottom: 0 }}>
          <Icon name="info"/>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Alcance final que aparecerá en el acta:</div>
            <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>{alcanceConSufijo}</div>
          </div>
        </div>
      )}

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" onClick={submit}>Continuar <Icon name="arrow-right"/></button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 3 — ÍTEMS
// ============================================================================
function Step2Items({ state, setState, onNext, onBack }) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = normalize(search);
    if (!q) return window.APP_DATA.catalogo;
    return window.APP_DATA.catalogo.filter(it =>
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
    setState(s => ({ ...s, items: s.items.map(i => i.id === id ? { ...i, qty: qty } : i) }));
  };

  const total = state.items.reduce((sum, it) => sum + Math.round(it.precio) * (Number(it.qty) || 0), 0);

  const validItems = state.items.filter(i => Number(i.qty) > 0);
  const canContinue = validItems.length > 0 && state.items.every(i => Number(i.qty) > 0);

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 2 / 4</div>
        <h2>Selección de ítems facturados</h2>
        <p>Selecciona del catálogo del contrato (46 ítems) y digita las cantidades. Cantidad debe ser &gt; 0. El alcance del acta se propondrá automáticamente con base en estos ítems.</p>
      </div>

      <div className="items-search">
        <Icon name="search"/>
        <input type="text" placeholder="Buscar por descripción, código o unidad (ej. __SGM_DATO_76__, __SGM_DATO_85__...)"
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
                {it.unidad} · <strong style={{color:'var(--accent)'}}>$ {formatPrecio(it.precio)}</strong> c/u
              </div>
            </div>
            <div className="item-unidad">{it.unidad}</div>
            <div className="item-precio">$ {formatPrecio(it.precio)}</div>
            <div className="item-action">
              <button onClick={() => toggle(it)}>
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
          const sub = Math.round(it.precio) * (Number(it.qty) || 0);
          return (
            <div key={it.id} className="selected-row">
              <div className="sel-id" data-label="ID"># {it.id}</div>
              <div className="sel-desc" data-label="Descripción">{it.desc}<br/><span style={{ color: 'var(--ink-mute)', fontSize: 11.5 }}>{it.unidad} · $ {formatPrecio(it.precio)} c/u</span></div>
              <div data-label="Cantidad">
                <input type="number" min="0" step="any" value={it.qty}
                       onChange={e => updateQty(it.id, e.target.value === '' ? '' : Number(e.target.value))}/>
              </div>
              <div className="sel-precio" data-label="Precio">$ {formatPrecio(it.precio)}</div>
              <div className="sel-sub" data-label="Subtotal">$ {formatCOP(sub)}</div>
              <div className="sel-remove" data-label="">
                <button onClick={() => toggle(it)}><Icon name="trash" size={14}/></button>
              </div>
            </div>
          );
        })}
        {state.items.length > 0 && (
          <div className="selected-total">
            <span className="lbl">Total {state.items.length} {state.items.length === 1 ? 'ítem' : 'ítems'}</span>
            <span className="val">$ {formatCOP(total)}</span>
          </div>
        )}
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" disabled={!canContinue} onClick={onNext}>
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
    // Para CDM: incluir todas las matrículas (normales + RESPALDO + TRAFO-MOVIL)
    const all = window.APP_DATA.ots;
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
        Selecciona un transformador para agregarlo al acta. Si es especial (RESPALDO/MÓVIL), recuerda completar SN/MVA si aplica.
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
    if (!q) return window.APP_DATA.catalogo.slice(0, 50);
    return window.APP_DATA.catalogo.filter(it =>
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
                <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:2,fontFamily:"'JetBrains Mono', monospace"}}>
                  {it.unidad} · <strong style={{color:'var(--accent)'}}>$ {formatPrecio(it.precio)}</strong> c/u
                </div>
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
        Selecciona un ítem para agregarlo. Si ya está facturado en este trafo, sumará 1 a la cantidad existente.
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

// Modal de preview del alcance — textarea editable + botón Autogenerar.
// Recalcula el alcance basado en los trafos+items actuales y respeta tipoMantenimiento (campo único de CDM).
function AlcancePreviewModal({ state, onAprobar, onCerrar }) {
  const trafos = getTrafosLista(state);
  const tipo = state.tipoMantenimiento || 'Traslado de transformador';

  // Alcance auto-calculado: mismo formato que en Step3 pero recalculado al instante
  const alcanceCalculado = useMemo(() =>
    generarAlcancePropuesto(trafos, tipo),
    [trafos, tipo]
  );

  const [textoActual, setTextoActual] = useState(state.alcance || alcanceCalculado);
  const totalActa = calcularTotalActa(state);
  const totalFilas = trafos.reduce((s, t) => s + (t.items || []).length, 0);
  const esAutogenerado = textoActual === alcanceCalculado;

  return (
    <div onClick={onCerrar} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1000,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'#fff',borderRadius:10,maxWidth:680,width:'100%',maxHeight:'90vh',overflowY:'auto',
        boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'22px 28px 14px',borderBottom:'1px solid var(--line)'}}>
          <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:700,marginBottom:6}}>
            Alcance del acta · {tipo}
          </div>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:22,fontWeight:500,letterSpacing:'-0.01em',margin:0,color:'var(--ink)'}}>
            Revisa el alcance antes de generar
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
          <div style={{marginTop:6,fontSize:11,color:'var(--ink-mute)',fontStyle:'italic'}}>
            Puedes editar este texto directamente. Si modificas algún ítem o transformador después, presiona <strong>Autogenerar</strong> para actualizar.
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
                       display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <span style={{fontSize:11.5,letterSpacing:'0.14em',textTransform:'uppercase',fontWeight:600,opacity:0.9}}>Total estimado</span>
            <span style={{fontFamily:"'JetBrains Mono', monospace",fontSize:18,fontWeight:600}}>$ {formatCOP(totalActa)}</span>
          </div>

          {trafos.length > 1 && (
            <details style={{marginTop:14,fontSize:12,color:'var(--ink-soft)'}}>
              <summary style={{cursor:'pointer',fontWeight:600,padding:'6px 0'}}>Ver lista de transformadores ({trafos.length})</summary>
              <div style={{marginTop:6,paddingLeft:16}}>
                {trafos.map((t, i) => (
                  <div key={t.matricula+'-'+i} style={{padding:'4px 0',borderBottom:i < trafos.length - 1 ? '1px dashed var(--line)' : 'none',display:'flex',gap:10,fontSize:12}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600,color:'var(--accent)',minWidth:24}}>{i+1}.</span>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{t.matricula}</span>
                    <span style={{color:'var(--ink-mute)'}}>{t.subestacion} · {t.municipio} · OT {t.ot}</span>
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
          <button className="btn btn-primary" type="button" onClick={() => onAprobar(textoActual)}>
            <Icon name="check"/> Aprobar y generar
          </button>
        </div>
      </div>
    </div>
  );
}

function Step4Resumen({ state, setState, onBack, onReset }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [generated, setGenerated] = useState(null);
  // UI state local
  const [selectorOpenIdx, setSelectorOpenIdx] = useState(null); // qué trafo tiene abierto el selector de items
  const [trafoConfirmDelete, setTrafoConfirmDelete] = useState(null); // índice del trafo pendiente de confirmar eliminación
  const [showAddTrafo, setShowAddTrafo] = useState(false); // selector de trafos para agregar
  const [showPreview, setShowPreview] = useState(false); // modal de preview de alcance

  // ──────────────────────────────────────────────────────────────────
  // LIFT INICIAL: si entramos al Step 4 con campos planos (flujo lineal Step 1-3)
  // y trafosFacturados está vacío, lo migramos automáticamente. Esto unifica la
  // edición sin importar cómo llegamos al Step 4.
  // ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if ((state.trafosFacturados || []).length === 0 && state.matricula && (state.items || []).length > 0) {
      setState(s => ({
        ...s,
        trafosFacturados: [{
          matricula: s.matricula, tipoMatricula: s.tipoMatricula,
          subestacion: s.subestacion, zona: s.zona, departamento: s.departamento,
          ot: s.ot, municipio: s.municipio, codigoMunicipio: s.codigoMunicipio,
          sn: s.sn, mva: s.mva,
          items: s.items
        }],
        // Limpiar campos planos para evitar duplicación en futuros lifts
        matricula: '', tipoMatricula: '',
        subestacion: '', zona: '', departamento: '', ot: '',
        municipio: '', codigoMunicipio: '', municipioManual: false,
        sn: '', mva: '', snInventario: '', mvaInventario: '',
        items: []
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fechaActaDDMMYYYY = isoToDDMMYYYY(state.fechaActa);
  const fechaServicioDDMMYYYY = `${isoToDDMMYYYY(state.fechaServicioInicio)} - ${isoToDDMMYYYY(state.fechaServicioFin)}`;

  const trafosLista = getTrafosLista(state);
  const isMulti = trafosLista.length > 1;
  const total = calcularTotalActa(state);
  const totalFilas = trafosLista.reduce((s, t) => s + (t.items || []).length, 0);

  const fsi = isoToLocalDate(state.fechaServicioInicio);
  const periodoStr = `${fsi.getFullYear()}-${String(fsi.getMonth()+1).padStart(2,'0')}`;
  const matFilename = trafosLista.length > 0
    ? (isMulti ? `${trafosLista[0].matricula}+${trafosLista.length - 1}` : trafosLista[0].matricula)
    : 'sin_matricula';
  const baseFilename = `Acta_${sanitizeFilename(matFilename)}_${periodoStr}`;

  // ──────────────────────────────────────────────────────────────────
  // HANDLERS DE EDICIÓN IN-PLACE
  // ──────────────────────────────────────────────────────────────────
  const updateItemQty = (trafoIdx, itemId, newQty) => {
    setState(s => {
      const nuevos = [...(s.trafosFacturados || [])];
      if (!nuevos[trafoIdx]) return s;
      nuevos[trafoIdx] = {
        ...nuevos[trafoIdx],
        items: nuevos[trafoIdx].items.map(it => it.id === itemId ? { ...it, qty: newQty } : it)
      };
      return { ...s, trafosFacturados: nuevos };
    });
  };

  const removeItem = (trafoIdx, itemId) => {
    setState(s => {
      const nuevos = [...(s.trafosFacturados || [])];
      if (!nuevos[trafoIdx]) return s;
      nuevos[trafoIdx] = {
        ...nuevos[trafoIdx],
        items: nuevos[trafoIdx].items.filter(it => it.id !== itemId)
      };
      return { ...s, trafosFacturados: nuevos };
    });
  };

  // Agregar ítem a trafo. Si ya existe en ese trafo, suma 1 a la cantidad.
  const addItemToTrafo = (trafoIdx, catItem) => {
    setState(s => {
      const nuevos = [...(s.trafosFacturados || [])];
      if (!nuevos[trafoIdx]) return s;
      const yaEnEsteTrafo = nuevos[trafoIdx].items.find(it => it.id === catItem.id);
      if (yaEnEsteTrafo) {
        nuevos[trafoIdx] = {
          ...nuevos[trafoIdx],
          items: nuevos[trafoIdx].items.map(it =>
            it.id === catItem.id ? { ...it, qty: Number(it.qty) + 1 } : it
          )
        };
      } else {
        nuevos[trafoIdx] = {
          ...nuevos[trafoIdx],
          items: [...nuevos[trafoIdx].items, {
            id: catItem.id, desc: catItem.desc, unidad: catItem.unidad,
            precio: catItem.precio, qty: 1
          }]
        };
      }
      return { ...s, trafosFacturados: nuevos };
    });
    setSelectorOpenIdx(null);
  };

  const removeTrafo = (trafoIdx) => {
    setState(s => {
      const nuevos = [...(s.trafosFacturados || [])];
      nuevos.splice(trafoIdx, 1);
      return { ...s, trafosFacturados: nuevos };
    });
    setTrafoConfirmDelete(null);
  };

  // Agregar nuevo trafo del catálogo. Auto-abre el selector de items del trafo recién agregado.
  const addTrafoFromCatalog = (ot) => {
    const tipo = ot.tipo || 'normal';
    setState(s => {
      const nuevoTrafo = {
        matricula: ot.matricula, tipoMatricula: tipo,
        // Para matrículas normales arrastra todo; especiales dejar campos editables después
        subestacion: tipo === 'normal' ? (ot.subestacion || '') : (ot.subestacion || ''),
        zona: tipo === 'normal' ? (ot.zona || '') : (ot.zona || ''),
        departamento: tipo === 'normal' ? (ot.departamento || '') : (ot.departamento || ''),
        ot: ot.ot,
        municipio: tipo === 'normal' ? (ot.municipio || '') : '',
        codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
        sn: ot.sn || '',
        mva: (ot.mva != null) ? String(ot.mva) : '',
        items: []
      };
      return { ...s, trafosFacturados: [...(s.trafosFacturados || []), nuevoTrafo] };
    });
    setShowAddTrafo(false);
    setTimeout(() => {
      setSelectorOpenIdx((state.trafosFacturados || []).length);
    }, 50);
  };

  // Validación: cada trafo debe tener al menos 1 ítem y todas las cantidades > 0
  const tieneItemsValidos = trafosLista.length > 0
    && trafosLista.every(t => (t.items || []).length > 0)
    && trafosLista.every(t => (t.items || []).every(it => Number(it.qty) > 0));

  const handleGenerate = async () => {
    setGenerating(true); setError(null); setSuccess(false); setGenerated(null);
    try {
      if (typeof JSZip === 'undefined') {
        throw new Error('JSZip no se cargó. Verifica tu conexión a internet o recarga la página.');
      }
      if (typeof XLSX === 'undefined') {
        throw new Error('SheetJS (XLSX) no se cargó. Verifica tu conexión a internet o recarga la página.');
      }

      // En multi-trafo, el alcance final agrega la lista de trafos con SN/MVA;
      // en single-trafo, mantiene el formato clásico CDM
      const principal = trafosLista[0];
      let alcanceFinal;
      if (isMulti) {
        const trafosStr = trafosLista.map(t =>
          `${t.matricula} SN. ${t.sn || '-'} ${t.mva || '-'} MVA`
        ).join(' / ');
        alcanceFinal = `${state.alcance.trim().replace(/\.$/, '')}. ${trafosStr}`;
      } else {
        alcanceFinal = `${state.alcance.trim().replace(/\.$/, '')}. ${principal.matricula} SN. ${principal.sn} ${principal.mva} MVA - ${principal.subestacion}`;
      }

      const payload = {
        matricula: principal.matricula, subestacion: principal.subestacion,
        zona: principal.zona, departamento: principal.departamento,
        ot: principal.ot, municipio: principal.municipio,
        codigoMunicipio: principal.codigoMunicipio,
        sn: principal.sn, mva: principal.mva,
        alcanceLibre: state.alcance,
        fechaActaDDMMYYYY, fechaServicioDDMMYYYY,
        // Items legacy (compat single-trafo)
        items: (principal.items || []).map(i => ({...i, qty: Number(i.qty)})),
        // Lista completa de trafos para multi-trafo
        trafosFacturados: trafosLista.map(t => ({
          ...t,
          items: (t.items || []).map(i => ({...i, qty: Number(i.qty)}))
        })),
        alcanceFinal, tipoMantenimiento: state.tipoMantenimiento, periodoStr
      };

      const docxResult = await generateDocx(payload);
      const xlsxBlob = generateXLSX(payload);

      setGenerated({
        docxBlob: docxResult.blob,
        xlsxBlob: xlsxBlob,
        baseFilename: baseFilename
      });

      downloadBlob(docxResult.blob, `${baseFilename}.docx`);
      await new Promise(r => setTimeout(r, 1200));
      downloadBlob(xlsxBlob, `Resumen_${baseFilename}.xlsx`);

      setSuccess(true);
      setShowPreview(false);
    } catch (e) {
      console.error('Error al generar acta:', e);
      setError(e.message || 'Error desconocido al generar el acta.');
    } finally {
      setGenerating(false);
    }
  };

  // Aprobar el alcance desde el modal y proceder a generar
  const handleAprobarAlcance = (textoFinal) => {
    setState(s => ({ ...s, alcance: textoFinal, alcanceAutoGen: textoFinal }));
    // Esperar al próximo tick para que setState surta efecto antes de generar
    setTimeout(() => handleGenerate(), 30);
  };

  const reDownloadDocx = () => {
    if (generated) downloadBlob(generated.docxBlob, `${generated.baseFilename}.docx`);
  };
  const reDownloadXlsx = () => {
    if (generated) downloadBlob(generated.xlsxBlob, `Resumen_${generated.baseFilename}.xlsx`);
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 4 / 4</div>
        <h2>Resumen, edición y generación</h2>
        <p>Revisa cada trafo y sus ítems. Puedes editar cantidades, eliminar/agregar ítems o transformadores antes de generar.</p>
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
            const subtotal = (t.items || []).reduce((s, it) => s + Math.round(it.precio) * Number(it.qty || 0), 0);
            const existingIds = (t.items || []).map(it => it.id);
            const tieneItemsInvalidos = (t.items || []).some(it => !(Number(it.qty) > 0));
            return (
              <div key={trafoIdx} style={{padding:'14px 16px',background:'#fff',border:'1px solid var(--line)',borderRadius:6}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10,marginBottom:10}}>
                  <div style={{flex:1}}>
                    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                      {isMulti && <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--accent)',fontSize:13.5}}>{trafoIdx+1}.</span>}
                      <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,fontSize:13.5}}>{t.matricula}</span>
                      <span style={{padding:'2px 8px',background:'var(--accent-2)',color:'#fff',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>
                        OT {t.ot}
                      </span>
                      {t.sn && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>SN {t.sn}</span>}
                      {t.mva && <span style={{fontSize:11.5,color:'var(--ink-mute)',fontFamily:"'JetBrains Mono', monospace"}}>{t.mva} MVA</span>}
                    </div>
                    <div style={{fontSize:11.5,color:'var(--ink-mute)',marginTop:3}}>
                      {t.subestacion} · {t.zona} · {t.departamento} · {t.municipio || '—'} {t.codigoMunicipio ? `(${t.codigoMunicipio})` : ''}
                    </div>
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:10}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--ink)',fontSize:14}}>$ {formatCOP(subtotal)}</span>
                    {trafosLista.length > 1 && (
                      <button onClick={() => setTrafoConfirmDelete(trafoIdx)} type="button"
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
                    {(t.items || []).map((it, itemIdx) => {
                      const qtyNum = Number(it.qty);
                      const qtyValido = qtyNum > 0;
                      const sub = Math.round(it.precio) * (qtyNum || 0);
                      return (
                        <div key={`${it.id}-${itemIdx}`} className="selected-row"
                             style={!qtyValido ? {background:'#FFF6F6'} : {}}>
                          <div className="sel-id" data-label="ID"># {it.id}</div>
                          <div className="sel-desc" data-label="Descripción">
                            {it.desc}
                            <br/><span style={{color:'var(--ink-mute)',fontSize:11.5}}>{it.unidad} · $ {formatPrecio(it.precio)} c/u</span>
                          </div>
                          <div data-label="Cantidad">
                            <input type="number" min="0" step="any" value={it.qty}
                                   onChange={e => updateItemQty(trafoIdx, it.id, e.target.value === '' ? '' : Number(e.target.value))}/>
                          </div>
                          <div className="sel-precio" data-label="Precio">$ {formatPrecio(it.precio)}</div>
                          <div className="sel-sub" data-label="Subtotal">$ {formatCOP(sub)}</div>
                          <div className="sel-remove" data-label="">
                            <button onClick={() => removeItem(trafoIdx, it.id)} type="button"
                                    title="Eliminar este ítem">
                              <Icon name="trash" size={14}/>
                            </button>
                          </div>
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
                    <button onClick={() => setSelectorOpenIdx(trafoIdx)} type="button"
                            className="btn btn-ghost"
                            style={{padding:'6px 12px',fontSize:12,borderColor:'var(--accent-2)',color:'var(--accent-2)'}}>
                      <Icon name="plus" size={12}/> Agregar ítem a este transformador
                    </button>
                  </div>
                )}

                {tieneItemsInvalidos && (
                  <div style={{marginTop:8,padding:'8px 12px',background:'#FFF6F6',border:'1px solid #F0CACA',borderRadius:4,color:'#9B3A3A',fontSize:11.5}}>
                    Hay ítems con cantidad inválida (debe ser mayor que 0). Corrige antes de generar.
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
              <button onClick={() => setShowAddTrafo(true)} type="button"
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
          <dt>Fecha del acta</dt><dd>{fechaActaDDMMYYYY}</dd>
          <dt>Fecha del servicio</dt><dd>{fechaServicioDDMMYYYY}</dd>
          <dt>Periodo</dt><dd>{periodoStr}</dd>
          <dt>Tipo de mantenimiento</dt><dd>{state.tipoMantenimiento}</dd>
        </dl>
      </div>

      <div className="resumen-section">
        <h3>Alcance</h3>
        <div className="resumen-alcance" style={{whiteSpace:'pre-wrap'}}>{state.alcance}</div>
      </div>

      <div className="resumen-total-banner">
        <div>
          <div className="lbl">Total facturado SIN IVA</div>
          <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 2 }}>
            {isMulti
              ? `${trafosLista.length} transformador(es) · ${totalFilas} fila(s) en la tabla del Word`
              : `${(trafosLista[0]?.items || []).length} ítem(s) · ${trafosLista[0]?.matricula || ''}`}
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

      {success && generated && (
        <div className="alert alert-success" style={{flexDirection:'column',alignItems:'stretch',gap:14}}>
          <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
            <Icon name="check"/>
            <div>
              <strong>Acta generada correctamente.</strong> Ambos archivos están listos en memoria.
              <div style={{fontSize:11.5,marginTop:6,opacity:0.85,lineHeight:1.5}}>
                Si tu navegador solo descargó uno de los dos (Chrome y Edge a veces bloquean descargas múltiples), usa los botones abajo para descargar el que falte.
              </div>
            </div>
          </div>
          <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:4}}>
            <button className="btn btn-primary" onClick={reDownloadDocx} type="button">
              <Icon name="doc"/> Descargar Word ({generated.baseFilename}.docx)
            </button>
            <button className="btn btn-primary" onClick={reDownloadXlsx} type="button" style={{background:'var(--good)',borderColor:'var(--good)'}}>
              <Icon name="sheet"/> Descargar Excel (Resumen_{generated.baseFilename}.xlsx)
            </button>
          </div>
        </div>
      )}

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {!tieneItemsValidos && !success && (
            <span style={{fontSize:11.5,color:'#9B3A3A',fontStyle:'italic'}}>
              Revisa ítems y cantidades antes de generar
            </span>
          )}
          {success && <button className="btn btn-ghost" onClick={onReset}>Nueva acta</button>}
          <button className="btn btn-primary" disabled={generating || !tieneItemsValidos}
                  onClick={() => setShowPreview(true)}>
            {generating ? 'Generando...' : (success ? <><Icon name="sparkle"/> Re-generar</> : <><Icon name="sparkle"/> Revisar alcance y generar</>)}
          </button>
        </div>
      </div>

      {/* Modal de preview de alcance */}
      {showPreview && (
        <AlcancePreviewModal
          state={state}
          onAprobar={handleAprobarAlcance}
          onCerrar={() => setShowPreview(false)}
        />
      )}

      {/* Modal de confirmación de eliminación de trafo */}
      {trafoConfirmDelete !== null && trafosLista[trafoConfirmDelete] && (
        <ConfirmModal
          title="Eliminar transformador del acta"
          message={
            <span>
              ¿Estás seguro de eliminar el transformador <strong>{trafosLista[trafoConfirmDelete].matricula}</strong> ({trafosLista[trafoConfirmDelete].subestacion || '—'}) y sus <strong>{(trafosLista[trafoConfirmDelete].items || []).length} ítem(s)</strong> facturados?
              <br/><br/>
              Esta acción no se puede deshacer. El total del acta se reducirá en <strong>$ {formatCOP((trafosLista[trafoConfirmDelete].items || []).reduce((s, it) => s + Math.round(it.precio) * Number(it.qty || 0), 0))}</strong>.
            </span>
          }
          confirmLabel="Sí, eliminar"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => removeTrafo(trafoConfirmDelete)}
          onCancel={() => setTrafoConfirmDelete(null)}
        />
      )}
    </div>
  );
}

// ============================================================================
// APP
// ============================================================================
const initialState = () => ({
  // transformador (campos planos para flujo Step 1-3 lineal)
  matricula: '', tipoMatricula: '',
  subestacion: '', zona: '', departamento: '', ot: '',
  municipio: '', codigoMunicipio: '', municipioManual: false,
  // datos
  fechaActa: '', fechaServicioInicio: '', fechaServicioFin: '',
  sn: '', mva: '', alcance: '',
  tipoMantenimiento: 'Traslado de transformador',
  alcanceAutoGen: '',
  snInventario: '', mvaInventario: '',
  // items globales (single-trafo legacy)
  items: [],
  // trafosFacturados[]: lista normalizada para multi-trafo (poblada al entrar a Step 4 via lift inicial)
  trafosFacturados: []
});

function App() {
  const [step, setStep] = useState(1);
  const [completed, setCompleted] = useState([]);
  const [state, setState] = useState(initialState());

  const markCompleted = id => setCompleted(c => c.includes(id) ? c : [...c, id]);

  const reset = () => {
    setState(initialState());
    setStep(1);
    setCompleted([]);
  };

  return (
    <div className="container">
      <Header/>
      <Stepper current={step} completed={completed} onJump={setStep}/>
      {step === 1 && <Step1Transformador state={state} setState={setState} onNext={() => { markCompleted(1); setStep(2); }}/>}
      {step === 2 && <Step2Items state={state} setState={setState} onNext={() => { markCompleted(2); setStep(3); }} onBack={() => setStep(1)}/>}
      {step === 3 && <Step3Datos state={state} setState={setState} onNext={() => { markCompleted(3); setStep(4); }} onBack={() => setStep(2)}/>}
      {step === 4 && <Step4Resumen state={state} setState={setState} onBack={() => setStep(3)} onReset={reset}/>}

      <div className="footer-note">
        <div>Generador local · No se envía nada a la red · Toda la lógica corre en este navegador</div>
        <div style={{marginTop:6}}>Contrato <span className="footer-name">4125000067</span> · 210 matrículas indexadas (206 fijas + 3 trafos móviles + 1 RESPALDO) · Plantilla AFINIA preservada</div>
        <div style={{marginTop:4,fontSize:11,opacity:0.75}}>Los transformadores móviles y RESPALDO permiten editar ubicación libremente; los fijos arrastran todo automáticamente.</div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);




