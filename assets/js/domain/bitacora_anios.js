// SGM · TRANSPOWER — Bitácora · los AÑOS (orden del Ingeniero, 2026-12-28: «crea un segmento llamado 2025, el que hoy existe
// es 2026»). DOMINIO PURO. El año de una carga no se escribe ni se pregunta: sale de las fechas de sus registros. Así las cargas
// que ya estaban guardadas caen solas en su año y subir el libro de un año nunca tapa el de otro.

/** Años que siempre tienen botón, aunque aún no se haya cargado nada de ellos. */
export const ANIOS_FIJOS = [2025, 2026];

const anioDeFecha = (f) => (/^\d{4}-/.test(f || '') ? Number(f.slice(0, 4)) : null);
/** Todos los registros de un libro, sea especializado o izaje (`registros`) o predictivo (`pruebas` + `termografias`). */
const registrosDe = (libro) => [...(libro?.registros || []), ...(libro?.pruebas || []), ...(libro?.termografias || [])];

/** { año: cuántos registros }, sin contar los que no traen fecha. */
export function cuentaPorAnio(libro) {
  const c = {};
  for (const r of registrosDe(libro)) { const a = anioDeFecha(r.fecha); if (a) c[a] = (c[a] || 0) + 1; }
  return c;
}

/** Año del libro: el de la mayoría de sus registros (si empatan, el más reciente). Sin ninguna fecha → null. */
export function anioDe(libro) {
  const orden = Object.entries(cuentaPorAnio(libro)).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  return orden.length ? Number(orden[0][0]) : null;
}

/** Libros de UN año entero: de las cargas (de la más nueva a la más vieja), la más nueva de cada año. → { año: carga } */
export function ultimaPorAnio(cargas, previas = {}) {
  const m = { ...previas };
  for (const c of cargas || []) { const a = anioDe(c); if (a && !m[a]) m[a] = c; }
  return m;
}

/** Cargas de un PERIODO (izaje): reparte los registros por año y une cada año por su lado con `unir`. → { año: unión } */
export function unirPorAnio(cargas, unir) {
  const porAnio = {};
  for (const c of cargas || []) {
    const suyo = anioDe(c);
    const partes = {};
    for (const r of c.registros || []) { const a = anioDeFecha(r.fecha) || suyo; if (a) (partes[a] ||= []).push(r); }
    for (const [a, registros] of Object.entries(partes)) {
      (porAnio[a] ||= []).push({ ...c, registros, odtSinFila: Number(a) === suyo ? c.odtSinFila || [] : [] });
    }
  }
  return Object.fromEntries(Object.entries(porAnio).map(([a, cs]) => [a, unir(cs)]));
}

/** Botones de año: los fijos más los que tengan datos, en orden. `porSeccion` = [{ año: libro }, …]. */
export function aniosDe(porSeccion) {
  return [...new Set([...ANIOS_FIJOS, ...(porSeccion || []).flatMap((m) => Object.keys(m || {}).map(Number))])].sort((a, b) => a - b);
}

/** Año con el que abre la página: el más reciente que tenga algo cargado. */
export function anioInicial(porSeccion) {
  const con = (porSeccion || []).flatMap((m) => Object.keys(m || {}).map(Number));
  return con.length ? Math.max(...con) : ANIOS_FIJOS[ANIOS_FIJOS.length - 1];
}
