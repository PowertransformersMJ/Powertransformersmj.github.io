
/* eslint-disable */
const { useState, useMemo, useEffect, useRef, useCallback } = React;

// ============================================================================
// HELPERS GENERALES
// ============================================================================
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_LOWER = MESES.map(m => m.toLowerCase());

// Tabla de firmantes del acta (__SGM_DATO_73__ AFINIA).
// Default: __SGM_DATO_24__ (__SGM_DATO_79__). Alternativo: __SGM_DATO_23__ (__SGM_DATO_80__).
// El cargo se UNIFICA al texto canónico "__SGM_DATO_70__"
// para __SGM_DATO_24__ sin importar la plantilla (Brigada antes decía "__SGM_DATO_71__"
// y Pruebas decía "__SGM_DATO_78__").
const FIRMANTES = {
  __SGM_DATO_25__: {
    nombre: '__SGM_DATO_17__',
    cargo: '__SGM_DATO_70__',
    cedula: '__SGM_DATO_11__',
    incluyeFirma: true   // mantiene la firma original de la plantilla
  },
  __SGM_DATO_26__: {
    nombre: '__SGM_DATO_20__',
    cargo: '__SGM_DATO_72__',
    cedula: '__SGM_DATO_12__',
    incluyeFirma: false  // reemplaza la firma original por una imagen blanca/transparente
  }
};

// Mapeo ítems Applus → frases técnicas para el alcance
// Aproximación pragmática: muchos ítems del catálogo Applus son "__SGM_DATO_74__..."
// con variaciones largas. Para el alcance auto-propuesto, los agrupamos por familias.
const ALCANCE_FAMILIAS = {
  brigada_a: { ids: [1, 2, 3, 4, 5, 6, 7, 8], frase: "__SGM_DATO_53__" },
  brigada_b: { ids: [9, 10, 11, 12], frase: "__SGM_DATO_54__" },
  brigada_civil: { ids: [13, 14, 15, 16, 17, 18], frase: "__SGM_DATO_55__" },
  pruebas_potencia: { ids: [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 124], frase: "__SGM_DATO_56__" },
  pruebas_medida: { ids: [32, 33, 34, 35, 36, 37], frase: "__SGM_DATO_57__" },
  pruebas_interruptores: { ids: [38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50], frase: "__SGM_DATO_58__" },
  pruebas_cables: { ids: [51, 52, 53, 54], frase: "__SGM_DATO_59__" },
  termografia: { ids: [31, 55, 63, 64, 65, 67], frase: "__SGM_DATO_60__" },
  tierra: { ids: [56, 57, 58, 59, 60, 61, 68], frase: "__SGM_DATO_61__" },
  calidad: { ids: [62], frase: "__SGM_DATO_62__" },
  tc: { ids: [66], frase: "__SGM_DATO_63__" },
  kits: { ids: [69, 70, 71, 72, 73, 115, 116, 117], frase: "__SGM_DATO_64__" },
  actividades: { ids: [74, 121], frase: "__SGM_DATO_65__" },
  adicionales: { ids: [75, 76, 77, 78, 79, 122, 123], frase: "__SGM_DATO_66__" },
  protecciones: { ids: [80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99], frase: "__SGM_DATO_67__" },
  telecontrol: { ids: [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114], frase: "__SGM_DATO_68__" },
  transporte: { ids: [118, 119, 120], frase: "__SGM_DATO_69__" }
};

// Construir mapping inverso id → familia
const ID_TO_FAMILIA = {};
for (const [k, v] of Object.entries(ALCANCE_FAMILIAS)) {
  for (const id of v.ids) ID_TO_FAMILIA[id] = v.frase;
}

// Obtener la lista de trafos del acta normalizada para uso en alcance, resumen y generación.
// - Si state.trafosFacturados tiene contenido, lo usa directamente (Pruebas, o Brigada en Step 4 editado).
// - Si no, lo construye a partir de los campos planos (Brigada flujo lineal Step 1-3 sin haber llegado a Step 4).
const getTrafosLista = (state) => {
  if ((state.trafosFacturados || []).length > 0) {
    return state.trafosFacturados;
  }
  // Sin trafosFacturados: construir desde campos planos (Brigada antes de Step 4 o Pruebas en Step 1-2)
  if (!state.matricula) return [];
  return [{
    matricula: state.matricula, tipoMatricula: state.tipoMatricula,
    subestacion: state.subestacion, zona: state.zona, departamento: state.departamento,
    ot: state.ot, municipio: state.municipio, codigoMunicipio: state.codigoMunicipio,
    sn: state.sn, mva: state.mva,
    items: state.items || []
  }];
};

// Suma total del acta: para Pruebas suma todos los items de todos los trafos;
// para Brigada suma solo los items globales.
const calcularTotalActa = (state) => {
  const trafos = getTrafosLista(state);
  return trafos.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + Math.round(it.precio) * Number(it.qty || 0), 0)
  , 0);
};

// Generar el alcance propuesto a partir de la lista completa de trafos+items.
// - Brigada: usa los items globales del trafo único.
// - Pruebas: une los items de TODOS los trafos del acta para deducir las familias del alcance.
// Helper: construye fragmento "TR_<mat> SN. <sn> <mva> MVA SSEE <ssee>" para un trafo dado.
// Si algún campo está vacío (matrícula especial sin llenar), usa "___" como placeholder.
const fragmentoTrafo = (t) => {
  const mat = t.matricula || '___';
  const sn = (t.sn != null && String(t.sn).trim() !== '') ? t.sn : '___';
  const mva = (t.mva != null && String(t.mva).trim() !== '') ? t.mva : '___';
  const ssee = t.subestacion || '___';
  return `TR_${mat} SN. ${sn} ${mva} MVA SSEE ${ssee}`;
};

const generarAlcancePropuesto = (trafos, tipoActa) => {
  if (!trafos || trafos.length === 0) return '';

  // Recolectar familias únicas de TODOS los items de TODOS los trafos
  const seenFrases = new Set();
  const frases = [];
  for (const t of trafos) {
    for (const it of (t.items || [])) {
      const f = ID_TO_FAMILIA[it.id] || (it.desc || '').toUpperCase().slice(0, 80);
      if (!seenFrases.has(f)) { seenFrases.add(f); frases.push(f); }
    }
  }

  if (tipoActa === 'pruebas') {
    const principal = trafos[0];
    const z = principal.zona || '___';
    const d = principal.departamento || '___';

    // Caso 1 trafo: incluye SN, MVA y subestación del trafo
    if (trafos.length === 1) {
      const mun = principal.municipio || '___';
      return `PRUEBAS ELECTRICAS A TRANSFORMADOR DE POTENCIA EN LA ZONA ${z} DEPARTAMENTO ${d} ${fragmentoTrafo(principal)} (${mun}).`;
    }

    // Multi-trafo: revisar si todos comparten zona, depto y municipio
    const mismaZonaDepto = trafos.every(t => t.zona === z && t.departamento === d);
    const municipios = [...new Set(trafos.map(t => t.municipio).filter(Boolean))];
    const mismoMunicipio = municipios.length === 1;

    if (mismaZonaDepto && mismoMunicipio) {
      const trafosStr = trafos.map(fragmentoTrafo).join(' / ');
      return `PRUEBAS ELECTRICAS A ${trafos.length} TRANSFORMADORES DE POTENCIA EN LA ZONA ${z} DEPARTAMENTO ${d}: ${trafosStr} (${municipios[0]}).`;
    }

    if (mismaZonaDepto) {
      const trafosStr = trafos.map(t => `${fragmentoTrafo(t)} (${t.municipio || '___'})`).join(' / ');
      return `PRUEBAS ELECTRICAS A ${trafos.length} TRANSFORMADORES DE POTENCIA EN LA ZONA ${z} DEPARTAMENTO ${d}: ${trafosStr}.`;
    }

    const trafosStr = trafos.map(t => `${fragmentoTrafo(t)} (${t.zona || '___'}/${t.departamento || '___'}/${t.municipio || '___'})`).join(' / ');
    return `PRUEBAS ELECTRICAS A ${trafos.length} TRANSFORMADORES DE POTENCIA: ${trafosStr}.`;
  }

  // Brigada: 1 trafo o multi-trafo
  const principal = trafos[0];
  const z = principal.zona || '___';
  const d = principal.departamento || '___';
  const acciones = frases.join(', ');

  // Brigada single-trafo: incluye SN, MVA y subestación
  if (trafos.length === 1) {
    return `__SGM_DATO_82__: ${acciones}. ${fragmentoTrafo(principal)} EN LA ZONA ${z} DEPARTAMENTO ${d}.`;
  }

  // Brigada multi-trafo: ajusta la frase mencionando los trafos. Misma lógica que Pruebas:
  // si todos comparten zona/depto → solo zona/depto y matrículas; si no → detalle granular.
  const mismaZonaDepto = trafos.every(t => t.zona === z && t.departamento === d);
  const municipios = [...new Set(trafos.map(t => t.municipio).filter(Boolean))];
  const mismoMunicipio = municipios.length === 1;

  if (mismaZonaDepto && mismoMunicipio) {
    const trafosStr = trafos.map(fragmentoTrafo).join(' / ');
    return `__SGM_DATO_82__: ${acciones}. EN LA ZONA ${z} DEPARTAMENTO ${d} (${municipios[0]}): ${trafosStr}.`;
  }
  if (mismaZonaDepto) {
    const trafosStr = trafos.map(t => `${fragmentoTrafo(t)} (${t.municipio || '___'})`).join(' / ');
    return `__SGM_DATO_82__: ${acciones}. EN LA ZONA ${z} DEPARTAMENTO ${d}: ${trafosStr}.`;
  }
  const trafosStr = trafos.map(t => `${fragmentoTrafo(t)} (${t.zona || '___'}/${t.departamento || '___'}/${t.municipio || '___'})`).join(' / ');
  return `__SGM_DATO_82__: ${acciones}. ${trafos.length} TRANSFORMADORES: ${trafosStr}.`;
};

const formatCOP = n => {
  if (n == null || isNaN(n)) return '0';
  // Sin decimales — redondeo matemático (,38 baja / ,50 sube)
  return Math.round(n).toLocaleString('es-CO', { maximumFractionDigits: 0 }).replace(/,/g, '.');
};

const formatCOPDecimal = n => {
  if (n == null || isNaN(n)) return '0';
  // (Antes traía 2 decimales — ahora sin decimales por requerimiento del usuario)
  // Redondeo matemático (,38 baja / ,50 sube)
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

const base64ToUint8 = b64 => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
};

const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 100);
};

// Formato de periodo en texto largo: "Del __SGM_DATO_46__" o "Del __SGM_DATO_32__"
const formatPeriodoTextoLargo = (fsi, fsf) => {
  const sameMes = fsi.getMonth() === fsf.getMonth() && fsi.getFullYear() === fsf.getFullYear();
  if (sameMes) {
    return `Del ${String(fsi.getDate()).padStart(2,'0')} al ${String(fsf.getDate()).padStart(2,'0')} de ${MESES_LOWER[fsi.getMonth()]} de ${fsi.getFullYear()}`;
  }
  return `Del ${String(fsi.getDate()).padStart(2,'0')} de ${MESES_LOWER[fsi.getMonth()]} al ${String(fsf.getDate()).padStart(2,'0')} de ${MESES_LOWER[fsf.getMonth()]} de ${fsf.getFullYear()}`;
};

// ============================================================================
// GENERACIÓN DE .DOCX (per tipo de acta)
// ============================================================================

async function generateDocxBrigada(payload) {
  const { matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio,
          alcanceLibre, fechaActaDDMMYYYY, fechaServicioDDMMYYYY, items } = payload;

  const tplBytes = base64ToUint8(window.APP_DATA.templateBrigadaB64);
  const zip = await JSZip.loadAsync(tplBytes);
  let xml = await zip.file('word/document.xml').async('string');

  const fa = parseDateDDMMYYYY(fechaActaDDMMYYYY);
  const [fsiStr, fsfStr] = fechaServicioDDMMYYYY.split(/[–-]/).map(s => s.trim());
  const fsi = parseDateDDMMYYYY(fsiStr);
  const fsf = parseDateDDMMYYYY(fsfStr);

  // BRIGADA: el mes facturado se deriva de la FECHA DE FIN del servicio.
  // Justificación: las brigadas pueden cruzar meses (ej. __SGM_DATO_51__ → __SGM_DATO_52__) y la factura
  // corresponde al mes de cierre del periodo, no al de inicio.
  const mesIdx = fsf.getMonth();
  const mesUpper = MESES[mesIdx].toUpperCase();
  const mesLower = MESES_LOWER[mesIdx];
  const yyyy = fsf.getFullYear();
  const mesCap = MESES[mesIdx];

  // En Brigada multi-trafo: cada trafo tiene su propia lista de items.
  // El payload trae payload.trafosFacturados = [{matricula, ot, items:[...], ...}, ...]
  // Si no viene (compatibilidad o brigada 1-trafo): usar el trafo principal con los items globales.
  const trafosFact = (payload.trafosFacturados && payload.trafosFacturados.length > 0)
    ? payload.trafosFacturados
    : [{ matricula, ot, subestacion, zona, departamento, municipio, codigoMunicipio,
         items: items || [] }];
  const isMulti = trafosFact.length > 1;

  // Usar los datos del PRIMER trafo como cabecera del acta (zona/depto/municipio).
  // Si el acta es multi-trafo con distintas zonas, el alcance generado contiene
  // toda la información granular (TR_X (zona/depto/mun), ...) y la cabecera muestra el primer trafo.
  const principal = trafosFact[0];

  // Cabecera y fechas
  const headerDate = `Cartagena, ${String(fa.getDate()).padStart(2,'0')} de ${MESES[fa.getMonth()]} de ${fa.getFullYear()}.`;
  const titleStr = `ACTA DE CONCILIACIÓN DE ACCIÓN DE ${mesUpper} DE ${yyyy}`;
  const introStr = `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${mesLower} del ${yyyy}, por parte de `;
  const fechaServicioInicio = ` ${fsiStr}`;
  const fechaServicioFin = ` – ${fsfStr}`;
  const periodoFactStr = formatPeriodoTextoLargo(fsi, fsf);

  // Total = suma de todos los items de todos los trafos
  const total = trafosFact.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + (Math.round(it.precio) * Number(it.qty)), 0)
  , 0);
  const totalFmt = formatCOPDecimal(total);
  const totalLabel = `Total, facturado mes de ${mesCap} de ${yyyy}`;
  const totalCellLabel = ` $ ${totalFmt}  SIN IVA`;
  const totalCellValue = `$ ${totalFmt}`;

  // Firmante: nombre, cargo y cédula del __SGM_DATO_73__ AFINIA.
  // Se obtiene de la tabla FIRMANTES según payload.firmante ('__SGM_DATO_25__' default o '__SGM_DATO_26__').
  // Si es __SGM_DATO_24__: el cargo se UNIFICA al texto canónico (la plantilla original decía
  // "__SGM_DATO_71__" pero acordamos cambiar a "...de Potencia AFINIA").
  // Si es __SGM_DATO_23__: nombre, cargo y cédula cambian, y la firma se reemplazará por imagen blanca al final.
  const firmanteKey = payload.firmante || '__SGM_DATO_25__';
  const firmante = FIRMANTES[firmanteKey] || FIRMANTES.__SGM_DATO_25__;

  // Reemplazos de cabecera (campos únicos) — usan los datos del PRIMER trafo
  const replacements = [
    [`<w:t>Cartagena, __SGM_DATO_27__.</w:t>`, `<w:t>${escapeXml(headerDate)}</w:t>`, 1],
    [`<w:t>ACTA DE CONCILIACIÓN DE ACCIÓN DE __SGM_DATO_28__</w:t>`, `<w:t>${escapeXml(titleStr)}</w:t>`, 1],
    [`<w:t xml:space="preserve">Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de __SGM_DATO_29__, por parte de </w:t>`, `<w:t xml:space="preserve">${escapeXml(introStr)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_81__.</w:t>`, `<w:t>${escapeXml(alcanceLibre)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_30__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioInicio)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> – __SGM_DATO_31__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioFin)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_83__</w:t>`, `<w:t>${escapeXml(principal.zona || '')}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_84__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(principal.departamento || '')}</w:t>`, 1],
    [`<w:t>: __SGM_DATO_85__</w:t>`, `<w:t>: ${escapeXml(principal.municipio || '')}</w:t>`, 1],
    [`<w:t>Del __SGM_DATO_32__</w:t>`, `<w:t>${escapeXml(periodoFactStr)}</w:t>`, 1],
    [`<w:t>Total, facturado mes de __SGM_DATO_33__</w:t>`, `<w:t>${escapeXml(totalLabel)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> $ __SGM_DATO_07__  SIN</w:t>`, `<w:t xml:space="preserve"> $ ${escapeXml(totalFmt)}  SIN</w:t>`, 1],
    [`<w:t>$ __SGM_DATO_07__</w:t>`, `<w:t>${escapeXml(totalCellValue)}</w:t>`, 1],
    // Firmante: reemplazos de nombre, cargo y cédula
    [`<w:t>__SGM_DATO_18__</w:t>`, `<w:t>${escapeXml(firmante.nombre)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_71__.</w:t>`, `<w:t>${escapeXml(firmante.cargo)}.</w:t>`, 1],
    [`<w:t>__SGM_DATO_11__</w:t>`, `<w:t>${escapeXml(firmante.cedula)}</w:t>`, 1],
  ];

  for (const [oldStr, newStr, expected] of replacements) {
    const cnt = xml.split(oldStr).length - 1;
    if (cnt !== expected) {
      throw new Error(`Reemplazo Brigada falló: esperaba ${expected}, encontró ${cnt} → ${oldStr.slice(0, 80)}`);
    }
    xml = xml.split(oldStr).join(newStr);
  }

  // === TABLA DE ÍTEMS DINÁMICA (MULTI-TRAFO BRIGADA) ===
  // Cada trafo tiene SUS PROPIOS ítems facturados. La tabla genera N filas =
  // suma de items de todos los trafos. Cada fila lleva la OT del trafo correspondiente.
  // Si hay multi-trafo, el ítem se prefija con "TR_<MAT>:" para trazabilidad.
  const firstItemMarker = '__SGM_DATO_49__';
  const totalRowMarker = 'Total, facturado mes de';
  const firstItemPos = xml.indexOf(firstItemMarker);
  const totalRowPos = xml.indexOf(totalRowMarker);

  const blockStart = xml.lastIndexOf('<w:tr ', firstItemPos);
  const blockEnd = xml.lastIndexOf('<w:tr ', totalRowPos);
  if (blockStart < 0 || blockEnd < 0 || blockStart >= blockEnd) {
    throw new Error('No se pudo localizar el bloque de filas de ítems en Brigada');
  }

  const firstRowEnd = xml.indexOf('</w:tr>', firstItemPos) + '</w:tr>'.length;
  const rowTemplate = xml.substring(blockStart, firstRowEnd);

  const newRowsArr = [];
  let totalRows = 0;
  for (const t of trafosFact) {
    for (const it of (t.items || [])) {
      let row = rowTemplate;
      row = row.replace(/w14:paraId="[A-F0-9]+"/g, () => `w14:paraId="${randomHex8()}"`);
      row = row.replace(/w14:textId="[A-F0-9]+"/g, () => `w14:textId="${randomHex8()}"`);
      const prefixTrafo = isMulti ? `TR_${t.matricula}: ` : '';
      const itemDescStr = `${prefixTrafo}${it.desc.replace(/\.\s*$/, '')}. (X${it.qty} ${it.unidad})`;
      const subFmt = formatCOPDecimal(Math.round(it.precio) * Number(it.qty));
      row = row.replace(
        /<w:t[^>]*>__SGM_DATO_49__[^<]+<\/w:t>/,
        `<w:t>${escapeXml(itemDescStr)}</w:t>`
      );
      row = row.replace('<w:t>__SGM_DATO_15__</w:t>', `<w:t>${t.ot}</w:t>`);
      // Nuevas columnas: COD Municipio y Municipio (placeholders únicos en la plantilla)
      row = row.replace('<w:t>COD_MUN_PH</w:t>', `<w:t>${t.codigoMunicipio || ''}</w:t>`);
      row = row.replace('<w:t>MUNICIPIO_PH</w:t>', `<w:t>${escapeXml(t.municipio || '')}</w:t>`);
      row = row.replace('<w:t>$ __SGM_DATO_08__</w:t>', `<w:t>$ ${subFmt}</w:t>`);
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
    throw new Error(`Validación estructural Brigada falló: ${trCount} filas vs ${totalRows} esperadas.`);
  }

  // Validación: las cantidades específicas del template (X__SGM_DATO_34__, X__SGM_DATO_35__, etc.) NO deben aparecer
  const originalQtys = ['(X__SGM_DATO_34__)', '(X__SGM_DATO_35__)', '(X__SGM_DATO_36__)', '(X__SGM_DATO_37__)', '(X__SGM_DATO_38__)', '(X__SGM_DATO_39__)', '(X__SGM_DATO_40__)', '(X__SGM_DATO_41__)'];
  for (const q of originalQtys) {
    if (xml.includes(q)) {
      throw new Error(`Cantidad del template original Brigada permaneció: "${q}"`);
    }
  }

  zip.file('word/document.xml', xml);

  // Si el firmante es __SGM_DATO_23__, reemplazar la imagen de firma (word/media/image1.png en Brigada)
  // por una imagen blanca/transparente de las mismas dimensiones.
  // Esto preserva el layout del documento y deja un espacio limpio para firma manual.
  if (!firmante.incluyeFirma) {
    const blancaB64 = window.APP_DATA.firmaBlancaBrigadaB64;
    if (blancaB64) {
      zip.file('word/media/image1.png', base64ToUint8(blancaB64));
    }
    // Brigada también tiene una copia HD-Photo (hdphoto1.wdp) que Word genera al insertar imágenes.
    // No la tocamos: Word renderiza la imagen base (image1.png), y la HD-photo es un fallback
    // que solo se usa en visores específicos. Si lo necesitamos vacío, se puede quitar también
    // pero por ahora lo dejamos para no alterar el zip más de lo necesario.
  }

  const outBlob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  return { blob: outBlob, total };
}

async function generateDocxPruebas(payload) {
  const { matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio,
          alcanceLibre, fechaActaDDMMYYYY, fechaServicioDDMMYYYY, items } = payload;

  const tplBytes = base64ToUint8(window.APP_DATA.templatePruebasB64);
  const zip = await JSZip.loadAsync(tplBytes);
  let xml = await zip.file('word/document.xml').async('string');

  const fa = parseDateDDMMYYYY(fechaActaDDMMYYYY);
  const [fsiStr, fsfStr] = fechaServicioDDMMYYYY.split(/[–-]/).map(s => s.trim());
  const fsi = parseDateDDMMYYYY(fsiStr);
  const fsf = parseDateDDMMYYYY(fsfStr);

  const mesIdx = fsi.getMonth();
  const mesUpper = MESES[mesIdx].toUpperCase();
  const mesLower = MESES_LOWER[mesIdx];
  const yyyy = fsi.getFullYear();

  const headerDate = `Cartagena, ${fa.getDate()} ${MESES_LOWER[fa.getMonth()]} de ${fa.getFullYear()}.`;
  const titleStr = `ACTA DE CONCILIACIÓN DE ACCIÓN DE ${mesUpper} DE ${yyyy}`;
  const introStr = `Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de ${mesLower} del ${yyyy}, por parte de `;
  const fechaServicioInicio = ` ${fsiStr}`;
  const fechaServicioFin = ` – ${fsfStr}`;
  const periodoFactStr = formatPeriodoTextoLargo(fsi, fsf);

  // En Pruebas multi-trafo: cada trafo tiene su propia lista de items.
  // El payload trae payload.trafosFacturados = [{ matricula, ot, items: [...] }, ...]
  // Si no viene (compatibilidad), usamos el trafo principal con los items globales.
  const trafosFact = (payload.trafosFacturados && payload.trafosFacturados.length > 0)
    ? payload.trafosFacturados
    : [{ matricula, ot, subestacion, zona, departamento, municipio, codigoMunicipio,
         items: items || [] }];

  // Total = suma de todos los items de todos los trafos
  const total = trafosFact.reduce((sum, t) =>
    sum + (t.items || []).reduce((s2, it) => s2 + (Math.round(it.precio) * Number(it.qty)), 0)
  , 0);
  const totalFmt = formatCOPDecimal(total);
  const totalLabel = `Total, facturado mes de ${mesLower} de ${yyyy} $${totalFmt} SIN IVA`;
  const totalCellPadded = `                  $${totalFmt} `;

  // Centro de Costo y Cuenta Contable: la plantilla de Pruebas tiene esas celdas vacías,
  // a diferencia de Brigada que ya las trae quemadas en el template.
  // Anchor: el run vacío contiguo al label dentro de la misma celda (verificado que es único).
  const ccOldXml = `<w:t>Centro de Costo:</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Tahoma" w:eastAsia="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve"> </w:t>`;
  const ccNewXml = `<w:t>Centro de Costo:</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Tahoma" w:eastAsia="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve"> __SGM_DATO_06__</w:t>`;
  const ctOldXml = `<w:t>Cuenta Contable:</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Tahoma" w:eastAsia="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve"> </w:t>`;
  const ctNewXml = `<w:t>Cuenta Contable:</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Tahoma" w:eastAsia="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve"> __SGM_DATO_05__</w:t>`;

  // Firmante (mismo bloque que en Brigada)
  const firmanteKey = payload.firmante || '__SGM_DATO_25__';
  const firmante = FIRMANTES[firmanteKey] || FIRMANTES.__SGM_DATO_25__;

  const replacements = [
    [`<w:t>Cartagena, __SGM_DATO_42__.</w:t>`, `<w:t>${escapeXml(headerDate)}</w:t>`, 1],
    [`<w:t>ACTA DE CONCILIACIÓN DE ACCIÓN DE __SGM_DATO_28__</w:t>`, `<w:t>${escapeXml(titleStr)}</w:t>`, 1],
    [`<w:t xml:space="preserve">Con fecha de acta se hace la conciliación de las acciones realizadas durante el mes de __SGM_DATO_29__, por parte de </w:t>`, `<w:t xml:space="preserve">${escapeXml(introStr)}</w:t>`, 1],
    [`<w:t>PRUEBAS ELECTRICAS A TRANSFORMADOR DE POTENCIA EN LA ZONA __SGM_DATO_83__ DEPARTAMENTO __SGM_DATO_84__ TR___SGM_DATO_43__ __SGM_DATO_86__.</w:t>`, `<w:t>${escapeXml(alcanceLibre)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_44__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioInicio)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> – __SGM_DATO_45__</w:t>`, `<w:t xml:space="preserve">${escapeXml(fechaServicioFin)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_83__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(zona)}</w:t>`, 1],
    [`<w:t xml:space="preserve"> __SGM_DATO_84__</w:t>`, `<w:t xml:space="preserve"> ${escapeXml(departamento)}</w:t>`, 1],
    [`<w:t>: __SGM_DATO_86__</w:t>`, `<w:t>: ${escapeXml(municipio)}</w:t>`, 1],
    [`<w:t>Del __SGM_DATO_46__</w:t>`, `<w:t>${escapeXml(periodoFactStr)}</w:t>`, 1],
    [`<w:t>Total, facturado mes de __SGM_DATO_47__ $__SGM_DATO_09__ SIN IVA</w:t>`, `<w:t>${escapeXml(totalLabel)}</w:t>`, 1],
    // El total aparece en la celda del lado derecho (18 espacios). El de 20 espacios es el subtotal de la PRIMERA fila de item — NO se reemplaza aquí.
    [`<w:t xml:space="preserve">                  $__SGM_DATO_09__ </w:t>`, `<w:t xml:space="preserve">${escapeXml(totalCellPadded)}</w:t>`, 1],
    // Centro de Costo y Cuenta Contable: valores fijos del contrato Applus que la plantilla
    // tiene como celdas vacías (a diferencia de Brigada que ya los trae quemados).
    [ccOldXml, ccNewXml, 1],
    [ctOldXml, ctNewXml, 1],
    // Firmante: nombre, cargo y cédula. Cargo se UNIFICA al texto canónico para __SGM_DATO_24__.
    [`<w:t>__SGM_DATO_19__</w:t>`, `<w:t>${escapeXml(firmante.nombre)}</w:t>`, 1],
    [`<w:t>__SGM_DATO_78__.</w:t>`, `<w:t>${escapeXml(firmante.cargo)}.</w:t>`, 1],
    [`<w:t>CC.: __SGM_DATO_11__</w:t>`, `<w:t>CC.: ${escapeXml(firmante.cedula)}</w:t>`, 1],
  ];

  for (const [oldStr, newStr, expected] of replacements) {
    const cnt = xml.split(oldStr).length - 1;
    if (cnt !== expected) {
      throw new Error(`Reemplazo Pruebas falló: esperaba ${expected}, encontró ${cnt} → ${oldStr.slice(0, 80)}`);
    }
    xml = xml.split(oldStr).join(newStr);
  }

  // === TABLA DE ÍTEMS DINÁMICA (MULTI-TRAFO PARA PRUEBAS) ===
  // Cada trafo tiene SUS PROPIOS ítems facturados. La tabla genera N filas =
  // suma de items de todos los trafos. Cada fila lleva la OT del trafo correspondiente.
  // Si hay multi-trafo, el ítem se prefija con "TR_<MAT>:" para trazabilidad.

  const firstItemMarker = '__SGM_DATO_48__.';
  const totalRowMarker = 'Total, facturado mes de';
  const firstItemPos = xml.indexOf(firstItemMarker);
  const totalRowPos = xml.indexOf(totalRowMarker);

  const blockStart = xml.lastIndexOf('<w:tr ', firstItemPos);
  const blockEnd = xml.lastIndexOf('<w:tr ', totalRowPos);
  if (blockStart < 0 || blockEnd < 0 || blockStart >= blockEnd) {
    throw new Error('No se pudo localizar el bloque de filas de ítems en Pruebas');
  }

  const firstRowEnd = xml.indexOf('</w:tr>', firstItemPos) + '</w:tr>'.length;
  const rowTemplate = xml.substring(blockStart, firstRowEnd);

  const isMulti = trafosFact.length > 1;
  const newRowsArr = [];
  let totalRows = 0;
  for (const t of trafosFact) {
    for (const it of (t.items || [])) {
      let row = rowTemplate;
      row = row.replace(/w14:paraId="[A-F0-9]+"/g, () => `w14:paraId="${randomHex8()}"`);
      row = row.replace(/w14:textId="[A-F0-9]+"/g, () => `w14:textId="${randomHex8()}"`);
      const prefixTrafo = isMulti ? `TR_${t.matricula}: ` : '';
      const itemDescStr = `${prefixTrafo}${it.desc.replace(/\.\s*$/, '')}. (x${it.qty} ${it.unidad})`;
      const subFmt = formatCOPDecimal(Math.round(it.precio) * Number(it.qty));
      row = row.replace(
        /<w:t[^>]*>__SGM_DATO_48__\.[^<]*<\/w:t>/,
        `<w:t>${escapeXml(itemDescStr)}</w:t>`
      );
      row = row.replace('<w:t>__SGM_DATO_16__</w:t>', `<w:t>${t.ot}</w:t>`);
      // Nuevas columnas: COD Municipio y Municipio (placeholders únicos en la plantilla)
      row = row.replace('<w:t>COD_MUN_PH</w:t>', `<w:t>${t.codigoMunicipio || ''}</w:t>`);
      row = row.replace('<w:t>MUNICIPIO_PH</w:t>', `<w:t>${escapeXml(t.municipio || '')}</w:t>`);
      row = row.replace(
        /<w:t[^>]*>\s*\$__SGM_DATO_10__\s*<\/w:t>/,
        `<w:t xml:space="preserve">                    $${subFmt} </w:t>`
      );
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

  const newBlockResult = xml.substring(blockStart, blockStart + newBlockLength);
  const trMatches = newBlockResult.match(/<w:tr\s/g);
  const trCount = trMatches ? trMatches.length : 0;
  if (trCount !== totalRows) {
    throw new Error(`Validación estructural Pruebas falló: ${trCount} filas vs ${totalRows} esperadas.`);
  }

  zip.file('word/document.xml', xml);

  // Si el firmante es __SGM_DATO_23__, reemplazar la imagen de firma (word/media/image1.jpeg en Pruebas)
  // por una imagen blanca de las mismas dimensiones. JPEG no soporta transparencia, así que
  // usamos JPEG blanco puro — visualmente equivalente al fondo del documento.
  if (!firmante.incluyeFirma) {
    const blancaB64 = window.APP_DATA.firmaBlancaPruebasB64;
    if (blancaB64) {
      zip.file('word/media/image1.jpeg', base64ToUint8(blancaB64));
    }
  }

  const outBlob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  return { blob: outBlob, total };
}

async function generateDocx(payload) {
  if (payload.tipoActa === 'pruebas') {
    return await generateDocxPruebas(payload);
  }
  return await generateDocxBrigada(payload);
}

// ============================================================================
// GENERACIÓN DE .XLSX (resumen con fórmulas)
// ============================================================================
function generateXLSX(payload) {
  const { matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio,
          sn, mva, fechaActaDDMMYYYY, fechaServicioDDMMYYYY, items, alcanceFinal,
          tipoActa, periodoStr } = payload;

  const tipoLabel = tipoActa === 'pruebas' ? 'Applus Pruebas Eléctricas' : 'Applus Brigada de Mantenimiento';

  // En Pruebas multi-trafo, cada trafo tiene sus propios items.
  // Empaquetar como flatList para el sheet, con columna "Matrícula" extra para identificar.
  const trafosFact = (payload.trafosFacturados && payload.trafosFacturados.length > 0)
    ? payload.trafosFacturados
    : [{ matricula, subestacion, zona, departamento, ot, municipio, codigoMunicipio, sn, mva,
         items: items || [] }];
  const isMultiTrafo = trafosFact.length > 1;

  const meta = [
    [`Acta de Conciliación – ${tipoLabel} – Contrato 4124000150`, ''],
    ['', ''],
  ];
  if (isMultiTrafo) {
    meta.push(['Tipo de acta', `${tipoLabel} (multi-transformador)`]);
    meta.push(['Cantidad de transformadores', trafosFact.length]);
  } else {
    meta.push(['Matrícula', matricula]);
    meta.push(['Subestación', subestacion]);
    meta.push(['Zona', zona]);
    meta.push(['Departamento', departamento]);
    meta.push(['Municipio', municipio]);
    meta.push(['Cód. Municipio', codigoMunicipio ? Number(codigoMunicipio) : '']);
    meta.push(['OT', Number(ot)]);
    meta.push(['Serial (SN)', sn || '']);
    meta.push(['Potencia (MVA)', mva ? Number(mva) : '']);
  }
  meta.push(['Fecha del acta', fechaActaDDMMYYYY]);
  meta.push(['Fecha del servicio', fechaServicioDDMMYYYY]);
  meta.push(['Periodo (YYYY-MM)', periodoStr || '']);
  meta.push(['Tipo de acta', tipoLabel]);
  meta.push(['Contrato', '4124000150']);
  meta.push(['Proveedor', 'APPLUS NORCONTROL COLOMBIA LIMITADA']);
  meta.push(['', '']);
  meta.push(['Alcance', alcanceFinal || '']);

  const aoa = [...meta];
  aoa.push(['', '']);

  // Encabezado de tabla — incluye Matrícula+Subestación si es multi-trafo
  if (isMultiTrafo) {
    aoa.push(['Matrícula', 'Subestación', 'ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']);
  } else {
    aoa.push(['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']);
  }

  const firstItemRow = aoa.length + 1;
  for (const t of trafosFact) {
    for (const it of (t.items || [])) {
      const qty = Number(it.qty);
      const subtotal = Math.round(it.precio * qty * 100) / 100;
      if (isMultiTrafo) {
        aoa.push([t.matricula, t.subestacion, it.id, it.desc, it.unidad, qty, it.precio, subtotal, Number(t.ot)]);
      } else {
        aoa.push([it.id, it.desc, it.unidad, qty, it.precio, subtotal, Number(t.ot)]);
      }
    }
  }
  const lastItemRow = aoa.length;
  const totalRow = lastItemRow + 1;
  if (isMultiTrafo) {
    aoa.push(['', '', '', '', '', '', 'TOTAL', null, '']);
  } else {
    aoa.push(['', '', '', '', 'TOTAL', null, '']);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Columnas (índice 0-based) según layout:
  // Multi-trafo:  0=Mat, 1=Sub, 2=ID, 3=Desc, 4=Unidad, 5=Cant, 6=Precio, 7=Subtotal, 8=OT
  // Single:       0=ID,  1=Desc, 2=Unidad, 3=Cant, 4=Precio, 5=Subtotal, 6=OT
  const subtotalCol = isMultiTrafo ? 7 : 5;
  const priceCol    = isMultiTrafo ? 6 : 4;
  const qtyCol      = isMultiTrafo ? 5 : 3;
  const subtotalLetter = String.fromCharCode(65 + subtotalCol); // 'F' o 'H'

  for (let r = firstItemRow; r <= lastItemRow; r++) {
    const cellRef = XLSX.utils.encode_cell({ r: r - 1, c: subtotalCol });
    const priceRef = XLSX.utils.encode_cell({ r: r - 1, c: priceCol });
    const qtyRef = XLSX.utils.encode_cell({ r: r - 1, c: qtyCol });
    ws[cellRef] = { t: 'n', f: `${priceRef}*${qtyRef}`, z: '"$" #,##0.00' };
    ws[priceRef] = { ...ws[priceRef], z: '"$" #,##0.00' };
    ws[qtyRef] = { ...ws[qtyRef], z: '#,##0.##' };
  }
  const totalCellRef = XLSX.utils.encode_cell({ r: totalRow - 1, c: subtotalCol });
  ws[totalCellRef] = {
    t: 'n',
    f: `SUM(${subtotalLetter}${firstItemRow}:${subtotalLetter}${lastItemRow})`,
    z: '"$" #,##0.00'
  };

  ws['!cols'] = isMultiTrafo
    ? [{ wch: 18 }, { wch: 22 }, { wch: 8 }, { wch: 60 }, { wch: 10 }, { wch: 12 }, { wch: 22 }, { wch: 22 }, { wch: 16 }]
    : [{ wch: 22 }, { wch: 70 }, { wch: 10 }, { wch: 12 }, { wch: 22 }, { wch: 22 }, { wch: 16 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen Acta');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ============================================================================
// ICONS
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
function Header({ tipoActa }) {
  return (
    <header className="app-header">
      <div className="brand-row">
        <div className="brand">
          <span className="eyebrow">Generador automático</span>
          <h1>Acta de <em>Conciliación</em></h1>
          <span className="sub">Contrato 4124000150 · APPLUS NORCONTROL ↔ AFINIA</span>
        </div>
        <div className="ctx-card">
          <div className="ctx-title">Datos fijos del contrato</div>
          <dl className="ctx-grid">
            <dt>Proveedor</dt><dd>APPLUS Ltda.</dd>
            <dt>NIT</dt><dd>__SGM_DATO_01__</dd>
            <dt>Cód. Proveedor</dt><dd>__SGM_DATO_02__</dd>
            <dt>Pedido</dt><dd>__SGM_DATO_03__</dd>
            <dt>Reserva</dt><dd>__SGM_DATO_04__</dd>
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
    { id: 0, label: 'Tipo de acta' },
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
              <span className="step-num">{completed.includes(s.id) && current !== s.id ? <Icon name="check" size={14}/> : (s.id === 0 ? '·' : s.id)}</span>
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
// STEP 0 — SELECTOR DE TIPO DE ACTA
// ============================================================================
function Step0Tipo({ state, setState, onNext }) {
  const select = (tipo) => {
    setState(s => ({ ...s, tipoActa: tipo }));
  };
  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso inicial</div>
        <h2>¿Qué tipo de acta vas a generar?</h2>
        <p>Selecciona el tipo de servicio prestado. Cada tipo usa una plantilla Word distinta con su firmante y formato correspondiente.</p>
      </div>

      <div className="tipo-selector">
        <div className={`tipo-card ${state.tipoActa === 'brigada' ? 'is-selected' : ''}`}
             onClick={() => select('brigada')}>
          <div className="tc-kicker">Servicio de campo</div>
          <div className="tc-title">Brigada de Mantenimiento</div>
          <div className="tc-desc">__SGM_DATO_75__</div>
          <div className="tc-meta">Firmante: __SGM_DATO_21__ · CC __SGM_DATO_13__ · Centro Costo __SGM_DATO_06__</div>
        </div>

        <div className={`tipo-card ${state.tipoActa === 'pruebas' ? 'is-selected' : ''}`}
             onClick={() => select('pruebas')}>
          <div className="tc-kicker">Servicio técnico</div>
          <div className="tc-title">Pruebas Eléctricas</div>
          <div className="tc-desc">__SGM_DATO_76__</div>
          <div className="tc-meta">Firmante: __SGM_DATO_22__ · CC __SGM_DATO_14__</div>
        </div>
      </div>

      <div className="btn-row right">
        <button className="btn btn-primary" disabled={!state.tipoActa} onClick={onNext}>
          Continuar <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 1 — TRANSFORMADOR (igual que CDM, con tipos especiales)
// ============================================================================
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
    setState(s => ({...s, subestacion: val.toUpperCase()}));
  };

  const tipoLabel = tipoMat === 'respaldo' ? 'matrícula comodín' : 'transformador móvil';
  const explicacion = tipoMat === 'respaldo'
    ? 'Esta matrícula es un comodín — necesitas digitar manualmente la ubicación, potencia y serial del transformador instalado en el momento del servicio.'
    : 'Este transformador es móvil — la subestación donde prestó servicio cambia. La potencia y el serial se precargan del inventario, pero puedes editarlos si en este servicio se usó otro equipo.';

  return (
    <div style={{ marginTop: 18 }}>
      <div className="alert alert-info" style={{marginBottom:16}}>
        <Icon name="info"/>
        <div>
          <strong>Estás trabajando con una {tipoLabel}.</strong> {explicacion}
          {tipoMat === 'trafo_movil' && (
            <div style={{marginTop:6,fontSize:12.5}}>
              Datos del inventario: <span className="mono">SN {state.snInventario}</span> · <span className="mono">{state.mvaInventario} MVA</span> (editables abajo)
            </div>
          )}
        </div>
      </div>

      <div className="resolved" style={{background:'linear-gradient(135deg,#FAF6EE 0%,#F5EFDD 100%)',borderColor:'#E8DDC0'}}>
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
            <input id="sub-libre" type="text"
                   placeholder="Empieza a escribir el nombre de la subestación..."
                   value={subQuery}
                   onChange={e => handleSubChange(e.target.value)}
                   onFocus={() => setShowSubList(true)}
                   onBlur={() => setTimeout(() => setShowSubList(false), 150)}
                   onKeyDown={onSubKey}
                   autoComplete="off"
                   style={{textTransform:'uppercase'}}/>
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
          <span className="hint">Si seleccionas una de la lista, se autocompletan zona, departamento, municipio y código DANE.</span>
        </div>

        <div className="row-2" style={{marginBottom:14}}>
          <div className="field" style={{marginBottom:0}}>
            <label>Zona</label>
            <input type="text" value={state.zona || ''}
                   onChange={e => setState(s => ({...s, zona: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_87__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Departamento</label>
            <input type="text" value={state.departamento || ''}
                   onChange={e => setState(s => ({...s, departamento: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_88__..."/>
          </div>
        </div>

        <div className="row-2" style={{marginBottom:14}}>
          <div className="field" style={{marginBottom:0}}>
            <label>Municipio</label>
            <input type="text" value={state.municipio || ''}
                   onChange={e => setState(s => ({...s, municipio: e.target.value.toUpperCase()}))}
                   placeholder="Ej. __SGM_DATO_89__..."/>
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Código DANE</label>
            <input type="text" className="mono" value={state.codigoMunicipio || ''}
                   onChange={e => setState(s => ({...s, codigoMunicipio: e.target.value.replace(/\D/g, '')}))}
                   placeholder="5 dígitos"/>
          </div>
        </div>

        {/* SN y MVA editables manualmente para TRAFO-MOVIL y RESPALDO */}
        <div className="row-2">
          <div className="field" style={{marginBottom:0}}>
            <label>Serie (SN)</label>
            <input type="text" className="mono" value={state.sn || ''}
                   onChange={e => setState(s => ({...s, sn: e.target.value}))}
                   placeholder={tipoMat === 'respaldo' ? 'Digita la serie del trafo instalado' : 'Serie del equipo'}/>
            {tipoMat === 'trafo_movil' && state.snInventario && state.sn !== state.snInventario && (
              <span className="hint" style={{color:'#B45309'}}>⚠ Modificado del inventario (era SN {state.snInventario})</span>
            )}
          </div>
          <div className="field" style={{marginBottom:0}}>
            <label>Potencia (MVA)</label>
            <input type="text" className="mono" value={state.mva || ''}
                   onChange={e => setState(s => ({...s, mva: e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.')}))}
                   placeholder={tipoMat === 'respaldo' ? 'Digita la potencia en MVA' : 'Potencia en MVA'}/>
            {tipoMat === 'trafo_movil' && state.mvaInventario && state.mva !== state.mvaInventario && (
              <span className="hint" style={{color:'#B45309'}}>⚠ Modificado del inventario (era {state.mvaInventario} MVA)</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


function Step1Transformador({ state, setState, onNext, onBack }) {
  const [query, setQuery] = useState(state.matricula || '');
  const [showList, setShowList] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  const matches = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    return window.APP_DATA.ots
      .filter(o => normalize(o.matricula).includes(q) || (o.subestacion && normalize(o.subestacion).includes(q)))
      .slice(0, 30);
  }, [query]);

  const selectMatch = useCallback((ot) => {
    const tipo = ot.tipo || 'normal';
    setState(s => ({
      ...s,
      matricula: ot.matricula, tipoMatricula: tipo,
      subestacion: tipo === 'normal' ? (ot.subestacion || '') : '',
      zona: tipo === 'normal' ? (ot.zona || '') : '',
      departamento: tipo === 'normal' ? (ot.departamento || '') : '',
      ot: ot.ot,
      municipio: tipo === 'normal' ? (ot.municipio || '') : '',
      codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
      municipioManual: tipo === 'normal' ? (ot.municipio == null) : true,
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

  let canContinue = false;
  if (isSelected) {
    if (tipoMat === 'normal') canContinue = !!state.subestacion && !!state.municipio && !!state.codigoMunicipio;
    else canContinue = !!state.subestacion && !!state.zona && !!state.departamento && !!state.municipio && !!state.codigoMunicipio;
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 1 / 4</div>
        <h2>Selección del transformador</h2>
        <p>Escribe la matrícula o el nombre de la subestación. Los demás datos se completan automáticamente desde el inventario de 209 transformadores.</p>
      </div>

      <div className="field">
        <label htmlFor="mat">Matrícula del transformador</label>
        <div className="typeahead">
          <input id="mat" ref={inputRef} type="text" className="mono"
                 placeholder="Ej. __SGM_DATO_50__, __SGM_DATO_43__, RESPALDO, TRAFO-MOVIL..."
                 value={query}
                 onChange={e => { setQuery(e.target.value); setShowList(true); setActiveIdx(0); }}
                 onFocus={() => setShowList(true)}
                 onBlur={() => setTimeout(() => setShowList(false), 150)}
                 onKeyDown={onKey}
                 autoComplete="off"/>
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
              <strong>La subestación {state.subestacion} no tiene municipio resuelto en el catálogo.</strong> Por favor ingrésalos manualmente.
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
              <strong>Todo autocompletado desde el inventario.</strong> Cód. DANE municipio <span className="mono">{state.codigoMunicipio}</span>.
            </div>
          </div>
        </div>
      )}

      {isSelected && isEspecial && (
        <CamposEspecialesMatricula state={state} setState={setState} tipoMat={tipoMat}/>
      )}

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" disabled={!canContinue} onClick={onNext}>
          Continuar <Icon name="arrow-right"/>
        </button>
      </div>
    </div>
  );
}

// Modal de previsualización del alcance — se muestra entre Step 2 y Step 3.
// Permite al usuario ver el alcance auto-propuesto (basado en ítems + trafos seleccionados)
// y decidir si lo aprueba tal cual o si quiere editarlo en el Step 3.
// Modal que se muestra después de Step 2 cuando el tipo es Pruebas Eléctricas:
// pregunta si el usuario quiere agregar OTRO transformador con sus propios items
// o si está listo para continuar al alcance.
//
// Cuando el usuario ya capturó N trafos y termina los items del trafo en curso,
// este modal le da el control para iterar.
function OtroTrafoModal({ state, onAgregarOtro, onContinuar, onCerrar }) {
  const trafos = state.trafosFacturados || [];
  const totalActa = calcularTotalActa(state);
  const totalFilas = trafos.reduce((s, t) => s + (t.items || []).length, 0);

  return (
    <div onClick={onCerrar} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1000,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20,
      animation:'fadeIn .25s ease-out'
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'#fff',borderRadius:10,maxWidth:680,width:'100%',maxHeight:'90vh',
        overflowY:'auto',boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'24px 28px 18px',borderBottom:'1px solid var(--line)'}}>
          <div style={{fontSize:10.5,letterSpacing:'0.18em',textTransform:'uppercase',color:'var(--accent-2)',fontWeight:700,marginBottom:6}}>
            Mantenimiento predictivo
          </div>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:22,fontWeight:500,letterSpacing:'-0.015em',margin:0,color:'var(--ink)'}}>
            ¿Agregar otro transformador a esta acta?
          </h2>
          <p style={{margin:'8px 0 0',color:'var(--ink-soft)',fontSize:13}}>
            Has capturado {trafos.length} transformador{trafos.length !== 1 ? 'es' : ''} con sus respectivos ítems.
            Puedes seguir agregando o continuar al resumen del alcance.
          </p>
        </div>

        <div style={{padding:'20px 28px'}}>
          <div style={{fontSize:11,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:700,marginBottom:8}}>
            Transformadores capturados ({trafos.length})
          </div>
          <div style={{display:'flex',flexDirection:'column',gap:8,marginBottom:12}}>
            {trafos.map((t, i) => {
              const subtotal = (t.items || []).reduce((s, it) => s + Math.round(it.precio) * Number(it.qty), 0);
              return (
                <div key={i} style={{padding:'10px 14px',background:'var(--bg)',border:'1px solid var(--line)',borderRadius:6,fontSize:12.5}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                    <div>
                      <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600,color:'var(--accent)'}}>{i+1}.</span>
                      {' '}<span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{t.matricula}</span>
                      <span style={{color:'var(--ink-mute)',marginLeft:8}}>· {t.subestacion} · OT {t.ot}</span>
                    </div>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>$ {formatCOPDecimal(subtotal)}</span>
                  </div>
                  <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:3}}>
                    {(t.items || []).length} ítem(s) facturado(s)
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{padding:'12px 16px',background:'var(--accent)',color:'#fff',borderRadius:6,
                       display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <div>
              <div style={{fontSize:11.5,letterSpacing:'0.14em',textTransform:'uppercase',fontWeight:600,opacity:0.9}}>Total acumulado</div>
              <div style={{fontSize:11,opacity:0.75,marginTop:2}}>{totalFilas} filas en la tabla del Word</div>
            </div>
            <span style={{fontFamily:"'JetBrains Mono', monospace",fontSize:18,fontWeight:600}}>$ {formatCOPDecimal(totalActa)}</span>
          </div>
        </div>

        <div style={{padding:'18px 28px 24px',borderTop:'1px solid var(--line)',display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <button className="btn btn-ghost" type="button" onClick={onCerrar}>
            <Icon name="arrow-left"/> Volver a ítems
          </button>
          <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
            <button className="btn btn-ghost" type="button" onClick={onAgregarOtro}
                    style={{borderColor:'var(--accent-2)',color:'var(--accent-2)'}}>
              <Icon name="plus"/> Agregar otro transformador
            </button>
            <button className="btn btn-primary" type="button" onClick={onContinuar}>
              <Icon name="check"/> Continuar al alcance
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


function AlcancePreviewModal({ state, onAprobar, onEditar, onCerrar }) {
  const trafos = getTrafosLista(state);

  // Alcance auto-calculado a partir de los trafos+items actuales (refresco automático)
  const alcanceCalculado = useMemo(() =>
    generarAlcancePropuesto(trafos, state.tipoActa),
    [trafos, state.tipoActa]
  );

  // Texto que se muestra/edita en el modal. Inicialmente el calculado, pero si el usuario
  // ya había editado un alcance previo en el state, lo respeta. El botón "Autogenerar"
  // sobrescribe este texto con el alcanceCalculado al instante.
  const [textoActual, setTextoActual] = useState(state.alcance || alcanceCalculado);

  const totalActa = calcularTotalActa(state);
  const totalFilas = trafos.reduce((s, t) => s + (t.items || []).length, 0);

  // Detectar si el texto actual difiere del autogenerado (para resaltar el botón)
  const esAutogenerado = textoActual === alcanceCalculado;

  return (
    <div onClick={onCerrar} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1000,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20,
      animation:'fadeIn .25s ease-out'
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'#fff',borderRadius:10,maxWidth:680,width:'100%',maxHeight:'90vh',
        overflowY:'auto',boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'24px 28px 18px',borderBottom:'1px solid var(--line)'}}>
          <div style={{fontSize:10.5,letterSpacing:'0.18em',textTransform:'uppercase',color:'var(--accent-2)',fontWeight:700,marginBottom:6}}>
            Previsualización del alcance
          </div>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:22,fontWeight:500,letterSpacing:'-0.015em',margin:0,color:'var(--ink)'}}>
            ¿El alcance refleja correctamente lo facturado?
          </h2>
          <p style={{margin:'8px 0 0',color:'var(--ink-soft)',fontSize:13}}>
            Revisa el texto que aparecerá en la sección "Alcance del Servicio" del acta.
            Si está bien, aprueba y avanza. Si necesitas ajustar matices o redacción, edita en el siguiente paso.
          </p>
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
            rows={Math.max(3, Math.min(8, textoActual.split('\n').length + 1))}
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
              {trafos.length > 1 && <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:2}}>Multi-trafo (predictivo)</div>}
            </div>
            <div style={{padding:'10px 14px',background:'var(--bg)',borderRadius:6}}>
              <div style={{fontSize:10.5,letterSpacing:'0.12em',textTransform:'uppercase',color:'var(--ink-mute)',fontWeight:600,marginBottom:4}}>Filas en la tabla</div>
              <div style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{totalFilas} {totalFilas === 1 ? 'fila' : 'filas'}</div>
              {trafos.length > 1 && <div style={{fontSize:11,color:'var(--ink-mute)',marginTop:2}}>Suma de items por trafo</div>}
            </div>
          </div>

          <div style={{marginTop:12,padding:'12px 16px',background:'var(--accent)',color:'#fff',borderRadius:6,
                       display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <span style={{fontSize:11.5,letterSpacing:'0.14em',textTransform:'uppercase',fontWeight:600,opacity:0.9}}>Total estimado</span>
            <span style={{fontFamily:"'JetBrains Mono', monospace",fontSize:18,fontWeight:600}}>$ {formatCOPDecimal(totalActa)}</span>
          </div>

          {trafos.length > 1 && (
            <details style={{marginTop:14,fontSize:12,color:'var(--ink-soft)'}}>
              <summary style={{cursor:'pointer',fontWeight:600,padding:'6px 0'}}>Ver lista de transformadores ({trafos.length})</summary>
              <div style={{marginTop:6,paddingLeft:16}}>
                {trafos.map((t, i) => (
                  <div key={t.matricula} style={{padding:'4px 0',borderBottom:i < trafos.length - 1 ? '1px dashed var(--line)' : 'none',display:'flex',gap:10,fontSize:12}}>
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
            <Icon name="arrow-left"/> Volver a ítems
          </button>
          <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
            <button className="btn btn-primary" type="button" onClick={() => onAprobar(textoActual)}>
              <Icon name="check"/> Aprobar y continuar
            </button>
          </div>
        </div>
      </div>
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
    if (!q) return window.APP_DATA.catalogo;
    return window.APP_DATA.catalogo.filter(it =>
      normalize(it.desc).includes(q) ||
      String(it.id).includes(q) ||
      normalize(it.unidad || '').includes(q)
    );
  }, [search]);

  const isItemSelected = id => !!state.items.find(i => i.id === id);

  const toggle = (it) => {
    if (isItemSelected(it.id)) {
      setState(s => ({ ...s, items: s.items.filter(i => i.id !== it.id) }));
    } else {
      setState(s => ({ ...s, items: [...s.items, { id: it.id, desc: it.desc, unidad: it.unidad, precio: it.precio, qty: 1 }] }));
    }
  };

  const updateQty = (id, qty) => {
    setState(s => ({ ...s, items: s.items.map(i => i.id === id ? { ...i, qty: qty } : i) }));
  };

  const total = state.items.reduce((sum, it) => sum + (Math.round(it.precio) * (Number(it.qty) || 0)), 0);
  const canContinue = state.items.length > 0 && state.items.every(i => Number(i.qty) > 0);

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 2 / 4</div>
        <h2>Selección de ítems facturados</h2>
        <p>Catálogo del contrato Applus (124 ítems: 123 del Excel + __SGM_DATO_77__ adendo). Cantidad debe ser &gt; 0. El alcance del acta se propondrá automáticamente con base en estos ítems.</p>
      </div>

      <div className="items-search">
        <Icon name="search"/>
        <input type="text" placeholder="Buscar por descripción, código o unidad (ej. brigada, transformador, ensayo, jornada...)"
               value={search} onChange={e => setSearch(e.target.value)}/>
      </div>

      <div className="items-list">
        {filtered.length === 0 ? (
          <div className="selected-empty">Ningún ítem coincide.</div>
        ) : filtered.map(it => (
          <div key={it.id} className={`item-row ${isItemSelected(it.id) ? 'is-selected' : ''}`}>
            <div className="item-id">{it.id}</div>
            <div className="item-desc">{it.desc}</div>
            <div className="item-unidad">{it.unidad}</div>
            <div className="item-precio">$ {formatPrecio(it.precio)}</div>
            <div className="item-action">
              <button onClick={() => toggle(it)}>
                {isItemSelected(it.id) ? <><Icon name="x" size={12}/> Quitar</> : <><Icon name="plus" size={12}/> Agregar</>}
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
          <div className="selected-empty">No hay ítems seleccionados todavía.</div>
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
              <div className="sel-sub" data-label="Subtotal">$ {formatCOPDecimal(sub)}</div>
              <div className="sel-remove" data-label="">
                <button onClick={() => toggle(it)}><Icon name="trash" size={14}/></button>
              </div>
            </div>
          );
        })}
        {state.items.length > 0 && (
          <div className="selected-total">
            <span className="lbl">Total {state.items.length} {state.items.length === 1 ? 'ítem' : 'ítems'}</span>
            <span className="val">$ {formatCOPDecimal(total)}</span>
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
// STEP 3 — DATOS DEL ACTA
// ============================================================================
function Step3Datos({ state, setState, onNext, onBack }) {
  const [errors, setErrors] = useState({});

  useEffect(() => {
    // Si entras a Step 3 sin alcance ni alcanceAutoGen (caso edge: navegación manual con stepper),
    // generar uno por defecto. Lo normal es que el modal de preview ya lo haya guardado.
    if (!state.alcance) {
      const trafos = getTrafosLista(state);
      if (trafos.length > 0 && trafos.some(t => (t.items || []).length > 0)) {
        const propuesto = generarAlcancePropuesto(trafos, state.tipoActa);
        setState(s => ({ ...s, alcance: propuesto, alcanceAutoGen: propuesto }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const regenerarAlcance = () => {
    const trafos = getTrafosLista(state);
    const propuesto = generarAlcancePropuesto(trafos, state.tipoActa);
    setState(s => ({ ...s, alcance: propuesto, alcanceAutoGen: propuesto }));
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
    if (!state.alcance || state.alcance.trim().length < 30) e.alcance = 'El alcance debe tener al menos 30 caracteres';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = () => { if (validate()) onNext(); };

  const previewPeriodo = useMemo(() => {
    // En Brigada el mes facturado se deriva de la FECHA DE FIN (cierre del periodo).
    // En Pruebas se usa la FECHA DE INICIO (inicio/fin típicamente en el mismo mes).
    const fechaRef = state.tipoActa === 'brigada' ? state.fechaServicioFin : state.fechaServicioInicio;
    if (!fechaRef) return null;
    const d = isoToLocalDate(fechaRef);
    return { mes: MESES_LOWER[d.getMonth()], year: d.getFullYear(), periodo: `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` };
  }, [state.fechaServicioInicio, state.fechaServicioFin, state.tipoActa]);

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
          <span className="hint">{state.tipoActa === 'brigada' ? 'Calculado desde la fecha de fin del servicio (cierre del periodo).' : 'Calculado desde la fecha de inicio del servicio.'}</span>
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
                  onChange={e => setState(s => ({...s, alcance: e.target.value}))}/>
        {errors.alcance && <span className="field-error">{errors.alcance}</span>}
        <span className="hint">Este texto reemplazará el alcance del acta tal como aparece en la plantilla.</span>
      </div>

      <div className="btn-row">
        <button className="btn btn-ghost" onClick={onBack}><Icon name="arrow-left"/> Atrás</button>
        <button className="btn btn-primary" onClick={submit}>Continuar <Icon name="arrow-right"/></button>
      </div>
    </div>
  );
}

// ============================================================================
// STEP 4 — RESUMEN Y DESCARGA
// ============================================================================
// Selector de transformadores embebido — se usa en Step 4 para agregar trafos nuevos al acta.
// Bloquea matrículas que ya están en el acta (existingMatriculas) marcándolas como "YA EN EL ACTA".
// onAdd recibe el OT completo del catálogo (incluye matrícula, sub, zona, depto, ot, mva, sn, municipio, etc.)
function TrafoSelectorEmbed({ existingMatriculas, onAdd, onCancel }) {
  const [search, setSearch] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const matches = useMemo(() => {
    const q = normalize(search);
    const all = window.APP_DATA.ots; // todos los tipos: normal, trafo_movil, respaldo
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
               placeholder="Buscar matrícula, subestación o municipio (incluye TRAFO-MOVIL y RESPALDO)..."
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
        Selecciona un transformador para agregarlo al acta. Aparecerá al final con su bloque vacío de ítems listo para agregar.
      </div>
    </div>
  );
}

// Selector de ítems embebido — se usa dentro del Step 4 (resumen editable)
// para agregar ítems a un trafo específico sin salir del flujo de revisión.
// onAdd recibe el ítem completo del catálogo; el caller decide cómo lo añade.
// existingIds es la lista de IDs de ítems ya facturados a ese trafo (para marcar duplicados).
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
              </div>
              <div className="item-unidad">{it.unidad}</div>
              <div className="item-precio">$ {formatPrecio(it.precio)}</div>
              <div className="item-action">
                <button onClick={() => onAdd(it)} type="button">
                  <Icon name="plus" size={12}/> {yaFacturado ? 'Duplicar' : 'Agregar'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{marginTop:8,fontSize:11.5,color:'var(--ink-mute)',fontStyle:'italic'}}>
        Selecciona un ítem para agregarlo. El selector se cerrará automáticamente y podrás ajustar la cantidad después.
      </div>
    </div>
  );
}

// Modal de confirmación para acciones destructivas (eliminar trafo)
function ConfirmModal({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, danger }) {
  return (
    <div onClick={onCancel} style={{
      position:'fixed',inset:0,background:'rgba(14,26,46,0.55)',zIndex:1100,
      display:'flex',alignItems:'center',justifyContent:'center',padding:20,
      animation:'fadeIn .25s ease-out'
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'#fff',borderRadius:10,maxWidth:480,width:'100%',
        boxShadow:'0 24px 64px rgba(0,0,0,.3)'
      }}>
        <div style={{padding:'24px 28px 18px',borderBottom:'1px solid var(--line)'}}>
          <h2 style={{fontFamily:"'Fraunces',Georgia,serif",fontSize:20,fontWeight:500,letterSpacing:'-0.01em',margin:0,color:'var(--ink)'}}>
            {title}
          </h2>
          <p style={{margin:'10px 0 0',color:'var(--ink-soft)',fontSize:13.5,lineHeight:1.55}}>
            {message}
          </p>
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
// STEP 4 — RESUMEN EDITABLE Y GENERACIÓN
// ============================================================================
function Step4Resumen({ state, setState, onBack, onReset }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [generated, setGenerated] = useState(null);
  // UI state local: qué trafo tiene abierto el selector de ítems (índice o null)
  const [selectorOpenIdx, setSelectorOpenIdx] = useState(null);
  // Confirmación de eliminación de trafo (índice o null)
  const [trafoConfirmDelete, setTrafoConfirmDelete] = useState(null);
  // Selector de trafos para agregar al acta (boolean)
  const [showAddTrafo, setShowAddTrafo] = useState(false);

  // ──────────────────────────────────────────────────────────────────
  // LIFT INICIAL: si entramos al Step 4 con campos planos (Brigada o Pruebas single
  // en flujo lineal) y trafosFacturados está vacío, lo migramos automáticamente.
  // Esto unifica la edición en Step 4 sin importar el tipo.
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
        // Limpiar campos planos para evitar duplicación con trafosFacturados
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

  // Lista de trafos (1 para Brigada, N para Pruebas multi-trafo)
  const trafosLista = getTrafosLista(state);
  const isMulti = trafosLista.length > 1;
  const total = calcularTotalActa(state);
  const totalFilas = trafosLista.reduce((s, t) => s + (t.items || []).length, 0);

  // Mismo criterio que el Word y la vista previa: Brigada factura el mes de la fecha fin; Pruebas, el de inicio
  const fRef = isoToLocalDate(state.tipoActa === 'brigada' ? state.fechaServicioFin : state.fechaServicioInicio);
  const periodoStr = `${fRef.getFullYear()}-${String(fRef.getMonth()+1).padStart(2,'0')}`;
  const tipoTag = state.tipoActa === 'pruebas' ? 'Pruebas' : 'Brigada';
  const matFilename = trafosLista.length > 0
    ? (isMulti ? `${trafosLista[0].matricula}+${trafosLista.length - 1}` : trafosLista[0].matricula)
    : 'sin_matricula';
  const baseFilename = `Acta_Applus_${tipoTag}_${sanitizeFilename(matFilename)}_${periodoStr}`;

  // ──────────────────────────────────────────────────────────────────
  // EDICIÓN IN-PLACE DEL ACTA (Step 4 editable)
  // ──────────────────────────────────────────────────────────────────

  // Actualizar la cantidad de un ítem específico de un trafo específico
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

  // Eliminar un ítem específico de un trafo específico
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

  // Agregar un ítem del catálogo a un trafo específico.
  // Si el ítem ya está en ese trafo, suma 1 a la cantidad existente.
  // (La duplicación de un mismo ítem entre TRAFOS distintos sí está permitida.)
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

  // Eliminar un trafo entero del acta (aplica tanto a Brigada como a Pruebas, ahora que
  // ambos usan trafosFacturados después del lift inicial del Step 4).
  const removeTrafo = (trafoIdx) => {
    setState(s => {
      const nuevos = [...(s.trafosFacturados || [])];
      nuevos.splice(trafoIdx, 1);
      return { ...s, trafosFacturados: nuevos };
    });
    setTrafoConfirmDelete(null);
  };

  // Agregar un transformador nuevo al acta desde el selector embebido.
  // El parámetro `ot` es la entrada del catálogo APP_DATA.ots (con todos sus datos).
  // El nuevo trafo se agrega al final con items: [] (vacío) y queda listo para que
  // el usuario use "+ Agregar ítem" para llenarlo.
  const addTrafoFromCatalog = (ot) => {
    const tipo = ot.tipo || 'normal';
    setState(s => {
      const nuevoTrafo = {
        matricula: ot.matricula, tipoMatricula: tipo,
        // Para matrículas especiales (TRAFO-MOVIL, RESPALDO) la ubicación queda vacía
        // para que el usuario la digite manualmente (subestación, zona, depto, municipio,
        // código DANE no aplican o son distintos en cada servicio).
        subestacion: tipo === 'normal' ? (ot.subestacion || '') : '',
        zona: tipo === 'normal' ? (ot.zona || '') : '',
        departamento: tipo === 'normal' ? (ot.departamento || '') : '',
        ot: ot.ot,
        municipio: tipo === 'normal' ? (ot.municipio || '') : '',
        codigoMunicipio: tipo === 'normal' ? (ot.codigo_municipio || '') : '',
        // Para TRAFO-MOVIL precargamos SN/MVA del inventario (editables después).
        // Para RESPALDO ambos quedan vacíos (se digitan según el equipo instalado).
        sn: ot.sn || '',
        mva: (ot.mva != null) ? String(ot.mva) : '',
        // Referencias del inventario (solo informativas, para mostrar warning si se modifican)
        snInventario: ot.sn || '',
        mvaInventario: (ot.mva != null) ? String(ot.mva) : '',
        items: []
      };
      return { ...s, trafosFacturados: [...(s.trafosFacturados || []), nuevoTrafo] };
    });
    setShowAddTrafo(false);
    setTimeout(() => {
      setSelectorOpenIdx((state.trafosFacturados || []).length);
    }, 50);
  };

  // Validación: no se puede generar si no hay trafos o si algún trafo no tiene ítems
  // o si hay cantidades inválidas (<=0, vacío, no numérico).
  const tieneItemsValidos = trafosLista.length > 0
    && trafosLista.every(t => (t.items || []).length > 0)
    && trafosLista.every(t => (t.items || []).every(it => Number(it.qty) > 0));

  const handleGenerate = async () => {
    setGenerating(true); setError(null); setSuccess(false); setGenerated(null);
    try {
      if (typeof JSZip === 'undefined') throw new Error('JSZip no se cargó.');
      if (typeof XLSX === 'undefined') throw new Error('SheetJS (XLSX) no se cargó.');

      // En el payload incluimos:
      // - Para Brigada: campos planos (matricula, items, etc.) + trafosFacturados=undefined → usa items globales
      // - Para Pruebas: trafosFacturados con la lista completa, cada uno con sus propios items
      const principal = trafosLista[0] || {};
      const payload = {
        tipoActa: state.tipoActa,
        // Datos del primer trafo (compatibilidad para Brigada y Pruebas single)
        matricula: principal.matricula || state.matricula,
        subestacion: principal.subestacion || state.subestacion,
        zona: principal.zona || state.zona,
        departamento: principal.departamento || state.departamento,
        ot: principal.ot || state.ot,
        municipio: principal.municipio || state.municipio,
        codigoMunicipio: principal.codigoMunicipio || state.codigoMunicipio,
        sn: principal.sn || state.sn,
        mva: principal.mva || state.mva,
        alcanceLibre: state.alcance,
        fechaActaDDMMYYYY, fechaServicioDDMMYYYY,
        // Items del primer trafo (Brigada los usa; Pruebas los ignora si trafosFacturados está)
        items: (principal.items || state.items || []).map(i => ({...i, qty: Number(i.qty)})),
        alcanceFinal: state.alcance,
        periodoStr,
        // Lista completa de trafos con sus items para Pruebas multi-trafo
        // Lista completa de trafos con sus items — válida tanto para Brigada como Pruebas.
        // Tras el lift inicial del Step 4, ambos tipos siempre tienen trafosFacturados poblada.
        trafosFacturados: trafosLista,
        // Firmante del acta: '__SGM_DATO_25__' (default, con firma) o '__SGM_DATO_26__' (sin firma)
        firmante: state.firmante || '__SGM_DATO_25__'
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
    } catch (e) {
      console.error('Error al generar acta:', e);
      setError(e.message || 'Error desconocido al generar el acta.');
    } finally {
      setGenerating(false);
    }
  };

  const reDownloadDocx = () => { if (generated) downloadBlob(generated.docxBlob, `${generated.baseFilename}.docx`); };
  const reDownloadXlsx = () => { if (generated) downloadBlob(generated.xlsxBlob, `Resumen_${generated.baseFilename}.xlsx`); };

  const tipoLabel = state.tipoActa === 'pruebas' ? 'Pruebas Eléctricas' : 'Brigada de Mantenimiento';

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="kicker">Paso 4 / 4</div>
        <h2>Resumen y generación</h2>
        <p>Revisa cada dato. Una vez generes los archivos, puedes editar el .docx en Word para tu firma manuscrita.</p>
      </div>

      <div className="resumen-section">
        <h3>Tipo de acta</h3>
        <dl className="resumen-grid">
          <dt>Tipo</dt><dd>{tipoLabel}</dd>
          <dt>Contrato</dt><dd>4124000150</dd>
        </dl>
      </div>

      <div className="resumen-section">
        <h3>{isMulti ? `Transformadores (${trafosLista.length})` : 'Transformador y ítems facturados'}</h3>
        <div style={{display:'flex',flexDirection:'column',gap:10}}>
          {isMulti && (
            <div style={{padding:'10px 14px',background:'var(--bg)',border:'1px dashed var(--line)',borderRadius:6,fontSize:12.5,color:'var(--ink-soft)',fontStyle:'italic'}}>
              Esta acta cubre <strong>{trafosLista.length} transformadores</strong>. La tabla del Word tendrá <strong>{totalFilas} fila{totalFilas !== 1 ? 's' : ''}</strong> en total. Puedes editar cantidades, eliminar ítems o transformadores, y agregar ítems adicionales antes de generar.
            </div>
          )}
          {!isMulti && trafosLista.length === 1 && (
            <div style={{padding:'10px 14px',background:'var(--bg)',border:'1px dashed var(--line)',borderRadius:6,fontSize:12.5,color:'var(--ink-soft)',fontStyle:'italic'}}>
              Revisa los ítems facturados antes de generar el acta. Puedes editar cantidades, eliminar o agregar ítems.
            </div>
          )}

          {trafosLista.map((t, trafoIdx) => {
            const subtotal = (t.items || []).reduce((s, it) => s + Math.round(it.precio) * Number(it.qty || 0), 0);
            const existingIds = (t.items || []).map(it => it.id);
            // Detectar items con cantidad inválida para resaltarlos
            const tieneItemsInvalidos = (t.items || []).some(it => !(Number(it.qty) > 0));
            return (
              <div key={trafoIdx} style={{padding:'14px 16px',background:'#fff',border:'1px solid var(--line)',borderRadius:6}}>
                {/* Cabecera del trafo */}
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10,marginBottom:10}}>
                  <div style={{flex:1}}>
                    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                      {isMulti && <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--accent)',fontSize:13.5}}>{trafoIdx+1}.</span>}
                      <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,fontSize:13.5}}>{t.matricula}</span>
                      <span style={{padding:'2px 8px',background:'var(--accent-2)',color:'#fff',fontSize:10,borderRadius:3,fontWeight:600,letterSpacing:'0.05em'}}>
                        OT {t.ot}
                      </span>
                    </div>
                    <div style={{fontSize:11.5,color:'var(--ink-mute)',marginTop:3}}>
                      {t.subestacion} · {t.zona} · {t.departamento} · {t.municipio} ({t.codigoMunicipio})
                    </div>
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:10}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace",fontWeight:700,color:'var(--ink)',fontSize:14}}>$ {formatCOPDecimal(subtotal)}</span>
                    {/* Botón eliminar trafo: aparece cuando hay >=2 trafos (no permite borrar el último) */}
                    {trafosLista.length > 1 && (
                      <button onClick={() => setTrafoConfirmDelete(trafoIdx)} type="button"
                              title="Eliminar este transformador del acta"
                              style={{background:'transparent',border:'1px solid #E5C9C9',color:'#B23A3A',cursor:'pointer',padding:'5px 9px',borderRadius:5,display:'flex',alignItems:'center',gap:4,fontSize:11.5,fontWeight:600}}>
                        <Icon name="trash" size={12}/> Eliminar
                      </button>
                    )}
                  </div>
                </div>

                {/* Tabla editable de ítems */}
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
                      // Key compuesta: si el mismo id aparece varias veces en el mismo trafo (no debería pasar
                      // por nuestra lógica de adición que suma cantidades, pero por seguridad)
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
                          <div className="sel-sub" data-label="Subtotal">$ {formatCOPDecimal(sub)}</div>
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

                {/* Botón agregar / selector embebido */}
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

          {/* Botón / selector embebido para AGREGAR un nuevo transformador al acta.
              Funciona tanto en Brigada como en Pruebas (ambos tipos pueden ser multi-trafo desde el Step 4). */}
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
        </dl>
      </div>

      <div className="resumen-section">
        <h3>Alcance</h3>
        <div className="resumen-alcance">{state.alcance}</div>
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
        <div className="val">$ {formatCOPDecimal(total)}</div>
      </div>

      {/* Selector de firmante (__SGM_DATO_73__ AFINIA) */}
      <div className="resumen-section">
        <h3>Firmante del acta</h3>
        <p style={{fontSize:12.5,color:'var(--ink-soft)',margin:'0 0 12px',lineHeight:1.5}}>
          Selecciona el __SGM_DATO_73__ AFINIA que firmará el acta. Si eliges a __SGM_DATO_23__, el documento se generará sin firma escaneada (espacio en blanco para firma manual).
        </p>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
          {[
            {key:'__SGM_DATO_25__', nombre:'__SGM_DATO_17__', cargo:'__SGM_DATO_70__', cedula:'__SGM_DATO_11__', firma:'Con firma escaneada'},
            {key:'__SGM_DATO_26__',  nombre:'__SGM_DATO_20__',     cargo:'__SGM_DATO_72__',           cedula:'__SGM_DATO_12__', firma:'Sin firma · espacio en blanco'},
          ].map(opt => {
            const seleccionado = (state.firmante || '__SGM_DATO_25__') === opt.key;
            return (
              <label key={opt.key}
                     style={{
                       padding:'14px 16px',
                       background: seleccionado ? '#FEFAF0' : '#fff',
                       border:'1px solid', borderColor: seleccionado ? 'var(--accent-2)' : 'var(--line)',
                       borderRadius:6, cursor:'pointer', display:'flex', gap:12, alignItems:'flex-start',
                       transition:'all 0.15s ease'
                     }}>
                <input type="radio" name="firmante" value={opt.key}
                       checked={seleccionado}
                       onChange={() => setState(s => ({...s, firmante: opt.key}))}
                       style={{marginTop:2,accentColor:'var(--accent-2)'}}/>
                <div style={{flex:1,fontSize:12.5}}>
                  <div style={{fontWeight:700,color:'var(--ink)',marginBottom:2}}>{opt.nombre}</div>
                  <div style={{color:'var(--ink-soft)',fontSize:11.5,lineHeight:1.4,marginBottom:4}}>{opt.cargo}</div>
                  <div style={{display:'flex',gap:10,fontSize:11,color:'var(--ink-mute)',flexWrap:'wrap'}}>
                    <span style={{fontFamily:"'JetBrains Mono', monospace"}}>CC {opt.cedula}</span>
                    <span style={{padding:'1px 6px',background: seleccionado ? 'var(--accent-2)' : 'var(--bg)',color: seleccionado ? '#fff' : 'var(--ink-mute)',borderRadius:3,fontWeight:600,fontSize:10,letterSpacing:'0.04em'}}>
                      {opt.firma.toUpperCase()}
                    </span>
                  </div>
                </div>
              </label>
            );
          })}
        </div>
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
              <strong>Acta generada correctamente.</strong> Ambos archivos están listos.
              <div style={{fontSize:11.5,marginTop:6,opacity:0.85,lineHeight:1.5}}>
                Si tu navegador solo descargó uno (Chrome/Edge a veces bloquean descargas múltiples), usa los botones de abajo.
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
          <button className="btn btn-primary" disabled={generating || !tieneItemsValidos} onClick={handleGenerate}>
            {generating ? 'Generando...' : (success ? <><Icon name="sparkle"/> Re-generar</> : <><Icon name="sparkle"/> Generar acta</>)}
          </button>
        </div>
      </div>

      {/* Modal de confirmación de eliminación de trafo */}
      {trafoConfirmDelete !== null && trafosLista[trafoConfirmDelete] && (
        <ConfirmModal
          title="Eliminar transformador del acta"
          message={
            <>
              ¿Estás seguro de eliminar el transformador <strong>{trafosLista[trafoConfirmDelete].matricula}</strong> ({trafosLista[trafoConfirmDelete].subestacion}) y sus <strong>{(trafosLista[trafoConfirmDelete].items || []).length} ítem(s)</strong> facturados?
              <br/><br/>
              Esta acción no se puede deshacer. El total del acta se reducirá en <strong>$ {formatCOPDecimal((trafosLista[trafoConfirmDelete].items || []).reduce((s, it) => s + Math.round(it.precio) * Number(it.qty || 0), 0))}</strong>.
            </>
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
  tipoActa: '',
  // ──────────────────────────────────────────────────────────────────────
  // BRIGADA: usa los campos planos (matricula, items, etc.) como antes.
  // PRUEBAS: usa trafosFacturados — lista de pares (trafo + sus ítems).
  // ──────────────────────────────────────────────────────────────────────
  // BRIGADA — un solo trafo y su lista de items (sin cambios)
  matricula: '', tipoMatricula: '',
  subestacion: '', zona: '', departamento: '', ot: '',
  municipio: '', codigoMunicipio: '', municipioManual: false,
  sn: '', mva: '',
  snInventario: '', mvaInventario: '',
  items: [],
  // PRUEBAS — lista de trafos, cada uno con sus propios ítems facturados
  // Estructura: [{ matricula, tipoMatricula, subestacion, zona, departamento, ot,
  //                municipio, codigoMunicipio, sn, mva, snInventario, mvaInventario,
  //                items: [{id, desc, unidad, precio, qty}, ...] }, ...]
  trafosFacturados: [],
  // Cuando se está editando o agregando un trafo en Pruebas, su índice
  // (-1 si no hay edición activa, número 0..N-1 si se está modificando uno existente)
  // Se usa para volver al sub-paso de Step 1 sin perder el progreso.
  trafoEditandoIdx: -1,
  // Comunes
  fechaActa: '', fechaServicioInicio: '', fechaServicioFin: '',
  alcance: '',
  alcanceAutoGen: '',
  // Firmante del acta: '__SGM_DATO_25__' (default, con firma) o '__SGM_DATO_26__' (sin firma)
  firmante: '__SGM_DATO_25__'
});

function App() {
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState([]);
  const [state, setState] = useState(initialState());
  // Modal "¿agregar otro trafo?" (solo Pruebas)
  const [showOtroTrafo, setShowOtroTrafo] = useState(false);
  // Modal de preview del alcance (común a Brigada y Pruebas, justo antes de Step 3)
  const [showPreview, setShowPreview] = useState(false);

  const markCompleted = id => setCompleted(c => c.includes(id) ? c : [...c, id]);

  const reset = () => {
    setState(initialState());
    setStep(0); setCompleted([]); setShowPreview(false); setShowOtroTrafo(false);
  };

  // ───────────────────────────────────────────────────────────────────────
  // Helpers para el flujo iterativo de Pruebas multi-trafo
  // ───────────────────────────────────────────────────────────────────────

  // Toma el trafo+items en construcción (campos planos del state) y los empuja
  // a trafosFacturados, luego limpia los campos planos para capturar el siguiente.
  // Si trafoEditandoIdx >= 0, en lugar de empujar reemplaza esa posición.
  const commitTrafoEnConstruccion = () => {
    setState(s => {
      const trafoEnConstruccion = {
        matricula: s.matricula, tipoMatricula: s.tipoMatricula,
        subestacion: s.subestacion, zona: s.zona, departamento: s.departamento,
        ot: s.ot, municipio: s.municipio, codigoMunicipio: s.codigoMunicipio,
        sn: s.sn, mva: s.mva,
        snInventario: s.snInventario, mvaInventario: s.mvaInventario,
        items: s.items
      };
      let nuevosTrafos;
      if (s.trafoEditandoIdx >= 0 && s.trafoEditandoIdx < (s.trafosFacturados || []).length) {
        nuevosTrafos = [...s.trafosFacturados];
        nuevosTrafos[s.trafoEditandoIdx] = trafoEnConstruccion;
      } else {
        nuevosTrafos = [...(s.trafosFacturados || []), trafoEnConstruccion];
      }
      return {
        ...s,
        trafosFacturados: nuevosTrafos,
        trafoEditandoIdx: -1,
        // Limpiar campos planos para el siguiente trafo
        matricula: '', tipoMatricula: '',
        subestacion: '', zona: '', departamento: '', ot: '',
        municipio: '', codigoMunicipio: '', municipioManual: false,
        sn: '', mva: '', snInventario: '', mvaInventario: '',
        items: []
      };
    });
  };

  // Cuando el usuario presiona "Continuar" en Step 2:
  // - Brigada: ir directo al modal de preview de alcance.
  // - Pruebas: commit el trafo en construcción y mostrar el modal "¿otro o continuar?"
  const handleStep2Next = () => {
    if (state.tipoActa === 'pruebas') {
      commitTrafoEnConstruccion();
      // setShowOtroTrafo se hace en el siguiente tick para que el state se actualice
      setTimeout(() => setShowOtroTrafo(true), 0);
    } else {
      setShowPreview(true);
    }
  };

  // En el modal "¿otro trafo?": el usuario quiere agregar otro
  const handleAgregarOtroTrafo = () => {
    setShowOtroTrafo(false);
    setStep(1);  // volver a la captura del nuevo trafo (campos ya están limpios)
  };

  // En el modal "¿otro trafo?": el usuario quiere continuar al alcance
  const handleContinuarDesdeMultiTrafo = () => {
    setShowOtroTrafo(false);
    setShowPreview(true);
  };

  // Cuando el usuario aprueba el alcance desde el modal: guardarlo y avanzar
  const handleAprobarAlcance = (alcance) => {
    setState(s => ({...s, alcance, alcanceAutoGen: alcance}));
    setShowPreview(false);
    markCompleted(2);
    setStep(3);
  };

  // Cuando el usuario quiere editarlo: pre-cargar el alcance y dejarlo modificable en Step 3
  const handleEditarAlcance = (alcance) => {
    setState(s => ({...s, alcance, alcanceAutoGen: alcance}));
    setShowPreview(false);
    markCompleted(2);
    setStep(3);
  };

  // Cuando el usuario está en Step 1 o Step 2 y presiona "Atrás":
  // - En Pruebas, si ya hay trafosFacturados pero los campos planos están vacíos,
  //   significa que terminó el modal de "otro trafo" pero quiere editar el último.
  //   Cargar el último trafo facturado para edición (lo saca de la lista).
  const handleStep1Back = () => {
    if (state.tipoActa === 'pruebas' && (state.trafosFacturados || []).length > 0 && !state.matricula) {
      // Cargar el último trafo facturado para edición (deshacer commit)
      setState(s => {
        const nuevos = [...s.trafosFacturados];
        const ultimo = nuevos.pop();
        return {
          ...s,
          ...ultimo,
          trafosFacturados: nuevos,
          trafoEditandoIdx: -1,
          municipioManual: false
        };
      });
      // El step ya es 1, así que el usuario ve el trafo cargado
    } else {
      setStep(0);
    }
  };

  return (
    <div className="container">
      <Header tipoActa={state.tipoActa}/>
      <Stepper current={step} completed={completed} onJump={setStep}/>
      {step === 0 && <Step0Tipo state={state} setState={setState} onNext={() => { markCompleted(0); setStep(1); }}/>}
      {step === 1 && <Step1Transformador state={state} setState={setState} onNext={() => { markCompleted(1); setStep(2); }} onBack={handleStep1Back}/>}
      {step === 2 && <Step2Items state={state} setState={setState} onNext={handleStep2Next} onBack={() => setStep(1)}/>}
      {step === 3 && <Step3Datos state={state} setState={setState} onNext={() => { markCompleted(3); setStep(4); }} onBack={() => setStep(2)}/>}
      {step === 4 && <Step4Resumen state={state} setState={setState} onBack={() => setStep(3)} onReset={reset}/>}

      {showOtroTrafo && (
        <OtroTrafoModal
          state={state}
          onAgregarOtro={handleAgregarOtroTrafo}
          onContinuar={handleContinuarDesdeMultiTrafo}
          onCerrar={() => {
            // Si el usuario cierra el modal con Escape o clic afuera, retroceder al Step 2
            // del último trafo (sacar el commit recién hecho)
            setState(s => {
              if ((s.trafosFacturados || []).length === 0) return s;
              const nuevos = [...s.trafosFacturados];
              const ultimo = nuevos.pop();
              return {
                ...s,
                ...ultimo,
                trafosFacturados: nuevos,
                trafoEditandoIdx: -1
              };
            });
            setShowOtroTrafo(false);
          }}
        />
      )}

      {showPreview && (
        <AlcancePreviewModal
          state={state}
          onAprobar={handleAprobarAlcance}
          onEditar={handleEditarAlcance}
          onCerrar={() => setShowPreview(false)}
        />
      )}

      <div className="footer-note">
        <div>Generador local · Toda la lógica corre en este navegador · No se envía nada a la red</div>
        <div style={{marginTop:6}}>Contrato <span className="footer-name">4124000150</span> · 209 transformadores · 124 ítems (123 Excel + __SGM_DATO_77__) · 2 plantillas (Brigada / Pruebas Eléctricas)</div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);

