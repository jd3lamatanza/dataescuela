import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { Alert, Card, Spinner } from './kit'
import { href } from '../lib/router'
import { Icon, type IconKey } from './Icon'

interface Indicadores {
  ambito: 'directivo' | 'eoe'
  agenda: { habiles: number; cargados: number }
  datos: { total: number; completos: number; ficha: number[]; directivo: number[]; eoe: number[] }
}

const pct = (n: number, t: number) => (t > 0 ? Math.round((n * 100) / t) : 0)
const tono = (p: number) => (p >= 80 ? 'bg-emerald-500' : p >= 50 ? 'bg-amber-500' : 'bg-rose-500')

const colores = {
  sky: { tarjeta: 'border-t-4 border-t-sky-500 !bg-sky-50', icono: 'bg-sky-100 text-sky-700' },
  amber: { tarjeta: 'border-t-4 border-t-amber-500 !bg-amber-50', icono: 'bg-amber-100 text-amber-700' },
  emerald: { tarjeta: 'border-t-4 border-t-emerald-500 !bg-emerald-50', icono: 'bg-emerald-100 text-emerald-700' },
  violet: { tarjeta: 'border-t-4 border-t-violet-500 !bg-violet-50', icono: 'bg-violet-100 text-violet-700' },
} as const

function Indicador({ icon, titulo, valor, detalle, cantidad, valores, color, href: enlace }: {
  icon: IconKey; titulo: string; valor?: number; detalle: string; cantidad?: number
  valores?: { etiqueta: string; cantidad: number; href: string }[]
  color?: keyof typeof colores; href?: string
}) {
  const tarjeta = (
    <Card class={`h-full ${color ? colores[color].tarjeta : ''} ${enlace ? color ? 'transition hover:shadow' : 'transition group-hover:border-sky-300 group-hover:shadow' : ''}`}>
      <div class="flex items-center gap-2 text-sm font-medium text-slate-600">
        <span class={`flex size-8 items-center justify-center rounded-lg ${color ? colores[color].icono : 'bg-sky-50 text-sky-600'}`}><Icon name={icon} /></span>
        <span class="leading-tight">{titulo}</span>
      </div>
      {valores ? <div class="mt-3 space-y-1">
        {valores.map((v) => <a key={v.etiqueta} href={href(v.href)} class="flex items-baseline justify-between gap-2 text-sm text-slate-700 hover:text-sky-700 hover:underline">
          <span>{v.etiqueta}</span><strong class="text-xl text-slate-900">{v.cantidad}</strong>
        </a>)}
      </div> : cantidad !== undefined
        ? <p class="mt-3 text-2xl font-bold text-slate-900">{cantidad}</p>
        : valor === undefined
        ? <p class="mt-3 text-lg font-semibold text-slate-400">Próximamente</p>
        : <>
          <p class="mt-3 text-2xl font-bold text-slate-900">{valor}%</p>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={valor} aria-valuemin={0} aria-valuemax={100} aria-label={titulo}>
            <div class={`h-full rounded-full ${tono(valor)}`} style={{ width: `${valor}%` }} />
          </div>
        </>}
      <p class="mt-2 text-xs text-slate-500">{detalle}</p>
    </Card>
  )
  return enlace ? <a href={href(enlace)} class="group block">{tarjeta}</a> : tarjeta
}

interface IndicadoresAreal { habiles: number; labores: number; agenda: number; salidas: number; contingencias: number }

interface IndicadoresDistrital {
  labores_pendientes: number
  salidas_pendientes: number
  disposiciones_pendientes: number
  inspectores_baja_labores: number
  inspectores_baja_agenda: number
  habiles: number
}

export function IndicadoresDistrital() {
  const { data, error, loading } = useAsync(async () => {
    const { data, error } = await supabase.rpc('home_indicadores_distrital')
    if (error) throw error
    const campos = ['labores_pendientes', 'salidas_pendientes', 'disposiciones_pendientes', 'inspectores_baja_labores', 'inspectores_baja_agenda', 'habiles'] as const
    if (!data || campos.some((campo) => !Number.isInteger(data[campo]) || data[campo] < 0)) throw new Error('Respuesta inválida al consultar los indicadores.')
    return data as IndicadoresDistrital
  })
  if (error) return <div class="mb-4"><Alert tone="error">{error}</Alert></div>
  if (loading || !data) return <div class="mb-4"><Spinner /></div>
  return (
    <section aria-label="Indicadores distritales" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Indicador icon="clipboard" titulo="Labores pendientes" cantidad={data.labores_pendientes} detalle="Labores en estado Pendiente" color="sky" href="/labores-distrito" />
      <Indicador icon="bus" titulo="Salidas educativas pendientes" cantidad={data.salidas_pendientes} detalle="Salidas en estado Pendiente" color="amber" href="/salidas-distrito" />
      <Indicador icon="clipboard" titulo="Disposiciones pendientes" cantidad={data.disposiciones_pendientes} detalle="Pendientes y en proceso" color="emerald" href="/disposiciones" />
      <Indicador icon="users" titulo="Inspectores con baja carga" color="violet"
        valores={[{ etiqueta: 'Labores', cantidad: data.inspectores_baja_labores, href: '/labores-distrito' },
          { etiqueta: 'Agenda', cantidad: data.inspectores_baja_agenda, href: '/agenda-supervision-distrito' }]}
        detalle={`Cada cantidad cuenta inspectores con menos del 50 % en esa carga. ${data.habiles} días hábiles de los últimos 30 días.`} />
    </section>
  )
}

/** Tarjetas de indicadores para el home del rol areal. */
export function IndicadoresAreal() {
  const { data, error } = useAsync(async () => {
    const { data, error } = await supabase.rpc('home_indicadores_areal')
    if (error) throw error
    return data as IndicadoresAreal
  })
  if (error) return <div class="mb-4"><Alert tone="error">{error}</Alert></div>
  const d = data
  const dias = (n: number) => `${n} de ${d?.habiles ?? 0} días hábiles de los últimos 30 días`
  return (
    <section aria-label="Indicadores" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Indicador icon="clipboard" titulo="Carga de labores (30 días)" valor={d ? pct(d.labores, d.habiles) : 0}
        detalle={d ? dias(d.labores) + ' con labores' : 'Calculando…'} href="/labores" />
      <Indicador icon="calendar" titulo="Carga de agenda (30 días)" valor={d ? pct(d.agenda, d.habiles) : 0}
        detalle={d ? dias(d.agenda) + ' con agenda' : 'Calculando…'} href="/agenda-areal" />
      <Indicador icon="bus" titulo="Salidas educativas por visar" cantidad={d?.salidas ?? 0} detalle="Pendientes de visado en tus escuelas" href="/salidas-areal" />
      <Indicador icon="alert" titulo="Escuelas con contingencias hoy" cantidad={d?.contingencias ?? 0} detalle="Contingencias con fecha de hoy" href="/contingencias" />
    </section>
  )
}

/** Tarjetas de indicadores para el home de las cuentas escolar y eoe. */
export function IndicadoresEscuela() {
  const { data, error } = useAsync(async () => {
    const { data, error } = await supabase.rpc('home_indicadores')
    if (error) throw error
    return data as Indicadores
  })
  if (error) return <div class="mb-4"><Alert tone="error">{error}</Alert></div>
  const a = data?.agenda
  const d = data?.datos
  return (
    <section aria-label="Indicadores" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Indicador icon="calendar" titulo={`Carga de agenda ${data?.ambito === 'eoe' ? 'EOE' : 'Directivos'}`}
        valor={a ? pct(a.cargados, a.habiles) : 0}
        detalle={a ? `${a.cargados} de ${a.habiles} días hábiles del mes con eventos` : 'Calculando…'} />
      <Indicador icon="school" titulo="Carga de datos de la escuela"
        valor={d ? pct(d.completos, d.total) : 0}
        detalle={d ? `${d.completos} de ${d.total} datos completos (escuela, directivos y EOE)` : 'Calculando…'} />
      <Indicador icon="chart" titulo="Carga de Matrícula" detalle="Disponible próximamente" />
      <Indicador icon="books" titulo="Trayectorias PBA" detalle="Disponible próximamente" />
    </section>
  )
}
