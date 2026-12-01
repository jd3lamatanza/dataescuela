export interface Recurso {
  id: number; nombre: string; categoria_id: number; categoria: string; direccion: string; latitud: number; longitud: number
  telefono: string; email: string; contacto: string; observaciones: string; comentarios: number; cargado_por: string; cargado_en: string
  promedio: number | null; valoraciones: number; mi_valoracion: number | null; reportes: number; reportado: boolean; editable: boolean
}
export interface ComentarioRecurso { id: number; autor: string; texto: string; creado_en: string; eliminable: boolean }
export interface CategoriaRecurso { id: number; nombre: string }

export const REPORTES_PARA_ELIMINAR = 10

/** Ícono (emoji) y color propios de cada categoría. */
const ESTILOS: Record<string, { icono: string; color: string }> = {
  'Servicio Local': { icono: '🏛️', color: '#7c3aed' },
  'Hogar de Tránsito': { icono: '🛏️', color: '#db2777' },
  'Hogar': { icono: '🏠', color: '#e11d48' },
  'Centro de Evacuados': { icono: '⛺', color: '#ea580c' },
  'Delegación Municipal': { icono: '🏢', color: '#4f46e5' },
  'Salud': { icono: '⚕️', color: '#dc2626' },
  'Centro de Referencia': { icono: '📍', color: '#0891b2' },
  'Envión': { icono: '🎯', color: '#d97706' },
  'Centro Socioeducativo': { icono: '🎓', color: '#2563eb' },
  'Desarrollo Social': { icono: '🤝', color: '#c026d3' },
  'Cultura': { icono: '🎭', color: '#9333ea' },
  'Biblioteca': { icono: '📚', color: '#92400e' },
  'Comisaria de la Mujer': { icono: '🛡️', color: '#be185d' },
  'Comisaria': { icono: '👮', color: '#1e3a8a' },
  'Iglesia': { icono: '⛪', color: '#a16207' },
  'Comedor': { icono: '🍲', color: '#65a30d' },
  'Merendero': { icono: '☕', color: '#b45309' },
  'Deportes': { icono: '⚽', color: '#16a34a' },
  'Recreación y Esparcimiento': { icono: '🎡', color: '#0d9488' },
  'Sociedad de Fomento / Club': { icono: '🏘️', color: '#0f766e' },
  'Organismos Provinciales': { icono: '🏦', color: '#0369a1' },
  'Organismos Nacionales': { icono: '🇦🇷', color: '#38bdf8' },
  'Lugar Histórico': { icono: '🗿', color: '#78716c' },
  'Dependencia Educativa': { icono: '🏫', color: '#1d4ed8' },
  'Otro': { icono: '📌', color: '#475569' },
}
export const estiloCategoria = (nombre: string) => ESTILOS[nombre] ?? ESTILOS.Otro

export const promedioTxt = (r: Pick<Recurso, 'promedio' | 'valoraciones'>) => r.promedio == null ? 'Sin valoraciones' : `${r.promedio.toFixed(1)} ★ (${r.valoraciones})`

export interface ResultadoDireccion { nombre: string; lat: number; lng: number }

/** Busca una dirección en Nominatim (OpenStreetMap), acotada a la zona de La Matanza. */
export async function buscarDireccion(texto: string): Promise<ResultadoDireccion[]> {
  const q = texto.trim()
  if (q.length < 3) return []
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=ar&accept-language=es&viewbox=-58.95,-34.55,-58.40,-35.00&q=${encodeURIComponent(q)}`
  const r = await fetch(url)
  if (!r.ok) throw new Error('No se pudo buscar la dirección. Probá ubicarla tocando el mapa.')
  const datos = (await r.json()) as { display_name: string; lat: string; lon: string }[]
  return datos.map((d) => ({ nombre: d.display_name, lat: Number(d.lat), lng: Number(d.lon) })).filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng))
}
