// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — AVISO DE FIRMA PENDIENTE por correo (adaptador, Admin SDK) · 99 §278
// ──────────────────────────────────────────────────────────────
// Lo usa avisosCorreoRemitente cuando el script de Google (ya identificado) pide los correos en cola, cada 10 minutos:
//   · pendientes: mira qué ODT esperan la firma del responsable, encola lo que toque (en TRANSACCIÓN con el estado: una
//     ODT no se avisa dos veces) y presta al script lo que haya en su cola PROPIA (odt_afinia_correos_firma), que no se
//     mezcla con la de los avisos de cumplimiento ni con su resumen;
//   · cerrar: registra si el correo salió (mismo préstamo; repetido no cambia nada).
// Escribe solo el servidor. Las decisiones: domain/odt_afinia_aviso_firma.js (`logica`) y las del préstamo,
// domain/odt_afinia_cumplimiento_remitente.js (`remitente`), inyectadas como en cumplimiento_remitente.mjs.
// ══════════════════════════════════════════════════════════════
const msDe = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : (t && Number.isFinite(t.ms) ? t.ms : 0));
const RESPONSABLE = 'aviso de firma';
const LIMITE_ODT = 200;
const LIMITE_COLA = 10;

export function crearAvisoFirma({ db, FieldValue, logica: L, remitente: R }) {
  const { config, estado, correos } = L.COL_AVISO_FIRMA;
  const refConfig = db.collection(config.col).doc(config.doc);
  const refEstado = db.collection(estado.col).doc(estado.doc);
  const refCorreo = (id) => db.collection(correos).doc(id);

  /** El trato con que ya se le escribe en los avisos de cumplimiento (por su correo); si no, «Ing. » y su nombre. */
  const tratoDe = (azt, conocidos) => {
    const correo = String((azt && azt.correo) || '').toLowerCase();
    const x = (conocidos || []).find((p) => p && p.nombre && correo && String(p.correo || '').toLowerCase() === correo);
    return x ? x.nombre : 'Ing. ' + String((azt && azt.nombre) || '(sin nombre)');
  };

  async function leerPendientes(uid, conocidos) {
    const r = await db.collection('odt_afinia').where('estado', '==', 'PENDIENTE_RESPONSABLE').limit(LIMITE_ODT).get();
    const mias = r.docs.map((d) => ({ id: d.id, d: d.data() || {} })).filter(({ d }) => d.firmantes && d.firmantes.responsable && d.firmantes.responsable.uid === uid);
    if (!mias.length) return [];
    const actos = await db.getAll(...mias.map(({ id }) => db.collection('odt_afinia').doc(id).collection('actos').doc('azt')));
    return mias.map(({ id, d }, i) => ({
      id, nro: d.nro, subestacion: d.subestacion, equipo: d.equipo, fechaTrabajo: d.fechaTrabajo,
      azt: tratoDe(d.firmantes.azt, conocidos), firmadaMs: actos[i].exists ? msDe((actos[i].data() || {}).en) : 0
    }));
  }

  async function encolar(c, pendientes, ahoraMs) {
    return db.runTransaction(async (t) => {
      const s = await t.get(refEstado);
      const e = s.exists ? (s.data() || {}) : {};
      const antes = { avisadas: e.avisadas || {}, ultimoRecordatorio: e.ultimoRecordatorio || '' };
      const d = L.decidirTurno({ pendientes, ...antes, ahoraMs, recordatorio: c.recordatorio });
      for (const [tipo, odts] of [['nuevas', d.nuevas], ['recordatorio', d.recordar]]) {
        if (!odts.length) continue;
        t.create(refCorreo(L.idCorreoFirma(tipo, ahoraMs, odts)), {
          tipo, responsable: RESPONSABLE, para: [c.correo], cc: [], ...L.armarCorreoFirma({ tipo, odts, nombre: c.nombre }),
          nros: odts.map((o) => String(o.nro)), estado: 'pendiente', error: '', intentos: 0, prestamo: '', prestamoHastaMs: 0,
          encoladoEnMs: ahoraMs, creadoEn: FieldValue.serverTimestamp()
        });
      }
      const llaves = (m) => JSON.stringify(Object.entries(m).sort());
      if (llaves(d.avisadas) !== llaves(antes.avisadas) || d.ultimoRecordatorio !== antes.ultimoRecordatorio) {
        t.set(refEstado, { avisadas: d.avisadas, ultimoRecordatorio: d.ultimoRecordatorio, actualizadoEn: FieldValue.serverTimestamp() });
      }
    });
  }

  async function prestar(id, ahoraMs, prestamo) {
    return db.runTransaction(async (t) => {
      const s = await t.get(refCorreo(id));
      const x = s.exists ? (s.data() || {}) : null;
      const d = R.decidirPrestamo(x, { ahoraMs, responsable: RESPONSABLE });
      if (d === 'no') return null;
      if (ahoraMs - (Number(x.encoladoEnMs) || 0) > L.VIGENCIA_CORREO_MS) { t.update(refCorreo(id), { estado: 'descartado', error: 'No salió a tiempo: el recordatorio trae lo vigente.' }); return null; }
      if (d === 'tope') { t.update(refCorreo(id), { estado: 'error', errorPor: 'tope', error: 'El script de Google lo recibió varias veces sin confirmar que lo envió.' }); return null; }
      t.update(refCorreo(id), R.cambiosPrestamo(x, { ahoraMs, prestamo, marca: FieldValue.serverTimestamp() }));
      return { id, para: x.para, cc: x.cc, asunto: x.asunto, texto: x.texto, html: x.html, prestamo };
    });
  }

  return {
    esId: L.esIdCorreoFirma,
    /** Los correos de firma que el script debe enviar en este turno. Con el interruptor apagado, ninguno. */
    async pendientes({ ahoraMs, cupo = Infinity, nuevoPrestamo, conocidos = [] }) {
      const s = await refConfig.get();
      const c = L.normalizarConfigFirma(s.exists ? s.data() : null);
      if (!c.activo || L.errorConfigFirma(c)) return [];
      await encolar(c, await leerPendientes(c.uid, conocidos), ahoraMs);
      const cola = await db.collection(correos).where('estado', 'in', ['pendiente', 'en_envio']).limit(LIMITE_COLA).get();
      const out = [];
      for (const d of cola.docs) {
        if (out.length >= cupo) break;
        const x = await prestar(d.id, ahoraMs, nuevoPrestamo());
        if (x) out.push(x);
      }
      return out;
    },
    /** El resultado que informa el script: la decisión ('enviado', 'error', 'repetido', 'prestamo_distinto', 'no_existe'). */
    async cerrar(id, { prestamo, ok, error, marca }) {
      return db.runTransaction(async (t) => {
        const s = await t.get(refCorreo(id));
        const d = R.decidirResultado(s.exists ? (s.data() || {}) : null, { prestamo, ok });
        const cambios = R.cambiosResultado(d, { error, marca });
        if (Object.keys(cambios).length) t.update(refCorreo(id), cambios);
        return d;
      });
    }
  };
}
