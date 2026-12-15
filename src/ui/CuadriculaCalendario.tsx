import { ESTILO_FERIADO, tipoDelDia, type FeriadoDia } from '../lib/feriados'
import type { ComponentChildren } from 'preact'
import { Icon, iconOr } from './Icon'
import { col } from './coloresCalendario'

export interface ResumenCalendario {
  id: string
  nombre: string
  icono: string
  color: string
  n: number
}

const pad = (n: number) => String(n).padStart(2, '0')
export const claveFecha = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const celdasMes = (y: number, m: number) => {
  const offset = (new Date(y, m, 1).getDay() + 6) % 7
  const dias = new Date(y, m + 1, 0).getDate()
  return Array.from({ length: Math.ceil((offset + dias) / 7) * 7 }, (_, i) => new Date(y, m, 1 - offset + i))
}

export function CabeceraCalendario({ mes, anterior, siguiente, hoy, children }: { mes: string; anterior(): void; siguiente(): void; hoy(): void; children?: ComponentChildren }) {
  return (
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h2 class="text-base font-semibold capitalize text-slate-900">{mes}</h2>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" class="flex size-10 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100" aria-label="Mes anterior" onClick={anterior}><Icon name="chevl" /></button>
        <button type="button" class="min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-100" onClick={hoy}>Hoy</button>
        <button type="button" class="flex size-10 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100" aria-label="Mes siguiente" onClick={siguiente}><Icon name="chevr" /></button>
        {children}
      </div>
    </div>
  )
}

export function CuadriculaCalendario({ ym, celdas, feriados, resumen, onDia, seleccionado, soloMes }: {
  ym: { y: number; m: number }
  celdas: Date[]
  feriados: Map<string, FeriadoDia[]> | null | undefined
  resumen(fecha: string): ResumenCalendario[]
  onDia(fecha: string): void
  seleccionado?: string
  soloMes?: boolean
}) {
  const hoy = claveFecha(new Date())
  return (
    <div class="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-center">
      {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <div key={i} class="bg-slate-50 py-1.5 text-xs font-medium text-slate-500">{d}</div>)}
      {celdas.map((d) => {
        const k = claveFecha(d)
        const tipos = resumen(k)
        const cantidad = tipos.reduce((suma, tipo) => suma + tipo.n, 0)
        const fuera = d.getMonth() !== ym.m
        const fers = feriados?.get(k)
        const tf = tipoDelDia(fers)
        const est = tf ? ESTILO_FERIADO[tf] : null
        const dia = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(k + 'T00:00:00'))
        return (
          <button key={k} type="button" disabled={soloMes && fuera} onClick={() => onDia(k)} aria-pressed={seleccionado === undefined ? undefined : seleccionado === k} aria-label={`${dia}${fers ? `, ${fers.map((f) => f.nombre).join(', ')}` : ''}${cantidad ? `, ${cantidad} eventos` : ''}`} title={fers?.map((f) => f.nombre).join(', ')}
            class={`flex min-h-14 flex-col items-center gap-1 p-1 text-sm sm:min-h-20 sm:items-start ${est ? `${est.celda} ${fuera ? 'opacity-60' : ''} text-slate-800` : fuera ? 'bg-slate-50 text-slate-400' : 'bg-white text-slate-800'} ${seleccionado === k ? 'ring-2 ring-inset ring-sky-600' : ''} hover:bg-sky-50`}>
            <span class={`flex size-7 items-center justify-center rounded-full text-xs font-medium ${k === hoy ? 'bg-sky-600 text-white' : est ? est.numero : ''}`}>{d.getDate()}</span>
            <span class="flex flex-wrap justify-center gap-0.5 sm:justify-start">
              {tipos.map((t) => <span key={t.id} title={`${t.nombre}: ${t.n}`} class={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-semibold leading-none ${col(t.color).chip}`}><Icon name={iconOr(t.icono)} class="size-3.5" />{t.n}</span>)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
