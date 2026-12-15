// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · NUEVA CONVERSACIÓN (solo admin)
// ──────────────────────────────────────────────────────────────────────────────
// El administrador elige a una persona activa (no visitante) y se crea la conversación; si
// ya existía con esa persona, se abre la misma (repo.crearConversacion no escribe dos veces).
// La regla de Firestore lo vuelve a exigir (admin con perfil, el otro activo y su nombre).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { TEXTOS_CHAT } from '../../domain/mensajes_textos.js';
import { h, vaciar, aviso, mensajeDe, sinFallar } from './comun.js';

/** Textos propios de la elección. */
export const TEXTOS_NUEVA = Object.freeze({
  buscando: 'Buscando a las personas activas…',
  abriendo: 'Abriendo la conversación…',
  sinNombre: 'Sin nombre'
});

/**
 * @param {HTMLElement} caja
 * @param {{repo:object, alAbrir:(convId:string, conv:object)=>void, alCancelar?:Function}} op
 * @returns {Promise<void>}
 */
export async function montarNueva(caja, { repo, alAbrir, alCancelar } = {}) {
  vaciar(caja);
  const estado = h('div', { class: 'msj-estado', 'aria-live': 'polite' }, h('p', { class: 'msj-cargando', text: TEXTOS_NUEVA.buscando }));
  const lista = h('ul', { class: 'msj-personas' });
  const cancelar = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.cancelar, onclick: () => sinFallar(alCancelar) });
  caja.appendChild(h('div', { class: 'msj-nueva' },
    h('h2', { class: 'msj-subtitulo', text: TEXTOS_CHAT.nuevaConversacion }),
    h('p', { class: 'msj-mini', text: TEXTOS_CHAT.elegirPersona }),
    estado, lista, h('div', { class: 'msj-acciones' }, cancelar)));

  let personas;
  try {
    personas = await repo.personasParaConversar();
  } catch (e) {
    vaciar(estado);
    estado.appendChild(aviso(mensajeDe(e), 'error'));
    return;
  }
  vaciar(estado);
  if (!personas.length) { estado.appendChild(h('p', { class: 'msj-vacio', text: TEXTOS_CHAT.sinPersonas })); return; }

  let ocupado = false;
  const botones = [];
  for (const p of personas) {
    const b = h('button', {
      class: 'msj-persona', type: 'button',
      onclick: async () => {
        if (ocupado) return;
        ocupado = true;
        for (const x of botones) x.disabled = true;
        vaciar(estado);
        estado.appendChild(h('p', { class: 'msj-cargando', text: TEXTOS_NUEVA.abriendo }));
        try {
          const r = await repo.crearConversacion({ uid: p.uid, nombre: p.nombre });
          alAbrir(r.convId, r.conv);
        } catch (e) {
          vaciar(estado);
          estado.appendChild(aviso(mensajeDe(e), 'error'));
          ocupado = false;
          for (const x of botones) x.disabled = false;
        }
      }
    },
    h('span', { class: 'msj-persona-nombre', text: p.nombre || TEXTOS_NUEVA.sinNombre }),
    h('span', { class: 'msj-persona-meta', text: [p.rol, p.correo].filter(Boolean).join(' · ') }));
    botones.push(b);
    lista.appendChild(h('li', {}, b));
  }
}
