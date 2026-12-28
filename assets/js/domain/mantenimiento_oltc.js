// Mantenimiento OLTC (conmutadores bajo carga) · dominio puro, sin DOM ni Firebase.
// Lee el listado del Ingeniero («Listado OLTC….xlsx», un renglón por conmutador) y calcula los indicadores.
// Regla del propio listado (columna REQUIERE MANTENIMIENTO): 7 años o más desde la fabricación. Aquí el tiempo se cuenta con
// el año en curso, no con un año fijo, y un conmutador con mantenimiento registrado sale aparte: no se decide por él cuándo
// toca el siguiente.
export const COL_CARGAS_OLTC = 'oltc_listado_cargas';
export const COL_MANTENIMIENTOS_OLTC = 'oltc_mantenimientos';
export const TOPE_MANTENIMIENTOS = 500;
export const VERSION_OLTC = 1;
export const ANIOS_MANTENIMIENTO = 7;
export const ZONAS_OLTC = Object.freeze(['BOLIVAR', 'OCCIDENTE', 'ORIENTE']);
export const CONDICIONES = Object.freeze(['EN SERVICIO', 'RESPALDO', 'MOVIL', 'FUERA DE LA POSICION']);
export const ESTADOS = Object.freeze(['requiere', 'mantenido', 'reciente', 'sin-dato']);

const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const texto = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);

const COLUMNAS = {
  serie: 'SERIE', subestacion: 'SUBESTACION', zona: 'ZONA', matricula: 'MATRICULA', marca: 'MARCA', tipo: 'TIPO', conexion: 'CONEXION',
  ampacidad: 'AMPACIDAD (A)', posiciones: 'NUMERO DE POSICIONES', conmutacion: 'CONMUTACION', anio: 'ANO DE FABRICACION',
  requiere: 'REQUIERE MANTENIMIENTO', ultimo: 'ULTIMO MANTENIMIENTO', aliado: 'ALIADO EJECUTANTE', mando: 'ESTADO MANDO MOTOR',
  fotos: 'FOTOS', ingeniero: 'ING DE MANTENIMIENTO', operaciones: 'NUMERO DE OPERACIONES', condicion: 'CONDICION', observacion: 'OBSERVACION',
};
const OBLIGATORIAS = ['serie', 'subestacion', 'zona', 'matricula', 'anio', 'ultimo'];
const NUMERICAS = ['ampacidad', 'posiciones', 'operaciones'];

const numero = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = texto(v); if (!t) return null;
  const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : null;
};
const anioDe = (v) => {
  const n = numero(v); if (Number.isInteger(n) && n >= 1900 && n <= 2100) return n;
  const m = /\b(19|20)\d{2}\b/.exec(texto(v)); return m ? Number(m[0]) : null;
};
/** Una serie vacía o «POR CONFIRMAR» es una serie que falta. */
const serieDe = (v) => { const t = texto(v); return /^(POR CONFIRMAR|N\/?A|-+)$/.test(plano(t)) ? '' : t; };

/** Sin columna CONDICION (el listado original) sale de la matrícula: «BACK UP» = respaldo, «MOVIL …» = móvil. */
export function condicionDe(condicion, matricula) {
  const c = plano(condicion);
  if (CONDICIONES.includes(c)) return c;
  const m = plano(matricula);
  if (/BACK ?UP|RESPALDO/.test(`${c} ${m}`)) return 'RESPALDO';
  if (/MOVIL/.test(`${c} ${m}`)) return 'MOVIL';
  if (/FUERA|RETIRAD/.test(c)) return 'FUERA DE LA POSICION';
  return 'EN SERVICIO';
}

/** Hojas (filas `header:1` de SheetJS) → `{ version, hoja, registros }`. Usa la primera hoja con los encabezados del listado. */
export function leerListadoOltc(hojas, desplazamientos = {}) {
  for (const [hoja, filas] of Object.entries(hojas || {})) {
    for (let i = 0; i < Math.min((filas || []).length, 15); i += 1) {
      const cab = (filas[i] || []).map(plano);
      const idx = Object.fromEntries(Object.entries(COLUMNAS).map(([k, n]) => [k, cab.indexOf(n)]));
      if (OBLIGATORIAS.some((k) => idx[k] < 0)) continue;
      const registros = [];
      filas.slice(i + 1).forEach((f, j) => {
        const v = (k) => (idx[k] < 0 ? null : f?.[idx[k]]);
        if (!texto(v('serie')) && !texto(v('subestacion')) && !texto(v('matricula'))) return;
        const r = { fila: i + 1 + j + (desplazamientos[hoja] || 1) };
        for (const k of Object.keys(COLUMNAS)) r[k] = NUMERICAS.includes(k) ? numero(v(k)) : texto(v(k));
        r.serie = serieDe(v('serie')); r.zona = plano(v('zona')); r.requiere = plano(v('requiere'));
        r.conmutacion = plano(v('conmutacion')); r.mando = plano(v('mando'));
        r.anio = anioDe(v('anio')); r.ultimo = anioDe(v('ultimo'));
        r.condicion = condicionDe(v('condicion'), v('matricula'));
        registros.push(r);
      });
      return { version: VERSION_OLTC, hoja, registros };
    }
  }
  throw new Error('No se encontró el listado de OLTC: faltan los encabezados SERIE, SUBESTACION, ZONA, MATRICULA, AÑO DE FABRICACION o ULTIMO MANTENIMIENTO.');
}

/** 'mantenido' (tiene mantenimiento registrado) · 'sin-dato' (sin año) · 'requiere' (≥ 7 años) · 'reciente'. */
export function estadoDe(r, anioActual) {
  if (r.ultimo) return 'mantenido';
  if (!r.anio) return 'sin-dato';
  return anioActual - r.anio >= ANIOS_MANTENIMIENTO ? 'requiere' : 'reciente';
}

const contar = (lista, clave) => {
  const m = new Map(); for (const r of lista) { const k = clave(r); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'es'));
};
const porEstado = (lista, anio) => { const o = Object.fromEntries(ESTADOS.map((e) => [e, 0])); for (const r of lista) o[estadoDe(r, anio)] += 1; return o; };

// ── Mantenimientos registrados desde la página (`oltc_mantenimientos`) ──
export const TIPOS_MANTENIMIENTO = Object.freeze({ mantenimiento: 'Mantenimiento', mayor: 'Mantenimiento mayor', otro: 'Otro trabajo' });
/** «Otro trabajo» (p. ej. cambio del mando a motor) y lo anulado quedan a la vista pero no son el mantenimiento del conmutador. */
export const cuentaMantenimiento = (m) => !m.anulado && m.tipo !== 'otro';

/** El conmutador es su serie. Solo si a alguno le falta, se compara la posición (matrícula y subestación). */
export function esDelEquipo(m, r) {
  const e = m.equipo || {};
  if (e.serie && r.serie) return plano(e.serie) === plano(r.serie);
  return plano(e.matricula) === plano(r.matricula) && plano(e.subestacion) === plano(r.subestacion);
}

/** Une el listado del Excel con lo registrado: cada conmutador sale con su `historial` y con el último mantenimiento de las dos fuentes. */
export function aplicarMantenimientos(libro, mantenimientos = []) {
  const usados = new Set();
  const registros = (libro?.registros || []).map((r) => {
    const suyos = mantenimientos.filter((m) => esDelEquipo(m, r));
    suyos.forEach((m) => usados.add(m));
    const vivos = suyos.filter((m) => !m.anulado);
    const cuentan = vivos.filter(cuentaMantenimiento).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const historial = vivos.map((m) => ({ fecha: m.fecha, anio: Number(m.fecha.slice(0, 4)), tipo: m.tipo, aliado: m.aliado, ingeniero: m.ingeniero, numero: m.numero || '', observacion: m.observacion || '' }));
    // El Excel solo trae el año: si ese año ya está registrado con fecha, es el mismo mantenimiento.
    if (r.ultimo && !cuentan.some((m) => Number(m.fecha.slice(0, 4)) === r.ultimo)) {
      historial.push({ fecha: '', anio: r.ultimo, tipo: 'mantenimiento', aliado: r.aliado, ingeniero: r.ingeniero, numero: '', observacion: '' });
    }
    historial.sort((a, b) => b.anio - a.anio || b.fecha.localeCompare(a.fecha));
    const u = cuentan[0];
    if (!u || Number(u.fecha.slice(0, 4)) < (r.ultimo || 0)) return { ...r, historial };
    return { ...r, historial, ultimo: Number(u.fecha.slice(0, 4)), fechaUltimo: u.fecha, aliado: u.aliado, ingeniero: u.ingeniero };
  });
  return { ...libro, registros, sinEquipo: mantenimientos.filter((m) => !m.anulado && !usados.has(m)) };
}

/** Lo escrito en el formulario → `{ datos }` listo para guardar o `{ error }`. `hoy` = 'AAAA-MM-DD'. */
export function prepararMantenimiento(f, equipo, hoy, existentes = []) {
  if (!equipo) return { error: 'Elija el equipo.' };
  const fecha = texto(f.fecha); const d = new Date(`${fecha}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha || fecha < '1970-01-01') return { error: 'Escriba la fecha del mantenimiento.' };
  if (fecha > hoy) return { error: 'La fecha no puede ser posterior a hoy.' };
  // Como en el Excel (mayúsculas, sin tildes): así el mismo aliado o ingeniero no sale dos veces en los filtros.
  const aliado = plano(f.aliado).slice(0, 80); const ingeniero = plano(f.ingeniero).slice(0, 120);
  if (!aliado) return { error: 'Escriba el aliado ejecutante.' };
  if (!ingeniero) return { error: 'Escriba el ingeniero de mantenimiento.' };
  if (!Object.hasOwn(TIPOS_MANTENIMIENTO, f.tipo)) return { error: 'Elija el tipo de trabajo.' };
  if (existentes.some((m) => !m.anulado && m.fecha === fecha && m.tipo === f.tipo && esDelEquipo(m, equipo))) return { error: 'Ese equipo ya tiene registrado ese trabajo con esa fecha.' };
  return { datos: { version: VERSION_OLTC, equipo: { serie: equipo.serie || '', matricula: equipo.matricula || '', subestacion: equipo.subestacion || '' },
    fecha, aliado, ingeniero, tipo: f.tipo, numero: texto(f.numero).slice(0, 40), observacion: texto(f.observacion) } };
}

/** Los indicadores cuentan SOLO lo que está en servicio; respaldos, móviles y lo que salió de su posición van aparte. */
export function resumirOltc(libro, anioActual) {
  const todos = libro?.registros || [];
  const serv = todos.filter((r) => r.condicion === 'EN SERVICIO');
  const zonas = [...ZONAS_OLTC, ...new Set(serv.map((r) => r.zona).filter((z) => !ZONAS_OLTC.includes(z)))];
  const pendientes = serv.filter((r) => estadoDe(r, anioActual) === 'requiere')
    .sort((a, b) => a.anio - b.anio || a.subestacion.localeCompare(b.subestacion, 'es') || a.matricula.localeCompare(b.matricula, 'es'));
  return {
    total: todos.length, enServicio: serv.length,
    condiciones: Object.fromEntries(CONDICIONES.map((c) => [c, todos.filter((r) => r.condicion === c).length])),
    estados: porEstado(serv, anioActual),
    porZona: zonas.map((z) => { const l = serv.filter((r) => r.zona === z); return { zona: z, total: l.length, estados: porEstado(l, anioActual) }; }),
    conmutacion: contar(serv, (r) => r.conmutacion || 'SIN DATO'), marcas: contar(serv, (r) => r.marca || 'Sin dato'),
    mantenidosPorAnio: contar(serv, (r) => r.ultimo).sort((a, b) => a[0] - b[0]),
    aliados: contar(serv.filter((r) => r.ultimo), (r) => r.aliado || 'Sin dato'),
    pendientes,
    proximos: serv.filter((r) => estadoDe(r, anioActual) === 'reciente' && anioActual + 1 - r.anio >= ANIOS_MANTENIMIENTO),
    mandoMalo: todos.filter((r) => r.mando === 'NO OPERATIVO'),
  };
}

/** Filtros del listado: los dos calculados (estado, condición) y las columnas del Excel. */
export const FILTROS_OLTC = Object.freeze(['zona', 'estado', 'cond', 'subestacion', 'marca', 'tipo', 'conmutacion', 'conexion', 'ampacidad', 'posiciones',
  'anio', 'requiere', 'ultimo', 'aliado', 'ingeniero', 'mando', 'fotos', 'operaciones', 'observacion']);
export const SIN_DATO = '(sin dato)';

/** Valores de un conmutador en cada filtro. Son listas: uno que cumple 7 años el año entrante es «reciente» y también «proximo». */
export function valoresFiltro(r, anioActual) {
  const estado = estadoDe(r, anioActual);
  const o = {};
  for (const k of FILTROS_OLTC) o[k] = [r[k] == null || r[k] === '' ? SIN_DATO : String(r[k])];
  o.estado = estado === 'reciente' && anioActual + 1 - r.anio >= ANIOS_MANTENIMIENTO ? [estado, 'proximo'] : [estado];
  o.cond = r.condicion === 'EN SERVICIO' ? [r.condicion] : [r.condicion, 'FUERA'];
  o.observacion = [r.observacion ? 'Con observación' : 'Sin observación'];
  return o;
}

/** ¿Cumple TODOS los filtros puestos? `menos` = filtro que no se mira (para contar sus propias opciones). */
export const cumpleFiltros = (valores, filtros, menos) => FILTROS_OLTC.every((k) => k === menos || !filtros[k] || valores[k].includes(filtros[k]));

/** Cuántos quedarían con cada opción del filtro `k`, respetando los demás filtros puestos. */
export function contarOpciones(lista, filtros, k) {
  const m = new Map();
  for (const v of lista) if (cumpleFiltros(v, filtros, k)) for (const x of v[k]) m.set(x, (m.get(x) || 0) + 1);
  return m;
}

/** Lo que conviene revisar en el Excel. No corrige nada: lo dice. */
export function avisosOltc(libro) {
  const rs = libro?.registros || []; const serv = rs.filter((r) => r.condicion === 'EN SERVICIO'); const out = [];
  const lista = (l) => l.map((r) => `${r.matricula || 'sin matrícula'} (${r.subestacion})`).join(', ');
  const di = (l, uno, varios) => { if (l.length) out.push(`${l.length} ${l.length === 1 ? uno : varios}: ${lista(l)}.`); };
  di(serv.filter((r) => !r.serie), 'en servicio sin serie del OLTC', 'en servicio sin serie del OLTC');
  di(serv.filter((r) => !r.anio), 'en servicio sin año de fabricación', 'en servicio sin año de fabricación');
  di(rs.filter((r) => r.condicion === 'FUERA DE LA POSICION'), 'conmutador salió de su posición y falta confirmar dónde está', 'conmutadores salieron de su posición y falta confirmar dónde están');
  di(serv.filter((r) => r.ultimo && !r.fechaUltimo && r.requiere === 'SI'), 'tiene mantenimiento registrado y el Excel aún dice que lo requiere', 'tienen mantenimiento registrado y el Excel aún dice que lo requieren');
  di(serv.filter((r) => !r.ultimo && r.anio && !r.requiere), 'no tiene mantenimiento registrado y la columna REQUIERE MANTENIMIENTO está vacía', 'no tienen mantenimiento registrado y la columna REQUIERE MANTENIMIENTO está vacía');
  di(rs.filter((r) => !ZONAS_OLTC.includes(r.zona)), 'renglón con una zona que no es Bolívar, Occidente ni Oriente', 'renglones con una zona que no es Bolívar, Occidente ni Oriente');
  const huerf = libro?.sinEquipo || [];
  if (huerf.length) out.push(`${huerf.length} ${huerf.length === 1 ? 'mantenimiento registrado no tiene su equipo' : 'mantenimientos registrados no tienen su equipo'} en el listado cargado: ${huerf.map((m) => `${m.equipo?.matricula || 'sin matrícula'} (${m.equipo?.subestacion || '—'})`).join(', ')}.`);
  for (const [clave, nombre] of [['matricula', 'La matrícula'], ['serie', 'La serie']]) {
    const rep = contar(clave === 'matricula' ? serv : rs, (r) => r[clave]).filter(([, n]) => n > 1);
    for (const [k, n] of rep) out.push(`${nombre} ${k} está en ${n} renglones.`);
  }
  return out;
}
