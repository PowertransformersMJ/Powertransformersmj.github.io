// Salud de Activos 2027 · detalle por variable de un equipo (ADR-298). Archivo nuevo (L-102): no toca el dominio.
// Un clic en la fila despliega debajo una tarjeta por variable con sus parámetros, su escala 1–5 y el cálculo del índice.
// Las escalas son las de su proyecto (docs/40 §3, Anexo Ed. 03 desde ADR-301); los pesos y el redondeo
// vienen del dominio (`PESOS`, `PISO_GASES_PPM`), no se repiten aquí.
import { banda, textoNota, PESOS, PISO_GASES_PPM, ETIQUETA_CONDICION, ppm } from '../../domain/salud2027.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Número en formato colombiano (1.234,5). */
export const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '—'
  : Number(v).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }));
const chip = (v) => { const b = banda(v); return b == null ? '<span class="s27-sin">—</span>' : `<span class="s27-nota s27-c${b}">${b}</span>`; };
/** Resultado de la fórmula y la nota entera que sale de él: «3,8 → 4»; si ya es entero, solo «3» (ADR-303). */
const conRedondeo = (v) => (Number(v) === banda(v) ? `<b>${banda(v)}</b>` : `${textoNota(v)} → al entero más cercano = <b>${banda(v)}</b>`);

/** Escalas 1–5 por variable (de 5 a 1), como en su docs/40 §3. */
export const ESCALAS = Object.freeze({
  TDGC: [[5, '≥ 401'], [4, '301–400'], [3, '201–300'], [2, '95–200'], [1, '< 95']],
  CO: [[5, '≥ 750'], [4, '550–749'], [3, '300–549'], [2, '100–299'], [1, '< 100']],
  CO2: [[5, '≥ 7.001'], [4, '5.000–7.000'], [3, '3.000–4.999'], [2, '1.500–2.999'], [1, '< 1.500']],
  C2H2: [[5, '≥ 7'], [4, '6–<7'], [3, '5–<6'], [2, '3–<5'], [1, '< 3']],
  RD: [[5, '< 30'], [4, '30–<35'], [3, '35–<40'], [2, '40–<45'], [1, '≥ 45']],
  RD_ALTA: [[5, '< 37'], [4, '37–<42'], [3, '42–<47'], [2, '47–<52'], [1, '≥ 52']],
  IC: [[5, '≤ 713'], [4, '714–999'], [3, '1.000–1.130'], [2, '1.131–1.499'], [1, '> 1.499']],
  EDAD: [[5, '≥ 30 años'], [4, '26–29'], [3, '19–25'], [2, '7–18'], [1, '< 7']],
  FUR: [[5, '≥ 5.500'], [4, '4.800–5.499'], [3, '3.600–4.799'], [2, '2.400–3.599'], [1, '< 2.400']],
  CRG: [[5, '> 100 %'], [4, '95–100'], [3, '85–<95'], [2, '70–<85'], [1, '< 70']],
  HER: [[5, 'parte superior'], [4, 'protección mecánica'], [3, 'radiadores'], [2, 'cuba o válvulas'], [1, 'sin fugas']],
  PYT: [[5, 'sin protección ni telecontrol'], [4, ''], [3, ''], [2, ''], [1, 'protección integral + telecontrol']]
});

function escala(clave, nota, titulo = '') {
  const b = banda(nota);
  return `<div class="s27-esc">${titulo ? `<small>${esc(titulo)}</small>` : ''}<div class="s27-esc-b">${ESCALAS[clave].map(([n, t]) =>
    `<span class="s27-esc-n${b === n ? ` s27-on s27-c${n}` : ''}"><b>${n}</b>${esc(t)}</span>`).join('')}</div></div>`;
}
/** CO y CO2 (opción B, su `99 §34`): escala con los límites IEEE C57.104-2019 «Tabla 1 / Tabla 2» que el certificado imprime
 *  para ESE equipo. ≤ T1 → 1 · ≤ T2 → 2 · ≤ 1,5 × T2 → 3 · ≤ 2 × T2 → 4 · > 2 × T2 → 5. null si el certificado no los trae. */
export function escalaLimites(t1, t2) {
  const a = ppm(t1), b = ppm(t2);
  if (a == null || b == null) return null;
  return [[5, `> ${fmt(2 * b)}`], [4, `${fmt(1.5 * b)}–${fmt(2 * b)}`], [3, `${fmt(b)}–${fmt(1.5 * b)}`], [2, `${fmt(a)}–${fmt(b)}`], [1, `≤ ${fmt(a)}`]];
}
function escalaGas(m, gas, nota) {
  const k = gas.toLowerCase(), b = escalaLimites(m[`lim_${k}_t1`], m[`lim_${k}_t2`]);
  if (!b) return escala(gas, nota, `${gas} (ppm, escala fija del documento)`);
  const n = banda(nota);
  return `<div class="s27-esc"><small>${gas} (ppm) · límites IEEE C57.104-2019 de su certificado: Tabla 1 = ${fmt(ppm(m[`lim_${k}_t1`]))}, Tabla 2 = ${fmt(ppm(m[`lim_${k}_t2`]))}</small><div class="s27-esc-b">${
    b.map(([x, t]) => `<span class="s27-esc-n${n === x ? ` s27-on s27-c${x}` : ''}"><b>${x}</b>${esc(t)}</span>`).join('')}</div></div>`;
}
function tabla(filas, cab = ['Parámetro', 'Valor', 'Nota']) {
  return `<table class="s27-det-t"><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${
    filas.map((f) => `<tr>${f.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function tarjeta(titulo, nota, cuerpo, pie = '') {
  const b = banda(nota);
  return `<section class="s27-det-card"><header><h4>${titulo}</h4>${chip(nota)}<span class="s27-sub">${b ? ETIQUETA_CONDICION[b] : 'sin dato'}</span></header>` +
    `${cuerpo}${pie ? `<p class="s27-det-pie">${pie}</p>` : ''}</section>`;
}
const sinDato = (titulo, por = '') => `<section class="s27-det-card"><header><h4>${titulo}</h4><span class="s27-sin">sin dato</span></header>${
  por ? `<p class="s27-det-pie">${esc(por)}</p>` : ''}</section>`;
const txt = (v) => esc(String(v ?? '').trim());

/** Grado de polimerización y % de vida del papel por Chedong (docs/40 §3). null si no se puede (2-FAL < 14 o sin dato). */
export function chedong(fal2) {
  if (fal2 == null || fal2 < 14) return null;
  const dp = (Math.log10(fal2 * 0.88) - 4.51) / -0.0035;
  const vida = (Math.log10(dp) - 2.903) / -0.006021;
  return { dp, vida: Math.max(0, vida) };
}

function cardDGA(m) {
  if (m.DGA == null) return sinDato('DGA · gases disueltos', 'sin certificado de cromatografía');
  const falla = Math.max(m.n_tdgc, m.n_c2h2), termicos = (m.n_co + m.n_co2) / 2;
  const filas = [
    ['<b>TDGC</b> (H2 + CH4 + C2H4 + C2H6)', `<b>${fmt(m.TDGC, 1)}</b> ppm`, chip(m.n_tdgc)],
    ['<span class="s27-ind">H2 hidrógeno</span>', `${txt(m.H2)} ppm`, ''],
    ['<span class="s27-ind">CH4 metano</span>', `${txt(m.CH4)} ppm`, ''],
    ['<span class="s27-ind">C2H4 etileno</span>', `${txt(m.C2H4)} ppm`, ''],
    ['<span class="s27-ind">C2H6 etano</span>', `${txt(m.C2H6)} ppm`, ''],
    ['<b>CO</b> monóxido de carbono', `${txt(m.CO)} ppm`, chip(m.n_co)],
    ['<b>CO2</b> dióxido de carbono', `${txt(m.CO2)} ppm`, chip(m.n_co2)],
    ['<b>C2H2</b> acetileno', `${txt(m.C2H2)} ppm`, chip(m.n_c2h2)]
  ];
  return tarjeta('DGA · gases disueltos', m.DGA,
    tabla(filas) + escala('TDGC', m.n_tdgc, 'TDGC (ppm)') + escalaGas(m, 'CO', m.n_co) +
    escalaGas(m, 'CO2', m.n_co2) + escala('C2H2', m.n_c2h2, 'C2H2 (ppm)'),
    `Gases de falla = mayor de TDGC (${m.n_tdgc}) y C2H2 (${m.n_c2h2}) = ${falla} · Gases térmicos = promedio de CO (${m.n_co}) y CO2 (${m.n_co2}) = ${textoNota(termicos)} · ` +
    `DGA = 0,7 × ${falla} + 0,3 × ${textoNota(termicos)} = ${conRedondeo(m.DGA)} · Certificado ${txt(m.reporte)} · muestra ${txt(m.fecha_muestra)}`);
}

function cardADFQ(m) {
  if (m.ADFQ == null && m.n_rd == null) return sinDato('ADFQ · aceite', 'sin certificado físico-químico');
  const nic = m.n_ic, kv = ppm(m.kv), alta = kv != null && kv > 69;
  const incierto = String(m.IC || '').startsWith('>') && nic > 1; // NN bajo el límite: se usa la nota más severa posible
  const filas = [
    ['<b>Rigidez dieléctrica</b> (ASTM D1816, 2 mm)', `${txt(m.RD)} kV`, chip(m.n_rd)],
    ['Tensión interfacial (TI)', `${txt(m.TI)} mN/m`, ''],
    ['Número de neutralización (NN)', `${txt(m.NN)} mg KOH/g`, ''],
    ['<b>Índice de calidad</b> IC = TI ÷ NN', txt(m.IC), nic != null ? chip(nic) : '<span class="s27-sin">—</span>']
  ];
  const pie = nic != null && m.n_rd != null
    ? `ADFQ = 0,8 × ${m.n_rd} + 0,2 × ${nic} = ${conRedondeo(m.ADFQ)}${incierto ? ` · NN «${txt(m.NN)}»: el IC solo se sabe «mayor que»; se usa la nota más severa (${nic})` : ''}`
    : 'Falta la nota de la rigidez o la del IC';
  return tarjeta('ADFQ · aceite', m.ADFQ,
    tabla(filas) + escala(alta ? 'RD_ALTA' : 'RD', m.n_rd, `Rigidez (kV) · equipo de ${kv == null ? 'hasta 69 kV' : `${txt(m.kv)} kV (${alta ? 'más de 69 kV' : 'hasta 69 kV'})`}`) + (nic != null ? escala('IC', nic, 'IC') : ''), pie);
}

function cardEDAD(e) {
  if (!e || e.EDAD == null) return sinDato('EDAD', e?.edad_nota);
  return tarjeta('EDAD', e.EDAD, tabla([
    ['Año de fabricación (placa en SGM)', txt(e.ano_fab), ''], ['Año de corte', txt(e.edad_corte), ''],
    ['<b>Edad</b>', `<b>${txt(e.edad_anos)} años</b>`, chip(e.EDAD)]]) + escala('EDAD', e.EDAD), txt(e.edad_fuente));
}

/** ¿El 2-FAL del equipo es una SUMA (aceite tratado) o el mayor de los dos? Regla del Anexo Ed. 03 §4.1.2. */
export const furSumado = (e) => String(e?.fur_fuente || '').includes('suma') || String(e?.fur_fuente || '').includes('(acumulado)');

function cardFUR(e) {
  if (!e || e.FUR == null) return sinDato('FUR · furanos', e?.fur_nota);
  const exc = ppm(e.fur_excel_ppb);
  const ac = e.fur_acumulado_ppb != null ? e.fur_acumulado_ppb : exc;
  // Valor que el Ingeniero entregó para reemplazar el del Excel (`§299`): se dice de dónde sale.
  const suReporte = String(e.fur_fuente || '').startsWith('Reporte');
  const filas = [[suReporte ? '2-FAL de su reporte (reemplaza al Excel 2026)' : '2-FAL en el Excel 2026', `${txt(e.fur_excel_ppb || '—')} ppb`, '']];
  if (e.fur_nuevo_ppb) {
    filas.push([`2-FAL nuevo (cert. ${txt(e.fur_reporte)})`, `${txt(e.fur_nuevo_ppb)} ppb`, ''],
      [furSumado(e) ? '<b>Suma</b> (el aceite fue tratado)' : '<b>Valor que se califica</b> (el mayor)', `<b>${fmt(ac)} ppb</b>`, chip(e.FUR)]);
  } else filas.push([suReporte ? 'Nota de ese valor' : 'Sin 2-FAL nuevo en 2026: nota del Excel', '', chip(e.FUR)]);
  const ch = chedong(ac);
  if (ch) filas.push(['Grado de polimerización estimado (Chedong)', `DP ≈ ${fmt(ch.dp)}`, ''],
    ['Vida del papel utilizada (Chedong)', `≈ ${fmt(ch.vida)} %`, '']);
  return tarjeta('FUR · furanos', e.FUR, tabla(filas) + escala('FUR', e.FUR), txt([e.fur_nota].filter(Boolean).join(' · ')));
}

function cardCRG(e) {
  if (!e || e.CRG == null) return sinDato('CRG · cargabilidad', [e?.crg_clase, e?.crg_motivo].filter(Boolean).join(' · '));
  return tarjeta('CRG · cargabilidad', e.CRG, tabla([
    ['<b>Carga del periodo</b> (Cargabilidad SCADA)', `<b>${fmt(e.crg_pct, 1)} %</b>`, chip(e.CRG)],
    ['Periodo', txt(String(e.crg_periodo || '').replace('_', ' a ')), ''], ['Cifra', txt(e.crg_clase), ''],
    ['Leída el', txt(e.crg_leido), '']]) + escala('CRG', e.CRG), txt(e.crg_motivo));
}

function cardHER(e) {
  if (!e || e.HER == null) return sinDato('HER · hermeticidad', e?.her_nota);
  return tarjeta('HER · hermeticidad', e.HER, tabla([['Inspección', txt(e.her_hallazgo || 'sin hallazgo'), chip(e.HER)]]) +
    escala('HER', e.HER), 'Su Excel de hermeticidad (Bolívar y Occidente)');
}

function cardPYT(e) {
  if (!e || e.PYT == null) return sinDato('PYT · protecciones y telecontrol', e?.pyt_nota);
  return tarjeta('PYT · protecciones y telecontrol', e.PYT, tabla([['Nota «ESTUDIOS PYT»', 'Excel 2026', chip(e.PYT)]]) + escala('PYT', e.PYT));
}

/** Tarjeta del índice: nota × peso = aporte, HI, redondeo, gases combustibles y reclasificación. `r` = indiceSalud(...). */
function cardIndice(notas, r, gases) {
  if (r.condicion == null) return sinDato('Índice de salud (Ed. 03)', `incompleto: falta ${r.faltan.join(', ')}`);
  const orden = Object.entries(PESOS).sort((a, b) => b[1] - a[1]);
  const filas = orden.map(([k, w]) => [k, chip(notas[k]), `${fmt(w * 100)} %`, fmt(w * banda(notas[k]), 2)]);
  filas.push(['<b>Índice (HI)</b>', '', '100 %', `<b>${fmt(r.hi, 2)}</b>`]);
  const barra = orden.map(([k, w]) => `<span class="s27-c${banda(notas[k])}" style="width:${(100 * w * banda(notas[k]) / r.hi).toFixed(1)}%" title="${k}"></span>`).join('');
  const pasos = tabla([
    ['HI al entero más cercano', `${fmt(r.hi, 2)} → ${r.porPesos}`],
    ['Gases combustibles TDGC + CO + C2H2', gases == null ? 'sin dato' : `${fmt(gases)} ppm ${gases > PISO_GASES_PPM ? `<b>&gt; ${fmt(PISO_GASES_PPM)}</b>` : `(≤ ${fmt(PISO_GASES_PPM)})`}`],
    ['Reclasificación', esc(r.reclasificacion) || 'ninguna'],
    ...(r.avisos.length ? [['Avisos', esc(r.avisos.join(' · '))]] : [])
  ], ['Paso', 'Resultado']);
  return tarjeta('Índice de salud (Ed. 03)', r.condicion,
    tabla(filas, ['Variable', 'Nota', 'Peso', 'Aporte']) + `<div class="s27-apila">${barra}</div>` + pasos);
}

/** HTML del detalle de una muestra `m`, su equipo `e`, sus notas y su índice `r`. */
export function htmlDetalle(m, e, notas, r, gases) {
  return `<div class="s27-det">${[cardIndice(notas, r, gases), cardDGA(m), cardADFQ(m), cardFUR(e), cardCRG(e),
    cardEDAD(e), cardHER(e), cardPYT(e)].join('')}</div>`;
}
