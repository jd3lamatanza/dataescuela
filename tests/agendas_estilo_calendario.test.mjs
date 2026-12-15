import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function cargar(archivo, modules) {
  const source = readFileSync(new URL(`../src/${archivo}.tsx`, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  const jsx = (type, props) => ({ type, props: props ?? {} })
  runInNewContext(js, { exports, Date, Intl, require: (id) => modules[id] ?? (id === 'preact/jsx-runtime' ? { jsx, jsxs: jsx } : {}) })
  return exports
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

const feriados = {
  ESTILO_FERIADO: { feriado: { celda: 'feriado', numero: 'rojo' } },
  tipoDelDia: (dias) => dias?.length ? 'feriado' : null,
}
const cuadricula = cargar('ui/CuadriculaCalendario', {
  '../lib/feriados': feriados,
  './Icon': { Icon: 'Icon', iconOr: (icon) => icon },
  './coloresCalendario': { col: () => ({ chip: 'chip' }) },
})

test('la cuadrícula compartida mantiene semanas completas, feriados y selección de días', () => {
  const celdas = cuadricula.celdasMes(2026, 1)
  assert.equal(celdas.length, 35)
  assert.equal(cuadricula.claveFecha(celdas[0]), '2026-01-26')
  assert.equal(cuadricula.claveFecha(celdas.at(-1)), '2026-03-01')
  const dias = []
  const vista = nodos(cuadricula.CuadriculaCalendario({
    ym: { y: 2026, m: 1 }, celdas, soloMes: true, seleccionado: '2026-02-02',
    feriados: new Map([['2026-02-02', [{ nombre: 'Feriado de prueba', tipo: 'feriado' }]]]),
    resumen: (fecha) => fecha === '2026-02-02' ? [{ id: '1', nombre: 'Reunión', icono: 'calendar', color: 'violet', n: 2 }] : [],
    onDia: (fecha) => dias.push(fecha),
  }))
  const botones = vista.filter((n) => n.type === 'button')
  assert.equal(botones[0].props.disabled, true)
  const dia = botones.find((n) => n.props['aria-label'].includes('2 de febrero'))
  assert.equal(dia.props['aria-pressed'], true)
  assert.match(dia.props['aria-label'], /Feriado de prueba, 2 eventos/)
  assert.match(dia.props.class, /feriado/)
  dia.props.onClick()
  assert.equal(dias[0], '2026-02-02')
  assert.equal(nodos(dia).find((n) => n.props.title === 'Reunión: 2').props.children[1], 2)
})

test('las agendas agrupan eventos por fecha y tipo, sin perder los filtros de ámbito', () => {
  const { Cuadricula } = cargar('pages/AgendaSupervision', {
    'preact/hooks': { useState: () => {}, useMemo: (f) => f() },
    '../lib/hooks': { useAsync: () => ({ data: new Map() }) },
    '../lib/agendaEquipo': { iconoTipo: (nombre) => nombre === 'Reunión' ? 'users' : 'calendar' },
    '../ui/CuadriculaCalendario': { ...cuadricula, CuadriculaCalendario: 'CuadriculaCalendario' },
    '../ui/kit': { Card: 'Card' },
  })
  const dias = []
  const vista = nodos(Cuadricula({
    ym: { y: 2026, m: 1 }, sel: '', ambito: 'eoe', onSel: (f) => dias.push(f),
    eventos: [
      { fecha: '2026-02-02', tipo_id: 1, tipo_nombre: 'Reunión' },
      { fecha: '2026-02-02', tipo_id: 1, tipo_nombre: 'Reunión' },
      { fecha: '2026-02-02', tipo_id: 2, tipo_nombre: 'Visita' },
      { fecha: '2026-02-03', tipo_id: 1, tipo_nombre: 'Reunión' },
    ],
  })).find((n) => n.type === 'CuadriculaCalendario')
  assert.deepEqual(Array.from(vista.props.resumen('2026-02-02'), (x) => [x.nombre, x.n, x.color, x.icono]), [['Reunión', 2, 'indigo', 'users'], ['Visita', 1, 'indigo', 'calendar']])
  assert.equal(vista.props.resumen('2026-02-03')[0].n, 1)
  vista.props.onDia('2026-02-02')
  assert.equal(dias[0], '2026-02-02')
})

test('la agenda de equipos conserva el listado y sus acciones al seleccionar un día', () => {
  const states = []
  let cursor = 0
  let consulta = 0
  const eventos = [
    { id: 1, fecha: '2026-02-02', tipo_id: 1, hora: '08:00', lugar: 'Escuela', condicion: 'planificada' },
    { id: 2, fecha: '2026-02-03', tipo_id: 1, hora: '09:00', lugar: 'Escuela', condicion: 'planificada' },
  ]
  const { AgendaEquipo } = cargar('pages/AgendaEquipo', {
    'preact/hooks': {
      useState: (inicial) => {
        const i = cursor++
        if (!(i in states)) states[i] = typeof inicial === 'function' ? inicial() : inicial
        return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
      },
      useMemo: (f) => f(),
    },
    '../lib/auth': { useAuth: () => ({ user: { role: 'escolar' } }) },
    '../lib/hooks': { useAsync: () => ({ data: consulta++ % 2 ? eventos : [{ id: 1, nombre: 'Reunión' }], loading: false }) },
    '../lib/agendaEquipo': {
      AMBITOS: { directivo: { titulo: 'Agenda Directiva' } }, CONDICIONES: [], hoyArgentina: () => '2026-02-02',
      mesClave: (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`,
      condicionTxt: () => 'Planificada', horarioTxt: (e) => e.hora,
    },
    './AgendaSupervision': { Cuadricula: 'Cuadricula' },
    '../ui/kit': { RowMenu: 'RowMenu', Card: 'Card' },
  })
  const render = () => { cursor = 0; consulta = 0; return nodos(AgendaEquipo({ ambito: 'directivo' })) }
  let vista = render()
  assert.equal(vista.filter((n) => n.type === 'RowMenu').length, 2)
  let calendario = vista.find((n) => n.type === 'Cuadricula')
  assert.equal(calendario.props.eventos.length, 2)
  calendario.props.onSel('2026-02-02')
  vista = render()
  assert.equal(vista.filter((n) => n.type === 'RowMenu').length, 1)
  assert.deepEqual(Array.from(vista.find((n) => n.type === 'RowMenu').props.items, (i) => i.label), ['Editar', 'Eliminar'])
  calendario = vista.find((n) => n.type === 'Cuadricula')
  assert.equal(calendario.props.eventos.length, 2)
  calendario.props.onSel('2026-02-02')
  assert.equal(render().filter((n) => n.type === 'RowMenu').length, 2)
})
