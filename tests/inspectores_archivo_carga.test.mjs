import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function componente(tab, datos) {
  const states = []
  const llamadas = []
  let cursor = 0
  let consulta
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const modules = {
    'preact/jsx-runtime': { jsx, jsxs: jsx },
    'preact/hooks': {
      useState: (inicial) => {
        const i = cursor++
        if (!(i in states)) states[i] = typeof inicial === 'function' ? inicial() : inicial
        return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
      },
      useMemo: (fn) => fn(),
      useRef: () => ({ current: {} }),
    },
    '../lib/router': { useRoute: () => ({ params: new URLSearchParams(tab ? `tab=${tab}` : '') }), setParams() {} },
    '../lib/agendaEquipo': { hoyArgentina: () => '2025-01-10', fechaTxt: (s) => s },
    '../lib/inspectoresCargaExport': { porcentajeCarga: (n, h) => h ? Math.round(n * 100 / h) : 0, exportarCargaInspectores: async (tipo, d) => { llamadas.push({ tipo, datos: d }) } },
    '../lib/hooks': { useAsync: (fn) => { consulta = fn; return { data: datos, loading: false, error: null, reload() {} } } },
    '../lib/supabase': { supabase: { rpc: async (nombre, args) => { llamadas.push({ nombre, args }); return { error: null, data: datos } } } },
    '../ui/kit': { RowMenu: 'RowMenu', TabBar: 'TabBar', confirmar: async () => true, toast: { ok() {}, error() {} } },
  }
  const source = readFileSync(new URL('../src/pages/Inspectores.tsx', import.meta.url), 'utf8')
    .replace('function CargaInspectores(', 'export function CargaInspectores(')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, require: (id) => modules[id] ?? {}, URLSearchParams })
  return {
    llamadas,
    render(nombre) { cursor = 0; return exports[nombre]() },
    consultar() { return consulta() },
  }
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

const inspector = (id, activo, archivado) => ({
  id, activo, archivado, nombre: `Inspector ${id}`, cuil: `${id}`, user_id: null,
  modalidad_id: null, nivel_o_modalidad: null, escuelas_asignadas: [],
})
const datos = { insp: [inspector(1, true, false), inspector(2, false, false), inspector(3, false, true)], mods: [], revistas: [], acceso: new Map() }

test('solo los inactivos no archivados ofrecen archivar; los archivados ofrecen restaurar', async () => {
  const listado = componente('', datos)
  const menus = nodos(listado.render('Inspectores')).filter((n) => n.type === 'RowMenu')
  const activo = menus[0].props.items.find((i) => i.label === 'Archivar')
  const inactivo = menus[1].props.items.find((i) => i.label === 'Archivar')
  assert.equal(activo.hidden, true)
  assert.equal(inactivo.hidden, false)
  await inactivo.onClick()
  assert.equal(listado.llamadas[0].nombre, 'inspector_archivar')
  assert.equal(listado.llamadas[0].args.p_id, 2)
  assert.equal(listado.llamadas[0].args.p_archivar, true)
  const archivados = componente('archivados', datos)
  const menu = nodos(archivados.render('Inspectores')).find((n) => n.type === 'RowMenu')
  assert.deepEqual(Array.from(menu.props.items, (i) => i.label), ['Restaurar'])
  await menu.props.items[0].onClick()
  assert.equal(archivados.llamadas[0].args.p_id, 3)
  assert.equal(archivados.llamadas[0].args.p_archivar, false)
})

test('la carga usa 30 días por defecto y consulta el rango elegido', async () => {
  const c = componente('carga', { habiles: 20, filas: [], desde: '2024-12-12', hasta: '2025-01-10' })
  let vista = c.render('CargaInspectores')
  let fechas = nodos(vista).filter((n) => n.type === 'input' && n.props.type === 'date')
  assert.equal(fechas[0].props.value, '2024-12-12')
  assert.equal(fechas[1].props.value, '2025-01-10')
  await c.consultar()
  assert.equal(c.llamadas[0].args.p_desde, '2024-12-12')
  assert.equal(c.llamadas[0].args.p_hasta, '2025-01-10')
  fechas[0].props.onInput({ currentTarget: { value: '2025-01-01' } })
  vista = c.render('CargaInspectores')
  nodos(vista).find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  c.render('CargaInspectores')
  await c.consultar()
  assert.equal(c.llamadas[1].args.p_desde, '2025-01-01')
  assert.equal(c.llamadas[1].args.p_hasta, '2025-01-10')
})

test('la lista presenta porcentajes por días hábiles y cantidades sin atribuir cargas a un usuario inexistente', () => {
  const c = componente('carga', {
    habiles: 4, desde: '2024-12-12', hasta: '2025-01-10',
    filas: [
      { id: 1, user_id: 'a', nombre: 'Inspector', activo: true, labores: 3, labores_dias: 1, agenda: 4, agenda_dias: 2 },
      { id: 2, user_id: null, nombre: 'Sin cuenta', activo: false, labores: 0, labores_dias: 0, agenda: 0, agenda_dias: 0 },
    ],
  })
  const lista = nodos(c.render('CargaInspectores'))
  const barras = lista.filter((n) => n.props.role === 'progressbar')
  assert.deepEqual(barras.map((n) => n.props['aria-valuenow']), [25, 50])
  const textos = lista.filter((n) => n.type === 'p').map((n) => n.props.children)
  assert.ok(textos.some((t) => Array.isArray(t) && t.includes(3) && t.includes('labor(es)')))
  assert.ok(textos.some((t) => Array.isArray(t) && t.includes(4) && t.includes('evento(s)')))
  assert.ok(textos.includes('Sin usuario asociado para consultar la carga.'))
})

test('la exportación usa el período de los resultados, no las fechas aún no consultadas', async () => {
  const c = componente('carga', {
    habiles: 20, desde: '2024-12-12', hasta: '2025-01-10',
    filas: [{ id: 1, user_id: 'a', nombre: 'Inspector', activo: true, labores: 1, labores_dias: 1, agenda: 0, agenda_dias: 0 }],
  })
  let vista = c.render('CargaInspectores')
  nodos(vista).find((n) => n.type === 'input' && n.props.type === 'date').props.onInput({ currentTarget: { value: '2025-01-01' } })
  vista = c.render('CargaInspectores')
  const botones = nodos(vista).filter((n) => n.type === 'button')
  for (const [label, formato] of [['Exportar PDF', 'pdf'], ['Exportar PNG', 'png']]) {
    const boton = botones.find((n) => n.props.children?.includes(label))
    assert.equal(boton.props.disabled, false)
    boton.props.onClick()
    await new Promise((resolve) => setImmediate(resolve))
    const llamada = c.llamadas.at(-1)
    assert.equal(llamada.tipo, formato)
    assert.equal(llamada.datos.desde, '2024-12-12')
    assert.equal(llamada.datos.hasta, '2025-01-10')
  }
})
