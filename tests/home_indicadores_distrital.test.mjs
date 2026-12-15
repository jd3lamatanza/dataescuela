import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function cargar(archivo, modules) {
  const exports = {}
  const source = readFileSync(new URL(archivo, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact' } }).outputText
  runInNewContext(js, { exports, require: (id) => modules[id] ?? {} })
  return exports
}

const jsx = (type, props) => ({ type, props: props ?? {} })
const runtime = { jsx, jsxs: jsx }
const hijos = (nodo) => Array.isArray(nodo) ? nodo.flatMap(hijos) : nodo && typeof nodo === 'object' ? [nodo, ...hijos(nodo.props?.children)] : []

test('el home distrital coloca los indicadores antes del calendario y no los muestra a otros roles', () => {
  let rol = 'distrital'
  const { Inicio } = cargar('../src/pages/Inicio.tsx', {
    'preact/jsx-runtime': runtime,
    '../lib/auth': { useAuth: () => ({ user: { role: rol, name: 'Usuario' } }) },
    '../modules': { ROLE_LABELS: {}, modulesForUser: () => [] },
    '../ui/IndicadoresEscuela': { IndicadoresAreal: 'Areal', IndicadoresEscuela: 'Escuela', IndicadoresDistrital: 'Distrital' },
    '../ui/Calendario': { Calendario: 'Calendario' },
  })
  const distrital = hijos(Inicio())
  const posicion = distrital.findIndex((n) => n.type === 'Distrital')
  assert.ok(posicion >= 0 && posicion < distrital.findIndex((n) => n.type === 'Calendario'))
  for (const otro of ['areal', 'escolar', 'regional']) {
    rol = otro
    assert.equal(hijos(Inicio()).some((n) => n.type === 'Distrital'), false)
  }
})

test('muestra cuatro tarjetas de distintos colores y separa las dos cargas', () => {
  const data = { labores_pendientes: 2, salidas_pendientes: 3, disposiciones_pendientes: 4, inspectores_baja_labores: 5, inspectores_baja_agenda: 7, habiles: 20 }
  const { IndicadoresDistrital } = cargar('../src/ui/IndicadoresEscuela.tsx', {
    'preact/jsx-runtime': runtime,
    '../lib/hooks': { useAsync: () => ({ data, error: null, loading: false }) },
  })
  const tarjetas = hijos(IndicadoresDistrital()).filter((n) => n.props.titulo)
  assert.equal(tarjetas.length, 4)
  assert.deepEqual(tarjetas.slice(0, 3).map((n) => n.props.cantidad), [2, 3, 4])
  assert.equal(new Set(tarjetas.map((n) => n.props.color)).size, 4)
  assert.deepEqual(Array.from(tarjetas[3].props.valores, (v) => [v.etiqueta, v.cantidad, v.href]),
    [['Labores', 5, '/labores-distrito'], ['Agenda', 7, '/agenda-supervision-distrito']])
  assert.match(tarjetas[3].props.detalle, /esa carga/)
  assert.match(tarjetas[3].props.detalle, /20 días hábiles/)
})
