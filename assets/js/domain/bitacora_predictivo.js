// SGM · TRANSPOWER — Bitácora · MANTENIMIENTO PREDICTIVO · dominio puro (sin Firebase ni DOM; se prueba en Node).
// Lee el libro «BITACORA DE PREDICTIVO <año> - TRANSFORMADORES» del Ingeniero: hoja de PRUEBAS ELÉCTRICAS (con valor y
// resultado en OBSERVACIONES) y hoja de TERMOGRAFÍA (solo cobertura). Las hojas se reconocen por palabra clave del
// nombre («PRUEBA…», «TERMOGRAF…»), porque el libro trae erratas en los nombres. Reusa el lector de bitacora.js.
// Las pruebas y el resultado salen del TEXTO del Excel (palabras clave); el texto original se conserva siempre.
import { leerEjecucion, txt, MESES, DEPARTAMENTOS, esGenerico } from './bitacora.js';

export const COL_CARGAS_PRED = 'bitacora_predictivo_cargas';
export const VERSION_PREDICTIVO = 1;

const clave = (v) => txt(v).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Pruebas eléctricas que nombra una ACTIVIDAD (puede nombrar varias). Orden = orden de las gráficas. */
export const PRUEBAS = [
  ['Pruebas funcionales', /FUNCIONAL/],
  ['Aislamiento en DC', /AISLAMIENTO|AIS DC/],
  ['Espectroscopia dieléctrica', /ESPECTRO/],
  ['Bushings', /BUSHING/],
  ['DRM', /\bDRM\b|\bDMR\b/],
  ['SFRA', /SFRA/],
  ['TTR', /\bTTR\b/],
  ['Resistencia de devanados', /RESISTENCIA DE DEVANADO/],
  ['Factor de potencia / IC', /FACTOR DE POTENCIA|\bFP\b|\bIC\b/],
  ['Impedancia de cortocircuito', /IMPEDANCIA/],
];

export function pruebasDe(actividad) {
  const s = clave(actividad);
  const out = PRUEBAS.filter(([, re]) => re.test(s)).map(([n]) => n);
  return out.length ? out : ['Otra'];
}

export const RESULTADOS = ['Satisfactoria', 'Desfavorable', 'Por revisar', 'Sin resultado'];
/** Resultado de OBSERVACIONES: «Desfavorable» si dice desfavorable / no favorable; «Satisfactoria» si dice satisfactoria
 *  (con sus erratas: «Satifactoria», «Satisfacoria»); vacío → «Sin resultado»; otro texto → «Por revisar». */
export function resultadoDe(obs) {
  const s = clave(obs);
  if (!s) return 'Sin resultado';
  if (/DESFAVORABLE|NO FAVORABLE/.test(s)) return 'Desfavorable';
  if (/SATIS?FA/.test(s)) return 'Satisfactoria';
  return 'Por revisar';
}

/** Busca la hoja cuyo nombre casa con `re`. */
function hoja(hojas, re) {
  const n = Object.keys(hojas || {}).find((k) => re.test(clave(k)));
  return n ? { nombre: n, filas: hojas[n] } : null;
}

/** Libro predictivo → { version, hojaPruebas, hojaTermografia, pruebas[], termografias[] } (sin arreglos anidados, L-30). */
export function leerLibroPredictivo(hojas, desplazamientos = {}) {
  const hp = hoja(hojas, /PRUEBA/);
  const ht = hoja(hojas, /TERMOGRAF/);
  const pruebas = hp ? leerEjecucion(hp.filas, { desplazamiento: desplazamientos[hp.nombre] ?? 1 }).map((r) => ({
    ...r, resultado: resultadoDe(r.observaciones), pruebasTexto: pruebasDe(r.actividad).join(' · '),
  })) : [];
  const termografias = ht ? leerEjecucion(ht.filas, { desplazamiento: desplazamientos[ht.nombre] ?? 1 }) : [];
  // `familia` y `ratio/informe/ficha` vienen del lector común y no aplican aquí.
  const limpiar = (r) => { const { familia, ratio, informe, ficha, backlog, reemplazo, condicion, grupo, ...resto } = r; return resto; };
  return {
    version: VERSION_PREDICTIVO,
    hojaPruebas: hp?.nombre || '',
    hojaTermografia: ht?.nombre || '',
    pruebas: pruebas.map(limpiar),
    termografias: termografias.map(limpiar),
  };
}

const contar = (arr, f) => {
  const m = new Map();
  for (const x of arr) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
/** Forma habitual: T1-M/M-XXX · T1A-A/M-XXX · TPT1-XXX13.8 · KDR-04. */
export const FORMA_MATRICULA = /^(T\d+A?-[AM]\/M-[A-Z]{2,4}|TPT\d+-[A-Z]+[\d.]*|KDR-\d+)$/;
const esEquipo = (mat) => mat && !esGenerico(mat) && !/^(RESPALDO|BANCADA|MOVIL)$/i.test(mat);

/** Hallazgos desfavorables y lo que se hizo DESPUÉS al mismo equipo según la bitácora especializada (por matrícula). */
export function seguimientoDesfavorables(libroPred, libroEsp) {
  const esp = (libroEsp?.registros || []).filter((r) => r.matricula && r.fecha);
  return (libroPred?.pruebas || []).filter((r) => r.resultado === 'Desfavorable').map((r) => {
    const generico = !esEquipo(r.matricula);
    const despues = generico ? [] : esp.filter((e) => e.matricula === r.matricula && (!r.fecha || e.fecha >= r.fecha))
      .sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
    return {
      fila: r.fila, fecha: r.fecha, matricula: r.matricula, subestacion: r.subestacion, actividad: r.actividad,
      observaciones: r.observaciones, generico,
      intervenciones: despues.map((e) => ({ fecha: e.fecha, actividad: e.actividad, familia: e.familia, valor: e.valor })),
    };
  });
}

/** Agregados de la pantalla predictiva. */
export function resumirPredictivo(libro) {
  const P = libro?.pruebas || [];
  const T = libro?.termografias || [];
  const todos = [...P, ...T];
  const conValor = P.filter((r) => r.valor != null);
  const conResultado = P.filter((r) => r.resultado === 'Satisfactoria' || r.resultado === 'Desfavorable');
  const porMes = MESES.map((_, m) => ({ pruebas: P.filter((r) => r.mes === m).length, termografias: T.filter((r) => r.mes === m).length }));
  const tipos = new Map(PRUEBAS.map(([n]) => [n, 0]));
  for (const r of P) for (const n of pruebasDe(r.actividad)) tipos.set(n, (tipos.get(n) || 0) + 1);
  const equiposP = new Set(P.map((r) => r.matricula).filter(esEquipo));
  const equiposT = new Set(T.map((r) => r.matricula).filter(esEquipo));
  const repetidasT = contar(T.filter((r) => esEquipo(r.matricula)), (r) => r.matricula).filter(([, n]) => n > 1);
  return {
    pruebas: P.length,
    termografias: T.length,
    total: todos.length,
    equipos: new Set([...equiposP, ...equiposT]).size,
    equiposPruebas: equiposP.size,
    equiposTermografia: equiposT.size,
    genericos: todos.filter((r) => !esEquipo(r.matricula)).length,
    subestaciones: new Set(todos.map((r) => r.subestacion).filter(Boolean)).size,
    valorTotal: conValor.reduce((a, r) => a + r.valor, 0),
    conValor: conValor.length,
    valorPorMes: MESES.map((_, m) => conValor.filter((r) => r.mes === m).reduce((a, r) => a + r.valor, 0)),
    porMes,
    tiposPrueba: [...tipos.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]),
    resultados: RESULTADOS.map((k) => [k, P.filter((r) => r.resultado === k).length]),
    satisfactorias: P.filter((r) => r.resultado === 'Satisfactoria').length,
    desfavorables: P.filter((r) => r.resultado === 'Desfavorable').length,
    conResultado: conResultado.length,
    zonas: contar(todos, (r) => r.zona || '—'),
    departamentos: contar(todos, (r) => r.departamento || '—'),
    subestacionesTop: contar(todos, (r) => r.subestacion || '—').slice(0, 10),
    repetidasTermografia: repetidasT.slice(0, 10),
    tipos: contar(P, (r) => r.tipo || '—'),
    aliados: contar(todos, (r) => r.aliado || '—'),
  };
}

/** Lo que conviene corregir en el Excel predictivo. */
export function avisosPredictivo(libro) {
  const av = [];
  const hojas = [['Pruebas', libro?.pruebas || [], libro?.hojaPruebas], ['Termografía', libro?.termografias || [], libro?.hojaTermografia]];
  if (!libro?.hojaPruebas) av.push('No se encontró la hoja de pruebas eléctricas (su nombre debe decir «PRUEBA»).');
  if (!libro?.hojaTermografia) av.push('No se encontró la hoja de termografía (su nombre debe decir «TERMOGRAF»).');
  for (const [et, regs] of hojas) {
    const vistos = new Map();
    for (const r of regs) {
      const q = `${et} · fila ${r.fila}${r.matricula ? ` (${r.matricula})` : ''}`;
      if (!r.fecha && r.fechaTexto) av.push(`${q}: la fecha «${r.fechaTexto}» no es una fecha válida.`);
      else if (!r.fecha) av.push(`${q}: sin fecha.`);
      if (r.fecha && r.mes >= 0 && Number(r.fecha.slice(5, 7)) - 1 !== r.mes) av.push(`${q}: la FECHA es ${r.fecha} pero el MES dice ${r.mesTexto}.`);
      if (r.departamento && !DEPARTAMENTOS.includes(r.departamento)) {
        av.push(`${q}: DEPARTAMENTO = «${r.departamento}»${r.zona && DEPARTAMENTOS.includes(r.zona) ? ` y ZONA = «${r.zona}» (¿columnas cruzadas?)` : ', que no es un departamento'}.`);
      }
      if (et === 'Pruebas' && !r.aliado) av.push(`${q}: sin ALIADO ni tipo de orden.`);
      const k = `${r.matricula}|${r.fecha}`;
      if (esEquipo(r.matricula) && r.fecha) {
        if (vistos.has(k)) av.push(`${q}: mismo equipo y misma fecha que la fila ${vistos.get(k)} (¿repetido?).`);
        else vistos.set(k, r.fila);
      }
    }
    // Una subestación con dos departamentos distintos.
    const depsPorSE = new Map();
    for (const r of regs) if (r.subestacion && DEPARTAMENTOS.includes(r.departamento)) {
      const s = depsPorSE.get(r.subestacion) || new Set(); s.add(r.departamento); depsPorSE.set(r.subestacion, s);
    }
    for (const [se, s] of depsPorSE) if (s.size > 1) av.push(`${et}: la subestación ${se} aparece con departamentos distintos (${[...s].join(' y ')}).`);
    // Matrícula con forma rara (p. ej. «T1-A-A/M-TVJ») y una subestación con dos códigos distintos (p. ej. PTL y PLT).
    const raras = new Set();
    const codPorSE = new Map();
    for (const r of regs) {
      if (!esEquipo(r.matricula)) continue;
      if (!FORMA_MATRICULA.test(r.matricula)) raras.add(r.matricula);
      const m = r.matricula.match(/\/M-([A-Z]+)$/);
      if (m && r.subestacion) { const c = codPorSE.get(r.subestacion) || new Set(); c.add(m[1]); codPorSE.set(r.subestacion, c); }
    }
    for (const mat of raras) av.push(`${et}: la matrícula «${mat}» no tiene la forma habitual (T1-M/M-XXX, T1A-A/M-XXX…).`);
    const sePorMat = new Map();
    for (const r of regs) if (esEquipo(r.matricula) && r.subestacion) {
      const c = sePorMat.get(r.matricula) || new Set(); c.add(r.subestacion); sePorMat.set(r.matricula, c);
    }
    for (const [mat, c] of sePorMat) if (c.size > 1) av.push(`${et}: la matrícula ${mat} aparece en subestaciones distintas (${[...c].join(' y ')}).`);
    for (const [se, c] of codPorSE) if (c.size > 1) av.push(`${et}: la subestación ${se} aparece con códigos distintos en la matrícula (${[...c].join(', ')}); revisar si es el mismo equipo.`);
  }
  const P = libro?.pruebas || [];
  const sinRes = P.filter((r) => r.resultado === 'Sin resultado').length;
  if (sinRes) av.push(`Pruebas: ${sinRes} de ${P.length} sin resultado en OBSERVACIONES.`);
  const porRevisar = P.filter((r) => r.resultado === 'Por revisar');
  for (const r of porRevisar) av.push(`Pruebas · fila ${r.fila} (${r.matricula}): el resultado «${r.observaciones}» no dice si es satisfactorio o desfavorable.`);
  const sinValor = P.filter((r) => r.valor == null).length;
  if (sinValor) av.push(`Pruebas: VALOR vacío en ${sinValor} de ${P.length} registros.`);
  const sinNumero = P.filter((r) => !r.numero).length;
  if (sinNumero) av.push(`Pruebas: NUMERO (contrato u ODT) vacío en ${sinNumero} de ${P.length} registros.`);
  const T = libro?.termografias || [];
  if (T.length && T.every((r) => !r.observaciones)) av.push(`Termografía: los ${T.length} registros no traen hallazgo en OBSERVACIONES; solo se puede medir la cobertura.`);
  return av;
}

// ── Indicadores por zona, listado de equipos y texto de búsqueda (pedido del Ingeniero, 2026-12-21) ──

export const ZONAS = ['BOLIVAR', 'OCCIDENTE', 'ORIENTE'];
/** Zona del registro: la columna ZONA si es una zona; si no, DEPARTAMENTO cuando trae una zona (las dos columnas
 *  vienen cruzadas en algunas filas: DEPARTAMENTO «OCCIDENTE», ZONA «CORDOBA»); si ninguna, «SIN ZONA». */
export function zonaDe(r) {
  if (ZONAS.includes(r?.zona)) return r.zona;
  if (ZONAS.includes(r?.departamento)) return r.departamento;
  return 'SIN ZONA';
}

/** Indicadores por zona, en el orden de ZONAS (y «SIN ZONA» al final si hay). */
export function porZona(libro) {
  const P = libro?.pruebas || [];
  const T = libro?.termografias || [];
  const zonas = [...ZONAS, ...(P.concat(T).some((r) => zonaDe(r) === 'SIN ZONA') ? ['SIN ZONA'] : [])];
  return zonas.map((z) => {
    const p = P.filter((r) => zonaDe(r) === z);
    const t = T.filter((r) => zonaDe(r) === z);
    const conValor = p.filter((r) => r.valor != null);
    const sat = p.filter((r) => r.resultado === 'Satisfactoria').length;
    const desf = p.filter((r) => r.resultado === 'Desfavorable').length;
    return {
      zona: z,
      pruebas: p.length,
      termografias: t.length,
      equipos: new Set([...p, ...t].map((r) => r.matricula).filter(esEquipo)).size,
      subestaciones: new Set([...p, ...t].map((r) => r.subestacion).filter(Boolean)).size,
      valor: conValor.reduce((a, r) => a + r.valor, 0),
      satisfactorias: sat,
      desfavorables: desf,
      sinResultado: p.length - sat - desf,
      corregidas: [...p, ...t].filter((r) => !ZONAS.includes(r.zona) && ZONAS.includes(r.departamento)).length,
    };
  });
}

/** Clave del equipo en el listado: la matrícula; un respaldo, bancada o móvil se agrupa con su subestación. */
const claveEquipo = (r) => (esEquipo(r.matricula) ? r.matricula : `${r.matricula || '—'} · ${r.subestacion || '—'}`);
const ORDEN_RESULTADO = { Desfavorable: 0, 'Por revisar': 1, Satisfactoria: 2, 'Sin resultado': 3 };

/** Listado de equipos con el detalle de las pruebas que se les hicieron. Orden: zona, subestación, matrícula. */
export function equiposPredictivo(libro) {
  const m = new Map();
  const base = (r) => {
    const k = claveEquipo(r);
    if (!m.has(k)) {
      m.set(k, {
        clave: k, matricula: r.matricula, subestacion: r.subestacion, zona: zonaDe(r), kva: r.kva, generico: !esEquipo(r.matricula),
        pruebas: [], termografias: [], tipos: new Map(), valor: 0, fechas: [],
      });
    }
    const e = m.get(k);
    if (!e.kva && r.kva) e.kva = r.kva;
    if (r.fecha) e.fechas.push(r.fecha);
    return e;
  };
  for (const r of libro?.pruebas || []) {
    const e = base(r);
    e.pruebas.push({ fecha: r.fecha, actividad: r.actividad, resultado: r.resultado, observaciones: r.observaciones, valor: r.valor, tipo: r.tipo, numero: r.numero });
    for (const n of pruebasDe(r.actividad)) e.tipos.set(n, (e.tipos.get(n) || 0) + 1);
    e.valor += r.valor || 0;
  }
  for (const r of libro?.termografias || []) base(r).termografias.push({ fecha: r.fecha, tipo: r.tipo });
  const orden = (z) => { const i = ZONAS.indexOf(z); return i < 0 ? 9 : i; };
  return [...m.values()].map((e) => {
    const pr = [...e.pruebas].sort((a, b) => ((a.fecha || '') < (b.fecha || '') ? -1 : 1));
    const ultima = pr.length ? pr[pr.length - 1] : null;
    const peor = pr.length ? [...pr].sort((a, b) => ORDEN_RESULTADO[a.resultado] - ORDEN_RESULTADO[b.resultado])[0].resultado : null;
    const fechas = [...e.fechas].sort();
    return {
      ...e,
      pruebas: pr,
      tipos: PRUEBAS.map(([n]) => [n, e.tipos.get(n) || 0]).concat([['Otra', e.tipos.get('Otra') || 0]]).filter(([, c]) => c > 0),
      ultimoResultado: ultima?.resultado || null,
      peorResultado: peor,
      primera: fechas[0] || null,
      ultimaFecha: fechas[fechas.length - 1] || null,
    };
  }).sort((a, b) => orden(a.zona) - orden(b.zona) || a.subestacion.localeCompare(b.subestacion) || a.clave.localeCompare(b.clave));
}

/** Texto en el que busca el buscador: sin tildes y en minúsculas. */
export function normalizarBusqueda(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
/** ¿El registro (o equipo) casa con TODAS las palabras buscadas? `texto` ya normalizado. */
export function casaBusqueda(texto, consulta) {
  const q = normalizarBusqueda(consulta);
  if (!q) return true;
  return q.split(' ').every((w) => texto.includes(w));
}
