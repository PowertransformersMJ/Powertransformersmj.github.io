// Mensajes (chat directo de SGM, `99 §266`) · capa de datos (data/mensajes.js) contra los dobles en memoria
// (tests/mensajes_dobles.js). Las REGLAS no se evalúan aquí (eso es tests-rules/mensajes.rules.test.js): aquí
// se fija lo que la página ESCRIBE y LEE, campo por campo, y cómo se porta ante fallos, reintentos y sin red.
// Repo público: uids, nombres y correos inventados.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  crearRepositorioMensajes, prepararImagenChat, TIPO_SUBIDA, ESPERA_FRENO_MS, AZAR_FRENO_MS, INTENTOS_LOTE, TOPE_METADATOS_MS,
  SIN_AVANCE_MS, TIEMPO_LOTE_MS, TOPE_TOTAL_MS, ErrorChat as ErrorChatDatos
} from '../assets/js/data/mensajes.js';
import {
  ErrorChat, documentoConversacion, fusionarMensajes, masViejo, ordenarMensajes, vistoPorOtro, TOPES_CHAT, archivoAgregadoDespues,
  idAcuerdo
} from '../assets/js/domain/mensajes.js';
import { ACUERDO_CHAT, TEXTOS_CHAT } from '../assets/js/domain/mensajes_textos.js';
import { metadatosEn } from '../assets/js/domain/informe_brigada_fotos.js';
import {
  MARCA_TS, MUESTRAS, SESIONES, TsFalso, archivoDe, crearFirestoreChat, crearRelojVirtual, crearStorageChat, esperarAvisos, jpeg
} from './mensajes_dobles.js';

const A = SESIONES.admin.uid;
const T = SESIONES.tecnico.uid;
const C = A + '__' + T;
const RUTA_C = 'chat_conv/' + C;
const ID = (c) => c.repeat(20);
const RUTA_ACUERDO = (uid) => 'chat_acuerdos/' + uid + '__' + ACUERDO_CHAT.version;
const sembrarAcuerdo = (base, uid) => base.poner(RUTA_ACUERDO(uid), { version: ACUERDO_CHAT.version, texto: ACUERDO_CHAT.texto, en: MARCA_TS });
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** «El otro escribió»: la conversación queda con actualizadoEn = la hora del doble (sin pasar por las reglas). */
function otroEscribio(base) {
  base.avanzar(1);
  base.store.set(RUTA_C, { ...base.store.get(RUTA_C), actualizadoEn: new TsFalso(base.ahora()) });
}
/** La hora de subida como la toma la pantalla: subidoEnMs si ya viene; si no, la promesa. */
const horaSubida = async (r) => (r.subidoEnMs !== null ? r.subidoEnMs : r.subidoEnMsPromesa);
/** Espera (de verdad, poco) a que `cond()` se cumpla. */
async function hasta(cond, ms = 1500) {
  const fin = Date.now() + ms;
  while (!cond()) { if (Date.now() > fin) throw new Error('no se cumplió a tiempo'); await pausa(2); }
}

/** Redibujo de mentira: JPEG limpio (o con Exif si se pide), y la llamada queda registrada. */
function preparadorFalso({ conExif = false, falla = false } = {}) {
  const llamadas = [];
  const fn = async (archivo, p) => {
    llamadas.push({ nombre: archivo.name, soloMini: !!p.soloMini, lado: p.lado, calidad: p.calidad, ladoMini: p.ladoMini });
    if (falla) throw new Error('El navegador no pudo abrir esta imagen.');
    return {
      foto: p.soloMini ? null : new Blob([jpeg({ exif: conExif, largo: 2000 })], { type: 'image/jpeg' }),
      mini: new Blob([jpeg({ largo: 300 })], { type: 'image/jpeg' })
    };
  };
  return { fn, llamadas };
}

function montar({ como = 'tecnico', fs = {}, st = {}, conConv = true, tiempoLoteMs = 500, prep = preparadorFalso(), extra = {} } = {}) {
  const base = crearFirestoreChat(fs);
  const almacen = crearStorageChat(st);
  const esperas = [];
  let sesion = SESIONES[como];
  const repo = crearRepositorioMensajes({
    sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage,
    sesion: () => sesion, tiempoLoteMs, esperar: async (ms) => { esperas.push(ms); }, prepararImagen: prep.fn, azar: () => 0, ...extra
  });
  if (conConv) {
    base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
  }
  return { base, almacen, repo, esperas, prep, cambiarSesion: (s) => { sesion = s; } };
}

/** Lo que entregó una escucha (todas las llamadas). */
function oyente() {
  const recibidos = []; const errores = [];
  return { recibidos, errores, ok: (x) => recibidos.push(x), mal: (e) => errores.push(e), ultimo: () => recibidos[recibidos.length - 1] };
}

describe('conversaciones: crear, abrir y escuchar la lista', () => {
  test('el admin crea la conversación con 8 campos exactos; si ya existe, la devuelve sin escribir', async () => {
    const { base, repo } = montar({ como: 'admin', conConv: false });
    const r = await repo.crearConversacion({ uid: T, nombre: 'Técnico Prueba' });
    assert.equal(r.creada, true);
    assert.equal(r.convId, C);
    assert.equal(base.lotes.length, 1);
    const op = base.lotes[0].ops[0];
    assert.equal(op.tipo, 'set');
    assert.equal(op.ruta, RUTA_C);
    assert.deepEqual(Object.keys(op.datos).sort(), ['actualizadoEn', 'creadoEn', 'creadoPor', 'leido', 'miembros', 'nombres', 'pendientePara', 'ultimo']);
    assert.deepEqual(op.datos.miembros, [A, T]);
    assert.deepEqual(op.datos.nombres, { [A]: 'Admin Prueba', [T]: 'Técnico Prueba' });
    assert.deepEqual(op.datos.creadoPor, { uid: A, nombre: 'Admin Prueba' });
    assert.equal(op.datos.creadoEn, MARCA_TS);
    assert.equal(op.datos.actualizadoEn, MARCA_TS);
    assert.equal(op.datos.ultimo, null);
    assert.equal(op.datos.pendientePara, null);
    assert.deepEqual(op.datos.leido, {});
    assert.deepEqual(r.conv.otro, { uid: T, nombre: 'Técnico Prueba' });
    const otra = await repo.crearConversacion({ uid: T, nombre: 'Técnico Prueba' });
    assert.equal(otra.creada, false);
    assert.equal(otra.conv.id, C);
    assert.equal(base.lotes.length, 1, 'no vuelve a escribir');
  });

  test('solo un admin con perfil crea; ni consigo mismo ni con un uid raro', async () => {
    const t = montar({ como: 'tecnico', conConv: false });
    await assert.rejects(t.repo.crearConversacion({ uid: A, nombre: 'Admin Prueba' }), (e) => e instanceof ErrorChat && e.codigo === 'sin_permiso');
    const a = montar({ como: 'admin', conConv: false });
    a.cambiarSesion({ ...SESIONES.admin, legacy: true });
    await assert.rejects(a.repo.crearConversacion({ uid: T, nombre: 'x' }), (e) => e.codigo === 'sin_permiso');
    a.cambiarSesion(SESIONES.admin);
    await assert.rejects(a.repo.crearConversacion({ uid: A, nombre: 'Admin Prueba' }), (e) => e.codigo === 'validacion');
    await assert.rejects(a.repo.crearConversacion({ uid: 'msj_otro', nombre: 'x' }), (e) => e.codigo === 'validacion');
    assert.equal(t.base.lotes.length + a.base.lotes.length, 0);
  });

  test('abrir: una conversación que no existe da {existe:false}; un tercero ni siquiera lee', async () => {
    const { repo } = montar({ como: 'admin', conConv: false });
    assert.deepEqual(await repo.abrirConversacion(C), { existe: false, conv: null });
    const t = montar({ como: 'tercero' });
    await assert.rejects(t.repo.abrirConversacion(C), (e) => e.codigo === 'no_existe');
    const ok = montar({ como: 'tecnico' });
    const r = await ok.repo.abrirConversacion(C);
    assert.equal(r.existe, true);
    assert.deepEqual(r.conv.otro, { uid: A, nombre: 'Admin Prueba' });
  });

  test('la lista: where miembros array-contains uid + orderBy actualizadoEn desc + limit 50; solo las mías', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    base.poner('chat_conv/msjOtro1__msjTecnico1', documentoConversacion({ yo: { uid: 'msjOtro1', nombre: 'Otro Admin' }, otro: SESIONES.tecnico, ts: MARCA_TS }));
    base.poner('chat_conv/msjAdmin1__msjTercero1', documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tercero, ts: MARCA_TS }));
    const o = oyente();
    const quitar = repo.escucharConversaciones(o.ok, o.mal);
    await esperarAvisos();
    const q = base.consultas.find((c) => c.via === 'onSnapshot' && c.ruta === 'chat_conv');
    assert.deepEqual(q.filtros, [
      { t: 'where', campo: 'miembros', opr: 'array-contains', valor: T },
      { t: 'orderBy', campo: 'actualizadoEn', dir: 'desc' },
      { t: 'limit', n: 50 }
    ]);
    assert.equal(o.ultimo().desdeCache, false);
    assert.deepEqual(o.ultimo().lista.map((c) => c.id), ['msjOtro1__msjTecnico1', C], 'la más reciente primero');
    assert.deepEqual(o.ultimo().lista[1].otro, { uid: A, nombre: 'Admin Prueba' });
    assert.equal(base.oyentesActivos(), 1);
    quitar();
    assert.equal(base.oyentesActivos(), 0);
    assert.equal(o.errores.length, 0);
  });

  test('sin conexión la lista llega vacía DESDE LA CACHÉ (la pantalla dice «Sin conexión»); al volver, llega la real', async () => {
    const { base, repo } = montar({ como: 'tecnico', fs: { sinConexion: true } });
    const o = oyente();
    const quitar = repo.escucharConversaciones(o.ok, o.mal);
    await esperarAvisos();
    assert.deepEqual(o.ultimo(), { lista: [], desdeCache: true });
    base.conectar();
    await esperarAvisos();
    assert.equal(o.ultimo().desdeCache, false);
    assert.deepEqual(o.ultimo().lista.map((c) => c.id), [C]);
    quitar();
  });

  test('sin conversaciones: vacía desde la caché y, al volver la red, vacía DEL SERVIDOR (includeMetadataChanges)', async () => {
    const { base, repo } = montar({ como: 'tecnico', conConv: false, fs: { sinConexion: true } });
    const o = oyente();
    const quitar = repo.escucharConversaciones(o.ok, o.mal);
    await esperarAvisos();
    assert.deepEqual(o.recibidos, [{ lista: [], desdeCache: true }]);
    base.conectar();
    await esperarAvisos();
    assert.deepEqual(o.recibidos, [{ lista: [], desdeCache: true }, { lista: [], desdeCache: false }],
      'sin la opción, el SDK no avisaría (solo cambian los metadatos) y la pantalla se quedaría en «Sin conexión»');
    quitar();
  });

  test('desuscribir antes de que la escucha arranque también la cierra', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    const quitar = repo.escucharConversaciones(() => {}, () => {});
    quitar();
    await esperarAvisos();
    assert.equal(base.oyentesActivos(), 0);
  });
});

describe('mensajes: la ventana en vivo + «Ver mensajes anteriores» sin perder ninguno', () => {
  const idm = (i) => ('m' + String(i).padStart(3, '0')).padEnd(20, 'x');
  function sembrar(base, desde, hasta) {
    for (let i = desde; i <= hasta; i++) {
      base.poner(RUTA_C + '/mensajes/' + idm(i), { por: { uid: A, nombre: 'Admin Prueba' }, en: MARCA_TS, texto: 'n' + i, adjuntos: [] });
    }
  }

  test('100 mensajes: en vivo los 50 más nuevos, «anteriores» los otros 50; llega uno nuevo y m51 sigue', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    sembrar(base, 1, 100);
    const o = oyente();
    const quitar = repo.escucharMensajes(C, o.ok, o.mal);
    await esperarAvisos();
    const q = base.consultas.find((c) => c.via === 'onSnapshot' && c.ruta === RUTA_C + '/mensajes');
    assert.deepEqual(q.filtros, [{ t: 'orderBy', campo: 'en', dir: 'desc' }, { t: 'limit', n: 50 }]);
    let mapa = fusionarMensajes(new Map(), o.ultimo().mensajes);
    assert.equal(o.ultimo().hayMas, true);
    assert.deepEqual([o.ultimo().mensajes[0].texto, o.ultimo().mensajes[49].texto], ['n51', 'n100'], 'el más viejo primero');

    const ant = await repo.mensajesAnteriores(C, masViejo(mapa));
    assert.deepEqual([ant.mensajes.length, ant.mensajes[0].texto, ant.mensajes[49].texto, ant.hayMas], [50, 'n1', 'n50', true]);
    const qa = base.consultas.find((c) => c.via === 'getDocsFromServer');
    assert.deepEqual(qa.filtros.map((f) => f.t), ['orderBy', 'startAfter', 'limit'], '«anteriores» va al servidor con startAfter + limit');
    mapa = fusionarMensajes(mapa, ant.mensajes);
    const fin = await repo.mensajesAnteriores(C, masViejo(mapa));
    assert.deepEqual(fin, { mensajes: [], hayMas: false });

    sembrar(base, 101, 101);
    await esperarAvisos();
    const vivo = o.ultimo().mensajes.map((m) => m.texto);
    assert.deepEqual([vivo[0], vivo[49]], ['n52', 'n101'], 'm51 ya no está en la ventana en vivo');
    mapa = fusionarMensajes(mapa, o.ultimo().mensajes);
    assert.equal(mapa.size, 101);
    assert.ok(mapa.has(idm(51)), 'm51 se conserva');
    assert.deepEqual(ordenarMensajes(mapa).map((m) => m.texto), Array.from({ length: 101 }, (_, k) => 'n' + (k + 1)));
    quitar();
    assert.equal(base.oyentesActivos(), 0);
  });

  test('una conversación ajena: la escucha avisa el error y no consulta', async () => {
    const { base, repo } = montar({ como: 'tercero' });
    const o = oyente();
    repo.escucharMensajes(C, o.ok, o.mal);
    await esperarAvisos();
    assert.equal(o.errores.length, 1);
    assert.ok(o.errores[0] instanceof ErrorChat);
    assert.equal(o.errores[0].codigo, 'no_existe');
    assert.equal(base.consultas.length, 0);
    await assert.rejects(repo.mensajesAnteriores(C, ID('m')), (e) => e.codigo === 'no_existe');
  });
});

describe('enviar: texto', () => {
  test('UN lote: el mensaje (4 campos) + el update (a) de la conversación, nada más', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    const r = await repo.enviar(C, { texto: '  Ya quedó instalado el ventilador.  ' });
    assert.equal(r.estado, 'enviado');
    assert.match(r.msgId, /^[A-Za-z0-9]{20}$/);
    assert.equal(base.lotes.length, 1);
    const [m, c] = base.lotes[0].ops;
    assert.deepEqual([m.tipo, m.ruta], ['set', RUTA_C + '/mensajes/' + r.msgId]);
    assert.deepEqual(m.datos, { por: { uid: T, nombre: 'Técnico Prueba' }, en: MARCA_TS, texto: 'Ya quedó instalado el ventilador.', adjuntos: [] });
    assert.deepEqual([c.tipo, c.ruta], ['update', RUTA_C]);
    assert.deepEqual(Object.keys(c.datos).sort(), ['actualizadoEn', 'leido.' + T, 'pendientePara', 'ultimo']);
    assert.deepEqual(c.datos, {
      actualizadoEn: MARCA_TS,
      ultimo: { msgId: r.msgId, por: T, resumen: 'Ya quedó instalado el ventilador.', en: MARCA_TS },
      pendientePara: A,
      ['leido.' + T]: { msgId: r.msgId, en: MARCA_TS }
    });
    // Como request.time: la MISMA hora en el mensaje, en ultimo.en, en actualizadoEn y en el leído.
    const conv = base.leer(RUTA_C); const msg = base.leer(RUTA_C + '/mensajes/' + r.msgId);
    assert.equal(conv.ultimo.en, msg.en);
    assert.equal(conv.actualizadoEn, msg.en);
    assert.deepEqual(conv.leido, { [T]: { msgId: r.msgId, en: msg.en } }, 'la clave del otro no se tocó');
  });

  test('resumen: el texto entero si cabe en 120; si no, vacío', async () => {
    const { base, repo } = montar({ como: 'admin' });
    await repo.enviar(C, { texto: 'x'.repeat(121) });
    assert.equal(base.lotes[0].ops[1].datos.ultimo.resumen, '');
    assert.equal(base.lotes[0].ops[1].datos.pendientePara, T);
  });

  test('lo que no se puede enviar se dice antes de subir o escribir nada', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico' });
    await assert.rejects(repo.enviar(C, { texto: '   ' }), (e) => e.codigo === 'validacion' && /Escriba un mensaje/.test(e.message));
    await assert.rejects(repo.enviar(C, { texto: 'a'.repeat(4001) }), (e) => e.codigo === 'validacion');
    const once = Array.from({ length: 11 }, (_, i) => archivoDe(MUESTRAS.pdf(), 'a' + i + '.pdf', 'application/pdf'));
    await assert.rejects(repo.enviar(C, { texto: '', archivos: once }), (e) => e.codigo === 'validacion' && /eligió 11/.test(e.message));
    await assert.rejects(repo.enviar(C, { archivos: [archivoDe(new Uint8Array(0), 'vacio.txt')] }), (e) => e.codigo === 'validacion');
    await assert.rejects(repo.enviar('zz__T', { texto: 'hola' }), (e) => e.codigo === 'no_existe');
    const t = montar({ como: 'tercero' });
    await assert.rejects(t.repo.enviar(C, { texto: 'hola' }), (e) => e.codigo === 'no_existe');
    assert.equal(base.lotes.length + almacen.subidas.length + t.base.lotes.length, 0);
  });

  test('sesión vencida → ErrorChat cuenta', async () => {
    const { repo, cambiarSesion } = montar({ como: 'tecnico' });
    cambiarSesion(null);
    await assert.rejects(repo.enviar(C, { texto: 'hola' }), (e) => e instanceof ErrorChat && e.codigo === 'cuenta');
    assert.throws(() => repo.quienSoy(), (e) => e.codigo === 'cuenta');
    assert.equal(ErrorChatDatos, ErrorChat, 'data/mensajes.js reexporta la misma clase');
  });
});

describe('enviar: fotos, videos y archivos', () => {
  test('foto: se redibuja SIN Exif (2560 · 0,85), se sube como octet-stream con su miniatura limpia', async () => {
    const prep = preparadorFalso();
    const { base, almacen, repo } = montar({ como: 'tecnico', prep });
    const original = MUESTRAS.jpegConExif();
    assert.deepEqual(metadatosEn(original), ['Exif'], 'la foto del celular trae Exif');
    const r = await repo.enviar(C, { texto: 'Placa', archivos: [archivoDe(original, 'IMG_0001.JPG', 'image/jpeg')] });
    assert.deepEqual(prep.llamadas, [{ nombre: 'IMG_0001.JPG', soloMini: false, lado: 2560, calidad: 0.85, ladoMini: 640 }]);
    const adj = base.lotes[0].ops[0].datos.adjuntos;
    assert.equal(adj.length, 1);
    assert.deepEqual(Object.keys(adj[0]).sort(), ['bytes', 'id', 'mini', 'nombre', 'tipo']);
    assert.match(adj[0].id, /^[A-Za-z0-9]{20}$/);
    assert.equal(adj[0].nombre, 'IMG_0001.jpg');
    assert.equal(adj[0].tipo, 'image/jpeg');
    assert.equal(adj[0].mini, true);
    const ruta = 'chat/' + C + '/' + T + '/' + r.msgId + '/' + adj[0].id;
    const subida = await almacen.bytes(ruta);
    assert.equal(adj[0].bytes, subida.length);
    assert.deepEqual(metadatosEn(subida), [], 'lo subido no trae Exif ni GPS');
    assert.notDeepEqual(subida, original);
    assert.deepEqual(metadatosEn(await almacen.bytes(ruta + '_mini')), []);
    // La miniatura también va con uploadBytesResumable: así «Cancelar envío» la corta con task.cancel().
    assert.deepEqual(almacen.subidas.map((s) => [s.ruta, s.modo, s.contentType, s.resultado]), [
      [ruta, 'resumable', TIPO_SUBIDA, 'subido'],
      [ruta + '_mini', 'resumable', TIPO_SUBIDA, 'subido']
    ]);
    assert.equal(TIPO_SUBIDA, 'application/octet-stream');
  });

  test('si lo redibujado todavía trae Exif, NO se sube ni se escribe nada', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico', prep: preparadorFalso({ conExif: true }) });
    await assert.rejects(repo.enviar(C, { archivos: [archivoDe(MUESTRAS.jpegConExif(), 'a.jpg', 'image/jpeg')] }),
      (e) => e instanceof ErrorChat && e.codigo === 'metadatos');
    assert.equal(almacen.subidas.length, 0);
    assert.equal(base.lotes.length, 0);
  });

  test('«Enviar fotos como archivo original»: va el archivo tal cual (puede llevar GPS) y su miniatura limpia', async () => {
    const prep = preparadorFalso();
    const { base, almacen, repo } = montar({ como: 'tecnico', prep });
    const original = MUESTRAS.jpegConExif();
    const r = await repo.enviar(C, { archivos: [archivoDe(original, 'IMG_0002.JPG', 'image/jpeg')], original: true });
    assert.equal(prep.llamadas[0].soloMini, true, 'solo se dibuja la miniatura');
    const adj = base.lotes[0].ops[0].datos.adjuntos[0];
    assert.deepEqual([adj.nombre, adj.tipo, adj.bytes, adj.mini], ['IMG_0002.JPG', 'image/jpeg', original.length, true]);
    const ruta = 'chat/' + C + '/' + T + '/' + r.msgId + '/' + adj.id;
    assert.deepEqual(await almacen.bytes(ruta), original);
    assert.deepEqual(metadatosEn(await almacen.bytes(ruta + '_mini')), []);
  });

  test('una foto que el navegador no abre (HEIC en Chrome) va como archivo, sin miniatura, y se avisa', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico', prep: preparadorFalso({ falla: true }) });
    const heic = MUESTRAS.heic();
    const r = await repo.enviar(C, { archivos: [archivoDe(heic, 'IMG_0003.HEIC', 'image/heic')] });
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /no pudo abrir la foto.*IMG_0003\.HEIC/);
    const adj = base.lotes[0].ops[0].datos.adjuntos[0];
    assert.deepEqual([adj.nombre, adj.tipo, adj.mini], ['IMG_0003.HEIC', 'image/heic', false]);
    assert.equal(almacen.subidas.length, 1);
    assert.deepEqual(await almacen.bytes(almacen.subidas[0].ruta), heic);
  });

  test('video y PDF: no se redibujan; barra de progreso por archivo hasta el lote', async () => {
    const prep = preparadorFalso();
    const { base, almacen, repo } = montar({ como: 'admin', prep });
    const eventos = [];
    const envio = { texto: 'Video de la prueba', archivos: [archivoDe(MUESTRAS.mp4(), 'VID_0001.mp4', 'video/mp4'), archivoDe(MUESTRAS.pdf(), 'Acta\u202Efdp.exe', 'application/pdf')] };
    await repo.enviar(C, envio, (p) => eventos.push(p));
    assert.equal(prep.llamadas.length, 0);
    const adj = base.lotes[0].ops[0].datos.adjuntos;
    assert.deepEqual(adj.map((a) => [a.nombre, a.tipo, a.mini]), [['VID_0001.mp4', 'video/mp4', false], ['Actafdp.exe', 'application/pdf', false]]);
    assert.ok(almacen.subidas.every((s) => s.modo === 'resumable' && s.contentType === TIPO_SUBIDA));
    const delVideo = eventos.filter((e) => e.indice === 0 && e.fase === 'subiendo').map((e) => e.fraccion);
    assert.ok(delVideo.length >= 3, 'varios avances');
    assert.deepEqual(delVideo, [...delVideo].sort((a, b) => a - b), 'la barra no retrocede');
    assert.equal(delVideo[delVideo.length - 1], 1);
    assert.deepEqual(eventos.filter((e) => e.fase === 'subido').map((e) => e.indice), [0, 1]);
    assert.ok(eventos.every((e) => e.total === 2));
    assert.deepEqual(eventos.filter((e) => e.fase === 'guardando').map((e) => [e.indice, e.fraccion]), [[null, 0], [null, 1]]);
    assert.equal(eventos[0].nombre, 'VID_0001.mp4');
  });

  test('una barra de progreso que lanza no tumba el envío', async () => {
    const { base, repo } = montar({ como: 'admin' });
    const r = await repo.enviar(C, { archivos: [archivoDe(MUESTRAS.pdf(), 'a.pdf')] }, () => { throw new Error('pantalla rota'); });
    assert.equal(r.estado, 'enviado');
    assert.equal(base.lotes.length, 1);
  });
});

describe('el redibujo por defecto (createImageBitmap + lienzo), con un navegador de mentira', () => {
  /** Instala createImageBitmap y OffscreenCanvas falsos; devuelve lo que se dibujó y se pidió. */
  function navegadorFalso({ ancho = 4000, alto = 3000, rechazaOpcion = false, pesoMini = () => 300 } = {}) {
    const r = { dibujos: [], calidades: [], cerrados: 0, opciones: [], liberados: 0 };
    globalThis.createImageBitmap = async (_blob, opts) => {
      r.opciones.push(opts || null);
      if (opts && rechazaOpcion) throw new TypeError('opción no soportada');
      return { width: ancho, height: alto, close() { r.cerrados += 1; } };
    };
    globalThis.OffscreenCanvas = class {
      constructor(w, h) { this._w = w; this._h = h; }
      get width() { return this._w; }
      set width(v) { this._w = v; if (v === 0) r.liberados += 1; }
      get height() { return this._h; }
      set height(v) { this._h = v; }
      getContext() { return { fillRect() {}, drawImage: (_f, _x, _y, w, h) => r.dibujos.push([w, h]) }; }
      async convertToBlob({ type, quality }) {
        r.calidades.push(quality);
        const largo = this._w <= 640 && this._h <= 640 ? pesoMini(quality) : 5000;
        return new Blob([jpeg({ largo })], { type });
      }
    };
    return r;
  }
  const limpiar = () => { delete globalThis.createImageBitmap; delete globalThis.OffscreenCanvas; };

  test('foto de 4000 × 3000 → 2560 × 1920 a calidad 0,85 y miniatura 640 × 480; cierra el bitmap y suelta los lienzos', async () => {
    const r = navegadorFalso();
    try {
      const out = await prepararImagenChat(new Blob([MUESTRAS.jpegConExif()]));
      assert.deepEqual(r.dibujos, [[2560, 1920], [640, 480]]);
      assert.deepEqual(r.calidades, [0.85, 0.8]);
      assert.deepEqual(r.opciones, [{ imageOrientation: 'from-image' }], 'respeta la orientación de la cámara');
      assert.equal(r.cerrados, 1);
      assert.equal(r.liberados, 2);
      assert.equal(out.foto.type, 'image/jpeg');
      assert.equal(out.mini.type, 'image/jpeg');
    } finally { limpiar(); }
  });

  test('no agranda una foto pequeña; solo miniatura con soloMini; si la miniatura pasa de 512 KiB baja la calidad', async () => {
    let r = navegadorFalso({ ancho: 800, alto: 600 });
    try {
      await prepararImagenChat(new Blob([MUESTRAS.png()]));
      assert.deepEqual(r.dibujos, [[800, 600], [640, 480]]);
    } finally { limpiar(); }
    r = navegadorFalso({ pesoMini: (q) => (q > 0.7 ? 600 * 1024 : 200) });
    try {
      const out = await prepararImagenChat(new Blob([MUESTRAS.jpeg()]), { lado: 2560, calidad: 0.85, ladoMini: 640, calidadesMini: [0.8, 0.65, 0.5], soloMini: true });
      assert.equal(out.foto, null);
      assert.deepEqual(r.calidades, [0.8, 0.65]);
      assert.ok(out.mini.size <= TOPES_CHAT.mini);
    } finally { limpiar(); }
  });

  test('un Safari que no acepta la opción de orientación: se intenta sin ella', async () => {
    const r = navegadorFalso({ rechazaOpcion: true });
    try {
      const out = await prepararImagenChat(new Blob([MUESTRAS.jpeg()]));
      assert.deepEqual(r.opciones, [{ imageOrientation: 'from-image' }, null]);
      assert.ok(out.foto);
    } finally { limpiar(); }
  });

  test('el repositorio usa este redibujo si no se le inyecta otro: lo subido es el JPEG nuevo, sin Exif', async () => {
    const r = navegadorFalso();
    try {
      const base = crearFirestoreChat();
      const almacen = crearStorageChat();
      base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
      const repo = crearRepositorioMensajes({ sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage, sesion: SESIONES.tecnico });
      const res = await repo.enviar(C, { archivos: [archivoDe(MUESTRAS.jpegConExif(), 'IMG.jpg', 'image/jpeg')] });
      const adj = base.lotes[0].ops[0].datos.adjuntos[0];
      const subida = await almacen.bytes('chat/' + C + '/' + T + '/' + res.msgId + '/' + adj.id);
      assert.equal(subida.length, 5000);
      assert.deepEqual(metadatosEn(subida), []);
      assert.equal(adj.mini, true);
      assert.equal(r.cerrados, 1);
    } finally { limpiar(); }
  });

  test('sin createImageBitmap (navegador viejo) la foto va como archivo y se avisa', async () => {
    const base = crearFirestoreChat();
    const almacen = crearStorageChat();
    base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
    const repo = crearRepositorioMensajes({ sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage, sesion: SESIONES.tecnico });
    const res = await repo.enviar(C, { archivos: [archivoDe(MUESTRAS.jpeg(), 'a.jpg', 'image/jpeg')] });
    assert.equal(res.avisos.length, 1);
    assert.equal(base.lotes[0].ops[0].datos.adjuntos[0].mini, false);
  });
});

describe('enviar: reintentos sin duplicar', () => {
  test('falla la subida del 2.º archivo; al reintentar con el MISMO envío no se vuelve a subir el 1.º (getMetadata)', async () => {
    let k = 0;
    const { base, almacen, repo } = montar({ como: 'tecnico', st: { falloSubida: (_ruta, modo) => modo === 'resumable' && ++k === 2 } });
    const envio = { texto: 'Dos archivos', archivos: [archivoDe(MUESTRAS.pdf(), 'uno.pdf'), archivoDe(MUESTRAS.mp4(), 'dos.mp4', 'video/mp4')] };
    let error = null;
    try { await repo.enviar(C, envio); } catch (e) { error = e; }
    assert.ok(error instanceof ErrorChat);
    assert.equal(error.codigo, 'red');
    assert.equal(error.envio, envio, 'el error trae el envío para «Reintentar»');
    assert.equal(base.lotes.length, 0, 'sin todos los archivos no se escribe el mensaje');
    const r = await repo.enviar(C, envio);
    assert.equal(r.estado, 'enviado');
    const subidos = almacen.subidas.filter((s) => s.resultado === 'subido').map((s) => s.ruta);
    assert.equal(subidos.length, 2);
    assert.equal(new Set(subidos).size, 2, 'cada archivo se subió UNA vez');
    assert.ok(!almacen.subidas.some((s) => s.resultado === 'sobrescribir_negado'), 'nunca intentó subir encima');
    assert.equal(base.lotes.length, 1);
    const adj = base.lotes[0].ops[0].datos.adjuntos;
    assert.deepEqual(adj.map((a) => 'chat/' + C + '/' + T + '/' + r.msgId + '/' + a.id).sort(), [...subidos].sort(), 'los mismos ids del primer intento');
  });

  test('dos toques seguidos en «Enviar» con el mismo envío: una sola subida por archivo y un solo lote', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico' });
    const envio = { texto: 'doble toque', archivos: [archivoDe(MUESTRAS.pdf(), 'acta.pdf'), archivoDe(MUESTRAS.mp4(), 'v.mp4', 'video/mp4')] };
    const [a, b] = await Promise.all([repo.enviar(C, envio), repo.enviar(C, envio)]);
    assert.equal(a.msgId, b.msgId);
    assert.deepEqual(almacen.subidas.map((x) => x.resultado), ['subido', 'subido']);
    assert.equal(base.lotes.length, 1);
    assert.equal((await repo.enviar(C, envio)).estado, 'enviado', 'después: ya guardado');
    assert.equal(base.lotes.length, 1);
  });

  test('el lote entró pero se perdió la respuesta: el reintento lo encuentra y NO escribe otro', async () => {
    const { base, repo } = montar({ como: 'tecnico', fs: { perderRespuesta: 1 } });
    const envio = { texto: 'hola' };
    await assert.rejects(repo.enviar(C, envio), (e) => e.codigo === 'red' && e.envio === envio);
    const r = await repo.enviar(C, envio);
    assert.equal(r.estado, 'enviado');
    assert.equal(base.lotes.length, 1);
    assert.ok(base.leer(RUTA_C + '/mensajes/' + r.msgId));
    const otra = await repo.enviar(C, envio);
    assert.equal(otra.msgId, r.msgId, 'ya guardado: no hace nada');
    assert.equal(base.lotes.length, 1);
  });

  test('el freno de 1 s niega el lote: se reintenta (mismo msgId) con espera creciente y algo de azar', async () => {
    // El freno de verdad: entre una negativa y otra, el otro escribió (actualizadoEn cambia cada vez: frenoLotes del doble).
    const { base, repo, esperas } = montar({ como: 'tecnico', fs: { frenoLotes: 2 }, extra: { azar: () => 0.5 } });
    sembrarAcuerdo(base, T);
    const r = await repo.enviar(C, { texto: 'otro mensaje' });
    assert.equal(r.estado, 'enviado');
    assert.deepEqual([ESPERA_FRENO_MS, AZAR_FRENO_MS, INTENTOS_LOTE], [1200, 700, 6]);
    assert.deepEqual(esperas, [1200 + 350, 2400 + 350], '1200 ms × intento + el azar (0..700 ms)');
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['denegado', 'denegado', 'entro']);
    assert.equal(new Set(base.lotes.map((l) => l.ops[0].ruta)).size, 1, 'el mismo msgId');
  });

  test('negado las 6 veces POR EL FRENO (el otro escribe entre cada intento): error en llano que pide «Reintentar» (nunca «Recargue»), con el envío', async () => {
    const { base, repo, esperas } = montar({ como: 'tecnico', fs: { frenoLotes: 99 } });
    sembrarAcuerdo(base, T);
    const envio = { texto: 'hola' };
    await assert.rejects(repo.enviar(C, envio), (e) => e.codigo === 'sin_permiso' && e.message === TEXTOS_CHAT.noAceptoMensaje && e.envio === envio);
    assert.match(TEXTOS_CHAT.noAceptoMensaje, /Toque «Reintentar».*avise al administrador/);
    assert.doesNotMatch(TEXTOS_CHAT.noAceptoMensaje, /[Rr]ecargue/);
    assert.equal(base.lotes.length, 6, '6 intentos en total, no más');
    assert.deepEqual(esperas, [1200, 2400, 3600, 4800, 6000]);
  });

  test('si la conversación no se puede leer (red), no se sabe si es el freno: se reintenta como antes (6 intentos)', async () => {
    const { base, repo, esperas } = montar({ como: 'tecnico', fs: { denegarLotes: 99 } });
    sembrarAcuerdo(base, T);
    const leer = base.F.getDocFromServer;
    base.F.getDocFromServer = (r) => (r.path === RUTA_C ? Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })) : leer(r));
    const envio = { texto: 'hola' };
    await assert.rejects(repo.enviar(C, envio), (e) => e.codigo === 'sin_permiso' && e.message === TEXTOS_CHAT.noAceptoMensaje && e.envio === envio);
    assert.equal(base.lotes.length, 6);
    assert.deepEqual(esperas, [1200, 2400, 3600, 4800, 6000]);
  });

  test('antes de cada reintento mira si el mensaje ya entró: si está, no escribe otro lote', async () => {
    let base = null; let primera = true;
    base = crearFirestoreChat({
      reglas: (ops) => {
        if (!primera) return null;
        primera = false;
        base.poner(ops[0].ruta, { ...ops[0].datos, en: MARCA_TS });   // otro intento ya lo había dejado guardado
        return 'permission-denied';
      }
    });
    const almacen = crearStorageChat();
    base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
    sembrarAcuerdo(base, T);
    const repo = crearRepositorioMensajes({ sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage, sesion: SESIONES.tecnico, esperar: async () => {} });
    const r = await repo.enviar(C, { texto: 'una vez' });
    assert.equal(r.estado, 'enviado');
    assert.equal(base.lotes.length, 1, 'solo el intento negado: el reintento encontró el mensaje');
    assert.ok(base.lecturas.some((l) => l.via === 'getDocFromServer' && l.ruta === RUTA_C + '/mensajes/' + r.msgId));
  });

  test('negado y sin acuerdo aceptado: el error dice que falta aceptar el acuerdo', async () => {
    const { repo } = montar({ como: 'tecnico', fs: { denegarLotes: 2 } });
    await assert.rejects(repo.enviar(C, { texto: 'hola' }), (e) => e.codigo === 'acuerdo' && /aceptar el acuerdo/.test(e.message));
  });

  test('sin respuesta a tiempo: «pendiente»; un segundo intento NO manda otro lote; al confirmar, «enviado»', async () => {
    const { base, repo } = montar({ como: 'tecnico', fs: { colgarLotes: true }, tiempoLoteMs: 20 });
    const o = oyente();
    const quitar = repo.escucharMensajes(C, o.ok, o.mal);
    await esperarAvisos();
    const envio = { texto: 'sin señal' };
    const r = await repo.enviar(C, envio);
    assert.equal(r.estado, 'pendiente');
    assert.ok(r.final instanceof Promise);
    await esperarAvisos();
    assert.deepEqual(o.ultimo().mensajes.map((m) => [m.texto, m.pendiente, typeof m.enMs]), [['sin señal', true, 'number']],
      'se ve «Enviando…» con la hora estimada');
    const otra = await repo.enviar(C, envio);
    assert.equal(otra.estado, 'pendiente');
    assert.equal(base.lotes.length, 1, 'no se manda otro lote mientras el primero sigue en cola');
    base.confirmarPendientes();
    assert.deepEqual(await r.final, { estado: 'enviado', msgId: r.msgId, convId: C, avisos: [] });
    await esperarAvisos();
    assert.equal(o.ultimo().mensajes[0].pendiente, false);
    assert.equal((await repo.enviar(C, envio)).estado, 'enviado');
    assert.equal(base.lotes.length, 1);
    quitar();
  });
});

describe('marcar leído', () => {
  async function conNovedad() {
    const m = montar({ como: 'admin' });
    const r = await m.repo.enviar(C, { texto: 'Revise la ODT, por favor.' });
    m.cambiarSesion(SESIONES.tecnico);
    const { conv } = await m.repo.abrirConversacion(C);
    return { ...m, conv, msgId: r.msgId };
  }

  test('con novedad: update (b) con SOLO mi leído y pendientePara a null', async () => {
    const { base, repo, conv, msgId } = await conNovedad();
    assert.equal(conv.novedad, true);
    assert.equal(conv.pendientePara, T);
    assert.equal(await repo.marcarLeido(C, conv), true);
    const op = base.lotes[1].ops[0];
    assert.deepEqual([op.tipo, op.ruta], ['update', RUTA_C]);
    assert.deepEqual(op.datos, { ['leido.' + T]: { msgId, en: MARCA_TS }, pendientePara: null });
    const guardada = base.leer(RUTA_C);
    assert.equal(guardada.pendientePara, null);
    assert.equal(guardada.leido[T].msgId, msgId);
    assert.equal(guardada.leido[A].msgId, msgId, 'el leído del otro no cambió');
    // El admin ve «Visto dd/mm hh:mm» bajo su último mensaje.
    const conAdmin = { id: C, ...guardada, leido: { [T]: { msgId, enMs: guardada.leido[T].en } } };
    assert.deepEqual(vistoPorOtro(conAdmin, A), { msgId, enMs: guardada.leido[T].en });
  });

  test('sin novedad no escribe; un mismo msgId se intenta UNA vez (sin bucles si la regla lo niega)', async () => {
    const { base, repo, conv } = await conNovedad();
    base.opciones.denegarLotes = 1;
    assert.equal(await repo.marcarLeido(C, conv), false, 'negado (la conversación cambió): no lanza');
    assert.equal(await repo.marcarLeido(C, conv), false, 'no se vuelve a intentar');
    assert.equal(base.lotes.length, 2, 'el envío + un solo intento de marcar');
    const ya = { ...conv, leido: { [T]: { msgId: conv.ultimo.msgId, enMs: 1 } } };
    assert.equal(await repo.marcarLeido(C, ya), false);
    assert.equal(await repo.marcarLeido(C, { ...conv, ultimo: null }), false);
    assert.equal(base.lotes.length, 2);
  });

  test('lo propio nunca es «nuevo»: el remitente no marca', async () => {
    const m = montar({ como: 'admin' });
    await m.repo.enviar(C, { texto: 'hola' });
    const { conv } = await m.repo.abrirConversacion(C);
    assert.equal(conv.novedad, false);
    assert.equal(await m.repo.marcarLeido(C, conv), false);
    assert.equal(m.base.lotes.length, 1);
  });
});

describe('bajar archivos: se vuelven a tipar por sus BYTES', () => {
  const MSG = ID('m');
  const msg = { id: MSG, por: { uid: A, nombre: 'Admin Prueba' } };
  const ruta = (id, sufijo = '') => 'chat/' + C + '/' + A + '/' + MSG + '/' + id + sufijo;
  async function conObjetos() {
    const m = montar({ como: 'tecnico' });
    m.almacen.poner(ruta(ID('j')), MUESTRAS.jpeg());
    m.almacen.poner(ruta(ID('h')), MUESTRAS.html(), 'text/html');
    m.almacen.poner(ruta(ID('s')), MUESTRAS.svg());
    m.almacen.poner(ruta(ID('v')), MUESTRAS.mp4());
    m.almacen.poner(ruta(ID('p')), MUESTRAS.pdf());
    m.almacen.poner(ruta(ID('j'), '_mini'), MUESTRAS.jpeg());
    m.almacen.poner(ruta(ID('k'), '_mini'), MUESTRAS.png());
    return m;
  }

  test('imagen JPEG → image/jpeg; video MP4 → video/mp4; HTML, SVG y PDF → application/octet-stream', async () => {
    const { repo } = await conObjetos();
    const conv = { id: C };
    const casos = [[ID('j'), 'imagen', 'image/jpeg'], [ID('v'), 'video', 'video/mp4'], [ID('h'), 'archivo', 'application/octet-stream'],
      [ID('s'), 'archivo', 'application/octet-stream'], [ID('p'), 'archivo', 'application/octet-stream']];
    for (const [id, clase, mime] of casos) {
      const r = await repo.bajarArchivo(conv, msg, { id, mini: false });
      assert.equal(r.clase, clase, id);
      assert.equal(r.mime, mime, id);
      assert.equal(r.blob.type, mime, 'el blob NO lleva el tipo guardado (' + id + ')');
    }
    const h = await repo.bajarArchivo(C, msg, { id: ID('h') });
    assert.notEqual(h.blob.type, 'text/html', 'aunque se haya subido como text/html');
    assert.equal((await repo.bajarArchivo(C, msg, { id: ID('p') })).etiqueta, 'PDF');
  });

  test('los bytes llegan intactos', async () => {
    const { repo } = await conObjetos();
    const r = await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.deepEqual(new Uint8Array(await r.blob.arrayBuffer()), MUESTRAS.mp4());
    assert.equal(r.bytes, MUESTRAS.mp4().length);
  });

  test('miniatura: solo si sus bytes son JPEG; si el adjunto no tiene, no se pide', async () => {
    const { repo, almacen } = await conObjetos();
    const j = await repo.bajarArchivo(C, msg, { id: ID('j'), mini: true }, { mini: true });
    assert.deepEqual([j.clase, j.mime], ['imagen', 'image/jpeg']);
    const k = await repo.bajarArchivo(C, msg, { id: ID('k'), mini: true }, { mini: true });
    assert.deepEqual([k.clase, k.mime], ['archivo', 'application/octet-stream'], 'una miniatura PNG no se muestra');
    const antes = almacen.descargas.length;
    await assert.rejects(repo.bajarArchivo(C, msg, { id: ID('j'), mini: false }, { mini: true }), (e) => e.codigo === 'no_existe');
    assert.equal(almacen.descargas.length, antes);
  });

  test('una bajada por archivo en la sesión; olvidarArchivos la libera', async () => {
    const { repo, almacen } = await conObjetos();
    const a = await repo.bajarArchivo(C, msg, { id: ID('j') });
    const b = await repo.bajarArchivo(C, msg, { id: ID('j') });
    assert.equal(a.blob, b.blob, 'el MISMO blob (cada llamada devuelve un objeto nuevo)');
    assert.equal(almacen.descargas.length, 1);
    repo.olvidarArchivos(C);
    await repo.bajarArchivo(C, msg, { id: ID('j') });
    assert.equal(almacen.descargas.length, 2);
    repo.olvidarArchivos();
    await repo.bajarArchivo(C, msg, { id: ID('j') });
    assert.equal(almacen.descargas.length, 3);
  });

  test('un fallo no queda en la caché; rutas ajenas o ids malos no se piden', async () => {
    const { repo, almacen } = await conObjetos();
    await assert.rejects(repo.bajarArchivo(C, msg, { id: ID('n') }), (e) => e.codigo === 'no_existe');
    almacen.poner(ruta(ID('n')), MUESTRAS.gif89());
    assert.equal((await repo.bajarArchivo(C, msg, { id: ID('n') })).mime, 'image/gif');
    const n = almacen.descargas.length;
    await assert.rejects(repo.bajarArchivo(C, { id: MSG, por: { uid: 'msjTercero1' } }, { id: ID('j') }), (e) => e.codigo === 'validacion');
    await assert.rejects(repo.bajarArchivo(C, msg, { id: '../../x' }), (e) => e.codigo === 'validacion');
    await assert.rejects(repo.bajarArchivo('msjAdmin1__msjTercero1', msg, { id: ID('j') }), (e) => e.codigo === 'no_existe');
    assert.equal(almacen.descargas.length, n);
  });
});

describe('acuerdo de uso', () => {
  test('aceptar crea chat_acuerdos/{uid}__{versión} con versión, texto exacto y hora; aceptar otra vez no escribe', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    assert.equal(await repo.acuerdoAceptado(), false);
    assert.deepEqual(await repo.aceptarAcuerdo(), { yaEstaba: false });
    assert.equal(base.lotes.length, 1);
    const op = base.lotes[0].ops[0];
    assert.deepEqual([op.tipo, op.ruta], ['set', 'chat_acuerdos/' + T + '__chat-acuerdo-v1']);
    assert.equal(op.ruta, 'chat_acuerdos/' + idAcuerdo(T));
    assert.deepEqual(op.datos, { version: 'chat-acuerdo-v1', texto: ACUERDO_CHAT.texto, en: MARCA_TS });
    assert.equal(await repo.acuerdoAceptado(), true);
    assert.deepEqual(await repo.aceptarAcuerdo(), { yaEstaba: true });
    assert.equal(base.lotes.length, 1);
    const { aceptarAcuerdo, acuerdoAceptado } = repo;
    assert.equal(await acuerdoAceptado(), true, 'sirve aunque la pantalla tome el método suelto');
    assert.deepEqual(await aceptarAcuerdo(), { yaEstaba: true });
  });

  test('un acuerdo de otra versión (u otro id) no cuenta', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    base.poner('chat_acuerdos/' + T + '__chat-acuerdo-v0', { version: 'chat-acuerdo-v0', texto: 'x'.repeat(100), en: MARCA_TS });
    base.poner('chat_acuerdos/' + T, { version: ACUERDO_CHAT.version, texto: ACUERDO_CHAT.texto, en: MARCA_TS });
    assert.equal(await repo.acuerdoAceptado(), false);
  });

  test('pasar a v2: quien aceptó v1 CREA otro documento (el de v1 no se toca) y no queda atrapado', async () => {
    const V2 = Object.freeze({ version: 'chat-acuerdo-v2', titulo: 'x', texto: ACUERDO_CHAT.texto + '\n7. Punto nuevo de prueba.' });
    const { base, repo } = montar({ como: 'tecnico', extra: { acuerdo: V2 } });
    sembrarAcuerdo(base, T);   // ya había aceptado v1
    const v1 = base.leer(RUTA_ACUERDO(T));
    assert.equal(await repo.acuerdoAceptado(), false, 'v1 no sirve para v2: la página vuelve a mostrar el acuerdo');
    assert.deepEqual(await repo.aceptarAcuerdo(), { yaEstaba: false });
    const op = base.lotes[0].ops[0];
    assert.deepEqual([op.tipo, op.ruta], ['set', 'chat_acuerdos/' + T + '__chat-acuerdo-v2'], 'un documento NUEVO (la regla solo deja crear)');
    assert.deepEqual(op.datos, { version: 'chat-acuerdo-v2', texto: V2.texto, en: MARCA_TS });
    assert.deepEqual(base.leer(RUTA_ACUERDO(T)), v1, 'el de v1 queda igual');
    assert.equal(await repo.acuerdoAceptado(), true);
  });

  test('otra pestaña lo aceptó en el mismo instante (la regla niega el segundo): «ya estaba»', async () => {
    const { base, repo } = montar({ como: 'tecnico', fs: { denegarLotes: 1 } });
    const original = base.F.getDocFromServer;
    let lecturas = 0;
    base.F.getDocFromServer = async (r) => { lecturas += 1; if (lecturas === 2) sembrarAcuerdo(base, T); return original(r); };
    assert.deepEqual(await repo.aceptarAcuerdo(), { yaEstaba: true });
  });

  test('sin conexión: error en llano (no «no aceptado»)', async () => {
    const { repo } = montar({ como: 'tecnico', fs: { sinConexion: true } });
    await assert.rejects(repo.acuerdoAceptado(), (e) => e.codigo === 'red');
  });
});

describe('personas para conversar (solo admin)', () => {
  test('activas, no visitantes, menos él y con uid alfanumérico; ordenadas; consulta con limit', async () => {
    const { base, repo } = montar({ como: 'admin' });
    base.poner('usuarios/' + A, { nombre: 'Admin Prueba', rol: 'admin', activo: true, email: 'admin@prueba.test' });
    base.poner('usuarios/msjTecnico1', { nombre: 'Técnico Prueba', rol: 'tecnico', activo: true, email: 'tecnico@prueba.test' });
    base.poner('usuarios/msjBrigada1', { nombre: 'Brigadista Prueba', rol: 'brigadista', activo: true, email: 'brigada@prueba.test' });
    base.poner('usuarios/msjInactivo1', { nombre: 'Inactivo Prueba', rol: 'tecnico', activo: false });
    base.poner('usuarios/msjVisita1', { nombre: 'Visita Prueba', rol: 'Visitante', activo: true });
    base.poner('usuarios/msj_guion', { nombre: 'Guion Prueba', rol: 'tecnico', activo: true });
    base.poner('usuarios/msjSinRol1', { nombre: 'Ana Prueba', activo: true });
    const r = await repo.personasParaConversar();
    assert.deepEqual(r.map((p) => p.uid), ['msjSinRol1', 'msjBrigada1', 'msjTecnico1']);
    assert.deepEqual(r[2], { uid: 'msjTecnico1', nombre: 'Técnico Prueba', rol: 'tecnico', correo: 'tecnico@prueba.test' });
    const q = base.consultas.find((c) => c.ruta === 'usuarios');
    assert.deepEqual(q.filtros, [{ t: 'limit', n: 200 }]);
  });

  test('un técnico no puede listar personas', async () => {
    const { base, repo } = montar({ como: 'tecnico' });
    await assert.rejects(repo.personasParaConversar(), (e) => e.codigo === 'sin_permiso');
    assert.equal(base.consultas.length, 0);
  });
});

describe('el doble de Firestore sirve para el contador de la campana y para escuchar un documento', () => {
  test('getCountFromServer(miembros array-contains uid + pendientePara == uid + limit 50)', async () => {
    const { base, repo } = montar({ como: 'admin' });
    await repo.enviar(C, { texto: 'uno' });
    const F = base.F;
    const q = (uid) => F.query(F.collection(base.db, 'chat_conv'), F.where('miembros', 'array-contains', uid), F.where('pendientePara', '==', uid), F.limit(50));
    assert.equal((await F.getCountFromServer(q(T))).data().count, 1);
    assert.equal((await F.getCountFromServer(q(A))).data().count, 0);
    base.desconectar();
    await assert.rejects(F.getCountFromServer(q(T)), (e) => e.code === 'unavailable');
  });
  test('onSnapshot de un documento, con observador {next, error}', async () => {
    const { base } = montar({ como: 'admin' });
    const vistos = [];
    const quitar = base.F.onSnapshot(base.F.doc(base.db, 'chat_conv', C), { next: (sn) => vistos.push(sn.exists()), error: () => {} });
    await esperarAvisos();
    assert.deepEqual(vistos, [true]);
    quitar();
    assert.equal(base.oyentesActivos(), 0);
  });
  test('serverTimestamp dentro de una lista se rechaza, como en el SDK', async () => {
    const { base } = montar({ como: 'admin' });
    await assert.rejects(base.F.setDoc(base.F.doc(base.db, 'x', 'y'), { l: [MARCA_TS] }), (e) => e.code === 'invalid-argument');
  });
});

describe('de punta a punta con los dobles: el admin escribe, el técnico lee y responde', () => {
  test('la lista del técnico marca «nuevo», marca leído y responde; el admin ve su respuesta como nueva', async () => {
    const m = montar({ como: 'admin', conConv: false });
    await m.repo.crearConversacion({ uid: T, nombre: 'Técnico Prueba' });
    await m.repo.enviar(C, { texto: 'Buenos días, ¿cómo va la subestación?' });
    m.cambiarSesion(SESIONES.tecnico);
    const o = oyente();
    const quitar = m.repo.escucharConversaciones(o.ok, o.mal);
    await esperarAvisos();
    const conv = o.ultimo().lista[0];
    assert.equal(conv.novedad, true);
    assert.equal(conv.ultimo.resumen, 'Buenos días, ¿cómo va la subestación?');
    assert.equal(await m.repo.marcarLeido(C, conv), true);
    await esperarAvisos();
    assert.equal(o.ultimo().lista[0].novedad, false);
    m.base.avanzar(2000);
    await m.repo.enviar(C, { texto: 'Todo en orden.' });
    await esperarAvisos();
    m.cambiarSesion(SESIONES.admin);
    const { conv: delAdmin } = await m.repo.abrirConversacion(C);
    assert.equal(delAdmin.novedad, true);
    assert.equal(delAdmin.pendientePara, A);
    assert.equal(vistoPorOtro(delAdmin, A), null, 'el último ya no es suyo');
    quitar();
    assert.equal(TOPES_CHAT.listado, 50);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Revisión del 2026-12-14 (hallazgos datos-1, convenciones-2, pantalla-8, datos-3, reglas-1): cada bloque falla sin su arreglo.
// ═════════════════════════════════════════════════════════════════════════════
describe('datos-1 · el freno de 1 s con varios envíos a la vez en la MISMA conversación (reloj virtual)', () => {
  /** Firestore con el freno de la regla (1 s), reloj virtual para las esperas y azar fijo en 0 (lo peor: todos iguales). */
  function montarFreno() {
    const base = crearFirestoreChat({ pasoMs: 1, frenoMs: 1000 });
    const almacen = crearStorageChat();
    const reloj = crearRelojVirtual({ alAvanzar: (ms) => base.avanzar(ms) });
    base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
    sembrarAcuerdo(base, T);
    base.avanzar(60000);   // la conversación se creó hace rato
    const repo = crearRepositorioMensajes({
      sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage, sesion: SESIONES.tecnico,
      tiempoLoteMs: 600000, esperar: reloj.esperar, azar: () => 0
    });
    return { base, repo, reloj };
  }

  test('7 mensajes que salen juntos (la cola sin señal al volver la red): TODOS entran, con más de 1 s entre uno y otro', async () => {
    const { base, repo, reloj } = montarFreno();
    const textos = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete'];
    const res = await reloj.correr(Promise.allSettled(textos.map((t) => repo.enviar(C, { texto: t }))));
    assert.deepEqual(res.map((x) => (x.status === 'fulfilled' ? x.value.estado : x.reason.codigo)), textos.map(() => 'enviado'),
      'sin la fila, los reintentos chocan entre sí y el 7.º se queda sin intentos');
    const entraron = base.lotes.filter((l) => l.resultado === 'entro');
    assert.deepEqual(entraron.map((l) => l.ops[0].datos.texto).sort(), [...textos].sort());
    const horas = entraron.map((l) => l.hora);
    for (let i = 1; i < horas.length; i++) assert.ok(horas[i] - horas[i - 1] > 1000, 'entre ' + (i - 1) + ' y ' + i + ': ' + (horas[i] - horas[i - 1]) + ' ms');
    // Los reintentos (todo lo que no fue el primer intento de cada envío) nunca salen al mismo tiempo.
    const reintentos = base.lotes.slice(textos.length).map((l) => l.hora);
    assert.equal(new Set(reintentos).size, reintentos.length, 'dos reintentos a la misma hora: no van en fila');
  });

  test('el PRIMER intento de un envío no espera la fila de reintentos (solo los reintentos van en fila)', async () => {
    const { base, repo, reloj } = montarFreno();
    const p1 = repo.enviar(C, { texto: 'uno' });
    const p2 = repo.enviar(C, { texto: 'dos' });
    for (let i = 0; i < 20 && reloj.pendientes() < 1; i++) await reloj.quieto();
    assert.equal(reloj.pendientes(), 1, '«dos» quedó esperando su reintento');
    const antes = base.lotes.length;
    const p3 = repo.enviar(C, { texto: 'tres' });
    for (let i = 0; i < 20 && base.lotes.length === antes; i++) await reloj.quieto();
    assert.equal(base.lotes.length, antes + 1, 'el primer intento de «tres» salió sin esperar');
    assert.equal(reloj.ahora(), 0, 'sin que pasara el tiempo');
    const res = await reloj.correr(Promise.all([p1, p2, p3]));
    assert.deepEqual(res.map((r) => r.estado), ['enviado', 'enviado', 'enviado']);
  });

  test('cada conversación tiene SU fila: el reintento de otra conversación no espera los de esta', async () => {
    const { base, reloj } = montarFreno();
    const C2 = A + '__msjTercero1';
    base.poner('chat_conv/' + C2, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tercero, ts: MARCA_TS }));   // recién creada
    sembrarAcuerdo(base, A);
    const admin = crearRepositorioMensajes({ sdk: base.F, db: base.db, sesion: SESIONES.admin, tiempoLoteMs: 600000, esperar: reloj.esperar, azar: () => 0 });
    const envios = [admin.enviar(C, { texto: 'uno' }), admin.enviar(C, { texto: 'dos' }), admin.enviar(C2, { texto: 'en la otra' })];
    const res = await reloj.correr(Promise.all(envios));
    assert.deepEqual(res.map((r) => r.estado), ['enviado', 'enviado', 'enviado']);
    const hora = (t) => base.lotes.find((l) => l.resultado === 'entro' && l.ops[0].datos.texto === t).hora;
    assert.ok(base.lotes.some((l) => l.resultado === 'denegado' && l.ops[0].datos.texto === 'en la otra'), 'la otra también chocó con su freno');
    assert.ok(Math.abs(hora('en la otra') - hora('dos')) < 1000, 'los dos reintentos salieron a la par (filas separadas)');
  });
});

describe('convenciones-2 · lo ya subido se guarda POR ARCHIVO elegido: cambiar el texto o quitar un archivo no lo sube otra vez', () => {
  const subidas = (almacen) => almacen.subidas.filter((x) => x.resultado === 'subido').map((x) => x.ruta);
  const msgIdDe = (lote) => lote.ops[0].ruta.split('/').pop();

  test('lote negado (sin acuerdo) → la persona corrige el texto: el envío NUEVO hereda el msgId y reusa la foto y el PDF', async () => {
    const prep = preparadorFalso();
    const { base, almacen, repo } = montar({ como: 'tecnico', prep, fs: { denegarLotes: 1 } });   // la regla niega: sin acuerdo
    const pdf = archivoDe(MUESTRAS.pdf(), 'acta.pdf', 'application/pdf');
    const foto = archivoDe(MUESTRAS.jpegConExif(), 'IMG_0004.JPG', 'image/jpeg');
    const viejo = { texto: 'Le envio el acta', archivos: [pdf, foto] };
    await assert.rejects(repo.enviar(C, viejo), (e) => e.codigo === 'acuerdo');
    const primeras = subidas(almacen);
    assert.equal(primeras.length, 3, 'el PDF, la foto y su miniatura');
    const msgViejo = msgIdDe(base.lotes[0]);
    sembrarAcuerdo(base, T);
    const nuevo = { texto: 'Le envío el acta.', archivos: [pdf, foto] };
    const r = await repo.enviar(C, nuevo);
    assert.equal(r.estado, 'enviado');
    assert.equal(r.msgId, msgViejo, 'hereda el msgId: la ruta de Storage es la misma');
    assert.deepEqual(subidas(almacen), primeras, 'no se subió nada otra vez');
    assert.equal(prep.llamadas.length, 1, 'la foto no se volvió a preparar');
    const lote = base.lotes[base.lotes.length - 1];
    assert.equal(lote.ops[0].datos.texto, 'Le envío el acta.');
    assert.deepEqual(lote.ops[0].datos.adjuntos.map((a) => a.id), base.lotes[0].ops[0].datos.adjuntos.map((a) => a.id));
    // El envío viejo quedó reemplazado: no se puede mandar también (tendría el mismo msgId).
    await assert.rejects(repo.enviar(C, viejo), (e) => e.codigo === 'validacion' && e.message === TEXTOS_CHAT.envioReemplazado && e.envio === viejo);
    assert.equal(base.lotes.filter((l) => l.resultado === 'entro').length, 1);
  });

  test('falla la subida del 2.º archivo → la persona lo QUITA y envía: reusa el 1.º (mismo msgId), nada huérfano de más', async () => {
    let k = 0;
    const { base, almacen, repo } = montar({ como: 'tecnico', st: { falloSubida: (_r, modo) => modo === 'resumable' && ++k === 2 } });
    sembrarAcuerdo(base, T);
    const uno = archivoDe(MUESTRAS.pdf(), 'uno.pdf', 'application/pdf');
    const dos = archivoDe(MUESTRAS.mp4(), 'dos.mp4', 'video/mp4');
    await assert.rejects(repo.enviar(C, { texto: 'dos archivos', archivos: [uno, dos] }), (e) => e.codigo === 'red');
    const antes = subidas(almacen);
    assert.equal(antes.length, 1);
    const r = await repo.enviar(C, { texto: 'solo uno', archivos: [uno] });
    assert.deepEqual(subidas(almacen), antes, 'el PDF no se sube otra vez');
    assert.ok(antes[0].includes('/' + r.msgId + '/'), 'mismo msgId');
    assert.equal(base.lotes[0].ops[0].datos.adjuntos.length, 1);
  });

  test('también si se AGREGA un archivo: los ya subidos se reusan y solo sube el nuevo', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico', fs: { denegarLotes: 1 } });
    const uno = archivoDe(MUESTRAS.pdf(), 'uno.pdf', 'application/pdf');
    await assert.rejects(repo.enviar(C, { texto: 'x', archivos: [uno] }), (e) => e.codigo === 'acuerdo');
    sembrarAcuerdo(base, T);
    const otro = archivoDe(MUESTRAS.pdf(), 'otro.pdf', 'application/pdf');
    const r = await repo.enviar(C, { texto: 'x', archivos: [uno, otro] });
    const s = subidas(almacen);
    assert.equal(s.length, 2);
    assert.ok(s.every((x) => x.includes('/' + r.msgId + '/')));
  });

  test('si el lote pudo entrar (respuesta perdida) NO se hereda: msgId nuevo (nunca un «enviado» falso con el texto viejo)', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico', fs: { perderRespuesta: 1 } });
    const pdf = archivoDe(MUESTRAS.pdf(), 'acta.pdf', 'application/pdf');
    await assert.rejects(repo.enviar(C, { texto: 'hola', archivos: [pdf] }), (e) => e.codigo === 'red');
    const r = await repo.enviar(C, { texto: 'hola, corregido', archivos: [pdf] });
    assert.notEqual(r.msgId, msgIdDe(base.lotes[0]));
    assert.equal(subidas(almacen).length, 2, 'se sube con la ruta del msgId nuevo');
    assert.equal(base.leer(RUTA_C + '/mensajes/' + r.msgId).texto, 'hola, corregido');
  });

  test('«original» cambiado: es otro contenido, se prepara y se sube otra vez; un mensaje NUEVO con la misma foto ya enviada, también', async () => {
    const prep = preparadorFalso();
    const { base, almacen, repo } = montar({ como: 'tecnico', prep, fs: { denegarLotes: 1 } });
    const foto = archivoDe(MUESTRAS.jpegConExif(), 'IMG.jpg', 'image/jpeg');
    await assert.rejects(repo.enviar(C, { texto: 'a', archivos: [foto] }), (e) => e.codigo === 'acuerdo');
    sembrarAcuerdo(base, T);
    const r = await repo.enviar(C, { texto: 'a', archivos: [foto], original: true });
    assert.notEqual(r.msgId, msgIdDe(base.lotes[0]));
    assert.equal(prep.llamadas.length, 2);
    base.avanzar(5000);
    const r2 = await repo.enviar(C, { texto: 'otra vez la misma', archivos: [foto], original: true });
    assert.notEqual(r2.msgId, r.msgId, 'el de antes ya se guardó: este es otro mensaje');
    assert.equal(subidas(almacen).length, 2 + 2 + 2);
  });

  test('la subida GUARDÓ el archivo pero la respuesta se perdió: al reintentar, getMetadata lo confirma y no se sube encima', async () => {
    const { base, almacen, repo } = montar({ como: 'tecnico', st: { perderRespuestaSubida: 1 } });
    const envio = { texto: 'x', archivos: [archivoDe(MUESTRAS.pdf(), 'a.pdf', 'application/pdf')] };
    await assert.rejects(repo.enviar(C, envio), (e) => e.codigo === 'red');
    assert.equal(almacen.subidas[0].resultado, 'subido_sin_respuesta');
    const n = almacen.metadatos.length;
    assert.equal((await repo.enviar(C, envio)).estado, 'enviado');
    assert.equal(almacen.metadatos.length, n + 1, 'se preguntó con getMetadata');
    assert.ok(!almacen.subidas.some((x) => x.resultado === 'sobrescribir_negado'));
    assert.equal(base.lotes.length, 1);
  });
});

describe('pantalla-8 · sin señal con archivos: avisa de una, no espera minutos y se puede cancelar', () => {
  test('navigator.onLine === false con archivos: ErrorChat red de una, sin preparar, sin getMetadata, sin subir ni escribir', async () => {
    const prep = preparadorFalso();
    const nav = { onLine: false };
    const { base, almacen, repo } = montar({ como: 'tecnico', prep, extra: { navegador: nav } });
    const envio = { texto: 'Foto de la placa', archivos: [archivoDe(MUESTRAS.jpeg(), 'placa.jpg', 'image/jpeg')] };
    await assert.rejects(repo.enviar(C, envio), (e) => e.codigo === 'red' && e.message === TEXTOS_CHAT.sinSenalArchivos && e.envio === envio);
    assert.deepEqual([prep.llamadas.length, almacen.metadatos.length, almacen.subidas.length, base.lotes.length], [0, 0, 0, 0]);
    // Solo texto: el SDK lo deja en cola (no se frena por onLine).
    assert.equal((await repo.enviar(C, { texto: 'solo texto' })).estado, 'enviado');
    nav.onLine = true;
    assert.equal((await repo.enviar(C, envio)).estado, 'enviado', 'vuelve la señal: «Reintentar» con el mismo envío');
  });

  test('getMetadata con tope propio: si no responde, se toma como «no se sabe» y se sigue (no 2 minutos)', async () => {
    assert.equal(TOPE_METADATOS_MS, 15000);
    const { almacen, repo } = montar({ como: 'tecnico', st: { colgarMetadatos: true }, extra: { topeMetadatosMs: 20 } });
    const r = await Promise.race([
      repo.enviar(C, { texto: 'x', archivos: [archivoDe(MUESTRAS.pdf(), 'a.pdf', 'application/pdf')] }),
      pausa(1500).then(() => 'colgado')
    ]);
    assert.notEqual(r, 'colgado', 'sin tope propio, getMetadata deja el envío colgado');
    assert.equal(r.estado, 'enviado');
    assert.equal(almacen.subidas.filter((x) => x.resultado === 'subido').length, 1);
  });

  test('una subida sin avance avisa la fase «esperando» (rótulo veraz «Esperando conexión…»); al volver la señal, sigue', async () => {
    assert.equal(SIN_AVANCE_MS, 20000);
    assert.equal(TEXTOS_CHAT.esperandoConexion, 'Esperando conexión…');
    const { almacen, repo } = montar({ como: 'tecnico', st: { colgarSubidas: true }, extra: { sinAvanceMs: 25 } });
    const eventos = [];
    const p = repo.enviar(C, { texto: 'x', archivos: [archivoDe(MUESTRAS.pdf(), 'a.pdf', 'application/pdf')] }, (e) => eventos.push(e));
    await hasta(() => eventos.some((e) => e.fase === 'esperando'));
    const esp = eventos.find((e) => e.fase === 'esperando');
    assert.deepEqual([esp.indice, esp.fraccion, esp.nombre], [0, 0, 'a.pdf']);
    almacen.soltarSubidas();
    assert.equal((await p).estado, 'enviado');
    const despues = eventos.slice(eventos.indexOf(esp) + 1).map((e) => e.fase);
    assert.ok(despues.includes('subiendo') && despues.includes('subido'), despues.join(','));
  });

  test('cancelar(envio): corta la subida en curso (task.cancel), rechaza «cancelado» con el envío; «Reintentar» no sube otra vez lo ya subido', async () => {
    let k = 0;
    const { base, almacen, repo } = montar({ como: 'tecnico', st: { colgarSubidas: () => ++k === 2 } });
    const envio = { texto: 'dos', archivos: [archivoDe(MUESTRAS.pdf(), 'uno.pdf', 'application/pdf'), archivoDe(MUESTRAS.mp4(), 'dos.mp4', 'video/mp4')] };
    assert.equal(repo.cancelar(envio), false, 'nada en marcha todavía');
    const p = repo.enviar(C, envio);
    await hasta(() => almacen.colgadasAhora() === 1);
    assert.equal(repo.cancelar(envio), true);
    const tope = pausa(1500).then(() => { throw new Error('cancelar no cortó la subida: el envío sigue esperando'); });
    await assert.rejects(Promise.race([p, tope]), (e) => e.codigo === 'cancelado' && e.message === TEXTOS_CHAT.envioCancelado && e.envio === envio);
    assert.ok(almacen.subidas.some((x) => x.resultado === 'cancelada'));
    assert.equal(base.lotes.length, 0);
    assert.equal(repo.cancelar(envio), false, 'ya no hay nada que cancelar');
    const r = await repo.enviar(C, envio);
    assert.equal(r.estado, 'enviado');
    const subidas = almacen.subidas.filter((x) => x.resultado === 'subido').map((x) => x.ruta);
    assert.equal(subidas.length, 2);
    assert.equal(new Set(subidas).size, 2, 'el 1.º no se subió dos veces');
    assert.ok(subidas.every((x) => x.includes('/' + r.msgId + '/')), 'los mismos ids');
  });

  test('cancelar mientras se guarda el mensaje (el lote ya salió): no se corta', async () => {
    const { base, repo } = montar({ como: 'tecnico', fs: { colgarLotes: true }, tiempoLoteMs: 5000 });
    const envio = { texto: 'x' };
    const p = repo.enviar(C, envio);
    await hasta(() => base.lotes.length === 1);
    assert.equal(repo.cancelar(envio), false);
    base.confirmarPendientes();
    assert.equal((await p).estado, 'enviado');
  });
});

describe('datos-3 · los avisos (foto con GPS) llegan también cuando el envío queda «pendiente» y al confirmarse', () => {
  test('HEIC que el navegador no abre + lote lento: «pendiente» trae el aviso y `final` lo vuelve a traer', async () => {
    const { base, repo } = montar({ como: 'tecnico', prep: preparadorFalso({ falla: true }), fs: { colgarLotes: true }, tiempoLoteMs: 20 });
    const r = await repo.enviar(C, { archivos: [archivoDe(MUESTRAS.heic(), 'IMG_0005.HEIC', 'image/heic')] });
    assert.equal(r.estado, 'pendiente');
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /ubicación GPS/);
    base.confirmarPendientes();
    const fin = await r.final;
    assert.deepEqual(fin, { estado: 'enviado', msgId: r.msgId, convId: C, avisos: r.avisos });
  });
});

describe('reglas-1 · la bajada trae la fecha de subida (timeCreated) para marcar un archivo «agregado después»', () => {
  const MSG = ID('m');
  test('subidoEnMs = timeCreated; un archivo subido 1 h después de su mensaje se marca; uno normal, no', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    const enMs = Date.UTC(2026, 11, 14, 15, 0);
    const msg = { id: MSG, enMs, por: { uid: A, nombre: 'Admin Prueba' } };
    const ruta = (id) => 'chat/' + C + '/' + A + '/' + MSG + '/' + id;
    almacen.poner(ruta(ID('t')), MUESTRAS.pdf(), 'application/octet-stream', { timeCreated: new Date(enMs + 3600 * 1000).toISOString() });
    almacen.poner(ruta(ID('n')), MUESTRAS.pdf(), 'application/octet-stream', { timeCreated: new Date(enMs - 4000).toISOString() });
    const tarde = await repo.bajarArchivo(C, msg, { id: ID('t') });
    assert.equal(await horaSubida(tarde), enMs + 3600 * 1000);
    assert.equal(await tarde.subidoEnMsPromesa, enMs + 3600 * 1000);
    assert.equal(archivoAgregadoDespues(msg, await horaSubida(tarde)), true);
    const normal = await repo.bajarArchivo(C, msg, { id: ID('n') });
    assert.equal(archivoAgregadoDespues(msg, await horaSubida(normal)), false);
  });
  test('si getMetadata falla, la bajada sigue y subidoEnMs es null', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    const ruta = 'chat/' + C + '/' + A + '/' + MSG + '/' + ID('z');
    almacen.poner(ruta, MUESTRAS.jpeg());
    almacen.S.getMetadata = async () => { throw Object.assign(new Error('x'), { code: 'storage/unknown' }); };
    const r = await repo.bajarArchivo(C, { id: MSG, por: { uid: A } }, { id: ID('z') });
    assert.deepEqual([r.clase, r.subidoEnMs, await r.subidoEnMsPromesa], ['imagen', null, null], 'la promesa NUNCA rechaza');
  });
});

describe('convenciones-2 · caché de bajadas: las miniaturas se quedan mientras la página esté abierta; los archivos grandes se sueltan', () => {
  test('soltarArchivosGrandes(convId) libera videos y archivos completos, NO las miniaturas', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    const MSG = ID('m');
    const msg = { id: MSG, por: { uid: A } };
    const ruta = (id, suf = '') => 'chat/' + C + '/' + A + '/' + MSG + '/' + id + suf;
    almacen.poner(ruta(ID('f')), MUESTRAS.jpeg());
    almacen.poner(ruta(ID('f'), '_mini'), MUESTRAS.jpeg());
    almacen.poner(ruta(ID('v')), MUESTRAS.mp4());
    const adjF = { id: ID('f'), mini: true };
    await repo.bajarArchivo(C, msg, adjF, { mini: true });
    await repo.bajarArchivo(C, msg, adjF);
    await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.equal(almacen.descargas.length, 3);
    assert.equal(repo.soltarArchivosGrandes(C), 2, 'la foto completa y el video');
    await repo.bajarArchivo(C, msg, adjF, { mini: true });
    assert.equal(almacen.descargas.length, 3, 'la miniatura sigue en la caché');
    await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.equal(almacen.descargas.length, 4, 'el video se vuelve a bajar');
    assert.equal(repo.soltarArchivosGrandes('msjAdmin1__msjTercero1'), 0, 'otra conversación no toca esta');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Pulido del 2026-12-14 (R1, R2, R4): todo con el reloj virtual (las esperas del freno, el tope de cada paso, el de
// getMetadata y el vigía de la subida corren en el MISMO reloj). Cada bloque falla sin su arreglo.
// ═════════════════════════════════════════════════════════════════════════════
/** Como montar, con el reloj virtual para TODO (esperar + temporizador) y la conversación creada hace rato. */
function montarVirtual({ como = 'tecnico', fs = {}, st = {}, extra = {} } = {}) {
  const base = crearFirestoreChat({ pasoMs: 1, ...fs });
  const almacen = crearStorageChat(st);
  const reloj = crearRelojVirtual({ alAvanzar: (ms) => base.avanzar(ms) });
  base.poner(RUTA_C, documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS }));
  sembrarAcuerdo(base, T);
  sembrarAcuerdo(base, A);
  base.avanzar(60000);
  const esperas = [];
  const opciones = (s) => ({
    sdk: base.F, db: base.db, sdkStorage: almacen.S, storage: almacen.storage, sesion: s,
    esperar: (ms) => { esperas.push(ms); return reloj.esperar(ms); }, temporizador: reloj.temporizador, azar: () => 0, ...extra
  });
  const repo = crearRepositorioMensajes(opciones(SESIONES[como]));
  return { base, almacen, reloj, repo, esperas, otroRepo: (c) => crearRepositorioMensajes(opciones(SESIONES[c])) };
}
const errorDe = (p) => p.then(() => null, (e) => e);

describe('R1 · tras una negativa se lee la conversación: si actualizadoEn no cambió, NO fue el freno y se corta ya', () => {
  test('(a) negativa que no es del freno (perfil con otro nombre…): error en 2 intentos y < 3 s, con el texto que pide copiar y recargar', async () => {
    const { base, reloj, repo, esperas } = montarVirtual({ fs: { denegarLotes: 99 } });
    const envio = { texto: 'hola' };
    const e = await reloj.correr(errorDe(repo.enviar(C, envio)));
    assert.ok(e instanceof ErrorChat, String(e));
    assert.deepEqual([e.codigo, e.message, e.envio === envio], ['sin_permiso', TEXTOS_CHAT.noAceptoRecargar, true]);
    assert.equal(base.lotes.length, 2, 'el primero y UN reintento (antes: 6)');
    assert.ok(reloj.ahora() < 3000, reloj.ahora() + ' ms virtuales (antes: 18 s)');
    assert.deepEqual(esperas, [ESPERA_FRENO_MS]);
    const lecturasConv = base.lecturas.filter((l) => l.ruta === RUTA_C && l.via === 'getDocFromServer').length;
    assert.equal(lecturasConv, 2, 'una lectura tras cada negativa');
  });

  test('(a2) la regla niega LEER la conversación (cuenta desactivada): el mismo error, sin reintentar', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { reglas: () => 'permission-denied' } });
    const leer = base.F.getDocFromServer;
    base.F.getDocFromServer = (r) => (r.path === RUTA_C ? Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' })) : leer(r));
    const e = await reloj.correr(errorDe(repo.enviar(C, { texto: 'hola' })));
    assert.deepEqual([e && e.codigo, e && e.message], ['sin_permiso', TEXTOS_CHAT.noAceptoRecargar]);
    assert.equal(base.lotes.length, 1);
    assert.equal(reloj.ahora(), 0);
  });

  test('(b) freno de verdad con el otro escribiendo entre medio: actualizadoEn cambia, se sigue reintentando y entran todos', async () => {
    const { base, reloj, repo, otroRepo } = montarVirtual({ fs: { frenoMs: 1000 } });
    const admin = otroRepo('admin');
    const res = await reloj.correr(Promise.all([admin.enviar(C, { texto: 'a1' }), repo.enviar(C, { texto: 't1' }), admin.enviar(C, { texto: 'a2' })]));
    assert.deepEqual(res.map((r) => r.estado), ['enviado', 'enviado', 'enviado']);
    const porTexto = (t) => base.lotes.filter((l) => l.ops[0].datos.texto === t).map((l) => l.resultado);
    const conDos = ['t1', 'a2'].filter((t) => porTexto(t).join() === 'denegado,denegado,entro');
    assert.equal(conDos.length, 1, 'uno de los dos chocó DOS veces con el freno (el otro escribió entre medio) y aun así entró: '
      + JSON.stringify({ t1: porTexto('t1'), a2: porTexto('a2') }));
    assert.ok(base.lotes.filter((l) => l.resultado === 'denegado').every((l) => l.freno), 'todas las negativas fueron del freno');
  });

  test('(c) 7 mensajes juntos: siguen entrando todos (la prueba de datos-1, aquí también con el tope en el reloj virtual)', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { frenoMs: 1000 } });
    const textos = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete'];
    const res = await reloj.correr(Promise.allSettled(textos.map((t) => repo.enviar(C, { texto: t }))));
    assert.deepEqual(res.map((x) => (x.status === 'fulfilled' ? x.value.estado : x.reason.codigo)), textos.map(() => 'enviado'));
    assert.equal(base.lotes.filter((l) => l.resultado === 'entro').length, 7);
  });

  test('(d) esperas del freno LARGAS con commits rápidos: NUNCA «pendiente» (las esperas no cuentan para el tope)', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { frenoLotes: 3 }, extra: { tiempoLoteMs: 1000 } });
    const r = await reloj.correr(repo.enviar(C, { texto: 'red lenta pero viva' }));
    assert.equal(r.estado, 'enviado', 'antes: «pendiente… cuando vuelva la conexión» aunque había red');
    assert.equal(reloj.ahora(), 1200 + 2400 + 3600, 'esperó 7,2 s de freno con un tope de 1 s por paso');
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['denegado', 'denegado', 'denegado', 'entro']);
  });

  test('(e) un commit colgado: «pendiente» a los tiempoLoteMs (como hoy); al confirmarse, «enviado»', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { colgarLotes: true } });
    const r = await reloj.correr(repo.enviar(C, { texto: 'sin señal' }));
    assert.deepEqual([r.estado, reloj.ahora()], ['pendiente', TIEMPO_LOTE_MS]);
    assert.ok(r.final instanceof Promise);
    base.confirmarPendientes();
    assert.deepEqual(await r.final, { estado: 'enviado', msgId: r.msgId, convId: C, avisos: [] });
  });

  test('(e2) el tope mide UN paso: negado por el freno y el reintento se cuelga → «pendiente» a 1,2 s + tiempoLoteMs', async () => {
    const ref = {}; let n = 0;
    const reglas = () => { n += 1; if (n === 1) { otroEscribio(ref.base); ref.base.opciones.colgarLotes = true; return 'permission-denied'; } return null; };
    const { base, reloj, repo } = montarVirtual({ fs: { reglas } });
    ref.base = base;
    const r = await reloj.correr(repo.enviar(C, { texto: 'x' }));
    assert.deepEqual([r.estado, reloj.ahora()], ['pendiente', ESPERA_FRENO_MS + TIEMPO_LOTE_MS]);
    base.confirmarPendientes();
    assert.equal((await r.final).estado, 'enviado');
  });

  test('(f) en la fila detrás de un reintento colgado de OTRO envío: también responde «pendiente» (no se queda mudo)', async () => {
    const ref = {}; let vecesDos = 0;
    const reglas = (ops) => { if (ops[0].datos.texto === 'dos' && ++vecesDos === 1) ref.base.opciones.colgarLotes = true; return null; };
    const { base, reloj, repo } = montarVirtual({ fs: { frenoMs: 1000, reglas } });
    ref.base = base;
    const p = ['uno', 'dos', 'tres'].map((t) => repo.enviar(C, { texto: t }));
    const res = await reloj.correr(Promise.all(p));
    assert.deepEqual(res.map((r) => r.estado), ['enviado', 'pendiente', 'pendiente']);
    assert.equal(reloj.ahora(), ESPERA_FRENO_MS + TIEMPO_LOTE_MS);
    base.confirmarPendientes();
    const fin = await reloj.correr(Promise.all([res[1].final, res[2].final]));
    assert.deepEqual(fin.map((r) => r.estado), ['enviado', 'enviado']);
    assert.equal(base.lotes.filter((l) => l.resultado === 'entro').length, 3);
  });
});

describe('R1-total · un segundo tope, LARGO, sobre TODO el guardado (TOPE_TOTAL_MS): red muy lenta pero viva', () => {
  /** Cada paso de red (commit y lectura del servidor) tarda `ms` en el reloj virtual (menos que el tope de UN paso). */
  function pasosLentos(base, reloj, ms) {
    const lote = base.F.writeBatch;
    const leer = base.F.getDocFromServer;
    base.F.writeBatch = (d) => {
      const b = lote(d);
      const commit = b.commit;
      b.commit = async () => { await reloj.esperar(ms); return commit(); };
      return b;
    };
    base.F.getDocFromServer = async (r) => { await reloj.esperar(ms); return leer(r); };
  }

  test('pasos de 25 s encadenados (cada uno cabe en su tope de 30 s): «pendiente» a los 120 s con la misma forma; `final` sigue y el mensaje entra', async () => {
    assert.deepEqual([TOPE_TOTAL_MS, TIEMPO_LOTE_MS], [120000, 30000]);
    const { base, reloj, repo, esperas } = montarVirtual({ fs: { frenoLotes: 3 } });
    pasosLentos(base, reloj, 25000);
    const envio = { texto: 'red muy lenta pero viva' };
    const r = await reloj.correr(repo.enviar(C, envio));
    assert.equal(r.estado, 'pendiente', 'antes: «Guardando…» sin decir nada hasta que entraba (≈ 4,7 min virtuales)');
    assert.equal(reloj.ahora(), TOPE_TOTAL_MS, 'a los 120 s (con 1,2 s de espera del freno dentro)');
    assert.deepEqual(Object.keys(r).sort(), ['avisos', 'convId', 'estado', 'final', 'msgId'], 'la MISMA forma que el «pendiente» de un paso colgado');
    assert.deepEqual([r.convId, r.avisos], [C, []]);
    assert.ok(r.final instanceof Promise);
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['denegado'], 'a los 120 s el segundo intento seguía en camino (llega a los 126,2 s)');
    // Otra vez el MISMO envío mientras sigue en cola: el mismo «pendiente» (no se manda otro lote).
    const otra = await repo.enviar(C, envio);
    assert.deepEqual([otra.estado, otra.msgId, otra.final], ['pendiente', r.msgId, r.final]);
    const fin = await reloj.correr(r.final);
    assert.deepEqual(fin, { estado: 'enviado', msgId: r.msgId, convId: C, avisos: [] });
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['denegado', 'denegado', 'denegado', 'entro']);
    assert.deepEqual(esperas, [ESPERA_FRENO_MS, 2 * ESPERA_FRENO_MS, 3 * ESPERA_FRENO_MS]);
    assert.equal(reloj.pendientes(), 0, 'no queda ningún tope puesto');
  });

  test('las esperas del freno SÍ cuentan en el tope largo (y no en el de un paso): con topeTotalMs 5 s y commits al instante, «pendiente» a los 5 s', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { frenoLotes: 3 }, extra: { topeTotalMs: 5000, tiempoLoteMs: 1000 } });
    const r = await reloj.correr(repo.enviar(C, { texto: 'el freno espera 7,2 s' }));
    assert.deepEqual([r.estado, reloj.ahora()], ['pendiente', 5000]);
    const fin = await reloj.correr(r.final);
    assert.equal(fin.estado, 'enviado');
    assert.equal(reloj.ahora(), 1200 + 2400 + 3600);
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['denegado', 'denegado', 'denegado', 'entro']);
  });

  test('C1: la revisión «¿ya entró?» de un REINTENTO cuenta dentro del tope total: lectura colgada 130 s → «pendiente» a los 120 s; `final` la termina sin otro lote', async () => {
    const { base, reloj, repo } = montarVirtual({ fs: { perderRespuesta: 1 } });
    const envio = { texto: 'se perdió la respuesta del lote' };
    // 1.er intento: el lote entra pero se pierde la respuesta → error de red (queda la duda: el reintento revisa primero).
    const e = await reloj.correr(errorDe(repo.enviar(C, envio)));
    assert.equal(e && e.codigo, 'red');
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['entro_sin_respuesta']);
    // Reintento: la lectura del mensaje en el servidor («¿ya entró?») tarda 130 s (red viva pero muy lenta).
    const leer = base.F.getDocFromServer;
    const lecturasMensaje = [];
    base.F.getDocFromServer = async (r) => {
      if (String(r.path).includes('/mensajes/')) { lecturasMensaje.push(reloj.ahora()); await reloj.esperar(130000); }
      return leer(r);
    };
    const t0 = reloj.ahora();
    const r = await reloj.correr(repo.enviar(C, envio));
    assert.equal(lecturasMensaje.length, 1, 'el reintento revisó si ya había entrado');
    assert.deepEqual([r.estado, reloj.ahora() - t0], ['pendiente', TOPE_TOTAL_MS], 'a los 120 s, «pendiente» (no se queda callado hasta los 130 s)');
    assert.deepEqual(Object.keys(r).sort(), ['avisos', 'convId', 'estado', 'final', 'msgId']);
    const fin = await reloj.correr(r.final);
    assert.deepEqual([fin.estado, fin.msgId, reloj.ahora() - t0], ['enviado', r.msgId, 130000]);
    assert.deepEqual(base.lotes.map((l) => l.resultado), ['entro_sin_respuesta'], 'ya había entrado: no se escribe otro lote');
    assert.equal(reloj.pendientes(), 0, 'no queda ningún tope puesto');
  });

  test('caso normal: no cambia (enviado al instante, o con pasos lentos que terminan antes de 120 s) y el tope largo se retira', async () => {
    const { base, reloj, repo } = montarVirtual();
    const r = await reloj.correr(repo.enviar(C, { texto: 'normal' }));
    assert.deepEqual([r.estado, reloj.ahora(), reloj.pendientes()], ['enviado', 0, 0]);
    const lenta = montarVirtual();
    pasosLentos(lenta.base, lenta.reloj, 25000);
    const r2 = await lenta.reloj.correr(lenta.repo.enviar(C, { texto: 'un solo paso de 25 s' }));
    assert.deepEqual([r2.estado, lenta.reloj.ahora(), lenta.reloj.pendientes()], ['enviado', 25000, 0]);
    assert.equal(base.lotes.filter((l) => l.resultado === 'entro').length, 1);
  });
});

describe('R2 · bajarArchivo no espera la hora de subida; getMetadata UNA vez por ruta', () => {
  const MSG = ID('m');
  const msg = { id: MSG, enMs: Date.UTC(2026, 11, 14, 15, 0), por: { uid: A } };
  const ruta = (id, suf = '') => 'chat/' + C + '/' + A + '/' + MSG + '/' + id + suf;
  const HORA = Date.UTC(2026, 11, 14, 16, 0);

  test('blob rápido + getMetadata colgado: resuelve sin esperar (subidoEnMs null) y la promesa da null a los 15 s', async () => {
    const { almacen, reloj, repo } = montarVirtual({ st: { colgarMetadatos: true } });
    almacen.poner(ruta(ID('f')), MUESTRAS.jpeg(), TIPO_SUBIDA, { timeCreated: new Date(HORA).toISOString() });
    const r = await Promise.race([repo.bajarArchivo(C, msg, { id: ID('f') }), pausa(1000).then(() => 'colgado')]);
    assert.notEqual(r, 'colgado', 'la bajada esperó a getMetadata');
    assert.deepEqual([r.clase, r.mime, r.subidoEnMs], ['imagen', 'image/jpeg', null]);
    assert.ok(r.subidoEnMsPromesa instanceof Promise);
    assert.equal(reloj.ahora(), 0, 'sin que pasara el tiempo');
    assert.equal(await reloj.correr(r.subidoEnMsPromesa), null, 'nunca rechaza: null al vencer el tope');
    assert.equal(reloj.ahora(), TOPE_METADATOS_MS);
    assert.equal(TOPE_METADATOS_MS, 15000);
  });

  test('la misma ruta otra vez: con el blob en caché, 0 operaciones; soltado el blob, se baja otra vez pero getMetadata NO', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    almacen.poner(ruta(ID('v')), MUESTRAS.mp4(), TIPO_SUBIDA, { timeCreated: new Date(HORA).toISOString() });
    const a = await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.equal(await a.subidoEnMsPromesa, HORA);
    assert.deepEqual([almacen.descargas.length, almacen.metadatos.length], [1, 1]);
    const b = await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.equal(b.blob, a.blob);
    assert.equal(b.subidoEnMs, HORA, 'ya se sabe: viene el número');
    assert.equal(await b.subidoEnMsPromesa, HORA, 'y la promesa da ese mismo número');
    assert.deepEqual([almacen.descargas.length, almacen.metadatos.length], [1, 1], 'en caché: nada nuevo');
    assert.equal(repo.soltarArchivosGrandes(C), 1);
    const c = await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.equal(c.subidoEnMs, HORA);
    assert.deepEqual([almacen.descargas.length, almacen.metadatos.length], [2, 1], 'el blob otra vez; la hora NO');
    repo.olvidarArchivos();
    await repo.bajarArchivo(C, msg, { id: ID('v') });
    assert.deepEqual([almacen.descargas.length, almacen.metadatos.length], [3, 1], 'tampoco tras olvidarArchivos (mientras la página siga abierta)');
  });

  test('miniatura en caché: 0 operaciones (ni getBlob ni getMetadata); su hora es la de SU ruta', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    almacen.poner(ruta(ID('f'), '_mini'), MUESTRAS.jpeg(), TIPO_SUBIDA, { timeCreated: new Date(HORA).toISOString() });
    const adj = { id: ID('f'), mini: true };
    const a = await repo.bajarArchivo(C, msg, adj, { mini: true });
    assert.equal(await horaSubida(a), HORA);
    assert.deepEqual(almacen.metadatos, [ruta(ID('f'), '_mini')]);
    const antes = [almacen.descargas.length, almacen.metadatos.length];
    const b = await repo.bajarArchivo(C, msg, adj, { mini: true });
    assert.deepEqual([almacen.descargas.length, almacen.metadatos.length], antes);
    assert.deepEqual([b.blob === a.blob, b.subidoEnMs], [true, HORA]);
  });

  test('si getMetadata falló, la próxima bajada REAL la vuelve a pedir (el archivo que no estaba y se subió después sí se marca)', async () => {
    const { almacen, repo } = montar({ como: 'tecnico' });
    const r = ruta(ID('t'));
    const adj = { id: ID('t') };
    await assert.rejects(repo.bajarArchivo(C, msg, adj), (e) => e.codigo === 'no_existe', 'todavía no lo subieron');
    await esperarAvisos();
    almacen.poner(r, MUESTRAS.pdf(), TIPO_SUBIDA, { timeCreated: new Date(HORA).toISOString() });   // «relleno» tardío
    const b = await repo.bajarArchivo(C, msg, adj);
    assert.equal(await horaSubida(b), HORA);
    assert.equal(archivoAgregadoDespues(msg, await horaSubida(b)), true);
    assert.equal(almacen.metadatos.filter((x) => x === r).length, 2);
  });
});

describe('R4 · el vigía de la subida se rearma con cada aviso DISTINTO (sube o baja)', () => {
  test('avance 0,4 → 20 s quieto → «esperando» → retrocede a 0,19 → 20 s quieto → «esperando» otra vez; un aviso igual no cuenta', async () => {
    const { almacen, reloj, repo } = montarVirtual();
    // Una subida manejada a mano: la prueba dice cuándo avanza, retrocede o termina.
    let tarea = null;
    almacen.S.uploadBytesResumable = (r, datos) => {
      const obs = [];
      tarea = {
        on: (_ev, next, error, complete) => { obs.push({ next, error, complete }); return () => {}; },
        cancel: () => true,
        avanzar: (bytes) => { for (const o of obs) o.next({ bytesTransferred: bytes, totalBytes: datos.size, state: 'running' }); },
        terminar: () => { for (const o of obs) o.complete(); }
      };
      return tarea;
    };
    const cien = new Uint8Array(100); cien.set(MUESTRAS.pdf());
    const eventos = [];
    let alEsperando = null;
    const esperando = () => new Promise((ok) => { alEsperando = ok; });
    const p = repo.enviar(C, { texto: 'x', archivos: [archivoDe(cien, 'a.pdf', 'application/pdf')] }, (e) => {
      eventos.push([e.fase, e.fraccion, reloj.ahora()]);
      if (e.fase === 'esperando' && alEsperando) { const f = alEsperando; alEsperando = null; f(); }
    });
    await hasta(() => tarea !== null);
    tarea.avanzar(40);                              // 0,4 en t = 0
    await reloj.correr(reloj.esperar(10000));
    tarea.avanzar(40);                              // el MISMO aviso a los 10 s: no es avance
    await reloj.correr(esperando());
    assert.deepEqual(eventos.at(-1), ['esperando', 0.4, SIN_AVANCE_MS], 'a los 20 s del último avance DISTINTO');
    tarea.avanzar(40);                              // repetido otra vez: no quita «Esperando conexión…»
    tarea.avanzar(19);                              // el SDK reinició un trozo: BAJA a 0,19
    assert.deepEqual(eventos.at(-1), ['subiendo', 0.19, SIN_AVANCE_MS]);
    await reloj.correr(esperando());
    assert.deepEqual(eventos.at(-1), ['esperando', 0.19, 2 * SIN_AVANCE_MS], 'sin rearmar al bajar, no vuelve a decir «Esperando conexión…»');
    tarea.avanzar(100);
    tarea.terminar();
    assert.equal((await p).estado, 'enviado');
    const fases = eventos.map(([f, x]) => f + ':' + x);
    assert.deepEqual(fases, ['preparando:0', 'subiendo:0.4', 'esperando:0.4', 'subiendo:0.19', 'esperando:0.19', 'subiendo:1', 'subiendo:1', 'subido:1',
      'guardando:0', 'guardando:1']);
  });
});
