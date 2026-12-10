import { supabase } from './supabase'

export async function redactarConGemini(resumen: string, signal: AbortSignal): Promise<string> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new Error(error.message)
  if (!data.session?.access_token) throw new Error('Tu sesión venció. Volvé a ingresar.')
  const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gemini-actas`, {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumen }),
  })
  if (!r.ok) {
    let detalle: unknown
    try { detalle = await r.json() } catch { throw new Error('No se pudo completar la solicitud al asistente.') }
    if (detalle && typeof detalle === 'object' && 'error' in detalle && typeof detalle.error === 'string') throw new Error(detalle.error)
    throw new Error('No se pudo completar la solicitud al asistente.')
  }
  const datos: unknown = await r.json()
  if (!datos || typeof datos !== 'object' || !('texto' in datos) || typeof datos.texto !== 'string' || !datos.texto.trim()) {
    throw new Error('El asistente devolvió una respuesta inválida.')
  }
  return datos.texto
}
