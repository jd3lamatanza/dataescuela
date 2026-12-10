import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function formulario(estado, distrito = true, rpcError = null) {
  const states = []
  let cursor = 0
  const llamadas = []
  const errores = []
  let guardados = 0
  const exports = {}
  const registro = { id: 123, estado, archivos: [], escuela_base_id: null }
  const data = { escuelas: [], inspectores: [], motivos: [] }
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const modules = {
    'preact/jsx-runtime': { jsx, jsxs: jsx },
    'preact/hooks': {
      useState: (inicial) => {
        const index = cursor++
        if (!(index in states)) states[index] = inicial
        return [states[index], (valor) => { states[index] = typeof valor === 'function' ? valor(states[index]) : valor }]
      },
      useMemo: (fn) => fn(),
    },
    '../lib/supabase': { supabase: { rpc: async (nombre, datos) => { llamadas.push({ nombre, datos }); return { error: rpcError } } } },
    '../lib/disposiciones': { ESTADOS: ['Pendiente', 'En proceso', 'Enviada a SAD', 'Rechazada', 'Devuelta para Corrección'], CARGOS: [], REVISTAS: [] },
    '../ui/kit': { confirmar: async () => true, toast: { ok() {}, error: (mensaje) => errores.push(mensaje) } },
  }
  const source = readFileSync(new URL('../src/pages/Disposiciones.tsx', import.meta.url), 'utf8')
    .replace('function Formulario(', 'export function Formulario(')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  runInNewContext(js, { exports, require: (id) => modules[id] ?? {} })
  const render = () => {
    cursor = 0
    return exports.Formulario({ registro, data, distrito, onClose() {}, onDone() { guardados++ } })
  }
  return { render, llamadas, errores, guardados: () => guardados }
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

function seccion(arbol) {
  return nodos(arbol).find((n) => n.type === 'section' && nodos(n).some((h) => h.type === 'h3' && h.props.children === 'Cambiar estado manualmente'))
}

test('el selector solo aparece en trámites distritales no finalizados', () => {
  const arbol = formulario('En proceso').render()
  const activo = seccion(arbol)
  assert.ok(activo)
  const titulos = nodos(arbol).filter((n) => n.type === 'h3').map((n) => n.props.children)
  assert.ok(titulos.indexOf('Cambiar estado manualmente') > titulos.indexOf('Devolver para corrección'))
  assert.deepEqual(nodos(activo).filter((n) => n.type === 'option').map((n) => n.props.value),
    ['Pendiente', 'En proceso', 'Enviada a SAD', 'Rechazada', 'Devuelta para Corrección'])
  assert.equal(seccion(formulario('Finalizada').render()), undefined)
  assert.equal(seccion(formulario('En proceso', false).render()), undefined)
})

test('si el trámite se finalizó en otra sesión, muestra el error y no confirma el cambio', async () => {
  const f = formulario('En proceso', true, { message: 'Una disposición aprobada no puede cambiar de estado' })
  let panel = seccion(f.render())
  nodos(panel).find((n) => n.type === 'select').props.onChange({ currentTarget: { value: 'Pendiente' } })
  panel = seccion(f.render())
  await nodos(panel).find((n) => n.type === 'button').props.onClick()
  assert.equal(f.guardados(), 0)
  assert.deepEqual(f.errores, ['Una disposición aprobada no puede cambiar de estado'])
})

test('guarda el estado elegido mediante el circuito existente', async () => {
  const f = formulario('En proceso')
  let panel = seccion(f.render())
  assert.equal(nodos(panel).find((n) => n.type === 'button').props.disabled, true)
  nodos(panel).find((n) => n.type === 'select').props.onChange({ currentTarget: { value: 'Enviada a SAD' } })
  panel = seccion(f.render())
  await nodos(panel).find((n) => n.type === 'button').props.onClick()
  assert.equal(f.llamadas.length, 1)
  assert.equal(f.llamadas[0].nombre, 'disposicion_cambiar_estado')
  assert.equal(f.llamadas[0].datos.p_id, 123)
  assert.equal(f.llamadas[0].datos.p_estado, 'Enviada a SAD')
  assert.equal(f.llamadas[0].datos.p_texto, null)
  assert.equal(f.guardados(), 1)
})

test('devolver para corrección requiere una observación y la envía con el estado', async () => {
  const f = formulario('Pendiente')
  let panel = seccion(f.render())
  nodos(panel).find((n) => n.type === 'select').props.onChange({ currentTarget: { value: 'Devuelta para Corrección' } })
  panel = seccion(f.render())
  assert.equal(nodos(panel).find((n) => n.type === 'button').props.disabled, true)
  nodos(panel).find((n) => n.type === 'textarea').props.onInput({ currentTarget: { value: '  Revisar probanza  ' } })
  panel = seccion(f.render())
  assert.equal(nodos(panel).find((n) => n.type === 'button').props.disabled, false)
  await nodos(panel).find((n) => n.type === 'button').props.onClick()
  assert.equal(f.llamadas[0].datos.p_texto, 'Revisar probanza')
  assert.equal(f.llamadas[0].datos.p_estado, 'Devuelta para Corrección')
})
