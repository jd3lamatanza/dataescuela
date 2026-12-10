import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGIN = (() => { try { return new URL(Deno.env.get('APP_PUBLIC_URL') ?? '').origin } catch { return '' } })()
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'private, no-store', Vary: 'Origin' }
const json = (body: object, status = 200) => Response.json(body, { status, headers: CORS })
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)
  try {
    const authorization = req.headers.get('Authorization') ?? ''
    if (!authorization.startsWith('Bearer ')) throw new HttpError(401, 'Sesión requerida.')
    const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anon || !service || !ORIGIN) throw new HttpError(503, 'El servicio no está configurado.')
    const user = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
    const who = await user.auth.getUser()
    if (who.error || !who.data.user) throw new HttpError(401, 'Sesión inválida.')
    const [perfil, real] = await Promise.all([user.rpc('mi_perfil'), user.rpc('real_role')])
    if (perfil.error || real.error) throw new HttpError(503, 'No se pudo verificar el acceso.')
    if (perfil.data?.role !== 'areal' || !perfil.data?.active || !['areal', 'distrital'].includes(real.data)) throw new HttpError(403, 'Sin permiso para redactar actas.')

    const texto = await req.text()
    let body: unknown
    try { body = JSON.parse(texto) } catch { throw new HttpError(400, 'Solicitud inválida.') }
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('resumen' in body)
      || typeof body.resumen !== 'string' || !body.resumen.trim()
      || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.resumen)) throw new HttpError(400, 'Ingresá un resumen válido.')
    const config = await user.from('actas_configuracion').select('gemini_prompt,gemini_modelo').eq('id', true).maybeSingle()
    if (config.error) throw new HttpError(503, 'No se pudo consultar la personalización.')
    const modelo: unknown = config.data ? config.data.gemini_modelo : 'gemini-flash-latest'
    if (typeof modelo !== 'string' || modelo.length > 100 || !/^gemini-[a-z0-9][a-z0-9.-]*$/.test(modelo)) {
      throw new HttpError(503, 'El modelo Gemini configurado no es válido.')
    }
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
    const secreto = await admin.rpc('gemini_clave_lectura')
    if (secreto.error) throw new HttpError(503, 'No se pudo consultar la configuración de Gemini.')
    const key: unknown = secreto.data
    if (typeof key !== 'string' || !key) throw new HttpError(503, 'La API Gemini no está configurada.')

    let respuesta: Response
    const signal = AbortSignal.timeout(60000)
    try {
      const payload = JSON.stringify({
        systemInstruction: { parts: [{ text: 'Redactá únicamente el cuerpo de un acta formal en español a partir de los puntos proporcionados. No inventes datos. No incluyas título, membrete, encabezado, cierre ni firma. Respondé en texto plano, sin Markdown.' }, { text: `Pautas adicionales de redacción: ${config.data?.gemini_prompt ?? ''}` }] },
        contents: [{ role: 'user', parts: [{ text: body.resumen.trim() }] }],
      })
      let intentos = 0
      do {
        respuesta = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          signal, body: payload,
        })
        if (respuesta.status !== 503 || intentos === 2) break
        await respuesta.body?.cancel()
        await new Promise((resolve) => setTimeout(resolve, (1000 * 2 ** intentos) + Math.random() * 500))
        intentos++
      } while (!signal.aborted)
    } catch {
      console.error('gemini-actas: no se pudo conectar con Gemini')
      throw new HttpError(503, 'No se pudo conectar con Gemini. Intentá nuevamente.')
    }
    if (!respuesta.ok) {
      console.error('gemini-actas: Gemini respondió', respuesta.status)
      if (respuesta.status === 429) throw new HttpError(429, 'Gemini indicó que se alcanzó un límite de cuota. Revisá la cuota del proyecto o intentá más tarde.')
      if (respuesta.status === 400 || respuesta.status === 401 || respuesta.status === 403) throw new HttpError(503, 'Gemini rechazó la solicitud. Revisá la clave y la configuración del proyecto.')
      if (respuesta.status === 404) throw new HttpError(503, 'El modelo Gemini configurado no está disponible.')
      if (respuesta.status === 503) throw new HttpError(503, 'Google Gemini sigue sin estar disponible después de varios intentos (HTTP 503). Intentá más tarde.')
      throw new HttpError(503, 'Gemini no está disponible en este momento. Intentá nuevamente más tarde.')
    }
    let resultado: unknown
    try { resultado = await respuesta.json() } catch {
      console.error('gemini-actas: respuesta JSON inválida')
      throw new HttpError(503, 'Gemini devolvió una respuesta inválida. Intentá nuevamente.')
    }
    const candidate = (resultado as { candidates?: { finishReason?: string; content?: { parts?: { text?: unknown }[] } }[] } | null)?.candidates?.[0]
    const partes = candidate?.content?.parts
    if (candidate?.finishReason === 'MAX_TOKENS') {
      console.error('gemini-actas: Gemini interrumpió la respuesta por su límite de salida')
      throw new HttpError(503, 'Gemini interrumpió la respuesta por su límite de salida. Intentá con un resumen más breve.')
    }
    if (candidate?.finishReason !== 'STOP' || !Array.isArray(partes) || !partes.length || partes.some((p) => !p || typeof p.text !== 'string')) {
      console.error('gemini-actas: respuesta vacía, bloqueada o incompleta')
      throw new HttpError(503, 'Gemini devolvió una respuesta vacía, bloqueada o incompleta.')
    }
    const generado = partes.map((p) => p.text).join('').trim()
    if (!generado || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(generado)) {
      console.error('gemini-actas: contenido inválido')
      throw new HttpError(503, 'Gemini devolvió contenido inválido.')
    }
    return json({ texto: generado })
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('gemini-actas: error interno')
    return json({ error: e instanceof HttpError ? e.message : 'No se pudo completar la operación.' }, e instanceof HttpError ? e.status : 503)
  }
})
