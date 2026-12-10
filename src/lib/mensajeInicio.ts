import { supabase } from './supabase'

export type RolMensaje = 'escolar' | 'areal' | 'eoe'
export interface MensajeInicio { rol: RolMensaje; titulo: string; cuerpo: string; fecha_inicio: string; fecha_fin: string }

export const ROLES_MENSAJE: readonly { id: RolMensaje; label: string }[] = [
  { id: 'escolar', label: 'Escuelas' },
  { id: 'areal', label: 'Inspectores' },
  { id: 'eoe', label: 'EOE' },
]

const ETIQUETAS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'P', 'BR', 'UL', 'OL', 'LI', 'A', 'DIV', 'H3'])
const DESCARTAR = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT'])

export const urlSegura = (valor: string) => {
  try {
    const u = new URL(valor.trim())
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.href : null
  } catch { return null }
}

/** Reconstruye el HTML conservando solo etiquetas de formato y enlaces seguros; ningún otro atributo sobrevive. */
export function sanitizarHtml(html: string): string {
  const origen = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body
  const destino = document.createElement('div')
  const copiar = (desde: Node, hacia: Node) => {
    for (const nodo of Array.from(desde.childNodes)) {
      if (nodo.nodeType === Node.TEXT_NODE) { hacia.appendChild(document.createTextNode(nodo.textContent ?? '')); continue }
      if (nodo.nodeType !== Node.ELEMENT_NODE) continue
      const el = nodo as Element
      if (DESCARTAR.has(el.tagName)) continue
      if (!ETIQUETAS.has(el.tagName)) { copiar(el, hacia); continue }
      const nuevo = document.createElement(el.tagName.toLowerCase())
      if (el.tagName === 'A') {
        const url = urlSegura(el.getAttribute('href') ?? '')
        if (!url) { copiar(el, hacia); continue }
        nuevo.setAttribute('href', url)
        nuevo.setAttribute('target', '_blank')
        nuevo.setAttribute('rel', 'noopener noreferrer')
      }
      copiar(el, nuevo)
      hacia.appendChild(nuevo)
    }
  }
  copiar(origen, destino)
  return destino.innerHTML
}

export const textoPlano = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = sanitizarHtml(html)
  return (d.textContent ?? '').trim()
}

export function validarMensaje(m: { titulo: string; cuerpo: string; inicio: string; fin: string }) {
  const titulo = m.titulo.trim()
  if (!titulo) throw new Error('Completá el título.')
  if (titulo.length > 200) throw new Error('El título admite hasta 200 caracteres.')
  const cuerpo = sanitizarHtml(m.cuerpo)
  if (!textoPlano(cuerpo)) throw new Error('Completá el mensaje.')
  if (!m.inicio || !m.fin) throw new Error('Completá las fechas de inicio y finalización.')
  if (m.fin < m.inicio) throw new Error('La fecha de finalización no puede ser anterior a la de inicio.')
  return { titulo, cuerpo }
}

export async function listarMensajes(): Promise<MensajeInicio[]> {
  const { data, error } = await supabase.rpc('mensajes_inicio_listar')
  if (error) throw error
  return (data ?? []) as MensajeInicio[]
}

export async function guardarMensaje(rol: RolMensaje, m: { titulo: string; cuerpo: string; inicio: string; fin: string }) {
  const { titulo, cuerpo } = validarMensaje(m)
  const { error } = await supabase.rpc('mensaje_inicio_guardar', { p_rol: rol, p_titulo: titulo, p_cuerpo: cuerpo, p_inicio: m.inicio, p_fin: m.fin })
  if (error) throw error
}

export async function eliminarMensaje(rol: RolMensaje) {
  const { error } = await supabase.rpc('mensaje_inicio_eliminar', { p_rol: rol })
  if (error) throw error
}

export async function mensajeVigente(): Promise<{ titulo: string; cuerpo: string } | null> {
  const { data, error } = await supabase.rpc('mensaje_inicio_vigente')
  if (error) throw error
  const fila = (data as { titulo: string; cuerpo: string }[] | null)?.[0]
  return fila ? { titulo: fila.titulo, cuerpo: sanitizarHtml(fila.cuerpo) } : null
}
