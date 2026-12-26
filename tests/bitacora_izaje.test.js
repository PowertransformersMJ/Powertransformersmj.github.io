// Bitácora · izaje y transporte (dominio puro). Datos INVENTADOS (repo público): ninguna ODT, persona ni equipo real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { leerLibroIzaje, unirCargasIzaje, resumirIzaje, avisosIzaje, laborDe, fechaHoraDe, matriculaEn } from '../assets/js/domain/bitacora_izaje.js';

const CAB = ['Número Consignación', 'Empresa', 'Tipo de Trabajo ', 'Tipo de Mantenimiento', 'Categoría', 'Fecha y Hora Previsto Inicio', 'Fecha y Hora Previsto Fin',
  'Zona', 'Departamento', 'Municipio', 'Subestación', 'Elemento/Bahía/LN', 'Equipo', 'Lugar Trabajo', 'Tipo Condición Seguridad', 'Descripción Plan de Trabajo',
  'Responsable ODT', 'AZT en Sitio', 'Jefe de Trabajo en Sitio'];
const f = (o) => CAB.map((c) => o[c.trim()] ?? null);
// 46037 = 2026-01-15; .29166666666 = 07:00; .70833333334 = 17:00
const hojas = () => ({
  Verificacion: [['Fecha', 'Nro. ODT', 'Subestación', 'Descripción'],
    [46037, '90000002', 'FICTICIA UNO', 'Gateo del transformador viejo'],
    [46037, '90000001', 'FICTICIA UNO', 'Traslado de equipos'],
    [46070, 90000003, 'FICTICIA DOS', 'Texto distinto al de datos'],
    [46071, '90000009', 'FICTICIA TRES', 'No está en datos'],
    [], ['Notas:'], ['• 4 ODT']],
  Data: [CAB,
    f({ 'Número Consignación': 0, Empresa: 'Grúas Ficticias', 'Tipo de Mantenimiento': 'Consignaciones por PSM', 'Fecha y Hora Previsto Inicio': 46037.29166666666,
      'Fecha y Hora Previsto Fin': 46037.70833333334, Zona: 'BOLIVAR', 'Subestación': 'FICTICIA UNO', Equipo: 'EQUIPOS', 'Tipo Condición Seguridad': 'Trabajo en Tensión o en Caliente', 'Descripción Plan de Trabajo': 'Traslado de equipos' }),
    f({ 'Número Consignación': 0, Empresa: 'Grúas Ficticias', 'Tipo de Mantenimiento': 'Sin consignación', 'Fecha y Hora Previsto Inicio': 46037.29166666666,
      'Fecha y Hora Previsto Fin': 46037.70833333334, Zona: 'BOLIVAR', 'Subestación': 'FICTICIA UNO', 'Elemento/Bahía/LN': 'FICTICIA 1 20 MVA 66 KV', Equipo: 'TRANSFORMADOR 30 MVA T9-AM-FIC NS. X123', 'Descripción Plan de Trabajo': 'Gateo del transformador viejo' }),
    f({ 'Número Consignación': 700001, Empresa: 'Grúas Ficticias', 'Tipo de Mantenimiento': 'Consignaciones de Emergencia', 'Fecha y Hora Previsto Inicio': '17/02/2026 07:00',
      'Fecha y Hora Previsto Fin': '17/02/2026 16:30', Zona: 'OCCIDENTE', 'Subestación': 'Ficticia Dos', 'Elemento/Bahía/LN': 'FICTICIA 15 MVA', Equipo: 'TRANSFORMADOR MOVIL 20 MVA', 'Descripción Plan de Trabajo': 'Traslado de transformador móvil e izaje' }),
    CAB.map(() => null)],
  JobZoneAgents: [['Username', 'Fullname', 'Email'], ['ficticio', 'PERSONA FICTICIA', 'persona@ejemplo.test']],
});

describe('Bitácora izaje · lectura', () => {
  test('labor: gana la más específica y no depende de tildes', () => {
    assert.equal(laborDe('Se traslada por medio de gateo'), 'Gateo de transformador');
    assert.equal(laborDe('Traslado de transformador de potencia móvil e izaje de TC'), 'Movimiento de transformador móvil');
    assert.equal(laborDe('Ensamble, izando accesorios'), 'Ensamble e izaje de transformador');
    assert.equal(laborDe('Corrección de fugas'), 'Apoyo a mantenimiento');
    assert.equal(laborDe('Reunión'), 'Otra labor');
  });
  test('fecha y hora: la tarde no salta al día siguiente; texto inválido es null', () => {
    assert.deepEqual([fechaHoraDe(46037.75).fecha, fechaHoraDe(46037.75).hora], ['2026-01-15', '18:00']);
    assert.equal(fechaHoraDe('31/02/2026 07:00'), null);
    assert.equal(fechaHoraDe(null), null);
  });
  test('matrícula con y sin barra', () => {
    assert.deepEqual(matriculaEn('TRAFO T9-AM-FIC NS. 1'), { matricula: 'T9-A/M-FIC', escrita: 'T9-AM-FIC' });
    assert.equal(matriculaEn('T9A-M/M-FIC').matricula, 'T9A-M/M-FIC');
    assert.equal(matriculaEn('EQUIPOS DE POTENCIA'), null);
  });
  test('la ODT casa por día, subestación y descripción aunque el orden cambie; 0 no es consignación', () => {
    const l = leerLibroIzaje(hojas());
    assert.deepEqual(l.registros.map((r) => [r.odt, r.consignacion, r.fecha, r.horas]),
      [['90000001', '', '2026-01-15', 10], ['90000002', '', '2026-01-15', 10], ['90000003', '700001', '2026-02-17', 9.5]]);
    assert.deepEqual(l.odtSinFila, ['90000009']);
    assert.equal(l.registros[1].serie, 'X123');
  });
  test('los correos y las listas de la plantilla NO se guardan', () => {
    assert.doesNotMatch(JSON.stringify(leerLibroIzaje(hojas())), /@|PERSONA FICTICIA/);
  });
  test('sin hoja de verificación hay registros sin ODT; otro libro no da registros', () => {
    const h = hojas(); delete h.Verificacion;
    assert.ok(leerLibroIzaje(h).registros.every((r) => r.odt === ''));
    assert.match(avisosIzaje(leerLibroIzaje(h))[0], /3 operaciones sin número de ODT/);
    assert.deepEqual(leerLibroIzaje({ Hoja1: [['a', 'b'], [1, 2]] }).registros, []);
  });
});

describe('Bitácora izaje · unir cargas', () => {
  const R = (odt, fecha, empresa = 'A') => ({ odt, fecha, empresa });
  const odts = (c) => unirCargasIzaje(c).registros.map((r) => r.odt);
  test('otro periodo se suma', () => {
    assert.deepEqual(odts([{ registros: [R('3', '2027-01-05')] }, { registros: [R('1', '2026-10-05'), R('2', '2026-12-05')] }]), ['1', '2', '3']);
  });
  test('el mismo periodo corregido reemplaza: lo que se quitó no reaparece, ni en un mes intermedio', () => {
    const vieja = { registros: [R('1', '2026-10-05'), R('x', '2026-11-05'), R('2', '2026-12-05')] };
    const u = unirCargasIzaje([{ registros: [R('1', '2026-10-05'), R('2', '2026-12-05')] }, vieja]);
    assert.deepEqual(u.registros.map((r) => r.odt), ['1', '2']);
    assert.equal(u.usadas.length, 1);
  });
  test('otro contratista en el mismo periodo no esconde al primero; una ODT no sale dos veces', () => {
    assert.deepEqual(odts([{ registros: [R('9', '2026-10-06', 'B')] }, { registros: [R('1', '2026-10-05')] }]), ['1', '9']);
    assert.deepEqual(odts([{ registros: [R('1', '2026-11-05')] }, { registros: [R('1', '2026-10-05')] }]), ['1']);
  });
  test('sin cargas', () => { assert.deepEqual(unirCargasIzaje([]).registros, []); });
});

describe('Bitácora izaje · resumen y avisos', () => {
  const l = leerLibroIzaje(hojas());
  test('totales', () => {
    const s = resumirIzaje(l);
    assert.deepEqual([s.total, s.subestaciones, s.horas, s.conConsignacion, s.emergencias, s.enTension], [3, 2, 29.5, 1, 1, 1]);
    assert.deepEqual(s.porMes.map((m) => m.mes), ['2026-01', '2026-02']);
    assert.deepEqual(s.porZona.map((z) => z.total), [2, 1, 0]);
    assert.equal(resumirIzaje({}).total, 0);
  });
  test('avisos: ODT sin fila, consignación en 0, MVA distinta (el móvil no cuenta) y matrícula sin barra', () => {
    const a = avisosIzaje(l);
    assert.equal(a.length, 4);
    assert.match(a[0], /90000009/); assert.match(a[1], /ODT 90000001\.$/);
    assert.match(a[2], /ODT 90000002: la bahía dice 20 MVA y el equipo dice 30 MVA/); assert.match(a[3], /T9-AM-FIC → T9-A\/M-FIC/);
  });
});
