// Facturación · Actas por mes de los aliados (99 §245, 1.ª revisión): la PANTALLA «Actas por mes»
// (ui/facturacion/actas_por_mes.js) montada en un DOM FALSO mínimo, con repositorios falsos. Lo que no se puede romper sin
// que una prueba lo vea (la revisión de calidad mutó estas líneas y todo seguía verde):
//   · «Cambiar estado» va en DOS pasos: elegir el estado → «Cambiar» → «Sí, cambiar». Antes del segundo, nada se escribe.
//   · Las actas de la UT CIDET-CDM son SOLO de consulta aquí (su estado se cambia en su pestaña, 99 §244): ni sus botones
//     ni un botón fabricado con su id cambian nada.
//   · El texto de arriba dice la verdad según el modo de la captura (desde la 2b, 99 §245.9: se guardan solas).
// Datos INVENTADOS: ninguna matrícula, OT, valor, lugar ni persona real.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { vistaActa } from '../assets/js/domain/facturacion_actas_aliados.js';

// ── El DOM falso (lo justo que usa la pantalla) ──────────────────────────────────────────────────────────────────
class Texto {
  constructor(t) { this.nodeType = 3; this.dato = String(t); this.parentNode = null; }
  get textContent() { return this.dato; }
  set textContent(v) { this.dato = String(v); }
}
/** 'button', '#id', '[a="b"][c]' y sus combinaciones (los selectores que usa la pantalla). */
function coincide(e, sel) {
  const m = /^([a-z0-9]*)((?:#[\w-]+)?)((?:\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(sel);
  if (!m) throw new Error('selector no soportado en el DOM falso: ' + sel);
  if (m[1] && e.tagName !== m[1].toUpperCase()) return false;
  if (m[2] && e.getAttribute('id') !== m[2].slice(1)) return false;
  for (const a of m[3].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    const v = e.getAttribute(a[1]);
    if (v == null || (a[2] != null && v !== a[2])) return false;
  }
  return true;
}
class Elemento {
  constructor(tag) {
    this.nodeType = 1; this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null;
    this.atributos = {}; this._esc = {}; this.className = ''; this.hidden = false; this.disabled = false; this.value = '';
  }
  get id() { return this.atributos.id || ''; }
  set id(v) { this.atributos.id = String(v); }
  get dataset() {
    const o = {};
    for (const [k, v] of Object.entries(this.atributos)) if (k.startsWith('data-')) o[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    return o;
  }
  setAttribute(k, v) { this.atributos[k] = String(v); if (k === 'hidden') this.hidden = true; if (k === 'disabled') this.disabled = true; if (k === 'value') this.value = String(v); }
  getAttribute(k) { return k in this.atributos ? this.atributos[k] : null; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = v === '' ? [] : [new Texto(v)]; }
  appendChild(c) {
    if (c.parentNode) c.parentNode.childNodes = c.parentNode.childNodes.filter((x) => x !== c);
    c.parentNode = this; this.childNodes.push(c); return c;
  }
  append(...cs) { for (const c of cs) this.appendChild(c instanceof Elemento || c instanceof Texto ? c : new Texto(String(c))); }
  replaceChildren(...cs) { this.textContent = ''; this.append(...cs); }
  remove() { if (this.parentNode) { this.parentNode.childNodes = this.parentNode.childNodes.filter((x) => x !== this); this.parentNode = null; } }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x && x.nodeType === 1; x = x.parentNode) if (coincide(x, sel)) return x; return null; }
  todos() { const out = []; for (const c of this.childNodes) if (c.nodeType === 1) out.push(c, ...c.todos()); return out; }
  querySelector(sel) { return this.todos().find((e) => coincide(e, sel)) || null; }
  querySelectorAll(sel) { return this.todos().filter((e) => coincide(e, sel)); }
  addEventListener(t, f) { (this._esc[t] = this._esc[t] || []).push(f); }
  focus() { globalThis.document.activeElement = this; }
  scrollIntoView() {}
  click() {}
}
/** Un clic en `boton`, como lo recibe el escuchador delegado de la raíz (espera lo que devuelva). */
async function clic(raiz, boton) {
  assert.ok(boton, 'no está el botón');
  for (const f of raiz._esc.click || []) await f({ target: boton });
  await new Promise((r) => setTimeout(r, 5));
}

// ── Datos inventados ─────────────────────────────────────────────────────────────────────────────────────────────
const ID_ALI = 'a'.repeat(64);
const ID_UT = 'U'.repeat(20);
const ACTA_ALI = vistaActa({
  id: ID_ALI, v: 2, generador: 'cdm-g1', contrato: '4124000154', tipo: 'ACTA', detalle: 'DETALLE FICTICIO', periodo: '2031-04', servicioDesde: '2031-04-01',
  servicioHasta: '2031-04-15', fechaActa: '2031-04-20', nombre: 'ACTA FICTICIA CDM', equipos: [{ matricula: 'MAT-FICTICIA', ot: '1', items: [{ id: 1, cantidad: 1, precio: 100 }] }],
  totalCentavos: 10000, archivos: { docx: { huella: 'b'.repeat(64), bytes: 10, partes: 1 } }, origen: 'subida', reemplazaA: '', estado: 'preparada'
});
const ACTA_UT = {
  id: ID_UT, v: 1, generador: 'aceite-cidet-cdm', contrato: '4125000086', tipo: 'CIDET', departamento: 'DEPTO FICTICIO', zona: 'Z', periodo: '2031-04',
  servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20', nombre: 'ACTA FICTICIA UT', total: 351,
  equipos: [{ matricula: 'MAT-UT', ot: '2', items: [{ id: 1, cantidad: 1, precio: 351 }] }], archivos: { docx: { huella: 'c'.repeat(64), bytes: 10, partes: 1 } }, estado: 'enviada'
};

let montar;
before(async () => {
  globalThis.window = globalThis;
  globalThis.Node = Elemento;
  globalThis.document = { createElement: (t) => new Elemento(t), body: new Elemento('body'), activeElement: null };
  globalThis.__sgmSession = { user: { uid: 'u_ficticio' }, role: 'admin', profile: { rol: 'admin', nombre: 'Admin Ficticio', activo: true } };
  ({ montarActasPorMes: montar } = await import('../assets/js/ui/facturacion/actas_por_mes.js'));
});
async function pantalla() {
  const llamadas = [];
  const aliados = {
    async listarMeses() { llamadas.push(['listarMeses']); return { actas: [{ ...ACTA_ALI }], leidoEnMs: 1 }; },
    async cambiarEstado(a, e) { llamadas.push(['cambiarEstado', a.id, e]); },
    async leerArchivo() { return new Uint8Array([0x50, 0x4b, 3, 4]); }
  };
  const ut = { async listar() { return { actas: [{ ...ACTA_UT }], leidoEnMs: 1 }; }, async cambiarEstado(a, e) { llamadas.push(['cambiarEstadoUt', a.id, e]); } };
  const raiz = new Elemento('div');
  await montar(raiz, { aliados, ut, hoy: '2031-05-10' });
  return { raiz, llamadas, escrituras: () => llamadas.filter(([n]) => n !== 'listarMeses') };
}

describe('«Actas por mes» en un DOM falso (99 §245, 1.ª revisión)', () => {
  test('lista las dos actas; el texto de arriba dice que se guardan solas al pulsar «Generar» (2b, 99 §245.9)', async () => {
    const { raiz } = await pantalla();
    assert.ok(raiz.querySelector('#am-t-' + ID_ALI), 'la del aliado');
    assert.ok(raiz.querySelector('#am-t-' + ID_UT), 'la de la UT');
    assert.match(raiz.textContent, /se guardan solas al pulsar «Generar» en su generador/);
    assert.match(raiz.textContent, /Las de la UT CIDET-CDM que se generen en SGM también se guardan solas, en su pestaña\./);
    assert.doesNotMatch(raiz.textContent, /SIMULACRO/);
  });
  test('«Cambiar estado» en DOS pasos: elegir y «Cambiar» no escriben; solo «Sí, cambiar» (una vez, con el estado elegido)', async () => {
    const { raiz, escrituras } = await pantalla();
    await clic(raiz, raiz.querySelector(`[data-am="estado"][data-id="${ID_ALI}"]`));
    const sel = raiz.querySelector('#am-sel-' + ID_ALI);
    assert.ok(sel, 'aparece el selector del nuevo estado');
    assert.deepEqual(escrituras(), [], 'abrir el cambio no escribe');
    sel.value = 'enviada';
    await clic(raiz, raiz.querySelector(`[data-am="estado-pedir"][data-id="${ID_ALI}"]`));
    assert.match(raiz.querySelector('#am-conf-' + ID_ALI).textContent, /¿Cambiar el estado de «ACTA FICTICIA CDM» de Preparada a Enviada\?.*cuenta como FACTURADA/);
    assert.deepEqual(escrituras(), [], 'el primer paso no escribe');
    await clic(raiz, raiz.querySelector(`[data-am="estado-si"][data-id="${ID_ALI}"]`));
    assert.deepEqual(escrituras(), [['cambiarEstado', ID_ALI, 'enviada']]);
  });
  test('«No, volver» cancela sin escribir', async () => {
    const { raiz, escrituras } = await pantalla();
    await clic(raiz, raiz.querySelector(`[data-am="estado"][data-id="${ID_ALI}"]`));
    await clic(raiz, raiz.querySelector(`[data-am="estado-pedir"][data-id="${ID_ALI}"]`));
    await clic(raiz, raiz.querySelector(`[data-am="estado-no"][data-id="${ID_ALI}"]`));
    assert.equal(raiz.querySelector('#am-conf-' + ID_ALI), null);
    assert.deepEqual(escrituras(), []);
  });
  test('la UT es SOLO de consulta: sin «Cambiar estado» ni «Reemplazar»; un botón fabricado con su id no hace nada', async () => {
    const { raiz, escrituras } = await pantalla();
    assert.equal(raiz.querySelector(`[data-am="estado"][data-id="${ID_UT}"]`), null);
    assert.equal(raiz.querySelector(`[data-am="reemplazar"][data-id="${ID_UT}"]`), null);
    assert.ok(raiz.querySelector(`[data-am="abrir"][data-id="${ID_UT}"]`), 'sí se puede abrir su Word');
    assert.match(raiz.textContent, /Es de la UT CIDET-CDM: su estado se cambia en la pestaña/);
    for (const que of ['estado', 'reemplazar']) {
      const falso = new Elemento('button');
      falso.setAttribute('data-am', que); falso.setAttribute('data-id', ID_UT);
      raiz.appendChild(falso);
      await clic(raiz, falso);
      falso.remove();
    }
    assert.equal(raiz.querySelector('#am-sel-' + ID_UT), null, 'no se abrió el cambio de estado');
    assert.doesNotMatch(raiz.textContent, /Reemplazar «ACTA FICTICIA UT»/, 'no se abrió la subida');
    assert.deepEqual(escrituras(), []);
  });
});
