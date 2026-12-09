import { createClient } from 'npm:@supabase/supabase-js@2'
import { descargarFirma, tokenDrive, validarImagen } from '../_shared/firmas-drive.ts'
import { modificarDocumento, validarCuerpo, validarDocumento, validarTitulo, type DocumentoActa, type FirmaActa } from '../_shared/actas.ts'

const ROOT = '1S-mqzxdUv9EA7JKQWakbl3-rTdBhch7n'
const ORIGIN = (() => { try { return new URL(Deno.env.get('APP_PUBLIC_URL') ?? '').origin } catch { return '' } })()
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'private, no-store', Vary: 'Origin' }
const json = (body: object, status = 200) => Response.json(body, { status, headers: CORS })
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const headers = (token: string) => ({ Authorization: `Bearer ${token}` })
const driveId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{10,100}$/.test(id)
const uuid = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
const adminClient = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
type Client = ReturnType<typeof adminClient>

async function carpetaInspector(admin: Client, token: string, usuario: string, nombre: string): Promise<string> {
  const reserva = crypto.randomUUID()
  const r = await admin.rpc('actas_carpeta_reservar', { p_usuario: usuario, p_reserva: reserva })
  if (r.error) throw new Error('No se pudo reservar la carpeta del inspector.')
  if (r.data?.estado === 'ocupada') throw new HttpError(409, 'Otra operación está preparando la carpeta. Intentá nuevamente.')
  if (r.data?.estado === 'lista' && driveId(r.data.id)) return r.data.id
  if (r.data?.estado !== 'reservada') throw new Error('Respuesta inválida al preparar la carpeta.')
  try {
    const q = `'${ROOT}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='dataescuela_actas_inspector' and value='${usuario}' }`
    const buscar = await fetch(`https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=2&fields=files(id)&q=${encodeURIComponent(q)}`, { headers: headers(token) })
    if (!buscar.ok) throw new Error('No se pudo buscar la carpeta en Drive.')
    const carpetas = (await buscar.json()).files
    if (!Array.isArray(carpetas) || carpetas.length > 1) throw new Error('No se pudo identificar una carpeta única para el inspector.')
    let id: unknown = carpetas[0]?.id
    if (!id) {
      const creado = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', {
        method: 'POST', headers: { ...headers(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nombre, mimeType: 'application/vnd.google-apps.folder', parents: [ROOT], appProperties: { dataescuela_actas_inspector: usuario } }),
      })
      if (!creado.ok) throw new Error('No se pudo crear la carpeta del inspector en Drive.')
      id = (await creado.json()).id
    }
    if (!driveId(id)) throw new Error('Drive no devolvió una carpeta válida.')
    const guardado = await admin.rpc('actas_carpeta_confirmar', { p_usuario: usuario, p_reserva: reserva, p_carpeta: id })
    if (guardado.error || guardado.data !== true) throw new Error('No se pudo confirmar la carpeta. Intentá nuevamente.')
    return id
  } finally {
    const liberada = await admin.rpc('actas_carpeta_liberar', { p_usuario: usuario, p_reserva: reserva })
    if (liberada.error) console.error('No se pudo liberar la reserva de carpeta:', liberada.error.message)
  }
}

async function verificarCarpeta(token: string, id: string, usuario: string) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=mimeType,parents,trashed,appProperties`, { headers: headers(token) })
  if (!r.ok) throw new Error('No se pudo acceder a la carpeta del inspector en Drive.')
  const data = await r.json()
  if (data.trashed || data.mimeType !== 'application/vnd.google-apps.folder' || !data.parents?.includes(ROOT) || data.appProperties?.dataescuela_actas_inspector !== usuario) {
    throw new Error('La carpeta del inspector fue modificada o movida. Consultá con la Jefatura.')
  }
}

async function verificarArchivo(token: string, archivo: string, carpeta: string, id: string, permitirAusente = false) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(archivo)}?supportsAllDrives=true&fields=parents,mimeType,trashed,size,appProperties`, { headers: headers(token) })
  if (r.status === 404 && permitirAusente) return false
  if (!r.ok) throw new Error('No se pudo verificar el acta en Drive.')
  const data = await r.json()
  if (data.trashed || data.mimeType !== 'application/json' || !data.parents?.includes(carpeta) || data.appProperties?.dataescuela_acta !== id
    || !Number.isSafeInteger(Number(data.size)) || Number(data.size) < 1 || Number(data.size) > 4 * 1024 * 1024) {
    throw new Error('El archivo del acta fue modificado, movido o supera el tamaño permitido.')
  }
  return true
}

async function leerArchivo(token: string, archivo: string, carpeta: string, id: string): Promise<DocumentoActa> {
  await verificarArchivo(token, archivo, carpeta, id)
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(archivo)}?alt=media&supportsAllDrives=true`, { headers: headers(token) })
  if (!r.ok) throw new Error('No se pudo leer el acta en Drive.')
  const texto = await r.text()
  if (new TextEncoder().encode(texto).length > 4 * 1024 * 1024) throw new Error('El acta supera el tamaño permitido.')
  let valor: unknown
  try { valor = JSON.parse(texto) } catch { throw new Error('El archivo del acta no contiene un documento válido.') }
  const documento = validarDocumento(valor, id)
  validarImagen(documento.firma.mime, documento.firma.base64)
  return documento
}

async function subirArchivo(token: string, carpeta: string, documento: DocumentoActa): Promise<string> {
  const boundary = `acta_${crypto.randomUUID().replaceAll('-', '')}`
  const metadata = { name: `acta-${documento.id}.json`, parents: [carpeta], mimeType: 'application/json', appProperties: { dataescuela_acta: documento.id } }
  const cuerpo = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(documento)}\r\n--${boundary}--`
  let r: Response
  try {
    r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', {
      method: 'POST', headers: { ...headers(token), 'Content-Type': `multipart/related; boundary=${boundary}` }, body: cuerpo,
    })
  } catch { throw new Error('No se pudo confirmar la carga en Drive. Revisá la carpeta antes de reintentar.') }
  if (!r.ok) throw new Error('No se pudo confirmar la carga en Drive. Revisá la carpeta antes de reintentar.')
  let id: unknown
  try { id = (await r.json()).id } catch { throw new Error('Drive no confirmó el archivo. Revisá la carpeta antes de reintentar.') }
  if (!driveId(id)) throw new Error('Drive no confirmó el archivo. Revisá la carpeta antes de reintentar.')
  return id
}

async function borrarArchivo(token: string, id: string) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true`, { method: 'DELETE', headers: headers(token) })
  if (!r.ok && r.status !== 404) throw new Error('No se pudo eliminar el archivo de Drive.')
}

async function plantillaActual(user: Client, admin: Client, token: string, usuario: string) {
  const [plantilla, firmas] = await Promise.all([
    user.from('actas_plantillas').select('encabezado,cierre,updated_at').eq('usuario_id', usuario).maybeSingle(),
    admin.rpc('acreditacion_firmas_usuario', { p_usuario: usuario, p_ids: null }),
  ])
  if (plantilla.error || firmas.error) throw new Error('No se pudo consultar la plantilla o firma.')
  if (!plantilla.data?.encabezado?.trim() || !plantilla.data?.cierre?.trim()) throw new HttpError(400, 'Completá el encabezado y el cierre en Plantilla.')
  if (!Array.isArray(firmas.data) || firmas.data.length !== 1) throw new HttpError(400, 'Cargá tu firma digital en Plantilla antes de crear un acta.')
  const f = firmas.data[0]
  const base64 = f.drive_file_id ? await descargarFirma(token, f.drive_file_id, f.mime) : f.base64
  validarImagen(f.mime, base64)
  const firma: FirmaActa = { nombre: f.nombre, mime: f.mime, base64: base64.replace(/\s/g, '') }
  return { encabezado: plantilla.data.encabezado as string, cierre: plantilla.data.cierre as string, version: plantilla.data.updated_at as string, firma_id: f.id as number, firma }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)
  try {
    const authorization = req.headers.get('Authorization') ?? ''
    if (!authorization.startsWith('Bearer ')) throw new HttpError(401, 'Sesión requerida.')
    const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anon || !service || !ORIGIN) throw new HttpError(503, 'El servicio de actas no está configurado.')
    const user = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
    const admin = adminClient(url, service)
    const who = await user.auth.getUser()
    if (who.error || !who.data.user) throw new HttpError(401, 'Sesión inválida.')
    const [perfil, real] = await Promise.all([user.rpc('mi_perfil'), user.rpc('real_role')])
    if (perfil.error || real.error) throw new Error('No se pudo verificar el acceso.')
    const usuario: unknown = perfil.data?.id
    const areal = perfil.data?.role === 'areal' && ['areal', 'distrital'].includes(real.data)
    const distrital = perfil.data?.role === 'distrital' && real.data === 'distrital'
    if ((!areal && !distrital) || !uuid(usuario)) throw new HttpError(403, 'Sin permiso para acceder a las actas.')
    const texto = await req.text()
    if (new TextEncoder().encode(texto).length > 2 * 1024 * 1024) throw new HttpError(413, 'La solicitud supera el tamaño permitido.')
    let body: Record<string, unknown>
    try { body = JSON.parse(texto) } catch { throw new HttpError(400, 'Solicitud inválida.') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Solicitud inválida.')
    if (body.action === 'abrir_distrital') {
      if (!distrital) throw new HttpError(403, 'Sin permiso para supervisar actas.')
      if (!uuid(body.id) || !uuid(body.inspector)) throw new HttpError(400, 'Acta o inspector inválido.')
      const registro = await admin.from('actas_areales').select('id,usuario_id,titulo,drive_file_id,eliminando').eq('id', body.id).eq('usuario_id', body.inspector).maybeSingle()
      if (registro.error) throw new Error('No se pudo consultar el acta.')
      if (!registro.data || !driveId(registro.data.drive_file_id) || registro.data.eliminando) throw new HttpError(404, 'Acta inexistente.')
      const carpeta = await admin.from('actas_carpetas').select('drive_folder_id').eq('usuario_id', body.inspector).maybeSingle()
      if (carpeta.error || !driveId(carpeta.data?.drive_folder_id)) throw new Error('No se pudo consultar la carpeta del inspector.')
      const token = await tokenDrive()
      await verificarCarpeta(token, carpeta.data.drive_folder_id, body.inspector)
      const documento = await leerArchivo(token, registro.data.drive_file_id, carpeta.data.drive_folder_id, body.id)
      return json({ documento, titulo: registro.data.titulo, drive_file_id: registro.data.drive_file_id })
    }
    if (!areal) throw new HttpError(403, 'Solo el inspector puede gestionar sus actas.')
    if (!['preparar', 'crear', 'abrir', 'guardar', 'eliminar'].includes(String(body.action))) throw new HttpError(400, 'Operación no válida.')
    let titulo: string | undefined
    let cuerpo
    if (body.action === 'crear' || body.action === 'guardar') {
      try { titulo = validarTitulo(body.titulo); cuerpo = validarCuerpo(body.cuerpo) }
      catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Acta inválida.') }
    }
    if (body.action !== 'crear' && body.action !== 'preparar' && !uuid(body.id)) throw new HttpError(400, 'Acta inválida.')
    const token = await tokenDrive()
    if (body.action === 'preparar') return json(await plantillaActual(user, admin, token, usuario))
    if (body.action === 'crear') {
      const [plantilla, inspector] = await Promise.all([plantillaActual(user, admin, token, usuario), user.rpc('proyecto_areal_mi_inspector')])
      if (inspector.error) throw new Error('No se pudo consultar el inspector.')
      if (body.plantilla_version !== plantilla.version || body.firma_id !== plantilla.firma_id) throw new HttpError(409, 'La plantilla o firma cambió. Volvé a abrir el editor antes de crear el acta.')
      if (typeof inspector.data !== 'string' || !inspector.data.trim()) throw new Error('No se encontró el nombre del inspector.')
      const carpeta = await carpetaInspector(admin, token, usuario, inspector.data)
      await verificarCarpeta(token, carpeta, usuario)
      const id = crypto.randomUUID()
      const documento = validarDocumento({ version: 1, id, encabezado: plantilla.encabezado, cierre: plantilla.cierre, firma: plantilla.firma, cuerpo }, id)
      const fileId = await subirArchivo(token, carpeta, documento)
      const guardado = await admin.from('actas_areales').insert({ id, usuario_id: usuario, titulo, drive_file_id: fileId })
      if (guardado.error) {
        const consulta = await admin.from('actas_areales').select('drive_file_id').eq('id', id).maybeSingle()
        if (consulta.error) throw new Error('No se pudo confirmar el registro. Revisá el listado y la carpeta antes de reintentar.')
        if (!consulta.data) {
          await borrarArchivo(token, fileId)
          throw new Error('No se pudo registrar el acta. Intentá nuevamente.')
        }
        if (consulta.data.drive_file_id !== fileId) throw new Error('No se pudo confirmar el archivo registrado. Consultá con la Jefatura.')
      }
      return json({ ok: true, id, documento, drive_file_id: fileId })
    }
    const id = body.id as string
    const registro = await user.from('actas_areales').select('id,usuario_id,titulo,drive_file_id,eliminando').eq('id', id).maybeSingle()
    if (registro.error) throw new Error('No se pudo consultar el acta.')
    if (!registro.data || registro.data.usuario_id !== usuario || !driveId(registro.data.drive_file_id)) throw new HttpError(404, 'Acta inexistente.')
    if (registro.data.eliminando && body.action !== 'eliminar') throw new HttpError(409, 'El acta está pendiente de eliminación.')
    const carpeta = await admin.from('actas_carpetas').select('drive_folder_id').eq('usuario_id', usuario).maybeSingle()
    if (carpeta.error || !driveId(carpeta.data?.drive_folder_id)) throw new Error('No se pudo consultar la carpeta del inspector.')
    const folderId = carpeta.data.drive_folder_id
    await verificarCarpeta(token, folderId, usuario)
    const anterior = registro.data.drive_file_id
    if (body.action === 'eliminar') {
      if (!registro.data.eliminando) {
        const marca = await admin.from('actas_areales').update({ eliminando: true }).eq('id', id).eq('usuario_id', usuario).eq('drive_file_id', anterior).eq('eliminando', false).select('id').maybeSingle()
        if (marca.error) throw new Error('No se pudo iniciar la eliminación. Intentá nuevamente.')
        if (!marca.data) throw new HttpError(409, 'El acta cambió. Actualizá la lista e intentá nuevamente.')
      }
      if (await verificarArchivo(token, anterior, folderId, id, true)) await borrarArchivo(token, anterior)
      const borrado = await admin.from('actas_areales').delete().eq('id', id).eq('usuario_id', usuario).eq('drive_file_id', anterior).eq('eliminando', true)
      if (borrado.error) throw new Error('Se eliminó el archivo, pero no se pudo actualizar la lista. Reintentá eliminarlo.')
      return json({ ok: true })
    }
    const documento = await leerArchivo(token, anterior, folderId, id)
    if (body.action === 'abrir') return json({ documento, titulo: registro.data.titulo, drive_file_id: anterior })
    if (body.drive_file_id !== anterior) throw new HttpError(409, 'El acta fue modificada en otra sesión. Abrila nuevamente antes de guardar.')
    const modificado = modificarDocumento(documento, cuerpo)
    const nuevo = await subirArchivo(token, folderId, modificado)
    const guardado = await admin.from('actas_areales').update({ titulo, drive_file_id: nuevo, updated_at: new Date().toISOString() })
      .eq('id', id).eq('usuario_id', usuario).eq('drive_file_id', anterior).eq('eliminando', false).select('id').maybeSingle()
    if (guardado.error) {
      const consulta = await admin.from('actas_areales').select('drive_file_id').eq('id', id).eq('usuario_id', usuario).maybeSingle()
      if (consulta.error) throw new Error('No se pudo confirmar el guardado. Revisá el acta y la carpeta antes de reintentar.')
      if (consulta.data?.drive_file_id === nuevo) return json({ ok: true, documento: modificado, drive_file_id: nuevo, advertencia: 'El acta se guardó, pero quedó una copia anterior en Drive.' })
      await borrarArchivo(token, nuevo)
      throw new Error('No se pudo guardar el acta. Intentá nuevamente.')
    }
    if (!guardado.data) {
      await borrarArchivo(token, nuevo)
      throw new HttpError(409, 'El acta cambió en otra sesión. Abrila nuevamente antes de guardar.')
    }
    try { await borrarArchivo(token, anterior) }
    catch (e) {
      console.error('No se pudo eliminar una versión anterior del acta:', e instanceof Error ? e.message : String(e))
      return json({ ok: true, documento: modificado, drive_file_id: nuevo, advertencia: 'El acta se guardó, pero quedó una copia anterior en Drive. Consultá con la Jefatura.' })
    }
    return json({ ok: true, documento: modificado, drive_file_id: nuevo })
  } catch (e) {
    console.error('actas-drive:', e instanceof Error ? e.message : String(e))
    return json({ error: e instanceof Error ? e.message : 'No se pudo completar la operación.' }, e instanceof HttpError ? e.status : 503)
  }
})
