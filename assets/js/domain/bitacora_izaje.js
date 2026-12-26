// Bitácora · sección IZAJE Y TRANSPORTE (dominio puro: sin DOM ni Firebase). ADR-281.
// Fuente: la plantilla de ODT del contratista de izaje. Se leen SOLO dos hojas: la de datos (la que trae «Número
// Consignación» y «Descripción Plan de Trabajo») y la de verificación (la que trae «Nro. ODT»), que aporta el número de
// ODT. Las hojas de listas de la plantilla (personas con sus correos, bahías, municipios…) NO se leen ni se guardan.
import { txt } from './bitacora.js';
import { ZONAS, zonaDe } from './bitacora_predictivo.js';

export const COL_CARGAS_IZAJE = 'bitacora_izaje_cargas';
export const VERSION_IZAJE = 1;
/** Cuántas cargas se leen para armar la pestaña (cada archivo trae un periodo, no el año). Igual que el tope de las reglas. */
export const MAX_CARGAS_IZAJE = 20;

const clave = (v) => txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** Tipo de labor, por palabras de la descripción; gana la primera que casa. */
export const LABORES = [
  ['Gateo de transformador', /\bGATEO\b/],
  ['Movimiento de transformador móvil', /TRANSFORMADOR(ES)? (DE POTENCIA )?MOVIL/],
  ['Ensamble e izaje de transformador', /ENSAMBL|\bIZA(R|JE|NDO)\b/],
  ['Traslado de equipos y materiales', /TRASLAD|TRANSPORT/],
  ['Apoyo a mantenimiento', /CANASTA|MANTENIMIENTO|CORRECCION|FUGA|CONSTRUCCION|ADECUACION/],
];
export const LABOR_OTRA = 'Otra labor';
export const laborDe = (d) => (LABORES.find(([, re]) => re.test(clave(d))) || [LABOR_OTRA])[0];

/** Celda de fecha y hora (serie de Excel o «dd/mm/aaaa hh:mm») → { fecha, hora, min } | null. `min` = minutos absolutos. */
export function fechaHoraDe(v) {
  let min = null;
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) min = Date.UTC(1899, 11, 30) / 60000 + Math.round(v * 1440);
  else {
    const m = txt(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
    if (!m) return null;
    const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[1]) return null;
    min = d.getTime() / 60000 + (+m[4] || 0) * 60 + (+m[5] || 0);
  }
  const iso = new Date(min * 60000).toISOString();
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 16), min };
}

/** Matrícula dentro de un texto («T3-AM-NCO» o «T3-A/M-NCO») → { matricula, escrita } | null. */
export function matriculaEn(s) {
  const m = clave(s).match(/\b(T\d+A?)-([AM])\/?M-([A-Z]{2,4})\b/);
  return m ? { matricula: `${m[1]}-${m[2]}/M-${m[3]}`, escrita: m[0] } : null;
}
const serieEn = (s) => (clave(s).match(/\bNS\.?\s*([A-Z0-9-]+)/) || [])[1] || '';
const mvaEn = (s) => { const m = clave(s).match(/(\d+(?:[.,]\d+)?)\s*MVA/); return m ? Number(m[1].replace(',', '.')) : null; };

function tabla(hojas, obligatorias) {
  for (const [nombre, filas] of Object.entries(hojas || {})) {
    for (let i = 0; i < Math.min((filas || []).length, 15); i++) {
      const cab = (filas[i] || []).map(clave);
      if (obligatorias.every((n) => cab.includes(n))) return { nombre, filas, inicio: i + 1, col: (n) => cab.indexOf(n) };
    }
  }
  return null;
}

/** Hojas del Excel → lo que se guarda (sin la sesión ni la hora). */
export function leerLibroIzaje(hojas, desplazamientos = {}) {
  const D = tabla(hojas, ['NUMERO CONSIGNACION', 'DESCRIPCION PLAN DE TRABAJO', 'SUBESTACION']);
  const V = tabla(hojas, ['NRO. ODT', 'SUBESTACION', 'DESCRIPCION']);
  const verif = [];
  if (V) {
    for (const f of V.filas.slice(V.inicio)) {
      const odt = txt(f?.[V.col('NRO. ODT')]);
      if (!/^\d+$/.test(odt)) continue; // las notas al pie no son filas
      verif.push({ odt, fecha: fechaHoraDe(f[V.col('FECHA')])?.fecha || null, se: clave(f[V.col('SUBESTACION')]), desc: clave(f[V.col('DESCRIPCION')]), usada: false });
    }
  }
  const registros = [];
  if (D) {
    const base = desplazamientos[D.nombre] || 1;
    for (let i = D.inicio; i < D.filas.length; i++) {
      const f = D.filas[i] || [];
      const c = (n) => (D.col(n) >= 0 ? f[D.col(n)] : null);
      const descripcion = txt(c('DESCRIPCION PLAN DE TRABAJO'));
      const subestacion = clave(c('SUBESTACION'));
      if (!descripcion && !subestacion) continue;
      const ini = fechaHoraDe(c('FECHA Y HORA PREVISTO INICIO'));
      const fin = fechaHoraDe(c('FECHA Y HORA PREVISTO FIN'));
      const equipo = txt(c('EQUIPO'));
      const mat = matriculaEn(equipo) || matriculaEn(descripcion);
      const cons = txt(c('NUMERO CONSIGNACION'));
      registros.push({
        fila: i + base,
        odt: '',
        consignacion: /^0*$/.test(cons) ? '' : cons,
        fecha: ini?.fecha || null, horaInicio: ini?.hora || '', horaFin: fin?.hora || '',
        horas: ini && fin && fin.min > ini.min ? Math.round((fin.min - ini.min) / 6) / 10 : null,
        empresa: clave(c('EMPRESA')), tipoTrabajo: clave(c('TIPO DE TRABAJO')), tipoMantenimiento: txt(c('TIPO DE MANTENIMIENTO')),
        categoria: txt(c('CATEGORIA')), zona: clave(c('ZONA')), departamento: clave(c('DEPARTAMENTO')), municipio: clave(c('MUNICIPIO')),
        subestacion, elemento: txt(c('ELEMENTO/BAHIA/LN')), equipo,
        matricula: mat?.matricula || '', matriculaEscrita: mat?.escrita || '', serie: serieEn(equipo),
        condicion: txt(c('TIPO CONDICION SEGURIDAD')), descripcion, labor: laborDe(descripcion),
        responsable: txt(c('RESPONSABLE ODT')), azt: txt(c('AZT EN SITIO')), jefe: txt(c('JEFE DE TRABAJO EN SITIO')),
      });
    }
  }
  // El número de ODT sale de la otra hoja: mismo día y subestación y misma descripción; si no, solo si es la única del día.
  for (const r of registros) {
    const dia = verif.filter((v) => !v.usada && v.fecha === r.fecha && v.se === r.subestacion);
    const v = dia.find((x) => x.desc === clave(r.descripcion)) || (dia.length === 1
      && registros.filter((x) => x.fecha === r.fecha && x.subestacion === r.subestacion).length === 1 ? dia[0] : null);
    if (v) { r.odt = v.odt; v.usada = true; }
  }
  return { version: VERSION_IZAJE, registros, odtSinFila: verif.filter((v) => !v.usada).map((v) => v.odt) };
}

const mesDe = (r) => (r.fecha ? r.fecha.slice(0, 7) : '');
const mesesEntre = (a, b) => {
  const out = []; let [y, m] = a.split('-').map(Number);
  while (out.length < 240) {
    const k = `${y}-${String(m).padStart(2, '0')}`; out.push(k);
    if (k >= b) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
};

/**
 * Une varias cargas (la MÁS NUEVA primero): cada archivo trae un periodo de un contratista, así que cargar el trimestre
 * siguiente no debe esconder el anterior. Por contratista y mes manda la carga más nueva que cubra ese mes (de su primer
 * a su último mes): volver a cargar un periodo corregido lo reemplaza entero. Una ODT nunca sale dos veces.
 */
export function unirCargasIzaje(cargas) {
  const cubierto = new Set(); const odts = new Set(); const registros = []; const usadas = []; const odtSinFila = new Set();
  for (const c of cargas || []) {
    const nuevos = new Set(); let n = 0;
    for (const e of new Set((c.registros || []).map((r) => r.empresa))) {
      const rs = c.registros.filter((r) => r.empresa === e);
      const ms = rs.map(mesDe).filter(Boolean).sort();
      if (ms.length) mesesEntre(ms[0], ms[ms.length - 1]).forEach((m) => nuevos.add(`${e}|${m}`));
      else nuevos.add(`${e}|`);
      for (const r of rs) {
        if (cubierto.has(`${e}|${mesDe(r)}`) || (r.odt && odts.has(r.odt))) continue;
        if (r.odt) odts.add(r.odt);
        registros.push(r); n++;
      }
    }
    nuevos.forEach((k) => cubierto.add(k));
    if (n) { usadas.push(c); (c.odtSinFila || []).forEach((o) => odtSinFila.add(o)); }
  }
  registros.sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9') || a.odt.localeCompare(b.odt));
  return { registros, usadas, odtSinFila: [...odtSinFila].filter((o) => !odts.has(o)) };
}

const contar = (arr, f) => { const m = new Map(); for (const r of arr) { const k = f(r); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
export const esEnTension = (r) => /TENSION|CALIENTE/.test(clave(r.condicion));
const diceConsignacion = (r) => /CONSIGNACION/.test(clave(r.tipoMantenimiento)) && !/^SIN /.test(clave(r.tipoMantenimiento));
export const esEmergencia = (r) => /EMERGENCIA/.test(clave(r.tipoMantenimiento)) || /EMERGENCIA|URGENTE/.test(clave(r.categoria));

export function resumirIzaje(libro) {
  const R = libro?.registros || [];
  const ms = R.map(mesDe).filter(Boolean).sort();
  const labores = [...LABORES.map(([n]) => n), LABOR_OTRA];
  const zonas = [...ZONAS, ...(R.some((r) => zonaDe(r) === 'SIN ZONA') ? ['SIN ZONA'] : [])];
  return {
    total: R.length,
    subestaciones: new Set(R.map((r) => r.subestacion).filter(Boolean)).size,
    horas: Math.round(R.reduce((a, r) => a + (r.horas || 0), 0) * 10) / 10,
    conConsignacion: R.filter((r) => r.consignacion).length,
    emergencias: R.filter(esEmergencia).length,
    enTension: R.filter(esEnTension).length,
    primera: R.map((r) => r.fecha).filter(Boolean).sort()[0] || null,
    ultima: R.map((r) => r.fecha).filter(Boolean).sort().pop() || null,
    empresas: contar(R, (r) => r.empresa || '—'),
    labores: labores.map((n) => [n, R.filter((r) => r.labor === n).length]).filter(([, n]) => n),
    porMes: ms.length ? mesesEntre(ms[0], ms[ms.length - 1]).slice(-12).map((m) => ({ mes: m, labores: Object.fromEntries(contar(R.filter((r) => mesDe(r) === m), (r) => r.labor)) })) : [],
    planeacion: contar(R, (r) => r.tipoMantenimiento || 'Sin dato'),
    porZona: zonas.map((z) => { const x = R.filter((r) => zonaDe(r) === z); return { zona: z, total: x.length, subestaciones: contar(x, (r) => r.subestacion || '—'), horas: Math.round(x.reduce((a, r) => a + (r.horas || 0), 0) * 10) / 10 }; }),
  };
}

export function avisosIzaje(libro) {
  const R = libro?.registros || []; const av = [];
  const id = (r) => (r.odt ? `ODT ${r.odt}` : `fila ${r.fila}`);
  const lista = (rs) => rs.map(id).join(', ');
  const sinOdt = R.filter((r) => !r.odt);
  if (sinOdt.length) av.push(`${sinOdt.length} operaciones sin número de ODT en la hoja de verificación: ${lista(sinOdt)}.`);
  if (libro?.odtSinFila?.length) av.push(`ODT de la hoja de verificación que no casan con ninguna fila de datos: ${libro.odtSinFila.join(', ')}.`);
  const rep = contar(R.filter((r) => r.odt), (r) => r.odt).filter(([, n]) => n > 1);
  if (rep.length) av.push(`ODT repetidas: ${rep.map(([o, n]) => `${o} (${n} veces)`).join(', ')}.`);
  const sinFecha = R.filter((r) => !r.fecha);
  if (sinFecha.length) av.push(`Sin una fecha de inicio legible: ${lista(sinFecha)}.`);
  const sinCons = R.filter((r) => diceConsignacion(r) && !r.consignacion);
  if (sinCons.length) av.push(`El tipo de mantenimiento dice que hubo consignación, pero el número está en 0 o vacío: ${lista(sinCons)}.`);
  const mva = R.filter((r) => { const a = mvaEn(r.elemento); const b = mvaEn(r.equipo); return a && b && a !== b && !/MOVIL/.test(clave(r.equipo)); });
  for (const r of mva) av.push(`${id(r)}: la bahía dice ${mvaEn(r.elemento)} MVA y el equipo dice ${mvaEn(r.equipo)} MVA.`);
  const mat = R.filter((r) => r.matricula && r.matriculaEscrita !== r.matricula);
  if (mat.length) av.push(`Matrícula escrita sin la barra (se muestra corregida): ${[...new Set(mat.map((r) => `${r.matriculaEscrita} → ${r.matricula}`))].join(', ')}.`);
  return av;
}
