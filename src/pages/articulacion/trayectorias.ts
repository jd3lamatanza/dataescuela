import { supabase } from '../../lib/supabase'
import { ARTICULACION_CODIGOS, limpiarBusqueda, type Egresante } from './common'

export interface FiltrosTrayectorias {
  ciclo: number
  codigo: string
  estado: string
  orden: string
  busqueda: string
}

function consulta(f: FiltrosTrayectorias) {
  let s = supabase.from('egresantes').select('*')
  if (f.ciclo) s = s.eq('ciclo', f.ciclo)
  if (f.codigo) s = s.eq('origen_codigo', f.codigo)
  if (f.estado === 'pend') s = s.eq('ingresado', false).is('ext_escuela', null)
  if (f.estado === 'conf') s = s.or('ingresado.eq.true,ext_escuela.not.is.null')
  const t = limpiarBusqueda(f.busqueda)
  if (t) s = s.or(['dni', 'nombre', 'curso', 'destino_nombre', 'ext_escuela', 'origen_clave', 'origen_cue'].map((k) => `${k}.ilike.%${t}%`).join(','))
  if (f.orden === 'nombre') s = s.order('nombre')
  else if (f.orden === 'dni') s = s.order('dni')
  else if (f.orden === 'escuela') s = s.order('origen_clave').order('nombre')
  else if (f.orden === 'estado') s = s.order('ingresado').order('ciclo', { ascending: false }).order('nombre')
  else s = s.order('ciclo', { ascending: false }).order('origen_clave').order('nombre')
  return s.order('id')
}

export async function leerTrayectorias(f: FiltrosTrayectorias, desde: number, cantidad: number) {
  const r = await consulta(f).range(desde, desde + cantidad - 1)
  if (r.error) throw r.error
  return r.data as Egresante[]
}

export async function nombresOrigen(rows: Egresante[]) {
  const claves = [...new Set(rows.map((r) => r.origen_clave))]
  const nombres = new Map<string, string>()
  if (!claves.length) return nombres
  const lote = 500
  for (let desde = 0; ; desde += lote) {
    const r = await supabase.from('escuelas').select('clave,nombre').in('clave', claves)
      .in('codigo', ARTICULACION_CODIGOS).order('nombre').order('clave').order('id')
      .range(desde, desde + lote - 1)
    if (r.error) throw r.error
    for (const escuela of r.data) {
      if (!nombres.has(escuela.clave)) nombres.set(escuela.clave, escuela.nombre)
    }
    if (r.data.length < lote) break
  }
  return nombres
}

export async function leerPaginaTrayectorias(f: FiltrosTrayectorias, page: number, size: number) {
  const datos = await leerTrayectorias(f, (page - 1) * size, size + 1)
  const rows = datos.slice(0, size)
  return { rows, siguiente: datos.length > size, nombres: await nombresOrigen(rows) }
}

export async function leerTrayectoriasParaExportar(f: FiltrosTrayectorias) {
  const rows: Egresante[] = []
  const nombres = new Map<string, string>()
  const lote = 100
  while (rows.length < 5000) {
    const datos = await leerTrayectorias(f, rows.length, lote)
    const encontrados = await nombresOrigen(datos)
    encontrados.forEach((nombre, clave) => nombres.set(clave, nombre))
    rows.push(...datos)
    if (datos.length < lote) break
  }
  return { rows, nombres }
}
