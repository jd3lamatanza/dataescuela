import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { normalizarConcepto } from '../src/lib/nubeConceptos.ts'

function componente(estadoPublico) {
  const states = estadoPublico ? [estadoPublico] : []
  const llamadas = []
  let cursor = 0
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const exports = {}
  const modules = {
    'preact/jsx-runtime': { jsx, jsxs: jsx },
    'preact/hooks': {
      useState: (inicial) => {
        const i = cursor++
        if (!(i in states)) states[i] = inicial
        return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
      },
      useEffect() {}, useLayoutEffect() {}, useRef: () => ({ current: null }), useMemo: (fn) => fn(),
    },
    '../lib/nubeConceptos': { normalizarConcepto },
    '../lib/supabase': {
      supabase: { rpc: async (nombre, datos) => { llamadas.push({ nombre, datos }); return { data: null, error: null } } },
      check: (r) => { if (r.error) throw new Error(r.error.message); return r.data },
    },
    '../ui/kit': { Card: 'Card', Lbl: 'Lbl', Alert: 'Alert', BTN_PRIMARY: '', FIELD: '' },
  }
  const source = readFileSync(new URL('../src/pages/NubeConceptos.tsx', import.meta.url), 'utf8')
    .replace('function Configuracion(', 'export function Configuracion(')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  runInNewContext(js, {
    exports, require: (id) => modules[id] ?? {},
    localStorage: { getItem: () => 'participante', setItem() {} },
    crypto: { randomUUID: () => 'participante' },
  })
  return {
    llamadas,
    render(nombre, props) { cursor = 0; return exports[nombre](props) },
  }
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

test('la configuración guarda la opción y no permite modificarla con la pizarra abierta', () => {
  const c = componente()
  const estado = { consigna: 'Prueba', duracion: null, tiempo_real: true, multiples: true, bloquear_espacios: false, abierta: false }
  let guardado
  const props = { estado, busy: false, guardar: (valor) => { guardado = valor } }
  let arbol = c.render('Configuracion', props)
  const checks = () => nodos(arbol).filter((n) => n.type === 'input' && n.props.type === 'checkbox')
  assert.equal(checks()[2].props.checked, false)
  checks()[2].props.onChange({ currentTarget: { checked: true } })
  arbol = c.render('Configuracion', props)
  nodos(arbol).find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(guardado.bloquear_espacios, true)
  arbol = c.render('Configuracion', { ...props, estado: { ...estado, abierta: true } })
  assert.equal(checks()[2].props.disabled, true)
})

test('el participante no puede escribir o pegar espacios si está activada la opción', () => {
  const c = componente({ consigna: 'Prueba', multiples: true, bloquear_espacios: true, abierta: true, finaliza: null })
  const props = { acceso: 'id' }
  let arbol = c.render('NubeParticipar', props)
  let input = nodos(arbol).find((n) => n.type === 'input')
  input.props.onInput({ currentTarget: { value: 'ESCUELA' } })
  arbol = c.render('NubeParticipar', props)
  input = nodos(arbol).find((n) => n.type === 'input')
  const pegado = { value: 'ESCUELA PUBLICA' }
  input.props.onInput({ currentTarget: pegado })
  assert.equal(pegado.value, 'ESCUELA')
  arbol = c.render('NubeParticipar', props)
  assert.equal(nodos(arbol).find((n) => n.type === 'Alert').props.children, 'Escribí una sola palabra, sin espacios.')
})

test('con la opción desactivada se pueden enviar conceptos con espacios', async () => {
  const c = componente({ consigna: 'Prueba', multiples: true, bloquear_espacios: false, abierta: true, finaliza: null })
  const props = { acceso: 'id' }
  let arbol = c.render('NubeParticipar', props)
  nodos(arbol).find((n) => n.type === 'input').props.onInput({ currentTarget: { value: 'trabajo en equipo' } })
  arbol = c.render('NubeParticipar', props)
  nodos(arbol).find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(c.llamadas[0].nombre, 'nube_enviar')
  assert.equal(c.llamadas[0].datos.p_texto, 'TRABAJO EN EQUIPO')
})
