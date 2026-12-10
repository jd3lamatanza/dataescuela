import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function servicio() {
  const estado = { role: 'areal', real: 'areal', active: true, auth: true, key: true, vaultError: false, sinConfig: false, prompt: 'Estilo formal', modelo: 'gemini-flash-latest', requests: [], respuesta: null, respuestas: null, esperas: [] }
  const user = {
    auth: { getUser: async () => ({ data: { user: estado.auth ? { id: 'inspector' } : null }, error: null }) },
    rpc: async (name) => ({ data: name === 'mi_perfil' ? { role: estado.role, active: estado.active } : estado.real, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: estado.sinConfig ? null : { gemini_prompt: estado.prompt, gemini_modelo: estado.modelo }, error: null }) }) }) }),
  }
  let handler
  const source = readFileSync(new URL('../supabase/functions/gemini-actas/index.ts', import.meta.url), 'utf8')
    .replace("import { createClient } from 'npm:@supabase/supabase-js@2'", 'const createClient = globalThis.createClient')
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  runInNewContext(js, {
    Deno: { env: { get: (name) => ({ APP_PUBLIC_URL: 'https://app.example', SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'publica', SUPABASE_SERVICE_ROLE_KEY: 'servicio' })[name] }, serve: (fn) => { handler = fn } },
    createClient: (_url, key) => key === 'publica' ? user : { rpc: async () => ({ data: estado.key ? 'clave-ficticia' : null, error: estado.vaultError ? { message: 'vault indisponible' } : null }) },
    fetch: async (url, opts) => {
      estado.requests.push({ url, opts })
      if (estado.respuestas) return estado.respuestas.shift()
      if (estado.respuesta instanceof Error) throw estado.respuesta
      if (estado.respuesta?.status === 503) return new Response('unavailable', { status: 503 })
      return estado.respuesta ?? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Redacción de prueba.' }] } }] })
    },
    setTimeout: (fn, ms) => { estado.esperas.push(ms); fn() },
    Request, Response, URL, TextEncoder, AbortSignal, console,
  })
  const llamar = (body, authorization = 'Bearer ficticio') => handler(new Request('https://example.test', { method: 'POST', headers: { authorization }, body: JSON.stringify(body) }))
  return { estado, llamar }
}

test('envía solo el resumen y las pautas configuradas y devuelve el cuerpo', async () => {
  const s = servicio()
  const r = await s.llamar({ resumen: '  Reunión y acuerdos  ', otro: 'no enviar' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).texto, 'Redacción de prueba.')
  const [{ url, opts }] = s.estado.requests
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent')
  assert.equal(opts.headers['x-goog-api-key'], 'clave-ficticia')
  const payload = JSON.parse(opts.body)
  assert.equal(payload.contents[0].parts[0].text, 'Reunión y acuerdos')
  assert.match(payload.systemInstruction.parts[1].text, /Estilo formal/)
  assert.ok(!opts.body.includes('no enviar'))
})

test('exige sesión y rol areal activo, incluyendo simulación autorizada', async () => {
  const s = servicio()
  assert.equal((await s.llamar({ resumen: 'Tema' }, '')).status, 401)
  s.estado.auth = false
  assert.equal((await s.llamar({ resumen: 'Tema' })).status, 401)
  s.estado.auth = true
  for (const [role, real, active] of [['escolar', 'escolar', true], ['areal', 'escolar', true], ['areal', 'areal', false], ['distrital', 'distrital', true]]) {
    Object.assign(s.estado, { role, real, active })
    assert.equal((await s.llamar({ resumen: 'Tema' })).status, 403)
  }
  assert.equal(s.estado.requests.length, 0)
  Object.assign(s.estado, { role: 'areal', real: 'distrital', active: true })
  assert.equal((await s.llamar({ resumen: 'Tema' })).status, 200)
})

test('utiliza el modelo guardado y rechaza identificadores inválidos antes de llamar a Google', async () => {
  const s = servicio()
  s.estado.modelo = 'gemini-3.5-flash-lite'
  assert.equal((await s.llamar({ resumen: 'Tema' })).status, 200)
  assert.equal(s.estado.requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent')
  s.estado.modelo = '../otro'
  assert.equal((await s.llamar({ resumen: 'Tema' })).status, 503)
  assert.equal(s.estado.requests.length, 1)
})

test('conserva el modelo original si todavía no existe una fila de configuración', async () => {
  const s = servicio()
  s.estado.sinConfig = true
  assert.equal((await s.llamar({ resumen: 'Tema' })).status, 200)
  assert.match(s.estado.requests[0].url, /\/gemini-flash-latest:generateContent$/)
})

test('rechaza entrada inválida y configuración ausente antes de invocar Gemini', async () => {
  const s = servicio()
  for (const resumen of ['', ' ', 'dato\u0000inválido']) assert.equal((await s.llamar({ resumen })).status, 400)
  s.estado.key = false
  const r = await s.llamar({ resumen: 'Tema' })
  assert.equal(r.status, 503)
  assert.match((await r.json()).error, /no está configurada/)
  assert.equal(s.estado.requests.length, 0)
})

test('no intenta conectarse a Gemini si falla la lectura segura de la clave', async () => {
  const s = servicio()
  s.estado.vaultError = true
  const r = await s.llamar({ resumen: 'Tema' })
  assert.equal(r.status, 503)
  assert.match((await r.json()).error, /No se pudo consultar la configuración/)
  assert.equal(s.estado.requests.length, 0)
})

test('admite resúmenes y respuestas más extensos que los límites anteriores', async () => {
  const s = servicio()
  s.estado.respuesta = Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'a'.repeat(200001) }] } }] })
  const r = await s.llamar({ resumen: 'x'.repeat(50001) })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).texto.length, 200001)
  assert.equal(JSON.parse(s.estado.requests[0].opts.body).contents[0].parts[0].text.length, 50001)
  assert.equal('generationConfig' in JSON.parse(s.estado.requests[0].opts.body), false)
})

test('distingue cuota, indisponibilidad, configuración y respuestas incompletas', async () => {
  for (const [respuesta, status, mensaje] of [
    [new Response('quota', { status: 429 }), 429, /cuota/],
    [new Response('server', { status: 503 }), 503, /sin estar disponible.*503/],
    [new Response('key', { status: 403 }), 503, /clave/],
    [new Error('red'), 503, /conectar/],
    [Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Truncado' }] } }] }), 503, /límite de salida/],
    [Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [null] } }] }), 503, /vacía, bloqueada o incompleta/],
    [Response.json({ candidates: [] }), 503, /vacía, bloqueada o incompleta/],
    [new Response('inválido'), 503, /respuesta inválida/],
  ]) {
    const s = servicio()
    s.estado.respuesta = respuesta
    const r = await s.llamar({ resumen: 'Tema' })
    assert.equal(r.status, status)
    assert.match((await r.json()).error, mensaje)
    assert.equal(s.estado.requests.length, respuesta.status === 503 ? 3 : 1)
  }
})

test('reintenta solo el error 503 con pausas y recupera una respuesta exitosa', async () => {
  const s = servicio()
  s.estado.respuestas = [
    new Response('unavailable', { status: 503 }),
    new Response('unavailable', { status: 503 }),
    Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Acta completa.' }] } }] }),
  ]
  const r = await s.llamar({ resumen: 'Tema' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).texto, 'Acta completa.')
  assert.equal(s.estado.requests.length, 3)
  assert.equal(s.estado.requests[0].opts.body, s.estado.requests[2].opts.body)
  assert.ok(s.estado.esperas[0] >= 1000 && s.estado.esperas[0] < 1500)
  assert.ok(s.estado.esperas[1] >= 2000 && s.estado.esperas[1] < 2500)
})
