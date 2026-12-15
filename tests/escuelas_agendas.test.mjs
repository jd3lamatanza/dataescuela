import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function cargar(archivo, modules, cambios = (s) => s) {
  const source = cambios(readFileSync(new URL(`../src/pages/${archivo}.tsx`, import.meta.url), 'utf8')).replaceAll('import.meta.env.BASE_URL', '"/"')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  const jsx = (type, props) => ({ type, props: props ?? {} })
  runInNewContext(js, {
    exports, URLSearchParams, Intl, Date,
    require: (id) => modules[id] ?? (id === 'preact/jsx-runtime' ? { jsx, jsxs: jsx } : {}),
  })
  return exports
}

function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}

function menu(role, psicologia) {
  const rutas = []
  let llamada = 0
  const escuela = { id: 1, cue: '0001234', clave: 'EP1' }
  const { Listado } = cargar('Escuelas', {
    'preact/hooks': { useState: (v) => [v, () => {}] },
    '../lib/auth': { useAuth: () => ({ user: { role, psicologia } }) },
    '../lib/router': { useRoute: () => ({ params: new URLSearchParams() }), go: (ruta) => rutas.push(ruta) },
    '../lib/hooks': {
      useDebounced: (v) => v,
      useAsync: () => ({ data: llamada++ < 2 ? [] : { rows: [escuela], total: 1, cupos: {} }, loading: false }),
    },
    '../ui/kit': { RowMenu: 'RowMenu', PAGE_SIZE: 20 },
    '../ui/Equipo': { TIPOS: {} },
    '../lib/escuelasListado': { direccionEscuela: () => '' },
  }, (s) => s.replace('function Listado()', 'export function Listado()'))
  const lista = nodos(Listado())
  const componenteMenu = lista.find((n) => typeof n.type === 'function' && n.type.name === 'Menu')
  return { items: componenteMenu.type(componenteMenu.props).props.items, rutas }
}

test('los accesos a agendas respetan los roles y abren la escuela elegida', () => {
  for (const [role, psicologia, puedeEoe] of [['distrital', false, true], ['areal', true, true], ['areal', false, false]]) {
    const { items, rutas } = menu(role, psicologia)
    const directivos = items.find((i) => i.label === 'Agenda de Directivos')
    const eoe = items.find((i) => i.label === 'Agenda de Orientación')
    assert.equal(!!eoe.hidden, !puedeEoe)
    directivos.onClick()
    if (puedeEoe) eoe.onClick()
    const [ruta, query] = rutas[0].split('?')
    assert.equal(ruta, role === 'distrital' ? '/agenda-supervision-distrito' : '/agenda-directivos')
    assert.equal(new URLSearchParams(query).get('cue'), '0001234')
    assert.equal(new URLSearchParams(query).get('from'), 'escuelas')
    if (puedeEoe) {
      const [rutaEoe, queryEoe] = rutas[1].split('?')
      assert.equal(rutaEoe, role === 'distrital' ? '/agenda-supervision-distrito' : '/agenda-eoes')
      assert.equal(new URLSearchParams(queryEoe).get('cue'), '0001234')
      assert.equal(new URLSearchParams(queryEoe).get('a'), role === 'distrital' ? 'eoe' : null)
    }
  }
})

test('la supervisión areal filtra el calendario por la escuela indicada y permite volver', () => {
  let llamada = 0
  const rutas = []
  const eventos = [{ id: 1, cue: '0001234', fecha: '2025-01-03' }, { id: 2, cue: '0005678', fecha: '2025-01-03' }]
  const { AgendaSupervision } = cargar('AgendaSupervision', {
    'preact/hooks': { useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useMemo: (f) => f() },
    '../lib/auth': { useAuth: () => ({ user: { role: 'areal', psicologia: true } }) },
    '../lib/router': { useRoute: () => ({ params: new URLSearchParams('cue=0001234&from=escuelas') }), go: (ruta) => rutas.push(ruta) },
    '../lib/hooks': { useAsync: () => ({ data: [[], eventos, [{ cue: '0001234', clave: 'EP1', escuela: 'Uno' }]][llamada++], loading: false }) },
    '../lib/agendaEquipo': {
      AMBITOS: { directivo: { supervision: 'Agenda de Directivos' } }, CONDICIONES: [], hoyArgentina: () => '2025-01-03',
      mesClave: (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`, escuelaTxt: (e) => e.clave,
      iconoTipo: () => 'calendar', condicionTxt: () => '', horarioTxt: () => '',
    },
    '../ui/Icon': { iconOr: (icon) => icon },
    '../ui/kit': { BTN_SECONDARY: 'button', Card: 'Card', PageHeader: 'PageHeader' },
  })
  const vista = nodos(AgendaSupervision({ ambito: 'directivo' }))
  const selector = vista.find((n) => n.type === 'select' && n.props['aria-label'] === 'Escuela')
  const calendario = vista.find((n) => typeof n.type === 'function' && n.type.name === 'Cuadricula')
  assert.equal(selector.props.value, '0001234')
  assert.deepEqual(Array.from(calendario.props.eventos, (e) => e.id), [1])
  vista.find((n) => n.type === 'button' && n.props.children?.includes('Volver a escuelas')).props.onClick()
  assert.equal(rutas[0], '/escuelas')
})

test('la supervisión distrital consulta el CUE y ámbito indicados y vuelve al origen', async () => {
  for (const desdeEscuelas of [true, false]) {
    const rutas = []
    const parches = []
    const consultas = []
    const rpc = []
    const params = new URLSearchParams(`cue=0001234&a=eoe&mes=2025-01${desdeEscuelas ? '&from=escuelas' : ''}`)
    const { AgendaSupervisionDistrital } = cargar('AgendaSupervisionDistrital', {
      'preact/hooks': { useState: (v) => [v, () => {}], useEffect: () => {} },
      '../lib/router': { useRoute: () => ({ params }), go: (ruta) => rutas.push(ruta), setParams: (p) => parches.push(p) },
      '../lib/hooks': { useAsync: (fn) => { consultas.push(fn); return { data: null, loading: false } } },
      '../lib/supabase': { supabase: { rpc: async (nombre, args) => { rpc.push({ nombre, args }); return { data: [], error: null } } } },
      '../lib/agendaEquipo': { AMBITOS: { eoe: { titulo: 'Agenda EOE' } }, hoyArgentina: () => '2025-01-03', mesClave: (y, m) => `${y}-${String(m + 1).padStart(2, '0')}` },
      '../ui/kit': { BTN_SECONDARY: 'button' },
    })
    const detalle = AgendaSupervisionDistrital()
    assert.equal(detalle.props.cue, '0001234')
    assert.equal(detalle.props.ambito, 'eoe')
    const vista = nodos(detalle.type(detalle.props))
    await consultas[2]()
    assert.equal(rpc[0].nombre, 'distrital_agenda_eventos')
    assert.equal(rpc[0].args.p_cue, '0001234')
    assert.equal(rpc[0].args.p_ambito, 'eoe')
    vista.find((n) => n.type === 'button').props.onClick()
    if (desdeEscuelas) assert.equal(rutas[0], '/escuelas')
    else assert.equal(parches[0].cue, null)
  }
})
