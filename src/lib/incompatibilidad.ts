import { supabase } from './supabase'

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/incompatibilidad-drive`
const MAX_BYTES = 20 * 1024 * 1024

async function request(body: Record<string, unknown>): Promise<Response> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Tu sesión venció. Volvé a ingresar.')
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) {
    const detalle = await r.json().catch(() => ({}))
    throw new Error(typeof detalle.error === 'string' ? detalle.error : 'No se pudo completar la operación.')
  }
  return r
}

export async function cargarIncompatibilidad(cuil: string, archivo: File): Promise<void> {
  if (archivo.type !== 'application/pdf' || archivo.size <= 0 || archivo.size > MAX_BYTES) {
    throw new Error('Elegí un PDF válido de hasta 20 MB.')
  }
  const firma = new Uint8Array(await archivo.slice(0, 5).arrayBuffer())
  if (new TextDecoder().decode(firma) !== '%PDF-') throw new Error('El archivo no tiene un formato PDF válido.')

  const inicio = await request({ action: 'init', cuil, bytes: archivo.size })
  const { upload_url: uploadUrl } = await inicio.json() as { upload_url?: unknown }
  if (typeof uploadUrl !== 'string') throw new Error('No se pudo iniciar la carga en Google Drive.')
  const url = new URL(uploadUrl)
  if (url.protocol !== 'https:' || url.hostname !== 'www.googleapis.com' || url.pathname !== '/upload/drive/v3/files') {
    throw new Error('La dirección de carga de Google Drive no es válida.')
  }
  const subida = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: archivo })
  if (!subida.ok) throw new Error('Google Drive no confirmó la carga. Intentá nuevamente.')
  const respuesta = await subida.json().catch(() => ({})) as { id?: unknown }
  if (typeof respuesta.id !== 'string') throw new Error('Google Drive no confirmó el archivo.')
  await request({ action: 'register', cuil, file_id: respuesta.id })
}

export async function descargarIncompatibilidad(cuil: string, escuela?: number): Promise<void> {
  const r = await request({ action: 'download', cuil, ...(escuela ? { escuela } : {}) })
  const url = URL.createObjectURL(await r.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: `${cuil}.pdf` })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export async function eliminarIncompatibilidad(cuil: string): Promise<void> {
  await request({ action: 'delete', cuil })
}
