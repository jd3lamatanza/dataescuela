import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@10.6.7'
import { Buffer } from 'node:buffer'
import { tokenDrive } from '../_shared/firmas-drive.ts'
import { validarConfiguracion, type ConfiguracionEmail } from '../_shared/configuracion-email.ts'

const origin = (() => { try { return new URL(Deno.env.get('APP_PUBLIC_URL') ?? '').origin } catch { return '' } })()
const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
type Archivo = { nombre: string; mime: string; bytes: number; drive_file_id: string }

function htmlFormulario(datos: unknown): string {
  if (!Array.isArray(datos) || !datos.length || datos.some((fila) =>
    !Array.isArray(fila) || fila.length !== 2 || fila.some((valor) => typeof valor !== 'string'))) {
    throw new Error('Los datos del formulario no están disponibles.')
  }
  const escapar = (valor: string) => valor.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
  const filas = datos.map(([etiqueta, valor], indice) =>
    `<tr style="background-color:${indice % 2 ? '#f1f5f9' : '#ffffff'}"><th scope="row" style="padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid #e2e8f0;color:#334155">${escapar(etiqueta)}</th><td style="padding:10px 12px;vertical-align:top;border-bottom:1px solid #e2e8f0;color:#0f172a;overflow-wrap:anywhere">${escapar(valor).replace(/\r\n|\r|\n/g, '<br>')}</td></tr>`).join('')
  return `<!doctype html><html lang="es"><body style="margin:0;padding:20px;font-family:Arial,sans-serif;color:#0f172a"><table role="table" style="width:100%;max-width:760px;border-collapse:collapse;font-size:14px;line-height:1.5">${filas}</table></body></html>`
}

async function leerArchivo(respuesta: Response, limite: number): Promise<Uint8Array> {
  if (!respuesta.body) throw new Error('El archivo de Drive no tiene contenido.')
  const lector = respuesta.body.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      total += value.length
      if (total > limite) throw new Error('El archivo de Drive supera el tamaño registrado.')
      partes.push(value)
    }
  } catch (e) {
    await lector.cancel()
    throw e
  } finally { lector.releaseLock() }
  const contenido = new Uint8Array(total)
  let posicion = 0
  for (const parte of partes) { contenido.set(parte, posicion); posicion += parte.length }
  return contenido
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const smtpUser = Deno.env.get('SMTP_USERNAME'), smtpPassword = Deno.env.get('SMTP_PASSWORD')
  if (!url || !anon || !key || !origin || !smtpUser || !smtpPassword) {
    console.error('SAD: falta configuración de correo')
    return json({ error: 'El servicio de correo no está configurado.' }, 503)
  }
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  let envio: string | null = null
  let iniciadoSmtp = false
  try {
    const authorization = req.headers.get('Authorization') ?? ''
    if (!authorization.startsWith('Bearer ')) return json({ error: 'Sesión requerida.' }, 401)
    const user = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
    const who = await user.auth.getUser()
    if (who.error || !who.data.user) return json({ error: 'Sesión inválida.' }, 401)
    const permitido = await user.rpc('disposiciones_permitido')
    if (permitido.error) throw permitido.error
    if (!permitido.data) return json({ error: 'Sin permiso.' }, 403)
    const body = await req.json()
    if (!Number.isSafeInteger(body.disposicion_id) || body.disposicion_id < 1 ||
        typeof body.destino !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.destino) ||
        !Array.isArray(body.archivos) || body.archivos.some((v: unknown) => !Number.isSafeInteger(v) || Number(v) < 1) ||
        typeof body.pdf_final !== 'boolean') return json({ error: 'Solicitud inválida.' }, 400)
    const claim = await admin.rpc('disposicion_envio_sad_iniciar', {
      p_id: body.disposicion_id, p_actor: who.data.user.id, p_destino: body.destino,
      p_mensaje: '', p_archivos: body.archivos, p_final: body.pdf_final,
    })
    if (claim.error) return json({ error: claim.error.message }, 409)
    envio = claim.data as string
    const [registro, config] = await Promise.all([
      admin.from('disposicion_envios_sad').select('destinatario,asunto,mensaje,datos_formulario,adjuntos').eq('id', envio).single(),
      admin.from('configuracion_email').select('salidas_destino,sistema_remitente,respuesta,nombre_remitente').eq('id', true).maybeSingle(),
    ])
    if (registro.error) throw registro.error
    if (config.error) throw config.error
    const configuracion = config.data as ConfiguracionEmail | null
    if (!configuracion) throw new Error('No hay configuración de correo.')
    validarConfiguracion(configuracion)
    const html = htmlFormulario(registro.data.datos_formulario)
    const archivos = registro.data.adjuntos as Archivo[]
    const attachments: { filename: string; content: Buffer; contentType: string }[] = []
    if (archivos.length) {
      const token = await tokenDrive()
      let total = 0
      for (const archivo of archivos) {
        const respuesta = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(archivo.drive_file_id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } })
        if (!respuesta.ok) throw new Error('No se pudo leer un archivo en Drive.')
        const content = await leerArchivo(respuesta, Math.min(Number(archivo.bytes), 15728640 - total))
        total += content.length
        if (content.length !== Number(archivo.bytes) || total > 15728640) throw new Error('El tamaño de un archivo cambió o supera el límite.')
        attachments.push({ filename: archivo.nombre.replace(/[\x00-\x1f\x7f]/g, '_'), content: Buffer.from(content), contentType: archivo.mime })
      }
    }
    const mailer = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: smtpUser, pass: smtpPassword } })
    try {
      const inicio = await admin.rpc('disposicion_envio_sad_estado', { p_id: envio, p_estado: 'enviando' })
      if (inicio.error) throw inicio.error
      iniciadoSmtp = true
      await mailer.sendMail({
        from: { name: configuracion.nombre_remitente, address: configuracion.sistema_remitente },
        to: registro.data.destinatario, replyTo: configuracion.respuesta,
        subject: registro.data.asunto, text: registro.data.mensaje, html, attachments,
      })
      const final = await admin.rpc('disposicion_envio_sad_estado', { p_id: envio, p_estado: 'enviado' })
      if (final.error) throw final.error
      envio = null
    } finally { try { await mailer.close() } catch (e) { console.error('SMTP cierre:', e) } }
    return json({ ok: true })
  } catch (e) {
    console.error('Envío SAD:', e)
    if (envio) {
      const result = await admin.rpc('disposicion_envio_sad_estado', { p_id: envio, p_estado: iniciadoSmtp ? 'incierto' : 'fallido' })
      if (result.error) console.error('No se pudo registrar resultado del envío SAD:', result.error.message)
    }
    return json({ error: iniciadoSmtp
      ? 'No se pudo confirmar el envío. Revisá el historial y la casilla antes de reintentar: el correo podría haberse enviado.'
      : 'No se pudo preparar el envío. Revisá los archivos y la configuración antes de reintentar.' }, 503)
  }
})
