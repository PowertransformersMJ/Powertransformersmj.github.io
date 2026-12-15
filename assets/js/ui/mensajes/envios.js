// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · ENVÍOS de UNA conversación
// ──────────────────────────────────────────────────────────────────────────────
// La memoria de una conversación que NO depende de que su vista esté abierta (app.js guarda
// una por conversación, en un Map por convId, mientras la página esté abierta):
//   · el BORRADOR de la caja: texto, casilla «original» y los archivos elegidos (los MISMOS
//     objetos File: si un envío falla y se arma otro con ellos, la capa de datos reusa lo que
//     ya subió);
//   · el envío EN CURSO (uno a la vez) con su avance por archivo. Sigue aunque la persona
//     cierre la conversación (atrás, «Volver a la lista», otra conversación);
//   · los envíos FALLIDOS, en una LISTA (Map por envío: cada envío es un msgId en la capa de
//     datos). Enviar otro mensaje no los borra; cada uno tiene su «Reintentar».
//     El fallido «de la caja» es el que todavía está escrito en la caja: su «Reintentar» solo
//     se ofrece mientras la caja coincide con lo que falló (nunca se reenvía algo distinto de
//     lo que la persona ve). Si la caja cambió, «Enviar» arma un envío NUEVO con lo que se ve
//     y el viejo se descarta (la capa de datos hereda su msgId y lo ya subido).
//   · los mensajes en cola («pendiente») y el último aviso (p. ej. «la foto se envió como
//     archivo original con su ubicación GPS»), que se muestra en «pendiente» y otra vez al
//     confirmarse.
// Si un envío falla (o deja un aviso) con la vista CERRADA, avisa a la página (alAvisoPagina)
// con a quién iba y el comienzo del texto; al reabrir, sale con su «Reintentar». Si falla porque la
// cuenta no tiene el acuerdo vigente (ErrorChat 'acuerdo'), la página vuelve a mostrarlo (alFaltaAcuerdo); al
// aceptarlo, app.js llama acuerdoAceptado() y esos fallidos dicen que ya se puede tocar «Reintentar» (no se reenvían
// solos).
// La vista (conversacion.js) escucha los cambios con escuchar() y pinta desde este estado.
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { TEXTOS_CHAT } from '../../domain/mensajes_textos.js';
import { mensajeDe, sinFallar } from './comun.js';

/** Textos propios de los envíos. */
export const TEXTOS_ENVIOS = Object.freeze({
  // «Pendiente» sale cuando un paso de red se colgó o el guardado pasó su tope: a veces la red sigue viva pero lenta.
  quedoPendiente: 'El mensaje quedó pendiente: la conexión está lenta o se cortó. Se enviará solo; no cierre la página.',
  sinTexto: 'sin texto',
  abrirConversacion: 'Abrir la conversación',
  cerrarAviso: 'Cerrar aviso'
});

/** Cuántos caracteres del texto se muestran al hablar de un mensaje (aviso de página, lista de fallidos). */
export const LARGO_COMIENZO = 60;

/** «el comienzo del texto…» de un envío (o «sin texto»). */
export function comienzoDe(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!t) return TEXTOS_ENVIOS.sinTexto;
  const letras = Array.from(t);
  return letras.length > LARGO_COMIENZO ? letras.slice(0, LARGO_COMIENZO).join('').trimEnd() + '…' : t;
}

/** «1 archivo» / «3 archivos» (o '' sin archivos). */
export function cuantosArchivos(n) {
  const k = Number(n) || 0;
  return k <= 0 ? '' : k === 1 ? '1 archivo' : k + ' archivos';
}

/** La descripción de un envío para la persona: «Fotos de la placa» · 2 archivos. */
export function describirEnvio(envio) {
  const n = envio && envio.archivos ? Array.from(envio.archivos).length : 0;
  return '«' + comienzoDe(envio && envio.texto) + '»' + (n ? ' · ' + cuantosArchivos(n) : '');
}

/** El aviso de PÁGINA de un envío que falló con la conversación cerrada. */
export function textoFalloPagina(para, envio, mensaje) {
  return 'No se envió su mensaje para ' + (para || 'la otra persona') + ': ' + describirEnvio(envio) + '. '
    + String(mensaje || '').trim() + ' Abra la conversación y toque «Reintentar».';
}

/** El aviso de PÁGINA de un envío que dejó avisos (p. ej. la ubicación GPS) con la conversación cerrada. */
export function textoAvisoPagina(para, envio, avisos) {
  return 'Mensaje para ' + (para || 'la otra persona') + ' ' + describirEnvio(envio) + ': ' + avisos.join(' ');
}

/** La firma de lo que se ve en la caja (texto, casilla y QUÉ archivos elegidos). */
export function firmaDe(b) {
  return JSON.stringify([String((b && b.texto) || ''), !!(b && b.original === true), ((b && b.elegidos) || []).map((x) => x.n)]);
}

/**
 * @param {{repo:object, convId:string, para?:string, wakeLock?:object,
 *   alAvisoPagina?:(a:{tipo:'fallo'|'aviso', texto:string, convId:string})=>void,
 *   alFaltaAcuerdo?:(a:{convId:string})=>void}} op
 *   wakeLock: navigator.wakeLock (inyectable; undefined = el del navegador, null = sin Wake Lock).
 *   alFaltaAcuerdo: un envío falló porque la cuenta no tiene el acuerdo vigente (ErrorChat 'acuerdo'): la página
 *   vuelve a mostrar el acuerdo. El envío queda en los fallidos con su «Reintentar» y el borrador no se toca.
 */
export function crearEnvios({ repo, convId, para = '', wakeLock, alAvisoPagina, alFaltaAcuerdo } = {}) {
  const borrador = { texto: '', original: false, elegidos: [], contador: 0 };
  const fallidos = new Map();     // envio → {envio, firma, deLaCaja, mensaje, codigo}
  const pendientes = new Set();   // msgId que respondieron «pendiente» (en cola)
  const oyentes = new Set();
  let activo = null;              // {envio, firma, total, filas:[{nombre, fraccion, fase}], indice, guardando, cancelable}
  let ultimoAviso = null;         // {texto, tipo}
  const bloqueo = wakeLock === undefined ? (globalThis.navigator && globalThis.navigator.wakeLock) : wakeLock;

  const hayVista = () => oyentes.size > 0;
  function avisar(tipo = 'cambio') { for (const fn of [...oyentes]) sinFallar(fn, tipo); }
  function avisarPagina(tipo, texto) {
    if (hayVista() || typeof alAvisoPagina !== 'function') return;
    sinFallar(alAvisoPagina, { tipo, texto, convId });
  }
  function vaciarBorrador() {
    borrador.texto = '';
    borrador.original = false;
    borrador.elegidos = [];
  }

  async function pedirBloqueoPantalla() {
    try { if (bloqueo && typeof bloqueo.request === 'function') return await bloqueo.request('screen'); } catch (_) { /* sin Wake Lock: sigue igual */ }
    return null;
  }

  function anotarFallo(envio, firma, deLaCaja, e) {
    if (e && e.codigo === 'validacion' && e.message === TEXTOS_CHAT.envioReemplazado) { fallidos.delete(envio); return; }
    fallidos.set(envio, { envio, firma, deLaCaja: !!deLaCaja, mensaje: mensajeDe(e), codigo: (e && e.codigo) || 'desconocido' });
    avisarPagina('fallo', textoFalloPagina(para, envio, mensajeDe(e)));
    if (e && e.codigo === 'acuerdo') sinFallar(alFaltaAcuerdo, { convId });
  }

  /** Corre UN envío (el mismo objeto `envio` = los mismos ids en la capa de datos). */
  async function correr(envio, firma, deLaCaja) {
    if (activo) return;
    const total = Array.isArray(envio.archivos) ? envio.archivos.length : 0;
    activo = {
      envio, firma, total, indice: null, guardando: false, cancelable: total > 0,
      filas: Array.from({ length: total }, (_, i) => ({ nombre: (envio.archivos[i] && envio.archivos[i].name) || '', fraccion: 0, fase: '' }))
    };
    ultimoAviso = null;
    avisar('inicio');
    const lock = await pedirBloqueoPantalla();
    const alProgreso = (p) => {
      if (!activo || activo.envio !== envio || !p) return;
      if (p.indice == null) {
        activo.guardando = !(Number(p.fraccion) >= 1);
        activo.cancelable = false;
      } else {
        const f = activo.filas[p.indice];
        if (!f) return;
        activo.indice = p.indice;
        if (p.nombre) f.nombre = p.nombre;
        f.fraccion = Math.max(0, Math.min(1, Number(p.fraccion) || 0));
        f.fase = p.fase || '';
      }
      avisar('progreso');
    };
    try {
      const r = await repo.enviar(convId, envio, alProgreso);
      fallidos.delete(envio);
      if (firmaDe(borrador) === firma) vaciarBorrador();
      const avisos = (r && Array.isArray(r.avisos)) ? r.avisos : [];
      if (r && r.estado === 'pendiente') {
        pendientes.add(r.msgId);
        const aviso = { texto: [TEXTOS_ENVIOS.quedoPendiente, ...avisos].join(' '), tipo: 'aviso' };
        ultimoAviso = aviso;
        if (avisos.length) avisarPagina('aviso', textoAvisoPagina(para, envio, avisos));
        Promise.resolve(r.final).then((r2) => {
          pendientes.delete(r.msgId);
          const otra = (r2 && Array.isArray(r2.avisos)) ? r2.avisos : [];
          if (otra.length) ultimoAviso = { texto: otra.join(' '), tipo: 'aviso' };
          else if (ultimoAviso === aviso) ultimoAviso = null;
          avisar('confirmado');
        }, (e) => {
          pendientes.delete(r.msgId);
          if (ultimoAviso === aviso) ultimoAviso = null;
          // La caja ya se vació al quedar «pendiente»: este fallido vive en la lista, con su texto.
          anotarFallo((e && e.envio) || envio, firma, false, e);
          avisar('fallo');
        });
      } else if (avisos.length) {
        ultimoAviso = { texto: avisos.join(' '), tipo: 'aviso' };
        avisarPagina('aviso', textoAvisoPagina(para, envio, avisos));
      }
      activo = null;
      avisar('enviado');
    } catch (e) {
      anotarFallo((e && e.envio) || envio, firma, deLaCaja, e);
      activo = null;
      avisar('fallo');
    } finally {
      if (lock && typeof lock.release === 'function') sinFallar(() => lock.release());
      if (activo && activo.envio === envio) { activo = null; avisar('fin'); }
    }
  }

  return {
    convId,
    /** Lo escrito en la caja (la vista lo mantiene al día). */
    borrador,
    firma: () => firmaDe(borrador),
    enviando: () => !!activo,
    activo: () => activo,
    aviso: () => ultimoAviso,
    esPendiente: (msgId) => pendientes.has(msgId),
    /** Todos los fallidos (el de la caja incluido), del más viejo al más nuevo. */
    fallidos: () => [...fallidos.values()],
    /** El fallido que sigue escrito en la caja (o null). */
    fallidoDeLaCaja: () => [...fallidos.values()].reverse().find((f) => f.deLaCaja) || null,
    /**
     * Envía lo que se ve en la caja. Si coincide con lo que falló, reusa ESE envío (mismos ids); si
     * no, arma uno NUEVO con los mismos File (la capa de datos reusa lo ya subido) y descarta el viejo.
     */
    enviarCaja() {
      if (activo) return Promise.resolve();
      const firma = firmaDe(borrador);
      const previo = [...fallidos.values()].reverse().find((f) => f.deLaCaja) || null;
      let envio;
      if (previo && previo.firma === firma) envio = previo.envio;
      else {
        if (previo) fallidos.delete(previo.envio);
        envio = { texto: borrador.texto, archivos: borrador.elegidos.map((x) => x.archivo), original: borrador.original === true };
      }
      return correr(envio, firma, true);
    },
    /** «Reintentar» de un fallido: el MISMO envío. El de la caja, solo si la caja sigue igual. */
    reintentar(envio) {
      const f = fallidos.get(envio);
      if (!f || activo) return Promise.resolve();
      if (f.deLaCaja && f.firma !== firmaDe(borrador)) return Promise.resolve();
      return correr(envio, f.firma, f.deLaCaja);
    },
    /** «Cancelar envío» mientras se preparan o suben los archivos (repo.cancelar). */
    cancelar() {
      if (!activo || !activo.cancelable || typeof repo.cancelar !== 'function') return false;
      const ok = !!sinFallar(() => repo.cancelar(activo.envio));
      if (ok) { activo.cancelable = false; avisar('cancelando'); }
      return ok;
    },
    limpiarAviso() { if (ultimoAviso) { ultimoAviso = null; avisar('aviso'); } },
    /**
     * El acuerdo se volvió a aceptar (app.js): los envíos que fallaron porque faltaba ya no dicen «Antes de escribir
     * debe aceptar el acuerdo…» sino TEXTOS_CHAT.acuerdoAceptadoReintentar. No se reenvía nada: la persona toca
     * «Reintentar». @returns {boolean} si cambió alguno.
     */
    acuerdoAceptado() {
      let cambio = false;
      for (const f of fallidos.values()) {
        if (f.codigo !== 'acuerdo') continue;
        f.mensaje = TEXTOS_CHAT.acuerdoAceptadoReintentar;
        f.codigo = 'acuerdo_aceptado';
        cambio = true;
      }
      if (cambio) avisar('acuerdo');
      return cambio;
    },
    /** La vista escucha los cambios (mientras está abierta). @returns {() => void} */
    escuchar(fn) { oyentes.add(fn); return () => { oyentes.delete(fn); }; }
  };
}
