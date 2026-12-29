// SGM · TRANSPOWER — Bitácora de transformadores AT · DOMINIO PURO (sin Firebase ni DOM; se prueba en Node).
// Lee el libro «BITACORA TRAFOS AT <año>» de MANTENIMIENTO ESPECIALIZADO (solo su hoja Ejecucion_TX), lo normaliza, saca los agregados de la
// pantalla y señala lo que conviene corregir en el Excel. Cada hoja llega como filas (arreglos de celdas, como
// las da SheetJS con `header: 1, raw: true`): las fechas son números de serie de Excel o texto «dd/mm/aaaa».
// El texto original de cada registro se conserva; la «familia» de labor es una agrupación por palabras clave.

export const COL_CARGAS = 'bitacora_cargas';
export const VERSION_FORMATO = 1;
export const HOJA_TX = 'Ejecucion_TX';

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

/**
 * Libro completo. `hojas` = { nombreHoja: filas }. `desplazamientos` (opcional) = fila de Excel de la 1.ª fila de cada hoja
 * (si la hoja empieza en la fila 1, es 1). Devuelve lo que se guarda en Firestore (sin la sesión ni la hora).
 */
export function leerLibro(hojas, desplazamientos = {}) {
  // Solo la hoja de la bitácora (orden del Ingeniero, 2026-12-21: «esas páginas aparte de la bitácora no la tengas en cuenta»).
  // Predictivo, Izaje, Garantías WEG y Ahorro Potencial BT del mismo libro NO se leen ni se guardan.
  return {
    version: VERSION_FORMATO,
    hojas: Object.keys(hojas || {}),
    registros: leerEjecucion(hojas?.[HOJA_TX], { desplazamiento: desplazamientos[HOJA_TX] ?? 1 }),
  };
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
  for (const r of regs) {
    const quien = r.matricula ? ` (${r.matricula})` : '';
    if (r.tipo && r.tipo !== 'N/A' && !NOMBRE_ORDEN[r.tipo]) av.push(`Fila ${r.fila}${quien}: CON/ODT/EME = «${r.tipo}», que no es CON, ODT ni EME.`);
    if (r.reemplazo && siNo(r.reemplazo) === 'SI') av.push(`Fila ${r.fila}${quien}: REEMPLAZO dice «SI», sin decir qué se reemplazó.`);
  }
  if (regs.every((r) => !r.backlog)) av.push(`Columna BACKLOG: vacía en los ${regs.length} registros.`);
  const conValor = regs.filter((r) => r.valor != null);
  const bt = regs.filter((r) => r.grupo === 'BT').length;
  av.push(`Columna VALOR: llena en ${conValor.length} de ${regs.length} registros${bt ? ` (en los de brigada BT, ${conValor.filter((r) => r.grupo === 'BT').length} de ${bt})` : ''}.`);
  const sinNumero = regs.filter((r) => !r.numero).length;
  if (sinNumero) av.push(`Columna NUMERO (consignación u ODT): vacía en ${sinNumero} registros.`);
  const distintas = new Set(regs.map((r) => r.actividad)).size;
  av.push(`ACTIVIDAD: ${distintas} textos distintos para ${regs.length} registros; hay variantes de escritura de la misma labor.`);
  return av;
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
/** Un equipo concreto: ni un código de zona ni una posición genérica (RESPALDO, BANCADA, MOVIL a secas). */
export const esEquipo = (mat) => !!mat && !esGenerico(mat) && !/^(RESPALDO|BANCADA|MOVIL)$/i.test(txt(mat));

/** Lo que quedó pendiente en el equipo (columna BACKLOG); «N/A» y vacío = nada. */
export const pendienteDe = (r) => (siNo(r?.backlog) ? '' : txt(r?.backlog));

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
  };
}

/** Registros de un mes, en orden de fecha (los sin fecha al final). */
export function registrosDelMes(libro, mes) {
  return (libro?.registros || []).filter((r) => r.mes === mes)
    .sort((a, b) => (a.fecha || '9999') < (b.fecha || '9999') ? -1 : 1);
}

/** Clave de agrupación: la matrícula; si es genérica, «matrícula · subestación» (un RESPALDO de cada S/E es otro). */
export const claveEquipo = (r) => (esEquipo(r.matricula) ? r.matricula : `${r.matricula || '—'} · ${r.subestacion || '—'}`);

/** Nombre de la orden: CON = consignación, ODT = orden de trabajo, EME = emergencia. */
export const NOMBRE_ORDEN = { CON: 'Consignación', ODT: 'ODT', EME: 'Emergencia' };

/**
 * Listado de equipos intervenidos (orden del Ingeniero, 2026-12-21: «listado de equipos intervenidos y cuántas veces,
 * con la ODT y/o consignación asociada»). Cada equipo trae sus intervenciones por fecha y las órdenes distintas
 * (tipo + número) con cuántas intervenciones cuelgan de cada una. Orden: más intervenciones primero.
 */
export function equiposEspecializado(libro) {
  const m = new Map();
  for (const r of libro?.registros || []) {
    const k = claveEquipo(r);
    if (!m.has(k)) {
      m.set(k, { clave: k, matricula: r.matricula, subestacion: r.subestacion, zona: r.zona, departamento: r.departamento,
        kva: r.kva, generico: !esEquipo(r.matricula), intervenciones: [] });
    }
    const e = m.get(k);
    if (!e.kva && r.kva) e.kva = r.kva;
    e.intervenciones.push({ fecha: r.fecha, actividad: r.actividad, familia: r.familia, grupo: r.grupo, aliado: r.aliado,
      tipo: r.tipo, numero: r.numero, valor: r.valor, condicion: r.condicion });
  }
  return [...m.values()].map((e) => {
    const iv = [...e.intervenciones].sort((a, b) => ((a.fecha || '9') < (b.fecha || '9') ? -1 : 1));
    const ordenes = new Map();
    for (const x of iv) {
      if (!x.numero) continue;
      const k = `${x.tipo || '—'} ${x.numero}`;
      const o = ordenes.get(k) || { tipo: x.tipo || '', numero: x.numero, veces: 0 };
      o.veces++; ordenes.set(k, o);
    }
    const fechas = iv.map((x) => x.fecha).filter(Boolean);
    return {
      ...e,
      intervenciones: iv,
      veces: iv.length,
      ordenes: [...ordenes.values()],
      sinNumero: iv.filter((x) => !x.numero).length,
      valor: iv.reduce((a, x) => a + (x.valor || 0), 0),
      familias: [...new Set(iv.map((x) => x.familia))],
      primera: fechas[0] || null,
      ultimaFecha: fechas[fechas.length - 1] || null,
    };
  }).sort((a, b) => b.veces - a.veces || a.clave.localeCompare(b.clave));
}

/** Totales del listado: equipos, cuántos con más de una intervención, consignaciones y ODT distintas, sin número. */
export function resumenOrdenes(libro) {
  const regs = libro?.registros || [];
  const distintos = (t) => new Set(regs.filter((r) => r.tipo === t && r.numero).map((r) => r.numero)).size;
  const eq = equiposEspecializado(libro);
  return {
    equipos: eq.length,
    repetidos: eq.filter((e) => e.veces > 1).length,
    consignaciones: distintos('CON'),
    odt: distintos('ODT'),
    sinNumero: regs.filter((r) => !r.numero).length,
  };
}
