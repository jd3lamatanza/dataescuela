import type { Table } from './export'

export type Condicion = 'planificada' | 'emergente'

export interface TipoAgenda { id: number; nombre: string; orden: number; activo: boolean }
export interface EventoAgenda {
  id: number; fecha: string; hora: string; hora_fin: string | null; lugar: string; participantes: string
  tipo_id: number; condicion: Condicion; observaciones: string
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
