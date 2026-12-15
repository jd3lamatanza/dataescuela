import { useEffect, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { AMBITOS, condicionTxt, fechaTxt, hoyArgentina, horarioTxt, iconoTipo, mesClave, type AmbitoAgenda, type EventoSupervision } from '../lib/agendaEquipo'
import { go, setParams, useRoute } from '../lib/router'
import { Icon, iconOr } from '../ui/Icon'
import { Cuadricula } from './AgendaSupervision'
import { Alert, Badge, BTN_SECONDARY, Card, EmptyState, FIELD, PAGE_SIZE, PageHeader, Pager, Spinner, TabBar, type TabItem } from '../ui/kit'

interface FilaEscuela { cue: string; clave: string; nombre: string; nivel: string; eventos: number; dias: number }
interface Listado { total: number; habiles: number; niveles: string[]; filas: FilaEscuela[] }

const TABS: TabItem[] = [
  { id: 'directivo', label: 'Directivos', icon: 'users', color: 'violet' },
  { id: 'eoe', label: 'EOE', icon: 'shield', color: 'indigo' },
]
const diaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'))
const ultimoDia = (y: number, m: number) => `${mesClave(y, m)}-${String(new Date(y, m + 1, 0).getDate()).padStart(2, '0')}`
const pct = (n: number, t: number) => (t > 0 ? Math.round((n * 100) / t) : 0)

/** Supervisión distrital de las agendas de equipos directivos y de orientación, por escuela. */
export function AgendaSupervisionDistrital() {
  const { params } = useRoute()
  const ambito: AmbitoAgenda = params.get('a') === 'eoe' ? 'eoe' : 'directivo'
  const mesParam = /^\d{4}-\d{2}$/.test(params.get('mes') ?? '') ? params.get('mes')! : hoyArgentina().slice(0, 7)
  const ym = { y: Number(mesParam.slice(0, 4)), m: Number(mesParam.slice(5, 7)) - 1 }
  const cueSel = params.get('cue') ?? ''
  const [texto, setTexto] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [nivel, setNivel] = useState('')
  const [estado, setEstado] = useState('')
  const [pagina, setPagina] = useState(1)

  useEffect(() => { const t = setTimeout(() => { setBusqueda(texto.trim()); setPagina(1) }, 300); return () => clearTimeout(t) }, [texto])
  const clave = mesClave(ym.y, ym.m)
  const lista = useAsync(async () => {
    const { data, error } = await supabase.rpc('distrital_agenda_escuelas', {
      p_ambito: ambito, p_mes: `${clave}-01`, p_busqueda: busqueda, p_nivel: nivel, p_estado: estado, p_lim: PAGE_SIZE, p_offset: (pagina - 1) * PAGE_SIZE,
    })
    if (error) throw error
    return data as Listado
  }, [ambito, clave, busqueda, nivel, estado, pagina])

  const mesTxt = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(ym.y, ym.m, 1))
  const mover = (d: number) => { setPagina(1); const n = new Date(ym.y, ym.m + d, 1); setParams({ mes: mesClave(n.getFullYear(), n.getMonth()) }) }
  const reiniciar = (f: (v: string) => void) => (e: Event) => { f((e.currentTarget as HTMLSelectElement).value); setPagina(1) }
  const d = lista.data

  if (cueSel) return <DetalleEscuela cue={cueSel} ambito={ambito} ym={ym} mesTxt={mesTxt} onMes={mover} desdeEscuelas={params.get('from') === 'escuelas'} />

  return (
    <>
      <PageHeader title="Supervisión de Agendas" subtitle="Carga de la agenda de los equipos directivos y de orientación de todas las escuelas." />
      <TabBar label="Agendas" items={TABS} active={ambito} onChange={(id) => { setParams({ a: id === 'eoe' ? 'eoe' : null }); setPagina(1) }} />
      <div class="mb-3 flex items-center justify-between gap-2">
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(-1)} aria-label="Mes anterior"><Icon name="chevl" class="size-5" /></button>
        <h2 class="text-base font-semibold capitalize text-slate-800">{mesTxt}</h2>
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(1)} aria-label="Mes siguiente"><Icon name="chevr" class="size-5" /></button>
      </div>
      <div class="grid gap-2 sm:grid-cols-3">
        <input class={FIELD} type="search" value={texto} placeholder="Buscar por CUE, clave o nombre" aria-label="Buscar escuela" onInput={(e) => setTexto(e.currentTarget.value)} />
        <select class={FIELD} value={nivel} onChange={reiniciar(setNivel)} aria-label="Nivel">
          <option value="">Nivel: todos</option>
          {(d?.niveles ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <select class={FIELD} value={estado} onChange={reiniciar(setEstado)} aria-label="Carga">
          <option value="">Carga: todas</option>
          <option value="con">Con eventos en el mes</option>
          <option value="sin">Sin eventos en el mes</option>
        </select>
      </div>
      {lista.error && <div class="mt-3"><Alert tone="error">{lista.error}</Alert></div>}
      <div class="mt-3">
        {lista.loading && !d ? <Spinner /> : !d?.filas.length ? <EmptyState title="Sin escuelas" text="No hay escuelas que coincidan con los filtros." /> : (
          <Card>
            <ul class="-my-4 divide-y divide-slate-100">
              {d.filas.map((e) => {
                const p = pct(e.dias, d.habiles)
                return (
                  <li key={e.cue}>
                    <button type="button" class="flex w-full items-center gap-3 py-3 text-left hover:bg-slate-50" onClick={() => setParams({ cue: e.cue })}>
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-medium text-slate-900">{e.clave} · {e.nombre}</span>
                        <span class="block truncate text-xs text-slate-500">{e.nivel || 'Sin nivel'} · CUE {e.cue}</span>
                        <span class="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Carga de agenda">
                          <span class={`block h-full rounded-full ${p >= 80 ? 'bg-emerald-500' : p >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${p}%` }} />
                        </span>
                      </span>
                      <span class="shrink-0 text-right">
                        <span class="block text-sm font-semibold text-slate-900">{p}%</span>
                        <span class="block text-xs text-slate-500">{e.eventos} evento(s)</span>
                      </span>
                      <Icon name="chevr" class="size-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        )}
        {d && <Pager page={pagina} total={d.total} onPage={setPagina} />}
        {d && <p class="mt-2 text-xs text-slate-500">La carga es el porcentaje de los {d.habiles} días hábiles del mes (sin feriados ni asuetos) con al menos un evento.</p>}
      </div>
    </>
  )
}

function DetalleEscuela({ cue, ambito, ym, mesTxt, onMes, desdeEscuelas }: { cue: string; ambito: AmbitoAgenda; ym: { y: number; m: number }; mesTxt: string; onMes(d: number): void; desdeEscuelas: boolean }) {
  const [diaSel, setDiaSel] = useState('')
  const escuela = useAsync(async () => {
    const { data } = await supabase.from('escuelas').select('clave,nombre').eq('cue', cue).limit(1)
    return (data?.[0] as { clave: string; nombre: string } | undefined) ?? null
  }, [cue])
  const { data, error, loading } = useAsync(async () => {
    const { data, error } = await supabase.rpc('distrital_agenda_eventos', { p_ambito: ambito, p_cue: cue, p_desde: `${mesClave(ym.y, ym.m)}-01`, p_hasta: ultimoDia(ym.y, ym.m) })
    if (error) throw error
    return (data as (EventoSupervision & { tipo: string })[]).map((e) => ({ ...e, tipo_nombre: e.tipo }))
  }, [cue, ambito, ym.y, ym.m])
  const visibles = (data ?? []).filter((e) => !diaSel || e.fecha === diaSel)
  const porDia = new Map<string, EventoSupervision[]>()
  for (const e of visibles) porDia.set(e.fecha, [...(porDia.get(e.fecha) ?? []), e])
  return (
    <>
      <button type="button" class={`${BTN_SECONDARY} mb-3`} onClick={() => desdeEscuelas ? go('/escuelas') : setParams({ cue: null })}><Icon name="chevl" class="size-5" />{desdeEscuelas ? 'Volver a escuelas' : 'Volver al listado'}</button>
      <PageHeader title={escuela.data ? `${escuela.data.clave} · ${escuela.data.nombre}` : `CUE ${cue}`} subtitle={`${AMBITOS[ambito].titulo} · CUE ${cue}`} />
      <div class="mb-1 flex items-center justify-between gap-2">
        <button type="button" class={BTN_SECONDARY} onClick={() => { setDiaSel(''); onMes(-1) }} aria-label="Mes anterior"><Icon name="chevl" class="size-5" /></button>
        <h2 class="text-base font-semibold capitalize text-slate-800">{mesTxt}</h2>
        <button type="button" class={BTN_SECONDARY} onClick={() => { setDiaSel(''); onMes(1) }} aria-label="Mes siguiente"><Icon name="chevr" class="size-5" /></button>
      </div>
      {error && <div class="mt-3"><Alert tone="error">{error}</Alert></div>}
      <Cuadricula ym={ym} eventos={data ?? []} sel={diaSel} onSel={(f) => setDiaSel(diaSel === f ? '' : f)} />
      <div class="mt-3">
        {loading && !data ? <Spinner /> : !visibles.length ? <EmptyState title="Sin eventos" text={diaSel ? 'No hay eventos cargados ese día.' : 'Sin eventos cargados este mes.'} /> : (
          <div class="space-y-3">
            {[...porDia.entries()].map(([f, lista]) => (
              <div key={f}>
                <h3 class="mb-1 text-xs font-semibold uppercase capitalize text-slate-500">{diaTxt(f)} · {fechaTxt(f)}</h3>
                <ul class="space-y-2">
                  {lista.map((e) => (
                    <li key={e.id} class="flex gap-3 rounded-lg border border-slate-200 bg-white p-2">
                      <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-700"><Icon name={iconOr(iconoTipo(e.tipo_nombre))} /></span>
                      <span class="min-w-0 text-sm">
                        <span class="flex flex-wrap items-center gap-2"><span class="font-medium text-slate-900">{e.tipo_nombre}</span><Badge tone={e.condicion === 'emergente' ? 'amber' : 'blue'}>{condicionTxt(e.condicion)}</Badge></span>
                        <span class="block text-xs text-slate-500">{horarioTxt(e)} · {e.lugar}</span>
                        {e.participantes && <span class="block text-xs text-slate-500">Participantes: {e.participantes}</span>}
                        {e.observaciones && <span class="block whitespace-pre-line text-xs text-slate-600">{e.observaciones}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
