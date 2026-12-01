import { useMemo, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAsync } from '../lib/hooks'
import { descargar, XLSX_MIME } from '../lib/download'
import { buildPdf, buildXlsx } from '../lib/export'
import { AMBITOS, CONDICIONES, condicionTxt, escuelaTxt, fechaTxt, hoyArgentina, horarioTxt, iconoTipo, leerAgendaSupervision, mesClave, type AmbitoAgenda, type EventoSupervision, type TipoAgenda } from '../lib/agendaEquipo'
import { Icon, iconOr } from '../ui/Icon'
import { Alert, Badge, BTN_SECONDARY, Card, EmptyState, FIELD, Modal, PageHeader, Spinner, toast } from '../ui/kit'

const diaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'))
const ultimoDia = (y: number, m: number) => `${mesClave(y, m)}-${String(new Date(y, m + 1, 0).getDate()).padStart(2, '0')}`

/** Supervisión (solo lectura) de la agenda de los equipos directivos de las escuelas asignadas al inspector. */
export function AgendaSupervision({ ambito }: { ambito: AmbitoAgenda }) {
  const { user } = useAuth()
  const cfg = AMBITOS[ambito]
  const [ym, setYm] = useState(() => { const h = hoyArgentina(); return { y: Number(h.slice(0, 4)), m: Number(h.slice(5, 7)) - 1 } })
  const [escuelaSel, setEscuelaSel] = useState('')
  const [tipoSel, setTipoSel] = useState('')
  const [condSel, setCondSel] = useState('')
  const [ver, setVer] = useState<EventoSupervision | null>(null)

  const tipos = useAsync(async () => {
    const { data, error } = await supabase.from('agenda_tipos').select('id,nombre,orden,activo').eq('ambito', ambito).order('orden').order('id')
    if (error) throw error
    return data as TipoAgenda[]
  }, [user?.id, ambito])
  const clave = mesClave(ym.y, ym.m)
  const eventos = useAsync(() => leerAgendaSupervision(`${clave}-01`, ultimoDia(ym.y, ym.m), ambito), [user?.id, clave, ambito])

  const escuelas = useMemo(() => [...new Map((eventos.data ?? []).map((e) => [e.cue, escuelaTxt(e)])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')), [eventos.data])
  const filas = (eventos.data ?? []).filter((e) => (!escuelaSel || e.cue === escuelaSel) && (!tipoSel || String(e.tipo_id) === tipoSel) && (!condSel || e.condicion === condSel))
  const porDia = useMemo(() => {
    const g = new Map<string, EventoSupervision[]>()
    for (const e of filas) g.set(e.fecha, [...(g.get(e.fecha) ?? []), e])
    return [...g.entries()]
  }, [filas])
  const mesTxt = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(ym.y, ym.m, 1))
  const mover = (d: number) => setYm(({ y, m }) => { const n = new Date(y, m + d, 1); return { y: n.getFullYear(), m: n.getMonth() } })

  const bajar = async (formato: 'xlsx' | 'pdf') => {
    const tabla = {
      title: ambito === 'eoe' ? 'Agenda de equipos de orientación' : 'Agenda de equipos directivos',
      subtitle: `${mesTxt.replace(/^./, (c) => c.toUpperCase())} · ${filas.length} evento(s)`,
      headers: ['Fecha', 'Horario', 'Escuela', 'Tipo', 'Condición', 'Lugar', 'Participantes', 'Observaciones'],
      widths: [11, 12, 30, 22, 12, 20, 26, 32],
      rows: filas.map((e) => [fechaTxt(e.fecha), horarioTxt(e), escuelaTxt(e), e.tipo_nombre ?? '', condicionTxt(e.condicion), e.lugar, e.participantes, e.observaciones]),
    }
    const nombre = `agenda-${cfg.archivo}-${clave}`
    try {
      if (formato === 'xlsx') descargar(buildXlsx(tabla, 'Agenda'), `${nombre}.xlsx`, XLSX_MIME)
      else descargar(await buildPdf(tabla), `${nombre}.pdf`, 'application/pdf')
    } catch { toast.error('No se pudo generar el archivo') }
  }

  if (user?.role !== 'areal' || (ambito === 'eoe' && !user.psicologia)) return null
  return (
    <>
      <PageHeader title={cfg.supervision} subtitle={`Supervisá la agenda anticipada de los ${ambito === 'eoe' ? 'equipos de orientación' : 'equipos directivos'} de tus escuelas asignadas.`} />
      <div class="mb-3 flex items-center justify-between gap-2">
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(-1)} aria-label="Mes anterior"><Icon name="chevl" class="size-5" /></button>
        <h2 class="text-base font-semibold capitalize text-slate-800">{mesTxt}</h2>
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(1)} aria-label="Mes siguiente"><Icon name="chevr" class="size-5" /></button>
      </div>
      <div class="grid gap-2 sm:grid-cols-3">
        <select class={`${FIELD} sm:col-span-3`} value={escuelaSel} onChange={(e) => setEscuelaSel(e.currentTarget.value)} aria-label="Escuela">
          <option value="">Escuela: todas</option>
          {escuelas.map(([cue, nombre]) => <option value={cue}>{nombre}</option>)}
        </select>
        <select class={FIELD} value={tipoSel} onChange={(e) => setTipoSel(e.currentTarget.value)} aria-label="Tipo">
          <option value="">Tipo: todos</option>
          {(tipos.data ?? []).map((t) => <option value={t.id}>{t.nombre}</option>)}
        </select>
        <select class={FIELD} value={condSel} onChange={(e) => setCondSel(e.currentTarget.value)} aria-label="Condición">
          <option value="">Condición: todas</option>
          {CONDICIONES.map((c) => <option value={c.id}>{c.label}</option>)}
        </select>
        <div class="flex gap-2">
          <button type="button" class={`${BTN_SECONDARY} flex-1`} disabled={!filas.length} onClick={() => bajar('xlsx')}><Icon name="download" class="size-5" />Excel</button>
          <button type="button" class={`${BTN_SECONDARY} flex-1`} disabled={!filas.length} onClick={() => bajar('pdf')}><Icon name="download" class="size-5" />PDF</button>
        </div>
      </div>
      {(eventos.error || tipos.error) && <div class="mt-3"><Alert tone="error">{eventos.error ?? tipos.error}</Alert></div>}
      <div class="mt-3 space-y-3">
        {eventos.loading && !eventos.data ? <Spinner /> : !porDia.length ? <EmptyState title="Sin eventos" text="No hay eventos en este mes con los filtros elegidos." /> :
          porDia.map(([f, lista]) => (
            <Card key={f} title={diaTxt(f)}>
              <ul class="divide-y divide-slate-100">
                {lista.map((e) => (
                  <li key={e.id}>
                    <button type="button" class="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50" onClick={() => setVer(e)}>
                      <span class="flex size-10 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-700"><Icon name={iconOr(iconoTipo(e.tipo_nombre))} /></span>
                      <span class="min-w-0 flex-1">
                        <span class="flex flex-wrap items-center gap-2"><span class="font-medium text-slate-900">{e.tipo_nombre}</span><Badge tone={e.condicion === 'emergente' ? 'amber' : 'blue'}>{condicionTxt(e.condicion)}</Badge></span>
                        <span class="block truncate text-xs font-medium text-slate-600">{escuelaTxt(e)}</span>
                        <span class="block truncate text-xs text-slate-500">{horarioTxt(e)} · {e.lugar}</span>
                      </span>
                      <Icon name="chevr" class="size-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
      </div>
      {ver && (
        <Modal title={ver.tipo_nombre ?? 'Evento'} onClose={() => setVer(null)}>
          <dl class="space-y-2 text-sm">
            <div><dt class="text-xs uppercase text-slate-500">Escuela</dt><dd>{escuelaTxt(ver)}</dd></div>
            <div><dt class="text-xs uppercase text-slate-500">Fecha y hora</dt><dd>{fechaTxt(ver.fecha)} · {horarioTxt(ver)}</dd></div>
            <div><dt class="text-xs uppercase text-slate-500">Condición</dt><dd>{condicionTxt(ver.condicion)}</dd></div>
            <div><dt class="text-xs uppercase text-slate-500">Lugar</dt><dd>{ver.lugar}</dd></div>
            <div><dt class="text-xs uppercase text-slate-500">Participantes</dt><dd>{ver.participantes || '—'}</dd></div>
            <div><dt class="text-xs uppercase text-slate-500">Observaciones</dt><dd class="whitespace-pre-line">{ver.observaciones || 'Sin observaciones'}</dd></div>
          </dl>
        </Modal>
      )}
    </>
  )
}
