// Mantenimiento OLTC · registrar mantenimientos: formulario, lista e historial (HTML puro) y sus oyentes. Sin Firebase: quien
// guarda es app.js, así el banco local usa este mismo archivo.
import { TIPOS_MANTENIMIENTO, prepararMantenimiento, cuentaMantenimiento } from '../../domain/mantenimiento_oltc.js';
import { esc } from '../bitacora/graficas.js';

export const fechaTxt = (f) => String(f || '').split('-').reverse().join('/');
const nombre = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const OTRO = '__otro__';
const valores = (libro, k) => [...new Set((libro.registros || []).flatMap((r) => [r[k], ...(r.historial || []).map((h) => h[k])]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

/** Historial de un conmutador: lo registrado aquí, con fecha, y lo del Excel, que solo trae el año. */
export function historialHtml(r) {
  const h = r.historial || (r.ultimo ? [{ fecha: '', anio: r.ultimo, tipo: 'mantenimiento', aliado: r.aliado, ingeniero: r.ingeniero }] : []);
  if (!h.length) return '';
  return `<ul class="oltc-hist">${h.map((m) => `<li${m.tipo === 'otro' ? ' class="oltc-otro"' : ''}><b>${m.fecha ? fechaTxt(m.fecha) : m.anio}</b> · ${esc(TIPOS_MANTENIMIENTO[m.tipo] || m.tipo)} · ${esc(m.aliado || 'sin aliado')} · ${esc(nombre(m.ingeniero) || 'sin ingeniero')}${m.numero ? ` · CON/ODT ${esc(m.numero)}` : ''}${m.observacion ? `<br><span class="bit-mut">${esc(m.observacion)}</span>` : ''}</li>`).join('')}</ul>`;
}

export function tablaMantenimientos(lista, admin) {
  if (!lista.length) return '';
  const n = lista.filter(cuentaMantenimiento).length; const otros = lista.filter((m) => !m.anulado && m.tipo === 'otro').length; const anulados = lista.filter((m) => m.anulado).length;
  const filas = [...lista].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return `<section class="bit-card"><h2>Mantenimientos registrados <small>${n}${otros ? ` · ${otros} de otros trabajos` : ''}${anulados ? ` · ${anulados} ${anulados === 1 ? 'anulado' : 'anulados'}` : ''}, del más reciente al más antiguo</small></h2>
    <div class="oltc-tabla"><table><thead><tr><th>Fecha</th><th>Equipo</th><th>Trabajo</th><th>Aliado ejecutante</th><th>Ing. de mantenimiento</th><th>CON / ODT</th>${admin ? '<th><span class="oltc-sr">Acciones</span></th>' : ''}</tr></thead><tbody>
    ${filas.map((m) => `<tr${m.anulado ? ' class="oltc-anulado"' : ''}><td>${esc(fechaTxt(m.fecha))}</td><td><b>${esc(m.equipo?.matricula || 'Sin matrícula')}</b><br>${esc(nombre(m.equipo?.subestacion))}</td>
      <td data-l="Trabajo">${esc(TIPOS_MANTENIMIENTO[m.tipo] || m.tipo)}${m.observacion ? `<br><span class="bit-mut bit-sm">${esc(m.observacion)}</span>` : ''}${m.anulado ? `<br><span class="bit-error bit-sm">Anulado por ${esc(m.anulado.nombre || '—')}: ${esc(m.anulado.motivo)}</span>` : ''}</td>
      <td data-l="Aliado">${esc(m.aliado)}</td><td data-l="Ing. de mantenimiento">${esc(nombre(m.ingeniero))}</td><td data-l="CON / ODT">${esc(m.numero || '—')}</td>
      ${admin ? `<td data-anular="${esc(m.id || '')}">${m.anulado ? '' : '<button type="button" class="oltc-reg" data-anular-abrir>Anular</button>'}</td>` : ''}</tr>`).join('')}</tbody></table></div></section>`;
}

const ob = '<i>obligatorio</i>'; const opc = '<em>opcional</em>';
function lista(campo, rotulo, ops) {
  return `<label><span>${rotulo} ${ob}</span><select name="${campo}"><option value="">Elegir…</option>${ops.map((o) => `<option value="${esc(o)}">${esc(campo === 'ingeniero' ? nombre(o) : o)}</option>`).join('')}<option value="${OTRO}">Otro…</option></select>
    <input name="${campo}Otro" placeholder="Escriba el nombre" aria-label="${rotulo}: otro" maxlength="80" hidden></label>`;
}

export function formularioHtml(libro, hoy) {
  const eq = (libro.registros || []).map((r, i) => ({ r, i })).sort((a, b) => a.r.subestacion.localeCompare(b.r.subestacion, 'es') || a.r.matricula.localeCompare(b.r.matricula, 'es'));
  return `<form class="bit-card oltc-form" data-oltc="form" novalidate><h2>Registrar mantenimiento</h2>
    <div class="oltc-campos">
      <label><span>Equipo ${ob}</span><select name="equipo"><option value="">Elegir…</option>${eq.map(({ r, i }) => `<option value="${i}">${esc(nombre(r.subestacion))} · ${esc(r.matricula || 'sin matrícula')}${r.condicion === 'EN SERVICIO' ? '' : ` · serie ${esc(r.serie || 'por confirmar')}`}</option>`).join('')}</select></label>
      <label><span>Fecha del mantenimiento ${ob}</span><input type="date" name="fecha" max="${esc(hoy)}"></label>
      ${lista('aliado', 'Aliado ejecutante', valores(libro, 'aliado'))}${lista('ingeniero', 'Ing. de mantenimiento', valores(libro, 'ingeniero'))}
      <label><span>Tipo de trabajo ${ob}</span><select name="tipo"><option value="mantenimiento">Mantenimiento</option><option value="mayor">Mantenimiento mayor</option><option value="otro">Otro trabajo (no cuenta como mantenimiento)</option></select></label>
      <label><span>N.º CON / ODT ${opc}</span><input name="numero" maxlength="40" autocomplete="off"></label>
      <label class="oltc-ancho"><span>Observación ${opc}</span><textarea name="observacion" rows="2" maxlength="600"></textarea></label>
    </div>
    <button type="submit" class="btn btn-primary">Guardar mantenimiento</button> <span data-oltc="aviso" role="status" aria-live="polite"></span></form>`;
}

/** `estado` = `{ libro, mants }` que app.js mantiene al día; `acc` = `{ hoy, guardar, anular, recargar }`. Un solo juego de oyentes. */
export function activarRegistro(raiz, estado, acc) {
  const form = () => raiz.querySelector('[data-oltc="form"]');
  const di = (txt, clase = 'bit-error') => { const a = raiz.querySelector('[data-oltc="aviso"]'); a.className = clase; a.textContent = txt; };

  raiz.addEventListener('change', (ev) => {
    const s = ev.target; if (!s.closest('[data-oltc="form"]') || !['aliado', 'ingeniero'].includes(s.name)) return;
    const o = form().elements[`${s.name}Otro`]; o.hidden = s.value !== OTRO; if (!o.hidden) o.focus();
  });

  raiz.addEventListener('submit', async (ev) => {
    if (!ev.target.matches('[data-oltc="form"]')) return;
    ev.preventDefault();
    const e = ev.target.elements; const boton = ev.target.querySelector('[type="submit"]');
    if (boton.disabled) return;
    const v = (k) => (e[k].value === OTRO ? e[`${k}Otro`].value : e[k].value);
    const equipo = e.equipo.value === '' ? null : estado.libro.registros[Number(e.equipo.value)];
    const { datos, error } = prepararMantenimiento({ fecha: e.fecha.value, aliado: v('aliado'), ingeniero: v('ingeniero'), tipo: e.tipo.value, numero: e.numero.value, observacion: e.observacion.value }, equipo, acc.hoy(), estado.mants);
    if (error) { di(error); return; }
    boton.disabled = true; di('Guardando…', 'bit-mut');
    try {
      await acc.guardar(datos);
    } catch (err) {
      console.error('[oltc] guardar mantenimiento:', err); di(`No se guardó: ${err.code || err.message}`); boton.disabled = false; return;
    }
    await acc.recargar();
    // Formulario nuevo: en blanco y con el aliado o ingeniero que se acabe de estrenar.
    form().outerHTML = formularioHtml(estado.libro, acc.hoy());
    di(`✔ Guardado: ${datos.equipo.matricula} (${nombre(datos.equipo.subestacion)}), ${fechaTxt(datos.fecha)}.`, 'bit-ok-t');
  });

  raiz.addEventListener('click', async (ev) => {
    const reg = ev.target.closest('[data-registrar]');
    if (reg) {
      form().elements.equipo.value = reg.dataset.registrar; di('');
      form().scrollIntoView({ behavior: 'smooth', block: 'start' }); form().elements.fecha.focus({ preventScroll: true });
      return;
    }
    const celda = ev.target.closest('[data-anular]'); if (!celda) return;
    if (ev.target.closest('[data-anular-abrir]')) {
      celda.innerHTML = `<div class="oltc-anular"><input maxlength="300" placeholder="Motivo" aria-label="Motivo de la anulación"><button type="button" class="oltc-reg" data-anular-si>Confirmar anulación</button><button type="button" class="oltc-reg" data-anular-no>Volver</button><span class="bit-error bit-sm" role="alert"></span></div>`;
      celda.querySelector('input').focus();
    } else if (ev.target.closest('[data-anular-no]')) {
      celda.innerHTML = '<button type="button" class="oltc-reg" data-anular-abrir>Anular</button>';
    } else if (ev.target.closest('[data-anular-si]')) {
      const motivo = celda.querySelector('input').value.trim(); const aviso = celda.querySelector('[role="alert"]');
      if (!motivo) { aviso.textContent = 'Escriba el motivo.'; return; }
      ev.target.disabled = true;
      try { await acc.anular(celda.dataset.anular, motivo); await acc.recargar(); } catch (err) {
        console.error('[oltc] anular:', err); aviso.textContent = `No se anuló: ${err.code || err.message}`; ev.target.disabled = false;
      }
    }
  });
}
