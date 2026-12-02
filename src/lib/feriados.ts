import { supabase } from './supabase'

export interface FeriadoDia { fecha: string; nombre: string; tipo: 'feriado' | 'asueto' }

export const ESTILO_FERIADO = {
  feriado: { label: 'Feriado', celda: 'bg-red-50', numero: 'text-red-700', chip: 'bg-red-100 text-red-800', punto: 'bg-red-400' },
  asueto: { label: 'Asueto', celda: 'bg-amber-50', numero: 'text-amber-700', chip: 'bg-amber-100 text-amber-800', punto: 'bg-amber-400' },
} as const

/** Feriados y asuetos del rango, agrupados por fecha. Si falla la lectura, el calendario sigue funcionando sin ellos. */
export async function leerFeriadosPorDia(desde: string, hasta: string): Promise<Map<string, FeriadoDia[]>> {
  const { data, error } = await supabase.from('feriados').select('fecha,nombre,tipo').gte('fecha', desde).lte('fecha', hasta).order('fecha')
  const mapa = new Map<string, FeriadoDia[]>()
  if (error) return mapa
  for (const f of data as FeriadoDia[]) mapa.set(f.fecha, [...(mapa.get(f.fecha) ?? []), f])
  return mapa
}

/** Si el día tiene feriado y asueto, prevalece el feriado. */
export const tipoDelDia = (fs: FeriadoDia[] | undefined) => (fs?.some((f) => f.tipo === 'feriado') ? 'feriado' : fs?.length ? 'asueto' : null)
