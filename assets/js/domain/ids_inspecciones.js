// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — IDS: inspecciones documentadas de seguridad en trabajos (formato NT.00034.RH-SST-FO.02)
// Puro: sin DOM ni Firebase. Lee el texto POSICIONADO del PDF ({p, x, y, w, s}) y calcula los indicadores.
// El porcentaje del propio PDF cuenta «No Aplica» como cumplido y baja por las preguntas EN BLANCO; aquí van por separado:
//   · Diligenciamiento = respondidas / 85     · Conformidad = Sí / (Sí + No), sin la pregunta 1 (paralizar no es cumplir).
// Datos personales: del PDF NO se extraen cédulas, celulares ni nombres de personas.
// ══════════════════════════════════════════════════════════════
export const COL_IDS = 'ids_inspecciones';
export const TOTAL_PREGUNTAS = 85;

export const FRENTES = Object.freeze([
  ['CDM_G1', 'CDM G1'], ['TYS_G2', 'TYS G2'], ['TYS_G3', 'TYS G3'], ['MOTOTRANSPORTAMOS', 'Mototransportamos'],
  ['APPLUS_BRIGADA', 'Applus Brigada'], ['APPLUS_PREDICTIVO', 'Applus Predictivo'], ['UT_CIDET_CDM', 'UT CIDET-CDM'],
].map(([id, nombre]) => Object.freeze({ id, nombre })));
export const nombreFrente = (id) => FRENTES.find((f) => f.id === id)?.nombre || id;

export const GRUPOS = Object.freeze([
  ['Regla de oro', 2, 6], ['Procedimientos', 7, 15], ['Protección personal (EPP)', 16, 30], ['Equipos y herramientas', 31, 38],
  ['Condiciones de trabajo', 39, 43], ['Señalización', 44, 46], ['Riesgos y charla previa', 47, 49],
  ['Identificación y competencia', 50, 52], ['Vehículos', 53, 58], ['Primeros auxilios', 59, 63], ['Línea viva', 64, 70],
  ['Desplazamiento a pie', 71, 73], ['Espacios confinados', 74, 77], ['Tala y poda', 78, 85],
].map(([nombre, de, a]) => Object.freeze({ nombre, de, a })));

const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

export function frenteDe(texto) {
  const t = plano(texto);
  if (/CIDET/.test(t)) return 'UT_CIDET_CDM';
  if (/PREDICTIVO/.test(t)) return 'APPLUS_PREDICTIVO';
  if (/BRIGADA/.test(t)) return 'APPLUS_BRIGADA';
  if (/MOTOTRANSP/.test(t)) return 'MOTOTRANSPORTAMOS';
  if (/\bTYS\b/.test(t) && /\bG3\b/.test(t)) return 'TYS_G3';
  if (/\bTYS\b/.test(t) && /\bG2\b/.test(t)) return 'TYS_G2';
  if (/\bCDM\b/.test(t)) return 'CDM_G1';
  return '';
}
const ORDINALES = [/\bPRIMERA?\b/, /\bSEGUND[AO]\b/, /\bTERCERA?\b/, /\bCUART[AO]\b/];
export const trimestreDeTexto = (texto) => ORDINALES.findIndex((r) => r.test(plano(texto))) + 1;
export const trimestreDeFecha = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(f || '') ? Math.ceil(Number(f.slice(5, 7)) / 3) : 0);

/** '07:00 AM' → minutos del día; null si no se entiende. */
export function minutosDe(h) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP])\.?\s*M/i.exec(String(h || '').trim());
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) > 59) return null;
  return (Number(m[1]) % 12 + (m[3].toUpperCase() === 'P' ? 12 : 0)) * 60 + Number(m[2]);
}

// Columnas del formato (puntos): Nº < 50 · pregunta 50–222 · calificación 222–290 · condición/observación/soportes ≥ 290.
const Y_CABEZA = 690; const Y_PIE = 80;
const CAL = { SI: 'S', NO: 'N', 'NO APLICA': 'A' };
const CAMPOS = {
  'FECHA:': 'fecha', 'CONTRATO N°:': 'contrato', 'HORA INICIAL:': 'horaInicial', 'HORA FINAL:': 'horaFinal',
  'N° DEL TIPO DE ACTIVIDAD:': 'orden', 'DIRECCION DEL TRABAJO A REALIZAR:': 'lugar', 'MUNICIPIO/BARRIO:': 'municipio',
  'N° PERSONAS:': 'personas', 'N° PERSONAS (ALIADOS):': 'aliados',
};

/**
 * @param {Array<{p:number,x:number,y:number,w:number,s:string}>} textos  página desde 1; y crece hacia arriba
 * @param {string} archivo  nombre (y carpeta) del archivo: ayuda a saber el trimestre
 */
export function leerIds(textos, archivo = '') {
  const t = textos.filter((i) => String(i.s).trim()).map((i) => ({ ...i, s: String(i.s).replace(/\s+/g, ' ').trim() }));
  if (!t.some((i) => i.p === 1 && plano(i.s).includes('INSPECCION DOCUMENTADA'))) {
    throw new Error('No es una IDS (formato NT.00034.RH-SST-FO.02).');
  }
  const campos = {}; const obs = [];
  const resp = new Array(TOTAL_PREGUNTAS).fill('_'); const vistas = new Set(); let soportes = 0; let fin = false;
  const paginas = Math.max(...t.map((i) => i.p));
  for (let p = 1; p <= paginas && !fin; p += 1) {
    const pag = t.filter((i) => i.p === p && i.y < Y_CABEZA && i.y > Y_PIE);
    // La tabla final de categorías (MG/G/L) cierra el cuestionario.
    const cierre = pag.find((i) => plano(i.s) === 'CATEGORIA');
    const util = cierre ? pag.filter((i) => i.y > cierre.y + 4) : pag;
    fin = !!cierre;
    // El cuestionario empieza en la página 2, bajo «Responder SI o NO».
    const inicio = pag.find((i) => plano(i.s) === 'RESPONDER SI O NO');
    const ficha = p === 1 ? util : inicio ? util.filter((i) => i.y > inicio.y) : p === 2 ? util : [];
    const tabla = p === 1 ? [] : inicio ? util.filter((i) => i.y < inicio.y) : vistas.size ? util : [];

    const etiquetas = ficha.filter((i) => i.x < 100 && /:$/.test(i.s));
    for (const v of ficha.filter((i) => i.x >= 250 && i.x < 600)) {
      if (!etiquetas.length) break;
      const e = etiquetas.reduce((a, b) => (Math.abs(b.y - v.y) < Math.abs(a.y - v.y) ? b : a));
      const k = CAMPOS[plano(e.s).replace(/º/g, '°')];
      if (k && Math.abs(e.y - v.y) <= 30) (campos[k] ||= []).push(v);
    }
    if (p === 1) {
      const y = ficha.find((i) => plano(i.s) === 'OBSERVACION')?.y; const f = etiquetas.find((i) => /^N° IDS/.test(plano(i.s)))?.y;
      if (y && f) obs.push(...ficha.filter((i) => i.y < y - 2 && i.y > f + 2));
    }

    const enY = (y) => tabla.filter((i) => Math.abs(i.y - y) <= 3);
    const filas = tabla.filter((i) => i.x < 50 && i.x + i.w < 52 && /^\d{1,2}$/.test(i.s) && Number(i.s) >= 1 && Number(i.s) <= TOTAL_PREGUNTAS);
    for (const f of filas) {
      const n = Number(f.s); vistas.add(n);
      const cal = plano(enY(f.y).filter((i) => i.x >= 222 && i.x < 290).sort((a, b) => a.x - b.x).map((i) => i.s).join(' '));
      if (!cal) continue;
      if (!CAL[cal]) throw new Error(`Pregunta ${n}: respuesta no reconocida («${cal.slice(0, 20)}»).`);
      if (resp[n - 1] !== '_' && resp[n - 1] !== CAL[cal]) throw new Error(`Pregunta ${n}: dos respuestas distintas.`);
      resp[n - 1] = CAL[cal];
    }
    // Texto en condición/observación/soportes que no sea el encabezado ni la fila de totales; se asigna a su fila más cercana.
    const conTexto = new Set();
    for (const i of tabla.filter((x) => x.x >= 290)) {
      const linea = enY(i.y).map((x) => plano(x.s));
      if (linea.some((s) => s === 'SOPORTES' || s.startsWith('CUMPLIMIENTO GRUPO') || s.startsWith('TOTAL ITEMS'))) continue;
      if (filas.length) conTexto.add(filas.reduce((a, b) => (Math.abs(b.y - i.y) < Math.abs(a.y - i.y) ? b : a)).s);
    }
    soportes += conTexto.size;
  }
  const faltan = []; for (let n = 1; n <= TOTAL_PREGUNTAS; n += 1) if (!vistas.has(n)) faltan.push(n);
  if (faltan.length) throw new Error(`No se encontraron ${faltan.length} de las ${TOTAL_PREGUNTAS} preguntas (la primera: ${faltan[0]}). No se guarda.`);

  const val = (k) => (campos[k] || []).sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.s).join(' ').trim();
  const titulo = obs.sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.s).join(' ');
  const fecha = val('fecha');
  if (!trimestreDeFecha(fecha)) throw new Error('No se encontró la fecha de la inspección.');
  return {
    frente: frenteDe(titulo) || frenteDe(archivo),
    trimestre: trimestreDeTexto(titulo) || trimestreDeTexto(archivo) || trimestreDeFecha(fecha),
    anio: Number(fecha.slice(0, 4)), fecha,
    contrato: val('contrato').replace(/\D/g, '').slice(0, 20), orden: val('orden').slice(0, 40),
    lugar: val('lugar').slice(0, 200), municipio: val('municipio').slice(0, 120),
    personas: Number(val('personas') || val('aliados')) || 0,
    horaInicial: val('horaInicial').slice(0, 12), horaFinal: val('horaFinal').slice(0, 12),
    respuestas: resp.join(''), soportes,
  };
}

/** Solo la última carga de cada frente y trimestre (una IDS corregida se sube encima; la anterior se conserva). */
export function vigentes(lista) {
  const m = new Map(); const ms = (r) => r.cargadoEn?.toMillis?.() ?? Number(r.cargadoEn) ?? 0;
  for (const r of lista) {
    const k = `${r.anio}|${r.trimestre}|${r.frente}`; const a = m.get(k);
    if (!a || ms(r) > ms(a)) m.set(k, r);
  }
  return [...m.values()];
}

export const respondidas = (r) => TOTAL_PREGUNTAS - contar(r.respuestas, 1, TOTAL_PREGUNTAS)._;
export function contar(respuestas, de = 2, a = TOTAL_PREGUNTAS) {
  const c = { S: 0, N: 0, A: 0, _: 0 };
  for (let n = de; n <= a; n += 1) c[respuestas[n - 1]] += 1;
  return c;
}

/** Trimestres que ya se pueden exigir: todos en un año cerrado; hasta el actual en el año en curso. `hoy` = 'AAAA-MM-DD'. */
export function trimestresExigibles(anio, hoy) {
  const a = Number(hoy.slice(0, 4));
  return anio < a ? 4 : anio > a ? 0 : trimestreDeFecha(hoy);
}

/** @param {number} trimestre 0 = todo el año */
export function indicadores(lista, { anio, trimestre = 0, hoy }) {
  const L = vigentes(lista).filter((r) => r.anio === anio && (!trimestre || r.trimestre === trimestre));
  const suma = (de, a) => L.reduce((c, r) => { const x = contar(r.respuestas, de, a); for (const k in c) c[k] += x[k]; return c; }, { S: 0, N: 0, A: 0, _: 0 });
  const c = suma(2, TOTAL_PREGUNTAS); const resp = L.reduce((s, r) => s + respondidas(r), 0);
  const q = trimestresExigibles(anio, hoy);
  const exigibles = L.filter((r) => r.trimestre <= q).length;
  const programadas = FRENTES.length * (trimestre ? (trimestre <= q ? 1 : 0) : q);
  return {
    n: L.length, programadas, cubiertas: exigibles, respondidas: resp, preguntas: L.length * TOTAL_PREGUNTAS,
    completas: L.filter((r) => respondidas(r) === TOTAL_PREGUNTAS).length, si: c.S, no: c.N,
    soportes: L.reduce((s, r) => s + r.soportes, 0),
    grupos: GRUPOS.map((g) => { const x = suma(g.de, g.a); return { nombre: g.nombre, ...x, total: x.S + x.N + x.A + x._ }; }),
  };
}

/** '99,9 %': nunca redondea a 100 si falta algo. */
export function pct(a, b) {
  if (!b) return '—';
  if (a === b) return '100 %';
  return `${Math.min((100 * a) / b, 99.9).toFixed(1).replace('.', ',')} %`;
}

const dia = (f) => `${f.slice(8)}/${f.slice(5, 7)}`;
/** Lo que conviene revisar en los documentos. Solo señala: no corrige ni oculta nada. */
export function avisos(lista, { anio, hoy }) {
  const L = vigentes(lista).filter((r) => r.anio === anio).sort((a, b) => a.fecha.localeCompare(b.fecha)); const out = [];
  const nom = (r) => `${nombreFrente(r.frente)} T${r.trimestre}`; const q = trimestresExigibles(anio, hoy);
  const pon = (titulo, texto) => out.push({ titulo, texto });
  for (const f of FRENTES) {
    const suyas = L.filter((r) => r.frente === f.id); const hay = new Set(suyas.map((r) => r.trimestre));
    const faltan = [1, 2, 3, 4].filter((n) => n <= q && !hay.has(n));
    if (faltan.length) pon(f.nombre, `falta la IDS del trimestre ${faltan.join(' y ')}.`);
    const contratos = [...new Set(suyas.map((r) => r.contrato).filter(Boolean))];
    if (contratos.length > 1) pon(f.nombre, `trae números de contrato distintos: ${suyas.filter((r) => r.contrato).map((r) => `T${r.trimestre} ${r.contrato}`).join(', ')}.`);
  }
  for (const r of L) {
    if (!r.contrato) pon(nom(r), 'sin número de contrato.');
    if (trimestreDeFecha(r.fecha) !== r.trimestre) pon(nom(r), `la fecha (${dia(r.fecha)}) es del trimestre ${trimestreDeFecha(r.fecha)}.`);
    const a = minutosDe(r.horaInicial); const b = minutosDe(r.horaFinal);
    if (a != null && b != null && b <= a) pon(nom(r), `horas que no cuadran: de ${r.horaInicial} a ${r.horaFinal}.`);
    const no = []; for (let n = 2; n <= TOTAL_PREGUNTAS; n += 1) if (r.respuestas[n - 1] === 'N') no.push(n);
    if (r.respuestas[0] === 'S') pon(nom(r), 'marcó que fue necesario paralizar la actividad.');
    if (no.length) pon(nom(r), `${no.length} «No» (pregunta ${no.join(', ')})${r.soportes ? '' : ', sin observación ni acción registrada'}.`);
  }
  const porOrden = new Map(); for (const r of L) if (r.orden) porOrden.set(r.orden, [...(porOrden.get(r.orden) || []), r]);
  for (const [o, rs] of porOrden) if (rs.length > 1) pon(`Orden ${o}`, `repetida en ${rs.map((r) => `${nom(r)} (${dia(r.fecha)}, ${r.lugar})`).join(' y ')}.`);
  for (let i = 0; i < L.length; i += 1) for (let j = i + 1; j < L.length; j += 1) {
    const [x, y] = [L[i], L[j]]; if (x.fecha !== y.fecha || plano(x.lugar) === plano(y.lugar)) continue;
    const [a, b, c, d] = [x.horaInicial, x.horaFinal, y.horaInicial, y.horaFinal].map(minutosDe);
    if ([a, b, c, d].every((v) => v != null) && a < d && c < b) pon(`${nom(x)} y ${nom(y)}`, `mismo día (${dia(x.fecha)}) y horario cruzado en ${x.lugar} y ${y.lugar}.`);
  }
  return out;
}
