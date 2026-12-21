// SGM · TRANSPOWER — Bitácora de transformadores AT · DOMINIO PURO (sin Firebase ni DOM; se prueba en Node).
// Lee el libro «BITACORA TRAFOS AT <año>» que lleva el Ingeniero (hojas Ejecucion_TX, Ejecucion_Predictivo,
// Ejecucion_Izaje_Transporte, Garantias_WEG y Ahorro_Potencial_BT), lo normaliza, saca los agregados de la
// pantalla y señala lo que conviene corregir en el Excel. Cada hoja llega como filas (arreglos de celdas, como
// las da SheetJS con `header: 1, raw: true`): las fechas son números de serie de Excel o texto «dd/mm/aaaa».
// El texto original de cada registro se conserva; la «familia» de labor es una agrupación por palabras clave.

export const COL_CARGAS = 'bitacora_cargas';
export const VERSION_FORMATO = 1;
export const HOJA_TX = 'Ejecucion_TX';
export const HOJA_PRED = 'Ejecucion_Predictivo';
export const HOJA_IZAJE = 'Ejecucion_Izaje_Transporte';
export const HOJA_WEG = 'Garantias_WEG';
export const HOJA_AHORRO = 'Ahorro_Potencial_BT';

export const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const DEPARTAMENTOS = ['BOLIVAR', 'CORDOBA', 'CESAR', 'SUCRE', 'MAGDALENA'];
export const GRUPOS = ['BT', 'G1', 'G2', 'G3'];

/** Familias de labor, en orden de prioridad: la primera que casa con el texto de ACTIVIDAD gana. */
export const FAMILIAS = [
  ['Mantenimiento mayor', /MANTENIMIENTO MAYOR|MANTENIEMIENTO MAYOR A TRANSFORMADOR/],
  ['Cambiador de tomas (OLTC/NLTC)', /OLTC|NLTC|CAMBIADOR/],
  ['Tratamiento de aceite', /SECADO|TERMOVACIO|FILTRADO|REGENERA|CAMBIO DE ACEITE|REEMPLAZO TOTAL DE ACEITE|NIVEL DE ACEITE/],
  ['Muestreo de aceite', /MUESTREO/],
  ['Montaje / reemplazo / móvil', /REEMPLAZO DE TRANSFORMADOR|CAMBIO DE TRANSFORMADOR|ENSAMBLE DE TRANSFORMADOR|MOVIL|TANQUE DE ESPACION/],
  ['Aprovisionamiento', /APROVISIONAMIENTO/],
  ['Sistema de refrigeración', /REFRIGERACION|VENTILADOR|VENTILACION/],
  ['Normalización grupo de conexiones', /GRUPO +DE CONEXI/],
  ['Bujes y accesorios', /BUJE|BUSHING|BUCHHOLZ|BUACHHOLZ|TERMOMETRO|INDICADOR|SILICA|CAPACETE|RELE/],
  ['Corrección de fugas', /FUGA/],
  ['Pintura', /PINTURA/],
];
export const FAMILIA_OTRAS = 'Otras';

/** Texto limpio: espacios colapsados y recortados; null/undefined → ''. */
export const txt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (v) => sinTildes(txt(v).toUpperCase());

export function familiaDe(actividad) {
  const s = clave(actividad);
  if (!s) return FAMILIA_OTRAS;
  for (const [nombre, re] of FAMILIAS) if (re.test(s)) return nombre;
  return FAMILIA_OTRAS;
}

/** SI / NO / N/A, o '' si la celda está vacía. */
export function siNo(v) {
  const s = clave(v);
  return s === 'SI' || s === 'NO' || s === 'N/A' ? s : '';
}

/** Número de una celda de dinero: 58670000, « $ 58,670,000.00 », «$58.670.000». Vacío o texto → null. */
export function numeroDinero(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = txt(v).replace(/[$\s]/g, '');
  if (!s || /[^0-9.,-]/.test(s)) return null;
  // «58,670,000.00» (coma de miles) o «58.670.000» / «58.670.000,50» (punto de miles)
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Fecha de una celda: número de serie de Excel o texto «dd/mm/aaaa». → { iso: 'aaaa-mm-dd' | null, texto }. */
export function fechaDe(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const iso = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    return { iso, texto: iso };
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return { iso: d.toISOString().slice(0, 10), texto: d.toISOString().slice(0, 10) };
  }
  const s = txt(v);
  if (!s) return { iso: null, texto: '' };
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1]) return { iso: d.toISOString().slice(0, 10), texto: s };
  }
  return { iso: null, texto: s };
}

/** Busca la fila de encabezados (la que nombra ACTIVIDAD) y devuelve { inicio, col(nombre) → índice | -1 }. */
function encabezados(filas) {
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    const f = filas[i] || [];
    const nombres = f.map(clave);
    if (nombres.includes('ACTIVIDAD')) {
      return { inicio: i + 1, col: (n) => nombres.indexOf(clave(n)) };
    }
  }
  return null;
}

const celda = (fila, i) => (i >= 0 ? fila[i] : null);
const filaConDato = (fila) => (fila || []).filter((c) => txt(c) !== '').length > 2;

/** Hoja de ejecución (TX, Predictivo o Izaje) → registros normalizados. `fila` = número de fila en Excel. */
export function leerEjecucion(filas, { desplazamiento = 1 } = {}) {
  const h = encabezados(filas || []);
  if (!h) return [];
  const c = {
    fecha: h.col('FECHA'), mes: h.col('MES'), ing: h.col('ING DE MANTENIMIENTO'), mat: h.col('MATRICULA'),
    cond: h.col('CONDICION'), kva: h.col('POTENCIA (KVA)'), se: h.col('SUBESTACION'), dep: h.col('DEPARTAMENTO'),
    zona: h.col('ZONA'), act: h.col('ACTIVIDAD'), aliado: h.col('ALIADO'), grupo: h.col('GRUPO'),
    tipo: h.col('CON/ODT/EME'), num: h.col('NUMERO'), val: h.col('VALOR'), ratio: h.col('RATIO'),
    inf: h.col('INFORME'), backlog: h.col('BACKLOG'), ficha: h.col('FICHA TECNICA'), reemp: h.col('REEMPLAZO'), obs: h.col('OBSERVACIONES'),
  };
  const out = [];
  for (let i = h.inicio; i < filas.length; i++) {
    const f = filas[i] || [];
    if (!filaConDato(f)) continue;
    const fe = fechaDe(celda(f, c.fecha));
    const mesTexto = clave(celda(f, c.mes));
    const kva = Number(celda(f, c.kva));
    out.push({
      fila: i + desplazamiento,
      fecha: fe.iso,
      fechaTexto: fe.texto,
      mes: MESES.indexOf(mesTexto),
      mesTexto,
      ingeniero: txt(celda(f, c.ing)),
      matricula: txt(celda(f, c.mat)).replace(/\s*([-/])\s*/g, '$1'),
      condicion: clave(celda(f, c.cond)),
      kva: Number.isFinite(kva) && kva > 0 ? kva : null,
      subestacion: clave(celda(f, c.se)),
      departamento: clave(celda(f, c.dep)),
      zona: clave(celda(f, c.zona)),
      actividad: txt(celda(f, c.act)),
      familia: familiaDe(celda(f, c.act)),
      aliado: clave(celda(f, c.aliado)),
      grupo: clave(celda(f, c.grupo)),
      tipo: clave(celda(f, c.tipo)),
      numero: txt(celda(f, c.num)),
      valor: numeroDinero(celda(f, c.val)),
      ratio: siNo(celda(f, c.ratio)),
      informe: siNo(celda(f, c.inf)),
      ficha: siNo(celda(f, c.ficha)),
      backlog: txt(celda(f, c.backlog)),
      reemplazo: txt(celda(f, c.reemp)),
      observaciones: txt(celda(f, c.obs)),
    });
  }
  return out;
}

/** Hoja Ahorro_Potencial_BT → cotizaciones { titulo, total } y sus renglones aparte (sin arreglos anidados, L-30). */
export function leerAhorro(filas) {
  const cotizaciones = [];
  const renglones = [];
  let actual = -1;
  for (const f of filas || []) {
    const c = (f || []).filter((x) => txt(x) !== '');
    if (c.length === 1 && /MANTENIMIENTO/i.test(txt(c[0]))) {
      cotizaciones.push({ titulo: txt(c[0]), total: null });
      actual = cotizaciones.length - 1;
    } else if (actual >= 0 && c.length === 4 && !/DESCRIPCION/i.test(clave(c[0]))) {
      renglones.push({ cotizacion: actual, descripcion: txt(c[0]), unitario: numeroDinero(c[1]), cantidad: numeroDinero(c[2]), total: numeroDinero(c[3]) });
    } else if (actual >= 0 && c.length === 1 && numeroDinero(c[0]) != null) {
      cotizaciones[actual].total = numeroDinero(c[0]);
    }
  }
  return { cotizaciones, renglones };
}

/**
 * Libro completo. `hojas` = { nombreHoja: filas }. `desplazamientos` (opcional) = fila de Excel de la 1.ª fila de cada hoja
 * (si la hoja empieza en la fila 1, es 1). Devuelve lo que se guarda en Firestore (sin la sesión ni la hora).
 */
export function leerLibro(hojas, desplazamientos = {}) {
  const libro = {
    version: VERSION_FORMATO,
    hojas: Object.keys(hojas || {}),
    registros: leerEjecucion(hojas?.[HOJA_TX], { desplazamiento: desplazamientos[HOJA_TX] ?? 1 }),
    predictivo: leerEjecucion(hojas?.[HOJA_PRED], { desplazamiento: desplazamientos[HOJA_PRED] ?? 1 }),
    izaje: leerEjecucion(hojas?.[HOJA_IZAJE], { desplazamiento: desplazamientos[HOJA_IZAJE] ?? 1 }),
    garantias: leerEjecucion(hojas?.[HOJA_WEG], { desplazamiento: desplazamientos[HOJA_WEG] ?? 1 }),
    ...leerAhorro(hojas?.[HOJA_AHORRO]),
  };
  return libro;
}

/** Lo que conviene corregir en el Excel. Cada aviso es una frase lista para mostrar. */
export function avisosDe(libro) {
  const av = [];
  const regs = libro?.registros || [];
  if (!regs.length) {
    av.push(`La hoja ${HOJA_TX} no trae registros (o no se encontró la fila de encabezados con ACTIVIDAD).`);
    return av;
  }
  for (const r of regs) {
    const quien = r.matricula ? ` (${r.matricula})` : '';
    if (!r.fecha && r.fechaTexto) av.push(`Fila ${r.fila}${quien}: la fecha «${r.fechaTexto}» no existe en el calendario.`);
    else if (!r.fecha) av.push(`Fila ${r.fila}${quien}: sin fecha (el MES dice ${r.mesTexto || '—'}).`);
    if (r.fecha && r.mes >= 0 && Number(r.fecha.slice(5, 7)) - 1 !== r.mes) {
      av.push(`Fila ${r.fila}${quien}: la FECHA es ${r.fecha} pero el MES dice ${r.mesTexto}.`);
    }
    if (r.mes < 0) av.push(`Fila ${r.fila}${quien}: el MES «${r.mesTexto}» no es un mes.`);
    if (r.departamento && !DEPARTAMENTOS.includes(r.departamento)) {
      av.push(`Fila ${r.fila}${quien}: DEPARTAMENTO = «${r.departamento}», que no es un departamento.`);
    }
    if (r.aliado && GRUPOS.includes(r.aliado)) av.push(`Fila ${r.fila}${quien}: ALIADO = «${r.aliado}»; en el resto de la hoja ese es un GRUPO, no un aliado.`);
  }
  const totales = new Map((libro.cotizaciones || []).filter((c) => c.total != null).map((c) => [c.total, c.titulo]));
  for (const r of regs.filter((x) => x.grupo === 'BT' && x.valor != null)) {
    const t = totales.get(r.valor);
    av.push(`Fila ${r.fila} (${r.matricula}, brigada BT): trae VALOR ${pesos(r.valor)}${t ? `, idéntico al total de la cotización «${t}» de la hoja ${HOJA_AHORRO}` : ''}.`);
  }
  const anioRegs = moda(regs.map((r) => r.fecha?.slice(0, 4)).filter(Boolean));
  const aniosPred = [...new Set((libro.predictivo || []).map((r) => r.fecha?.slice(0, 4)).filter(Boolean))];
  if (anioRegs && aniosPred.some((a) => a !== anioRegs)) {
    av.push(`Hoja ${HOJA_PRED}: sus ${libro.predictivo.length} registros tienen fecha de ${aniosPred.join(', ')}, no de ${anioRegs}.`);
  }
  if (regs.every((r) => !r.backlog)) av.push(`Columna BACKLOG: vacía en los ${regs.length} registros.`);
  const conValor = regs.filter((r) => r.valor != null).length;
  av.push(`Columna VALOR: llena en ${conValor} de ${regs.length} registros (los de brigada BT no llevan valor).`);
  const sinNumero = regs.filter((r) => !r.numero).length;
  if (sinNumero) av.push(`Columna NUMERO (contrato u ODT): vacía en ${sinNumero} registros.`);
  const distintas = new Set(regs.map((r) => r.actividad)).size;
  av.push(`ACTIVIDAD: ${distintas} textos distintos para ${regs.length} registros; hay variantes de escritura de la misma labor.`);
  return av;
}

function moda(arr) {
  const c = new Map();
  for (const x of arr) c.set(x, (c.get(x) || 0) + 1);
  let mejor = null; let n = 0;
  for (const [k, v] of c) if (v > n) { mejor = k; n = v; }
  return mejor;
}

/** «$ 58.670.000» (pesos colombianos, sin decimales). */
export function pesos(n) {
  return '$ ' + Math.round(Number(n) || 0).toLocaleString('es-CO');
}
/** «$ 4.513 M». */
export function millones(n) {
  return '$ ' + Math.round((Number(n) || 0) / 1e6).toLocaleString('es-CO') + ' M';
}

const contar = (arr, f) => {
  const m = new Map();
  for (const x of arr) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); }
  return m;
};
const sumar = (arr, f, v) => {
  const m = new Map();
  for (const x of arr) { const k = f(x); m.set(k, (m.get(k) || 0) + (v(x) || 0)); }
  return m;
};
const ordenDesc = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

/** Matrículas genéricas (muestreo de una zona entera), que no cuentan como equipo. */
export const esGenerico = (mat) => /^ZONA /.test(txt(mat).toUpperCase());

/** Todos los agregados de la pantalla. */
export function resumir(libro) {
  const regs = libro?.registros || [];
  const conValor = regs.filter((r) => r.valor != null);
  const valorTotal = conValor.reduce((a, r) => a + r.valor, 0);
  const equipos = new Map();
  for (const r of regs) {
    if (!r.matricula || esGenerico(r.matricula)) continue;
    const e = equipos.get(r.matricula) || { matricula: r.matricula, subestacion: r.subestacion, n: 0, valor: 0, familias: new Set() };
    e.n++; e.valor += r.valor || 0; e.familias.add(r.familia);
    equipos.set(r.matricula, e);
  }
  const porMesGrupo = MESES.map((_, m) => {
    const o = {};
    for (const g of GRUPOS) o[g] = regs.filter((r) => r.mes === m && r.grupo === g).length;
    o.otros = regs.filter((r) => r.mes === m && !GRUPOS.includes(r.grupo)).length;
    return o;
  });
  const valorPorMes = MESES.map((_, m) => conValor.filter((r) => r.mes === m).reduce((a, r) => a + r.valor, 0));
  const fechas = regs.filter((r) => r.fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const ultimo = fechas[0] || null;
  const documentacion = (k) => {
    const c = { SI: 0, NO: 0, 'N/A': 0, '': 0 };
    for (const r of regs) c[r[k] in c ? r[k] : ''] += 1;
    return c;
  };
  return {
    total: regs.length,
    equipos: equipos.size,
    subestaciones: new Set(regs.map((r) => r.subestacion).filter(Boolean)).size,
    valorTotal,
    conValor: conValor.length,
    porGrupo: Object.fromEntries(contar(regs, (r) => r.grupo)),
    porMesGrupo,
    valorPorMes,
    familias: ordenDesc(contar(regs, (r) => r.familia)),
    valorPorFamilia: ordenDesc(sumar(conValor, (r) => r.familia, (r) => r.valor)),
    valorPorGrupo: ordenDesc(sumar(conValor, (r) => r.grupo, (r) => r.valor)).map(([g, v]) => [g, v, conValor.filter((r) => r.grupo === g).length]),
    aliados: ordenDesc(contar(regs, (r) => r.aliado || '—')),
    condicion: ['1', '2', '3', '4', '5', 'N/A'].map((k) => [k, regs.filter((r) => r.condicion === k).length]),
    condicionCritica: regs.filter((r) => r.condicion === '4' || r.condicion === '5').length,
    zonas: ordenDesc(contar(regs, (r) => r.zona || '—')),
    departamentos: ordenDesc(contar(regs, (r) => r.departamento || '—')),
    subestacionesTop: ordenDesc(contar(regs, (r) => r.subestacion || '—')).slice(0, 10),
    equiposTop: [...equipos.values()].sort((a, b) => b.n - a.n || b.valor - a.valor).slice(0, 10)
      .map((e) => ({ ...e, familias: [...e.familias] })),
    tipos: ordenDesc(contar(regs, (r) => r.tipo || '—')),
    reemplazos: ordenDesc(contar(regs.filter((r) => r.reemplazo), (r) => r.reemplazo)),
    nReemplazos: regs.filter((r) => r.reemplazo).length,
    informe: documentacion('informe'),
    ficha: documentacion('ficha'),
    ratio: documentacion('ratio'),
    conInforme: regs.filter((r) => r.informe === 'SI').length,
    conFicha: regs.filter((r) => r.ficha === 'SI').length,
    pendientesDoc: regs.filter((r) => r.informe === 'NO' || r.ficha === 'NO').length,
    sinCierre: regs.filter((r) => !r.informe && !r.ficha && !r.ratio).length,
    ultimo: ultimo ? { fecha: ultimo.fecha, matricula: ultimo.matricula } : null,
    predictivo: (libro?.predictivo || []).length,
    aniosPredictivo: [...new Set((libro?.predictivo || []).map((r) => r.fecha?.slice(0, 4)).filter(Boolean))],
    izaje: (libro?.izaje || []).length,
    garantias: (libro?.garantias || []).length,
    cotizaciones: (libro?.cotizaciones || []).map((c, i) => ({
      ...c, renglones: (libro.renglones || []).filter((r) => r.cotizacion === i).map((r) => r.descripcion),
    })),
    ahorroTotal: (libro?.cotizaciones || []).reduce((a, c) => a + (c.total || 0), 0),
  };
}

/** Registros de un mes, en orden de fecha (los sin fecha al final). */
export function registrosDelMes(libro, mes) {
  return (libro?.registros || []).filter((r) => r.mes === mes)
    .sort((a, b) => (a.fecha || '9999') < (b.fecha || '9999') ? -1 : 1);
}
