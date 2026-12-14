import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { normalizarConcepto } from '../src/lib/nubeConceptos.ts'

function componente(estadoPublico, cargarEstado = false) {
  const states = estadoPublico ? [estadoPublico] : []
  const llamadas = []
  const confirmaciones = []
  const eliminadas = []
  let efectoEjecutado = false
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
      useEffect(fn) {
        if (cargarEstado && !efectoEjecutado && fn.toString().includes('nube_estado')) {
          efectoEjecutado = true
          fn()
        }
      },
      useLayoutEffect() {}, useRef: () => ({ current: null }), useMemo: (fn) => fn(),
    },
    '../lib/nubeConceptos': { normalizarConcepto },
    '../lib/supabase': {
      supabase: { rpc: async (nombre, datos) => { llamadas.push({ nombre, datos }); return { data: null, error: null } } },
      check: (r) => { if (r.error) throw new Error(r.error.message); return r.data },
    },
    '../ui/kit': {
      Card: 'Card', Lbl: 'Lbl', Alert: 'Alert', BTN_PRIMARY: '', FIELD: '',
      confirmar: async (titulo, opciones) => { confirmaciones.push({ titulo, opciones }); return true },
    },
  }
  const source = readFileSync(new URL('../src/pages/NubeConceptos.tsx', import.meta.url), 'utf8')
    .replace('function Configuracion(', 'export function Configuracion(')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  runInNewContext(js, {
    exports, require: (id) => modules[id] ?? {},
    location: { origin: 'https://example.test', pathname: '/' },
    localStorage: { getItem: () => 'participante', setItem() {}, removeItem: (clave) => eliminadas.push(clave) },
    crypto: { randomUUID: () => 'participante' },
    setTimeout: () => 1, clearTimeout() {},
  })
  return {
    llamadas, confirmaciones, eliminadas,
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

test('se puede borrar una consigna sin respuestas y se advierte que también cambia el enlace', async () => {
  const c = componente({ acceso: 'abc', consigna: 'Prueba', palabras: [], abierta: false, vence_en: null })
  const arbol = c.render('NubeConceptos', {})
  const boton = nodos(arbol).find((n) => n.props.label === 'Borrar pizarra')
  assert.equal(boton.props.disabled, false)
  boton.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.match(c.confirmaciones[0].opciones.text, /consigna y la configuración/)
  assert.match(c.confirmaciones[0].opciones.text, /enlace actual dejará de funcionar/)
  assert.equal(c.llamadas[0].nombre, 'nube_accion')
  assert.equal(c.llamadas[0].datos.p_accion, 'borrar')
})

test('al vencer el enlace se borra el identificador local cuando el participante consulta la pizarra', async () => {
  const acceso = '00000000-0000-0000-0000-000000000001'
  const c = componente(null, true)
  c.render('NubeParticipar', { acceso })
  await new Promise((resolve) => setImmediate(resolve))
  const arbol = c.render('NubeParticipar', { acceso })
  assert.deepEqual(c.eliminadas, [`nube-participante:${acceso}`])
  assert.equal(nodos(arbol).find((n) => n.type === 'Alert').props.children, 'La pizarra ya no está disponible.')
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
