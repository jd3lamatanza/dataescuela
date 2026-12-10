import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const errorGemini = 'Tokens Insuficientes, reintente más tarde'
function servicio() {
  const estado = { role: 'areal', real: 'areal', active: true, auth: true, key: true, vaultError: false, prompt: 'Estilo formal', requests: [], respuesta: null }
  const user = {
    auth: { getUser: async () => ({ data: { user: estado.auth ? { id: 'inspector' } : null }, error: null }) },
    rpc: async (name) => ({ data: name === 'mi_perfil' ? { role: estado.role, active: estado.active } : estado.real, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { gemini_prompt: estado.prompt }, error: null }) }) }) }),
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
      if (estado.respuesta instanceof Error) throw estado.respuesta
      return estado.respuesta ?? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Redacción de prueba.' }] } }] })
    },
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

test('rechaza entrada inválida y configuración ausente antes de invocar Gemini', async () => {
  const s = servicio()
  for (const resumen of ['', ' ', 'x'.repeat(10001), 'dato\u0000inválido']) assert.equal((await s.llamar({ resumen })).status, 400)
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

test('errores y respuestas incompletas de Gemini usan el mensaje solicitado', async () => {
  for (const respuesta of [
    new Response('quota', { status: 429 }), new Response('server', { status: 500 }), new Error('red'),
    Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Truncado' }] } }] }),
    Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [null] } }] }),
    Response.json({ candidates: [] }), new Response('inválido'),
  ]) {
    const s = servicio()
    s.estado.respuesta = respuesta
    const r = await s.llamar({ resumen: 'Tema' })
    assert.equal(r.status, 503)
    assert.equal((await r.json()).error, errorGemini)
  }
})
