import type { Table } from './export'
import { leerPaginas, type RegistroCalendario } from './calendarioDistrital'
import { supabase } from './supabase'

export type Condicion = 'planificada' | 'emergente'

export interface TipoAgenda { id: number; nombre: string; orden: number; activo: boolean }
export interface EventoAgenda {
  id: number; fecha: string; hora: string; hora_fin: string | null; lugar: string; participantes: string
  tipo_id: number; condicion: Condicion; observaciones: string; tipo_nombre?: string
}

export const CONDICIONES: { id: Condicion; label: string }[] = [{ id: 'planificada', label: 'Planificada' }, { id: 'emergente', label: 'Emergente' }]
export const condicionTxt = (c: Condicion) => CONDICIONES.find((x) => x.id === c)?.label ?? c
export const fechaTxt = (f: string) => f.split('-').reverse().join('/')
export const horarioTxt = (e: Pick<EventoAgenda, 'hora' | 'hora_fin'>) => e.hora.slice(0, 5) + (e.hora_fin ? ` a ${e.hora_fin.slice(0, 5)}` : '')

export function hoyArgentina(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
}

export function mesClave(y: number, m: number) { return `${y}-${String(m + 1).padStart(2, '0')}` }

export function tablaAgendaEquipo(titulo: string, mes: string, eventos: EventoAgenda[], tipos: Map<number, string>): Table {
  return {
    title: titulo,
    subtitle: `${mes.replace(/^./, (c) => c.toUpperCase())} · ${eventos.length} evento(s)`,
    headers: ['Fecha', 'Horario', 'Tipo', 'Condición', 'Lugar', 'Participantes', 'Observaciones'],
    widths: [11, 12, 22, 12, 22, 28, 36],
    rows: eventos.map((e) => [fechaTxt(e.fecha), horarioTxt(e), tipos.get(e.tipo_id) ?? '', condicionTxt(e.condicion), e.lugar, e.participantes, e.observaciones]),
  }
}

export async function leerAgendaEquipo(desde: string, hasta: string): Promise<EventoAgenda[]> {
  const [tipos, eventos] = await Promise.all([
    supabase.from('agenda_tipos').select('id,nombre'),
    leerPaginas<EventoAgenda>((a, b) => supabase.from('agenda_eventos').select('id,fecha,hora,hora_fin,lugar,participantes,tipo_id,condicion,observaciones').gte('fecha', desde).lte('fecha', hasta).order('id').range(a, b)),
  ])
  if (tipos.error) throw tipos.error
  const nombres = new Map((tipos.data as { id: number; nombre: string }[]).map((t) => [t.id, t.nombre]))
  return eventos.map((e) => ({ ...e, tipo_nombre: nombres.get(e.tipo_id) ?? 'Evento' }))
}

export function registrosAgendaEquipo(filas: EventoAgenda[]): RegistroCalendario[] {
  return filas.map((e) => ({
    id: `agenda-directiva-${e.id}`, fuente: 'agenda-directiva', fecha: e.fecha, nombre: e.tipo_nombre ?? 'Agenda Directiva', lugar: e.lugar,
    descripcion: `${horarioTxt(e)} · ${condicionTxt(e.condicion)}${e.participantes ? `\nParticipantes: ${e.participantes}` : ''}${e.observaciones ? `\n${e.observaciones}` : ''}`,
    enlace: '/agenda-directiva',
  }))
}
