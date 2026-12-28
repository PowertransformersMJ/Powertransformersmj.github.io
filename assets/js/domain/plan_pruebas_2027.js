// PRUEBAS ELÉCTRICAS 2027 · dominio puro (sin Firebase ni DOM; se prueba en Node).
// El plan llega como el tablero HTML que se genera fuera de este repositorio. Aquí solo se reconoce, se resume para la vista
// previa y se prepara para mostrarlo AISLADO: va en un iframe sin acceso a la sesión ni a la red.
export const COL_PLAN_PE2027 = 'plan_pe2027_cargas';
export const VERSION_PLAN = 1;
/** Un documento de Firestore admite 1 MiB: se deja margen para los demás campos. */
export const MAX_BYTES = 950000;

const texto = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const bytes = (s) => new TextEncoder().encode(s).length;

/** Tablero HTML → { version, html, resumen:{ base, completo, pruebas, termografias } }. Lanza si no es el tablero del plan. */
export function leerPlan(html) {
  const h = String(html || '');
  if (!/<title>\s*Plan Predictivo 2027/i.test(h) || !/id="p0"/.test(h)) throw new Error('no es el tablero del Plan Predictivo 2027.');
  const n = bytes(h);
  if (n > MAX_BYTES) throw new Error(`pesa ${Math.round(n / 1000)} KB y el tope es ${MAX_BYTES / 1000} KB.`);
  const general = h.slice(h.indexOf('id="p0"'));
  const kpi = [...general.matchAll(/<div class="kpi"><div class="kt">([\s\S]*?)<\/div><div class="kv">([\s\S]*?)<\/div><div class="ks">([\s\S]*?)<\/div>/g)]
    .slice(0, 4).map((m) => ({ t: texto(m[1]).toLowerCase(), v: texto(m[2]), s: texto(m[3]) }));
  const de = (re) => kpi.find((k) => re.test(k.t));
  const base = de(/plan base/); const completo = de(/plan completo/); const pe = de(/pruebas/); const termo = de(/termograf/);
  if (!base || !completo || !pe || !termo) throw new Error('le faltan los totales de la pestaña General.');
  const enTotal = pe.s.match(/(\d+)\s+en total/);
  return {
    version: VERSION_PLAN,
    html: h,
    resumen: { base: base.v, completo: completo.v, pruebas: enTotal ? Number(enTotal[1]) : 0, termografias: Number(termo.v) || 0 },
  };
}

/** Política del iframe: sin red de ningún tipo; solo los estilos y el guion que trae el propio tablero. */
export const POLITICA = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:";
/** Avisa el alto del contenido a la página, para que haya una sola barra de desplazamiento. */
const GUION_ALTO = `<script>(()=>{let a=0;const m=()=>{const h=Math.ceil(document.body.getBoundingClientRect().height);if(h!==a){a=h;parent.postMessage({sgmPlanAlto:h},'*');}};new ResizeObserver(m).observe(document.body);m();})();</script>`;

export function prepararParaMostrar(html) {
  const h = String(html || '');
  return h.replace(/<head>/i, `<head><meta http-equiv="Content-Security-Policy" content="${POLITICA}">`)
    .replace(/<\/body>(?![\s\S]*<\/body>)/i, `${GUION_ALTO}</body>`);
}

/** Alto que pidió el tablero, dentro de límites sanos; 0 si el mensaje no sirve. */
export function altoPedido(dato) {
  const h = Number(dato?.sgmPlanAlto);
  return Number.isFinite(h) && h > 0 ? Math.min(Math.max(Math.ceil(h), 400), 60000) : 0;
}
