import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const persona = {
  id: 7, nombre: 'Persona prueba', dni: '12345678', cargo: 'Directora', escuela_id: null,
  escuela_externa: 'Escuela externa', email: 'ejemplo@abc.gob.ar',
  adicionales: [{ orden: 3, cargo: 'Docente', escuela_id: null, escuela_externa: 'Otra externa' }, { orden: 2, cargo: 'Secretaria', escuela_id: 3, escuela_externa: null }],
  envio_estado: 'enviado', constancia_enviada_en: '2026-01-01T00:00:00Z',
}
const evento = { id: 'evento', estado: 'finalizado', firmas_configuradas: true }
function nodos(arbol) {
  if (!arbol || typeof arbol !== 'object') return []
  if (Array.isArray(arbol)) return arbol.flatMap(nodos)
  return [arbol, ...nodos(arbol.props?.children)]
}
function cargar(p = persona, areal = false) {
  const states = [], llamadas = []
  let cursor = 0
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const modules = {
    'preact/jsx-runtime': { jsx, jsxs: jsx },
    'preact/hooks': { useState: (inicial) => {
      const i = cursor++
      if (!(i in states)) states[i] = typeof inicial === 'function' ? inicial() : inicial
      return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
    }, useMemo: (f) => f() },
    '../lib/hooks': { useAsync: () => ({ data: { personas: [p], total: 1 }, loading: false, error: null, reload() {} }), useDebounced: (v) => v },
    '../lib/supabase': { supabase: { rpc: async (name, args) => { llamadas.push({ name, args }); return { error: null } } } },
    '../lib/acreditacion': { escuelasParaRegistro: (form) => form.escuelas.map((e) => ({ cargo: e.cargo, escuela_id: e.externa ? null : Number(e.escuela), escuela_externa: e.externa ? e.escuelaExterna : null })) },
    '../lib/acreditacionListado': { escuelasYCargos: () => [], estadoConstancia: () => ({ icon: 'check', tone: 'green', texto: 'Enviada' }) },
    '../ui/kit': { BTN_SECONDARY: 'secondary', BTN_PRIMARY: 'primary', Modal: 'Modal', Alert: 'Alert', toast: { ok() {} } },
    './RegistroAcreditacion': { CamposAcreditacion: 'CamposAcreditacion' },
  }
  const source = readFileSync(new URL('../src/pages/Acreditacion.tsx', import.meta.url), 'utf8')
    .replace('function Eventos(', 'export function Eventos(')
    .replace('function Personas(', 'export function Personas(')
    .replace('function EditarAcreditado(', 'export function EditarAcreditado(')
    .replace('function EliminarAcreditado(', 'export function EliminarAcreditado(')
    .replaceAll('import.meta.env.BASE_URL', '"/"')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, Date, Intl, URLSearchParams, require: (id) => modules[id] ?? {} })
  return { llamadas, render(nombre, props = {}) { cursor = 0; return exports[nombre]({ evento: nombre === 'Personas' ? evento : evento.id, persona: p, areal, ...props }) } }
}

test('solo distrital puede editar y se bloquea mientras se envía la constancia', () => {
  const distrital = nodos(cargar().render('Personas'))
  assert.equal(distrital.find((n) => n.props['aria-label'] === 'Editar acreditado Persona prueba').props.disabled, false)
  const areal = nodos(cargar(persona, true).render('Personas'))
  assert.equal(areal.some((n) => n.props['aria-label'] === 'Editar acreditado Persona prueba'), false)
  const enviando = nodos(cargar({ ...persona, envio_estado: 'enviando' }).render('Personas'))
  assert.equal(enviando.find((n) => n.props['aria-label'] === 'Editar acreditado Persona prueba').props.disabled, true)
})

test('distrital puede agregar directamente desde un evento finalizado', () => {
  const c = cargar()
  const finalizado = { ...evento, nombre: 'Evento finalizado', fecha: '2026-01-01', hora_inicio: '10:00', hora_fin: '11:00', lugar: 'Escuela' }
  const activo = { ...finalizado, id: 'activo', nombre: 'Evento activo', estado: 'activo' }
  const props = { eventos: [finalizado, activo], reload() {}, areal: false, usuario: 'distrital', tieneFirma: true,
    filtros: { q: '', estado: '', autor: '', orden: 'fecha', desc: true, pagina: 1 }, onFiltros() {}, autores: new Map(), nombreAutor: () => 'Distrital' }
  let vista = nodos(c.render('Eventos', props))
  assert.equal(vista.some((n) => n.props['aria-label'] === 'Agregar acreditado a Evento activo'), false)
  vista.find((n) => n.props['aria-label'] === 'Agregar acreditado a Evento finalizado').props.onClick()
  vista = nodos(c.render('Eventos', props))
  const modal = vista.find((n) => n.type?.name === 'RegistroManual')
  assert.equal(modal.props.evento, finalizado.id)
  const areal = nodos(cargar().render('Eventos', { ...props, areal: true }))
  assert.equal(areal.some((n) => n.props['aria-label'] === 'Agregar acreditado a Evento finalizado'), false)
})

test('al agregar un acreditado se actualiza el progreso de constancias', () => {
  const c = cargar()
  let actualizado = 0
  const props = { manual: true, onEnvioTerminado: () => { actualizado++ } }
  let vista = nodos(c.render('Personas', props))
  vista.find((n) => n.type === 'button' && n.props.children?.some?.((h) => h === 'Agregar acreditado')).props.onClick()
  vista = nodos(c.render('Personas', props))
  vista.find((n) => n.type?.name === 'RegistroManual').props.onDone()
  assert.equal(actualizado, 1)
  const ocupada = nodos(cargar().render('Personas', { ...props, envioOcupado: true }))
  assert.equal(ocupada.find((n) => n.type === 'button' && n.props.children?.some?.((h) => h === 'Agregar acreditado')).props.disabled, true)
})

test('el editor conserva escuelas externas y cargos, y guarda con la RPC del evento', async () => {
  const c = cargar()
  let hecho = false
  const vista = nodos(c.render('EditarAcreditado', { onClose() {}, onDone() { hecho = true } }))
  const campos = vista.find((n) => n.type === 'CamposAcreditacion')
  assert.equal(campos.props.permitirExterna, true)
  assert.deepEqual(Array.from(campos.props.form.escuelas, (e) => [e.cargo, e.escuela, e.externa, e.escuelaExterna]), [
    ['Directora', '', true, 'Escuela externa'], ['Secretaria', '3', false, ''], ['Docente', '', true, 'Otra externa'],
  ])
  assert.ok(vista.some((n) => n.type === 'Alert' && String(n.props.children).includes('quedará pendiente')))
  await vista.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(c.llamadas[0].name, 'acreditacion_editar_persona')
  assert.equal(c.llamadas[0].args.p_evento, 'evento')
  assert.equal(c.llamadas[0].args.p_persona, 7)
  assert.equal(c.llamadas[0].args.p_escuelas[0].escuela_externa, 'Escuela externa')
  assert.equal(c.llamadas[0].args.p_escuelas[1].escuela_id, 3)
  assert.equal(hecho, true)
})

test('solo distrital puede iniciar la eliminación individual y se exige PIN', async () => {
  const c = cargar()
  const distrital = nodos(c.render('Personas', { manual: true }))
  const eliminar = distrital.find((n) => n.props['aria-label'] === 'Eliminar acreditado Persona prueba')
  assert.ok(eliminar)
  assert.equal(eliminar.props.disabled, false)
  eliminar.props.onClick()
  const actualizada = nodos(c.render('Personas', { manual: true }))
  const modal = actualizada.find((n) => n.type?.name === 'EliminarAcreditado')
  assert.equal(modal.props.persona.id, persona.id)
  const areal = nodos(cargar(persona, true).render('Personas', { manual: false }))
  assert.equal(areal.some((n) => n.props['aria-label'] === 'Eliminar acreditado Persona prueba'), false)
  const enviando = nodos(cargar({ ...persona, envio_estado: 'enviando' }).render('Personas', { manual: true }))
  assert.equal(enviando.find((n) => n.props['aria-label'] === 'Eliminar acreditado Persona prueba').props.disabled, true)

  const form = c.render('EliminarAcreditado', { onClose() {}, onDone() {} })
  const vista = nodos(form)
  const pin = vista.find((n) => n.type === 'input' && n.props.pattern === '[0-9]{4,8}')
  assert.equal(pin.props.required, true)
  pin.props.onInput({ currentTarget: { value: '2468' } })
  const confirmacion = nodos(c.render('EliminarAcreditado', { onClose() {}, onDone() {} }))
  await confirmacion.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(c.llamadas[0].name, 'acreditacion_persona_eliminar')
  assert.equal(c.llamadas[0].args.p_evento, 'evento')
  assert.equal(c.llamadas[0].args.p_persona, persona.id)
  assert.equal(c.llamadas[0].args.p_pin, '2468')
})
