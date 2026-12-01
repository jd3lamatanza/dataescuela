import { createClient } from 'npm:@supabase/supabase-js@2'
import { tokenDrive } from '../_shared/firmas-drive.ts'

const ROOT = '1qe-HsXo295Ru_T1GIn0yXj2BPfltO6pw'
const MAX = 20 * 1024 * 1024
const APP_ORIGIN = (() => { try { return new URL(Deno.env.get('APP_PUBLIC_URL') ?? '').origin } catch { return '' } })()
const CORS = {
  'Access-Control-Allow-Origin': APP_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS })
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const authDrive = (token: string) => ({ Authorization: `Bearer ${token}` })
const driveId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{10,100}$/.test(id)
const cuilOk = (cuil: unknown): cuil is string => typeof cuil === 'string' && /^\d{11}$/.test(cuil)

async function verificarCarpeta(token: string, escritura = false) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${ROOT}?supportsAllDrives=true&fields=mimeType,capabilities(canAddChildren)`, {
    headers: authDrive(token),
  })
  if (!r.ok) throw new HttpError(503, 'No se puede acceder a la carpeta de Google Drive.')
  const carpeta = await r.json()
  if (carpeta.mimeType !== 'application/vnd.google-apps.folder' || (escritura && !carpeta.capabilities?.canAddChildren)) {
    throw new HttpError(503, 'La carpeta de Google Drive no permite guardar las declaraciones.')
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)
  try {
    const authorization = req.headers.get('Authorization') ?? ''
    if (!authorization.startsWith('Bearer ')) throw new HttpError(401, 'Sesión requerida.')
    const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anon || !service || !APP_ORIGIN) throw new HttpError(503, 'El servicio de declaraciones no está configurado.')
    const user = createClient(url, anon, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
    const who = await user.auth.getUser()
    if (who.error || !who.data.user) throw new HttpError(401, 'Sesión inválida.')
    let body: Record<string, unknown>
    try { body = await req.json() } catch { throw new HttpError(400, 'Solicitud inválida.') }
    const action = body.action
    const cuil = body.cuil
    if (!cuilOk(cuil)) throw new HttpError(400, 'CUIL inválido.')

    const token = await tokenDrive()
    if (action === 'init' || action === 'register' || action === 'delete') {
      const { data: mias, error } = await user.rpc('declaracion_incompatibilidad_mias')
      if (error) throw new HttpError(403, 'No tenés permiso para gestionar esta declaración.')
      const persona = (mias ?? []).find((r: { cuil: string }) => r.cuil === cuil)
      if (!persona) throw new HttpError(403, 'El CUIL no pertenece a un integrante activo de tu equipo.')
      if (persona.tiene_archivo && !persona.puede_eliminar) {
        throw new HttpError(403, 'La declaración ya fue cargada por otra cuenta y no puede reemplazarse.')
      }
    }

    if (action === 'init') {
      await verificarCarpeta(token, true)
      const bytes = Number(body.bytes)
      if (!Number.isInteger(bytes) || bytes <= 0 || bytes > MAX) throw new HttpError(400, 'El PDF no puede superar los 20 MB.')
      const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id`, {
        method: 'POST',
        headers: {
          ...authDrive(token),
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'application/pdf',
          'X-Upload-Content-Length': String(bytes),
          Origin: APP_ORIGIN,
        },
        body: JSON.stringify({ name: `${cuil}.pdf`, mimeType: 'application/pdf', parents: [ROOT] }),
      })
      const uploadUrl = r.headers.get('Location')
      if (!r.ok || !uploadUrl) throw new HttpError(503, 'No se pudo iniciar la carga en Google Drive.')
      return json({ upload_url: uploadUrl })
    }

    if (action === 'register') {
      const fileId = body.file_id
      if (!driveId(fileId)) throw new HttpError(400, 'Archivo inválido.')
      const file = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name,mimeType,size,parents,trashed`, {
        headers: authDrive(token),
      })
      if (!file.ok) throw new HttpError(400, 'Drive no confirmó el archivo.')
      const meta = await file.json()
      const bytes = Number(meta.size)
      if (meta.trashed || meta.name !== `${cuil}.pdf` || meta.mimeType !== 'application/pdf' || !meta.parents?.includes(ROOT) || !Number.isInteger(bytes) || bytes <= 0 || bytes > MAX) {
        throw new HttpError(400, 'El archivo no es un PDF válido para este CUIL.')
      }
      const pdf = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, { headers: authDrive(token) })
      if (!pdf.ok) throw new HttpError(502, 'No se pudo validar el PDF en Google Drive.')
      const inicio = new Uint8Array(await pdf.arrayBuffer()).subarray(0, 5)
      if (new TextDecoder().decode(inicio) !== '%PDF-') {
        await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, { method: 'DELETE', headers: authDrive(token) })
        throw new HttpError(400, 'El archivo no tiene un formato PDF válido.')
      }
      const { data: anterior, error } = await admin.rpc('declaracion_incompatibilidad_registrar', {
        p_cuil: cuil, p_file_id: fileId, p_bytes: bytes, p_actor: who.data.user.id,
      })
      if (error) {
        await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, { method: 'DELETE', headers: authDrive(token) })
        throw new HttpError(403, error.message)
      }
      if (driveId(anterior) && anterior !== fileId) {
        const borrado = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(anterior)}?supportsAllDrives=true`, { method: 'DELETE', headers: authDrive(token) })
        if (!borrado.ok && borrado.status !== 404) console.error('No se pudo reemplazar el PDF anterior en Drive:', borrado.status)
      }
      return json({ ok: true })
    }

    if (action === 'download') {
      const escuela = body.escuela == null ? null : Number(body.escuela)
      if (escuela !== null && !Number.isSafeInteger(escuela)) throw new HttpError(400, 'Escuela inválida.')
      const { data: fileId, error } = await user.rpc('declaracion_incompatibilidad_archivo', { p_cuil: cuil, p_escuela: escuela })
      if (error || !driveId(fileId)) throw new HttpError(404, 'No hay una declaración disponible para este CUIL.')
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, { headers: authDrive(token) })
      if (!r.ok || !r.body) throw new HttpError(502, 'No se pudo descargar la declaración de Google Drive.')
      return new Response(r.body, {
        headers: {
          ...CORS,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${cuil}.pdf"`,
        },
      })
    }

    if (action === 'delete') {
      const { data: fileId, error } = await user.rpc('declaracion_incompatibilidad_archivo', { p_cuil: cuil })
      if (error || !driveId(fileId)) throw new HttpError(404, 'No hay una declaración disponible.')
      const borrado = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
        method: 'DELETE', headers: authDrive(token),
      })
      if (!borrado.ok && borrado.status !== 404) throw new HttpError(503, 'No se pudo eliminar el PDF de Google Drive.')
      const { error: borrarRegistro } = await admin.rpc('declaracion_incompatibilidad_eliminar', {
        p_cuil: cuil, p_actor: who.data.user.id,
      })
      if (borrarRegistro) throw new HttpError(403, borrarRegistro.message)
      return json({ ok: true })
    }

    throw new HttpError(400, 'Acción inválida.')
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('incompatibilidad-drive failed:', e instanceof Error ? e.message : String(e))
    return json({ error: 'Error interno del servicio de declaraciones.' }, 500)
  }
})
