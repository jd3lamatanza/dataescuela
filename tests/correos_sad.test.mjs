import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function cargar(datos = []) {
  const states = [], llamadas = []
  let cursor = 0
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const query = {
    select: (...args) => { llamadas.push(['select', ...args]); return query },
    order: () => query,
    insert: (valores) => { llamadas.push(['insert', valores]); return query },
    update: (valores) => { llamadas.push(['update', valores]); return query },
    delete: () => { llamadas.push(['delete']); return query },
    eq: (campo, valor) => { llamadas.push(['eq', campo, valor]); return query },
    maybeSingle: async () => ({ data: { id: '1' }, error: null }),
    then: (resolve) => resolve({ data: datos, error: null }),
  }
  const modules = {
    'preact/jsx-runtime': { jsx, jsxs: jsx },
    'preact/hooks': { useState: (inicial) => {
      const i = cursor++
      if (!(i in states)) states[i] = typeof inicial === 'function' ? inicial() : inicial
      return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
    } },
    '../lib/supabase': { supabase: { from: (tabla) => { llamadas.push(['from', tabla]); return query } } },
    '../lib/hooks': { useAsync: () => ({ data: datos, loading: false, error: null, reload: () => llamadas.push(['reload']) }) },
    '../ui/kit': { Card: 'Card', RowMenu: 'RowMenu', Lbl: 'Lbl', Modal: 'Modal', TabBar: 'TabBar', confirmar: async () => true, toast: { ok: () => {}, error: (m) => llamadas.push(['error', m]) } },
    './estadisticaDatos': { mensaje: (e) => e.message },
  }
  const source = readFileSync(new URL('../src/pages/Configuracion.tsx', import.meta.url), 'utf8')
    .replace('function CorreosSad()', 'export function CorreosSad()')
    .replace('function FormularioCorreoSad(', 'export function FormularioCorreoSad(')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, require: (id) => modules[id] ?? {} })
  return { llamadas, render(nombre, props) { cursor = 0; return exports[nombre](props) } }
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

test('configuración presenta el nuevo tab y separa los contactos por SAD', () => {
  const c = cargar([{ id: '1', sad: 1, nombre: 'Uno', email: 'uno@example.invalid' }, { id: '2', sad: 2, nombre: 'Dos', email: 'dos@example.invalid' }])
  const tabs = nodos(c.render('Configuracion')).find((n) => n.type === 'TabBar')
  assert.ok(tabs.props.items.some((x) => x.id === 'correos-sad' && x.label === 'Correos de SAD 1 y 2'))
  const cards = nodos(c.render('CorreosSad')).filter((n) => n.type === 'Card')
  assert.equal(cards[0].props.title, 'SAD 1')
  assert.equal(cards[1].props.title, 'SAD 2')
  assert.ok(nodos(cards[0]).some((n) => n.type === 'p' && n.props.children === 'Uno'))
  assert.ok(nodos(cards[1]).some((n) => n.type === 'p' && n.props.children === 'Dos'))
})

test('agrega, edita y elimina contactos con SAD y valores normalizados', async () => {
  for (const anterior of [null, { id: '1', sad: 1, nombre: 'Original', email: 'original@example.invalid' }]) {
    const c = cargar()
    let vista = nodos(c.render('FormularioCorreoSad', { correo: anterior, onClose() {}, onGuardado() {} }))
    vista.find((n) => n.type === 'select').props.onChange({ currentTarget: { value: '2' } })
    const inputs = vista.filter((n) => n.type === 'input')
    inputs[0].props.onInput({ currentTarget: { value: ' Contacto ' } })
    inputs[1].props.onInput({ currentTarget: { value: ' sad@example.invalid ' } })
    vista = nodos(c.render('FormularioCorreoSad', { correo: anterior, onClose() {}, onGuardado() {} }))
    await vista.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
    const op = c.llamadas.find((x) => x[0] === (anterior ? 'update' : 'insert'))
    assert.deepEqual({ ...op[1] }, { sad: 2, nombre: 'Contacto', email: 'sad@example.invalid' })
    if (anterior) assert.ok(c.llamadas.some((x) => x[0] === 'eq' && x[1] === 'id' && x[2] === anterior.id))
  }
  const c = cargar([{ id: '1', sad: 1, nombre: 'Uno', email: 'uno@example.invalid' }])
  const menu = nodos(c.render('CorreosSad')).find((n) => n.type === 'RowMenu')
  menu.props.items.find((i) => i.label === 'Eliminar').onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(c.llamadas.some((x) => x[0] === 'delete'))
  assert.ok(c.llamadas.some((x) => x[0] === 'eq' && x[1] === 'id' && x[2] === '1'))
  assert.ok(c.llamadas.some((x) => x[0] === 'reload'))
})
