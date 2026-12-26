// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Cómo se leen los rótulos de un informe · dominio puro
// ──────────────────────────────────────────────────────────────
// Cada laboratorio (y la IA que lo transcribe) escribe distinto la misma cosa:
// «tan_delta», «Factor de potencia», «H1-H0», «MT Fase A», «M Ω», «110/34.5 kV».
// Aquí, y SOLO aquí, se decide qué prueba es un bloque, qué fase, qué devanado, qué
// unidad y qué tensión. Había tres copias de «qué prueba es» y no coincidían: una
// capacitancia salía calificada como tan δ porque contiene «tan» (99 §285).
//
// Sin imports: lo usa todo el dominio. Funciones puras. node --test.
// ══════════════════════════════════════════════════════════════

/** Minúsculas, sin tildes y con guiones bajos como espacios. */
export const llano = (s) => String(s == null ? '' : s)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/º/g, '°').replace(/_+/g, ' ').trim();

const numero = (v) => {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return Number.isFinite(n) ? n : null;
};

/* ─── Qué prueba es ───────────────────────────────────────────── */

// Análisis del ACEITE (gases, fisicoquímicos, furanos…): no es una prueba eléctrica
// del transformador y no se califica con estos criterios.
export const ES_NO_ELECTRICA = /\bdga\b|gas(es)?\s*disuelt|cromatograf|aceite|fisicoquimic|\bfisico\b|furan|humedad.*papel|tension\s*interfacial|\bift\b|acidez/;

// Yugos, herrajes y bastidor (IEEE Tabla 9) también son «el núcleo», no un devanado.
const RE_NUCLEO = /nucle|yugo|herraje|(^|[^a-z])(core|clamps?|frame)([^a-z]|$)/;
// «tan», «tand», «tan δ», «tangente»… como palabra: «capaciTANcia» y «reacTANcia» no.
const RE_TAN = /(^|[^a-z])tan(d|g|gente|delta|gent)?([^a-z]|$)|factor\s*(de\s*)?(potencia|disipacion)|power\s*factor|(^|[^a-z])fp([^a-z]|$)/;
const RE_AISL = /aisl|insulation|megg|megado|(^|[^a-z])ir([^a-z]|$)/;
const RE_IP = /(^|[^a-z])(ip|pi|i\.\s?p|p\.\s?i)([^a-z]|$)|(^|[^a-z])ind(ices?)?([^a-z].*)?polariz|polarization index/;
const RE_DAR = /(^|[^a-z])(dar|iad)([^a-z]|$)|absor(cion|ption)/;

// En ORDEN: gana la primera. Lo específico va antes que lo general.
const FAMILIAS = [
  ['collar', /collar/],
  ['bushing', /bush|buje/],
  ['sfra', /sfra|respuesta en frecuencia|barrido de frecuencia/],
  ['dfr', /(^|[^a-z])(dfr|fds)([^a-z]|$)|espectroscop/],
  ['drm', /(^|[^a-z])drm([^a-z]|$)|resist\w*\s*dinamic|dynamic resist/],
  ['excitacion', /excit|magnetiz/],
  ['reactancia', /reactanc|^dispersion|leakage|(flujo|inductancia) de dispersion|impedancia.*(corto|dispers)|(^|[^a-z])(uk|zcc|ucc)([^a-z]|$)/],
  ['reactancia', /^(?!.*(caracteristic|entrada)).*(impedanc|(^|[^a-z])z\s*\(?%|%\s*z([^a-z]|$)|short.circuit)/],
  ['relacion', /(^|[^a-z])(relac|ttr([^a-z]|$)|turns? ratio)/],
  ['tand', RE_TAN],
  ['aislamiento', RE_AISL],
  ['aislamiento', RE_IP], // un bloque aparte de «IP» o «DAR/PI» es de aislamiento
  ['aislamiento', RE_DAR],
  // La de contactos, puesta a tierra o transición del conmutador no es de devanados.
  ['resistencia', /^(?!.*(contact|tierra|transicion|conmutacion)).*(resist|ohmic)/],
  ['drm', /oltc|conmutad|(^|[^a-z])ltc([^a-z]|$)/]
];

/**
 * Familia de la prueba de un bloque, o null si no es ninguna de las que tienen
 * criterio en NETA o IEEE. Manda la clave que puso la IA (`prueba`); el título se
 * usa si falta, o para afinar (el aislamiento DEL NÚCLEO no es el de devanados).
 * @param {string|object} prueba  clave de la prueba, o el bloque entero
 * @param {string} [titulo]
 * @returns {string|null}
 */
export function familiaPrueba(prueba, titulo = '') {
  if (prueba && typeof prueba === 'object') {
    const f = familiaPrueba(prueba.prueba, prueba.titulo);
    // «Aislamiento del transformador y núcleo»: si alguna lectura es de un devanado, el
    // bloque es de aislamiento y la fila del núcleo se separa después.
    const conDevanado = () => (prueba.series || []).some((s) => s && [s.nombre,
      ...(s.puntos || []).map((q) => (q && typeof q.x === 'string' ? q.x : ''))].some(devanadoDe));
    return f === 'nucleo' && !RE_NUCLEO.test(llano(prueba.prueba)) && conDevanado() ? 'aislamiento' : f;
  }
  const p = llano(prueba), t = llano(titulo);
  const texto = p || t;
  const hallada = FAMILIAS.find(([, re]) => re.test(texto));
  const f = hallada ? hallada[0] : null;
  if (f !== 'dfr' && ES_NO_ELECTRICA.test(texto)) return null;
  const todo = `${p} ${t}`;
  if (f === 'reactancia' && /secuencia|homopolar|transferencia/.test(todo)) return null;
  // El factor de potencia del ACEITE (ASTM D924) no es el del aislamiento, ni la
  // resistencia de unos contactos es la de un devanado.
  const deDevanado = /devan|arroll|aislamiento|seccion/.test(t);
  if ((f === 'tand' || f === 'resistencia') && !deDevanado
    && /del aceite|aceite (dielectric|aislante|mineral)|d\s*-?\s*924|oil power factor/.test(t)) return null;
  if (f === 'resistencia' && !deDevanado && /contacto|transicion|puesta a tierra/.test(t)) return null;
  // Aislamiento del núcleo: tiene su propio criterio (NETA D.11, IEEE Tabla 9).
  const nucleo = RE_NUCLEO.test(todo) && !/devan|arroll/.test(todo) && !devanadoDe(todo);
  if (nucleo && (f === 'aislamiento' || f === 'resistencia')) return 'nucleo';
  if (nucleo && !f && (/^(nucleo|core)$/.test(texto) || /resist|tierra|tanque/.test(todo))) return 'nucleo';
  // «factor_potencia» con título «Factor de potencia de bujes C1».
  if (f === 'tand' && /buje|bushing/.test(t) && !/devan|transform/.test(t)) return 'bushing';
  // «collar_bujes» con título «Factor de potencia de bujes (C1)»: no hubo collar.
  if (f === 'collar' && !/collar/.test(t) && /buje|bushing/.test(t) && RE_TAN.test(t)) return 'bushing';
  return f;
}

/** La fila o la serie es la del núcleo a tierra («AT – núcleo» es de un devanado). */
export const esNucleo = (rotulo) => RE_NUCLEO.test(llano(rotulo)) && !devanadoDe(rotulo);

/* ─── Índices de aislamiento (no son ohmios) ──────────────────── */
/** Índice de polarización (R 10 min / R 1 min). Una «corriente de polarización» no lo es. */
export const esIP = (rotulo) => { const r = llano(rotulo); return RE_IP.test(r) && !RE_DAR.test(r); };
// «IA» (índice de absorción) solo vale como rótulo entero: suelto podría ser otra cosa.
export const esDAR = (rotulo) => { const r = llano(rotulo); return RE_DAR.test(r) || /^i\.?\s?a\.?$/.test(r); };

/* ─── Fase y devanado ─────────────────────────────────────────── */
const FASE = { A: 'A', B: 'B', C: 'C', R: 'A', S: 'B', T: 'C', U: 'A', V: 'B', W: 'C', 1: 'A', 2: 'B', 3: 'C' };
const sinTildes = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—−]/g, '-').trim();

/**
 * Par de fases o de terminales distintos («H1-H2», «r-s», «AB»): es una medida ENTRE
 * dos fases (conexión en delta), no la de una fase. Devuelve su clave o null.
 */
export function parDe(rotulo) {
  const t = sinTildes(rotulo);
  let m = t.match(/(?:^|[^A-Za-z0-9])([HXY])([123])\s*-?\s*\1([123])(?![0-9])/i);
  if (m && m[2] !== m[3]) return `${m[1]}${m[2]}${m[3]}`.toUpperCase();
  m = t.match(/(?:^|[^A-Za-z0-9])([ABCRSTUVW])\s*-\s*([ABCRSTUVW])(?![A-Za-z0-9])/i);
  if (m && m[1].toUpperCase() !== m[2].toUpperCase()) return `${m[1]}${m[2]}`.toUpperCase();
  m = t.match(/(?:^|[^A-Za-z0-9])[1-4]([UVW])[12]?\s*-\s*[1-4]?([UVW])[12]?(?![A-Za-z0-9])/i); // «1U-1V» (IEC)
  if (m && m[1].toUpperCase() !== m[2].toUpperCase()) return `${m[1]}${m[2]}`.toUpperCase();
  m = t.match(/(?:^|[^A-Za-z0-9])(AB|BC|CA|AC|BA|CB)(?![A-Za-z0-9])/);
  return m ? m[1] : null;
}

/** Fase A/B/C de un rótulo («Fase A», «MT-B», «H1-H0», «X0X3», «r-n», «1U», «2V-2N»…), o null. */
export function faseDe(rotulo) {
  const t = sinTildes(rotulo).replace(/(\d+([.,]\d+)?\s*)?[°º]\s*C(?![A-Za-z])/g, ' ').trim();
  if (!t) return null;
  let m = t.match(/(?:^|[^A-Za-z])(?:fase|phase|ph)\s*[-:._]?\s*([ABCRSTUVW123])(?![A-Za-z0-9])/i);
  if (m && !parDe(t)) return FASE[m[1].toUpperCase()];
  if (parDe(t)) return null;
  m = t.match(/(?:^|[^A-Za-z0-9])[HXY]([0123])(?:\s*-?\s*(?:[HXY]?([0123])|P?N))?(?![0-9])/i);
  if (m) return FASE[m[1] !== '0' ? m[1] : m[2]] || null;
  if (/^[abcrstuvw]$/i.test(t)) return FASE[t.toUpperCase()];
  m = t.match(/^([RSTUVW])\s*-?\s*N$/i)
    || t.match(/(?:^|[^A-Za-z0-9])([ABCRSTUVW])\s*-\s*P?N(?![A-Za-z0-9])/i)
    || t.match(/(?:^|[^A-Za-z0-9])[1-4]([UVW])[12]?(?:\s*-\s*[1-4]?(?:P?N|[UVW][12]?))?(?![A-Za-z0-9])/i) // bornes IEC
    || t.match(/(?:^|[^A-Za-z0-9])(?:AT|MT|BT|HV|LV)\s*[-:·]?\s*([UVW])(?![A-Za-z0-9])/); // «AT-T» es a tierra, no la fase T
  if (m) return FASE[m[1].toUpperCase()];
  // Letra suelta en MAYÚSCULA: la «a» minúscula es una preposición, y «(A)» amperios.
  m = t.replace(/\([^)]*\)/g, ' ').match(/(?:^|[^A-Za-z0-9])([ABC])(?:\s*-?\s*N)?(?![A-Za-z0-9])/);
  return m ? m[1] : null;
}

const DEV_PALABRA = { at: 'AT', hv: 'AT', alta: 'AT', primario: 'AT', mt: 'MT', media: 'MT', secundario: 'MT', bt: 'BT', lv: 'BT', baja: 'BT', terciario: 'BT', terc: 'BT' };
const DEV_BORNE = { h: 'AT', x: 'MT', y: 'BT', 1: 'AT', 2: 'MT', 3: 'BT' };

/** Devanado(s) de un rótulo: 'AT', 'MT', 'BT', 'AT/MT'… o '' si no lo dice. */
export function devanadoDe(rotulo) {
  const t = llano(rotulo);
  const unicos = (a) => [...new Set(a)].join('/');
  const palabras = [...t.matchAll(/(?:^|[^a-z0-9])(at|hv|alta|primario|mt|media|secundario|bt|lv|baja|terciario|terc)(?![a-z0-9])/g)].map((m) => DEV_PALABRA[m[1]]);
  if (palabras.length) return unicos(palabras);
  const bornes = [...t.matchAll(/(?:^|[^a-z0-9])([hxy])\d/g)].map((m) => DEV_BORNE[m[1]]);
  if (bornes.length) return unicos(bornes);
  const iec = [...t.matchAll(/(?:^|[^a-z0-9])([123])[uvw][12]?(?![a-z0-9])/g)].map((m) => DEV_BORNE[m[1]]);
  if (iec.length) return unicos(iec);
  return /^[hxy]$/.test(t) ? DEV_BORNE[t] : '';
}

/**
 * Lo que queda de un rótulo al quitarle la fase y el devanado (toma, tensión…). El dígito
 * de un borne IEC se conserva como «dev1»: 1U y 2U son devanados distintos.
 */
export function restoDe(rotulo) {
  // «AB», «BC», «CA» pegados son un par de fases, igual que «A-B» (los mismos que ve `parDe`).
  return llano(sinTildes(rotulo).replace(/(^|[^A-Za-z0-9])(?:(?:[Ff]ase|FASE)s?\s*[-:.]?\s*)?(?:AB|BC|CA|AC|BA|CB)(?![A-Za-z0-9])/g, '$1 '))
    .replace(/(fase|phase|ph)\s*[-:.]?\s*[abcrstuvw123](?![a-z0-9])/g, ' ')
    .replace(/(^|[^a-z0-9])[hxy]\d(\s*-?\s*([hxy]?\d|p?n))?(?![a-z0-9])/g, ' ')
    .replace(/(^|[^a-z0-9])(at|hv|alta|primario|mt|media|secundario|bt|lv|baja|terciario|terc)(?![a-z0-9])/g, ' ')
    .replace(/(^|[^a-z0-9])([1-4])[uvw][12]?(\s*-\s*[1-4]?(p?n|[uvw][12]?))?(?![a-z0-9])/g, '$1dev$2 ')
    .replace(/(^|[^a-z0-9])[abcrstuvw](\s*-\s*([abcrstuvw]|p?n))?(?![a-z0-9])/g, ' ')
    .replace(/[^a-z0-9.%]+/g, ' ').trim();
}

/* ─── ¿Es una medida de HOY? ──────────────────────────────────── */
// Un informe trae al lado de su lectura el factor de corrección, el límite de la norma y el
// valor de fábrica o del ensayo anterior. Nada de eso califica al equipo de hoy, y se
// decide aquí para TODAS las pruebas (99 §285).

const RE_FACTOR_CORR = /(?<!(power|dissipation)\s*)(fact\w*|coef\w*|(^|[^a-z])[fk])\.?\s*(de\s*)?(corr(?!eg|ected)|temp)|corr\w*\.?\s*(fa?ct|coef)|^(fact\w*|coef\w*|f\.?\s?c|[fk])\.?\s*(k\s*)?\(?\s*(a\s*)?20\s*°?\s*c\s*\)?$|^correccion$/;
// «R × factor de corrección», «R corregida con factor de temp.»: la lectura ya multiplicada.
const RE_YA_CORREGIDA = /(×|\*|(^|[^a-z])x)\s*f|con (el )?fact|corregid\w* [^a-z]*(con |por )?(el )?(fact|coef)/;
/** «Factor de corrección», «Coeficiente a 20 °C», «Corr Fctr» (Doble): multiplica a la lectura, no es una. */
export const esFactorCorr = (rotulo) => { const t = llano(rotulo); return RE_FACTOR_CORR.test(t) && !RE_YA_CORREGIDA.test(t); };

const RE_LIMITE = /limite|(^|[^a-z])lim([^a-z]|$)|criterio|admisib|permi[ts]|permisib|toleran|acepta(?!cion)|(valor|nivel|rango|umbral|parametro|referencia|min\w*|max\w*)(es)?\.? (\w+\.? )?de aceptacion|^aceptacion(?!.*(19|20)\d\d)|aceptacion \(?(segun |norma )*(neta|ieee|ansi|norma)|requerid|((?<!\d\s*)(?<![a-z])(max|min)\w*|valor|referencia|ref|guia|recomendad[oa])\.?\s*\(?\s*(segun |por |norma )*(neta|ieee|ansi|norma)([^a-z]|$)|^(norma|neta|ieee|ansi|protocolo)([^a-z]|$)/;
// «Máx.» y «mín.» pueden ser el límite o la peor lectura («1 min» es un minuto).
const RE_EXTREMO = /(^|[^a-z])max([^a-z]|$)|maxim|(?<!\d\s*)(^|[^a-z0-9])min([^a-z]|$)|minim/;
const RE_MEDIDO = /medid|obtenid|measured/;
// «FP a 20 °C (máx. 0.5 %)», «R 1 min (criterio ≥ 5 GΩ)»: la nota con la cifra del criterio no
// convierte a la lectura en el límite.
export const sinNota = (t) => (/neta|ieee|norma|referencia|recomendad|tabla|especificad|exigid/.test(t.replace(/\([^)]*\)/g, ' ')) ? t : quitaNota(t));
const quitaNota = (t) => t.replace(/\(([^)]*)\)/g, (todo, d) => (/\d/.test(d.replace(/20\s*°?\s*c(?![a-z])|c57[\d.-]*|(19|20)\d\d/g, '')) && (RE_LIMITE.test(d) || RE_EXTREMO.test(d)) ? ' ' : todo));
/** Es el límite que pide la norma, no una lectura. */
export const esLimiteNorma = (rotulo) => { const t = sinNota(llano(rotulo)); return RE_LIMITE.test(t) && !RE_MEDIDO.test(t); };
/** Es un límite, o un máximo o mínimo que podría serlo. */
export const esTope = (rotulo) => { const t = sinNota(llano(rotulo)); return (RE_LIMITE.test(t) || RE_EXTREMO.test(t)) && !RE_MEDIDO.test(t); };

/**
 * «Tan δ (%) – límite 0.5 %» es la lectura con la CIFRA de su criterio detrás («– límite NETA»,
 * sin cifra, es la columna del límite), y «Protocolo Siemens» puede ser el informe entero.
 */
export const valeSiEsUnica = (rotulo) => {
  const t = llano(rotulo), m = t.match(RE_LIMITE);
  return !!m && (/^protocolo/.test(t) || (m.index > 0 && /\d/.test(t.slice(m.index)) && /[-–—,;:([]\s*(\w+\.?\s*){0,2}$/.test(t.slice(0, m.index + 1))));
};
/** La lectura con su criterio escrito detrás: «Tan δ C1 (%) – límite 0.7 %». */
export const citaSuCriterio = (rotulo) => valeSiEsUnica(rotulo) && !/^protocolo/.test(llano(rotulo));

/**
 * ¿La serie repite en todos sus puntos la cifra que cita su rótulo? «Límite 0.5 %» con todo en
 * 0.5 es la columna del límite; con otros valores, la lectura. Aquí el dato desempata al rótulo.
 */
export const repiteSuCriterio = (s) => {
  const t = llano(s && s.nombre), i = Math.min(...[RE_LIMITE, RE_EXTREMO].map((re) => t.search(re)).filter((x) => x >= 0));
  if (!Number.isFinite(i)) return false;
  const cifras = (t.slice(i).replace(/20\s*°?\s*c(?![a-z])|c57[\d.-]*|(19|20)\d\d/g, ' ').match(/\d+(?:[.,]\d+)?/g) || []).map(numero);
  const ys = ((s && s.puntos) || []).map((p) => numero(p && p.y)).filter((y) => y != null);
  return ys.length > 0 && cifras.length > 0 && ys.every((y) => cifras.some((c) => [1, 1000, 0.001].some((f) => Math.abs(y - c * f) <= 1e-9 * Math.max(1, y))));
};
/** Las series sin las columnas del límite de la norma, que nunca reemplazan a una lectura, sea de cuando sea. */
export const sinLimites = (series) => {
  const lecturas = series.filter((s) => (!esLimiteNorma(s && s.nombre) || valeSiEsUnica(s && s.nombre)) && !(series.length > 1 && repiteSuCriterio(s)));
  const otras = lecturas.filter((s) => !/^protocolo/.test(llano(s && s.nombre)));
  return otras.length ? otras : lecturas;
};

// «TAP inicial» o «tensión inicial» es un punto de la misma prueba, no un ensayo anterior.
const RE_PUNTO_INICIAL = /(tap|toma|posicion|pos|derivacion|tension|voltaje)\.?\s*((no?\.?|n°|#)?\s*\d+\w?)?\s*\(?\s*inicial/g;
// Otra época u otra fuente que `deOtroEnsayo` no puede dar por vieja si va sola («prueba de
// puesta en servicio» puede ser la de hoy), pero que no corrige la lectura que tiene al lado.
export const deOtraFuente = (rotulo) => /(?<!temp\w*\.? (de )?)referencia|reference|baseline|linea base|garantiz|guarant|esperad|expected|diseno|tipic|promedio|average|puesta en servicio|recepcion|ultimo ensayo|rutina|routine|certificad|antes del? /.test(sinNota(llano(rotulo)));
export const esPrevio = (rotulo) => /anterior|previ[oa]|previous|historic|(^|[^a-z])inicial/.test(llano(rotulo).replace(RE_PUNTO_INICIAL, ' '));
// El año de una norma («C57.152-2013») no es el de un ensayo, ni «2000 V» es un año.
const RE_CITA = /(?:ieee|ansi|neta|ats|mts|astm|iec|ntc|c57|std)[^()·;,]*/g;
const RE_ANO = /(?<![\d.,])(?:19|20)\d\d(?![\d.,]*\d|\s*(?:k?va?|v(?:ac|dc|ca|cc|cd|rms|olts?|oltios?)|pf|ma|m?w|hz)(?![a-z])(?!\s*\d+(?:[.,]\d+)?\s*k?v))/g;
/** Los años que nombra un rótulo. */
export const anosDe = (rotulo) => (llano(rotulo).replace(RE_CITA, ' ')
  .replace(/((?:^|[^\d.])\d{1,2}\.\d{1,2}|[a-z]{3,})\.(?=(?:19|20)\d\d(?!\d))/g, '$1 ') // 15.03.2019, mar.2019
  .match(RE_ANO) || []).map(Number);
/** El rótulo es de fábrica, de un ensayo anterior o de un año anterior al del informe. */
export function deOtroEnsayo(rotulo, ano) {
  const t = llano(rotulo);
  const u = t.replace(/previ[oa]s? a(l| (la|las|los|su|energiz\w*|puesta))(?![a-z])|(curva|tabla)s? (de correccion )?de fabrica(?![a-z])/g, ' ');
  if (esPrevio(u) || /fabrica(?![a-z])|factory|(^|[^a-z])fat([^a-z]|$)/.test(u)) return true;
  const anos = anosDe(t);
  return numero(ano) != null && anos.length > 0 && anos.every((a) => a < numero(ano));
}

// Las tres series «Inicial / Nominal / Final», a secas, son las tomas del cambiador; si el eje
// ya es la toma, o la prueba no se hace por toma, son el antes, la placa y el después.
const sinTomas = (series, bloque) => {
  const hay = (re) => series.some((s) => re.test(llano(s && s.nombre).replace(/\([^)]*\)/g, ' ').trim()));
  const porToma = !['reactancia', 'tand', 'bushing', 'collar'].includes(familiaPrueba(bloque)) && !/(^|[^a-z])(taps?|tomas?|deriv\w*|posic\w*)([^a-z]|$)/.test(llano(bloque && bloque.eje_x));
  return porToma && hay(/^(nominal|central)$/) && hay(/^final$/) ? (r) => llano(r).replace(/inicial/g, ' ') : (r) => r;
};

/**
 * De las series medidas de un bloque, los puntos que califican al equipo de HOY: la de
 * fábrica o de otro ensayo cede donde ya hay lectura de hoy (se dibuja igual). Si el
 * bloque solo trae de esas, cuentan. Los puntos son los mismos objetos, sin copiar.
 */
export function seriesDeHoy(bloque, medidas = (bloque && bloque.series) || []) {
  const ano = numero(bloque && bloque.informe && bloque.informe.ano);
  // Eje de años: en la misma serie, cada punto es un ensayo distinto.
  const porAno = /(^|[^a-z])(anos?|fechas?|years?|date)([^a-z]|$)/.test(llano(bloque && bloque.eje_x));
  const rotulo = sinTomas((bloque && bloque.series) || medidas, bloque);
  const vieja = (s, p) => deOtroEnsayo(rotulo(s && s.nombre), ano) || (porAno && deOtroEnsayo(p.x, ano));
  const fila = (s, p) => (porAno ? llano(s && s.nombre) : llano(p.x));
  const puntos = (s) => ((s && s.puntos) || []).filter(Boolean);
  if (!medidas.some((s) => puntos(s).some((p) => vieja(s, p)))) return medidas;
  const deHoy = new Set(medidas.flatMap((s) => puntos(s).filter((p) => numero(p.y) != null && !vieja(s, p)).map((p) => fila(s, p))));
  return medidas.map((s) => ({ ...s, puntos: puntos(s).filter((p) => !vieja(s, p) || !deHoy.has(fila(s, p))) })).filter((s) => s.puntos.length);
}

// Lo que acompaña a una medida, salvo en la prueba que mide justo eso.
const AJENAS = /^(temp|humedad|tension|voltaje|corriente|perdida|watt|cap|(valor )?minim|promedio)|\((°\s*c|[kmµμu]?[av]|w|pf)\)/;
const PROPIAS = { collar: /^(perdida|watt)|\(w\)/, excitacion: /^corriente|\([mµμu]?a\)/, capacitancia: /^cap|\(pf\)/, reactancia: /cort|imped|%/ };

/**
 * Las columnas y series de un bloque que NO se toman como medida de hoy por lo que dice su
 * rótulo. La tarjeta las nombra: si un rótulo raro se interpreta mal, se ve.
 */
export function noSonDeHoy(bloque) {
  const ano = numero(bloque && bloque.informe && bloque.informe.ano);
  const series = ((bloque && bloque.series) || []).filter((s) => s && s.nombre && (s.puntos || []).length);
  // «Límite NETA» y «Factor de corrección» se explican solos; «Protocolo», «Factor a 20 °C» o
  // «FP máx. corregido a 20 °C» se pudieron interpretar mal.
  const familia = familiaPrueba(bloque), buje = familia === 'bushing', rotulo = sinTomas(series, bloque);
  const aparte = (r) => { const t = llano(r); return deOtroEnsayo(rotulo(r), ano) || (esLimiteNorma(r) && (t.search(RE_LIMITE) > 0 || /^protocolo/.test(t)))
    || (esFactorCorr(r) && !/corr/.test(t)) || (esTope(r) && !esLimiteNorma(r) && (buje || /corr|20\s*°/.test(t))); };
  const acompana = (r) => { const t = llano(r); return esIP(r) || esDAR(r) || /^limite|placa|nominal/.test(t) || (esLimiteNorma(r) && !valeSiEsUnica(r)) || (esFactorCorr(r) && /corr/.test(t))
    || (AJENAS.test(t) && !(PROPIAS[familia] && PROPIAS[familia].test(t))) || (familia === 'aislamiento' && minutosDe(r) != null && Math.abs(minutosDe(r) - 1) >= 0.05); };
  const medibles = series.filter((s) => !acompana(s.nombre));
  const cuentan = new Set(seriesDeHoy(bloque, sinLimites(medibles.filter((s) => !esFactorCorr(s.nombre)))).map((s) => String(s.nombre)));
  const lecturas = medibles.map((s) => String(s.nombre));
  // Un «máx.» corregido se nombra siempre: cuenta como lectura, pero no como la corregida.
  const deSerie = lecturas.filter((r) => aparte(r) && (!cuentan.has(r) || (lecturas.length > 1 && esTope(r) && !esLimiteNorma(r) && !deOtroEnsayo(rotulo(r), ano))));
  const columnas = series.flatMap((s) => s.puntos.flatMap((p) => Object.keys((p && p.extra) || {})))
    .filter((k) => (aparte(k) || (deOtraFuente(k) && /corr|20\s*°/.test(llano(k)))) && !esIP(k) && !esDAR(k) && !/dif|desv|error|delta|placa|teoric|calculad/.test(llano(k)));
  // Un bloque que solo trae la columna del límite queda sin dato: también se dice.
  const soloLimite = medibles.length || familia === 'relacion' ? [] : series.map((s) => String(s.nombre)).filter(esLimiteNorma);
  return [...new Set([...deSerie, ...soloLimite, ...columnas])];
}

/* ─── Unidades ────────────────────────────────────────────────── */

/** Unidad de capacitancia (pF, nF, µF). «PF» en mayúsculas es factor de potencia. */
export const esCapacitancia = (unidad) => /[pnµμu]F(?![A-Za-z])/.test(String(unidad == null ? '' : unidad));

/**
 * Factor para llevar una resistencia de AISLAMIENTO a GΩ, o null si la unidad no se
 * reconoce (sin unidad no se adivina: 800 MΩ leídos como 800 GΩ saldrían en verde).
 */
export function factorGohm(unidad) {
  const u = String(unidad == null ? '' : unidad).normalize('NFKC').replace(/[\u2126Ω]/g, 'ohm').replace(/\s+/g, '').toLowerCase();
  if (/^\(?(t|tera)ohm/.test(u)) return 1e3;
  if (/^\(?(g|giga|gig)ohm/.test(u)) return 1;
  if (/^\(?(m|mega|meg)ohm/.test(u)) return 1e-3; // en aislamiento no hay miliohmios
  if (/^\(?(k|kilo)ohm/.test(u)) return 1e-6;
  return /^\(?ohm/.test(u) ? 1e-9 : null;
}

/** Minutos de un rótulo de tiempo («30 s», «1 min», «60», «10'»), o null. */
export function minutosDe(rotulo, ejeEnSegundos = false) {
  const t = llano(rotulo);
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*(min|minutos?|')(?![a-z])/);
  if (m) return numero(m[1]);
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(s|seg|segundos?|sec|")(?![a-z])/);
  if (m) return numero(m[1]) / 60;
  const n = /^\d+(?:[.,]\d+)?$/.test(t) ? numero(t) : null;
  return n == null ? null : (ejeEnSegundos ? n / 60 : n);
}

/* ─── Tensiones de placa ──────────────────────────────────────── */

/**
 * Tensiones nominales en kV, de mayor a menor, de «110/34.5/13.8 kV», «480 / 208 V»
 * o «110.000/13.200 V». Un número por devanado (la regulación «± 8×1.25%» no cuenta).
 * @returns {number[]}
 */
export function tensionesKv(texto) {
  const t = String(texto == null ? '' : texto).replace(/√\s*3/g, '')
    // «H1: 110 kV / X1: 13.8 kV»: el número del borne no es una tensión.
    .replace(/(^|[^a-z0-9])[hxy][0-3](?:\s*[-–,]?\s*[hxy][0-3])*(?![\d.,]*\d)\s*[:=-]?/gi, '$1 ')
    .replace(/(^|[^a-z0-9.,])[1-3][un](?:\s*[-–,]?\s*[1-3][uvwn])*(?![a-z\d.,]*\d)\s*[:=-]?/gi, '$1 ') // y los de IEC: 1U-1V-1W
    // La regulación («± 8×1.25%», «+/- 2x2.5%», «+6/-10 x 1.25%») no es un devanado…
    .replace(/\(?\s*(?:±|\+\s*\/?\s*-|-\s*\/\s*\+|\+\s*\d+\s*\/\s*-\s*\d+)\s*\d*(?:[.,]\d+)?\s*(?:[x×*]\s*\d+(?:[.,]\d+)?)?\s*%?\s*\)?/gi, ' ')
    // …y «110 000 V» es un solo número.
    .replace(/(?<![\d.,])\d{1,3}(?:[\s\u00a0\u202f]\d{3})+(?![\d.,]*\d)/g, (n) => n.replace(/\s/g, ''));
  let partes = t.split(/\/|;|,\s+/);
  if (partes.filter((p) => /\d/.test(p)).length < 2) partes = t.split(/\s*[-–—]\s*(?=\d)/);
  const leidas = partes.map((p) => {
    const m = p.match(/\d[\d.,]*/);
    if (!m) return null;
    const u = p.slice(m.index + m[0].length).match(/(?:^|[^a-z])(k)?v(?![a-z])/i);
    return { crudo: m[0].replace(/[.,]+$/, ''), unidad: u ? (u[1] ? 'kV' : 'V') : null };
  }).filter(Boolean);
  let heredada = null;
  for (let i = leidas.length - 1; i >= 0; i--) { // la unidad se escribe una vez, al final
    if (leidas[i].unidad) heredada = leidas[i].unidad;
    else leidas[i].unidad = heredada;
  }
  const valores = leidas.map(({ crudo, unidad }) => {
    const miles = /^\d{1,3}([.,]\d{3})+$/.test(crudo) && unidad === 'V';
    return { n: numero(miles ? crudo.replace(/[.,]/g, '') : crudo), unidad };
  }).filter((v) => v.n != null && v.n > 0);
  // Sin unidad escrita: un número de más de 1000 solo puede estar en voltios.
  const enVoltios = valores.some((v) => !v.unidad && v.n > 1000);
  const kv = valores.map((v) => ((v.unidad === 'V' || (!v.unidad && enVoltios)) ? v.n / 1000 : v.n));
  return kv.sort((a, b) => b - a);
}

/**
 * Tensión nominal (kV) de un devanado según las de la placa, o null. En una unidad de dos
 * tensiones rotulada MT–BT (13.8/0.48 kV) el devanado «MT» es el de MAYOR tensión: se
 * sabe por los demás rótulos del informe. «X» y «secundario» siguen siendo el menor.
 * @param {string} dev  'AT' | 'MT' | 'BT'
 * @param {number[]} kvs
 * @param {Array<string>} [rotulos]  todos los rótulos de la misma prueba
 */
export function kvDevanado(dev, kvs, rotulos = []) {
  const v = Array.isArray(kvs) ? kvs : [];
  if (!v.length) return null;
  const dice = (re) => rotulos.some((r) => re.test(llano(r)));
  if (dev === 'MT' && v.length === 2 && dice(/(^|[^a-z0-9])(mt|media)([^a-z0-9]|$)/)
    && !rotulos.some((r) => devanadoDe(r).includes('AT'))) return v[0];
  if (dev === 'AT') return v[0];
  if (dev === 'MT') return v.length > 1 ? v[1] : null;
  if (dev === 'BT') return v.length > 1 ? v[v.length - 1] : null;
  return null;
}
