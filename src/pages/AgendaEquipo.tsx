import { useMemo, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAsync } from '../lib/hooks'
import { descargar, XLSX_MIME } from '../lib/download'
import { buildPdf, buildXlsx } from '../lib/export'
import { leerPaginas } from '../lib/calendarioDistrital'
import { AMBITOS, CONDICIONES, condicionTxt, fechaTxt, hoyArgentina, horarioTxt, mesClave, tablaAgendaEquipo, type AmbitoAgenda, type Condicion, type EventoAgenda, type TipoAgenda } from '../lib/agendaEquipo'
import { Icon } from '../ui/Icon'
import { Cuadricula } from './AgendaSupervision'
import { CabeceraCalendario } from '../ui/CuadriculaCalendario'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, RowMenu, Spinner, confirmar, toast } from '../ui/kit'

const diaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'))

/** Agenda anticipada del equipo directivo de la escuela. */
export function AgendaEquipo({ ambito }: { ambito: AmbitoAgenda }) {
  const { user } = useAuth()
  const cfg = AMBITOS[ambito]
  const [ym, setYm] = useState(() => { const h = hoyArgentina(); return { y: Number(h.slice(0, 4)), m: Number(h.slice(5, 7)) - 1 } })
  const [tipoSel, setTipoSel] = useState('')
  const [condSel, setCondSel] = useState('')
  const [diaSel, setDiaSel] = useState('')
  const [edit, setEdit] = useState<Partial<EventoAgenda> | null>(null)
  const [ver, setVer] = useState<EventoAgenda | null>(null)

  const tipos = useAsync(async () => {
    const { data, error } = await supabase.from('agenda_tipos').select('id,nombre,orden,activo').eq('ambito', ambito).order('orden').order('id')
    if (error) throw error
    return data as TipoAgenda[]
  }, [user?.id, ambito])
  const clave = mesClave(ym.y, ym.m)
  const eventos = useAsync(
    () => leerPaginas<EventoAgenda>((a, b) => supabase.from('agenda_eventos').select('id,fecha,hora,hora_fin,lugar,participantes,tipo_id,condicion,observaciones')
      .gte('fecha', `${clave}-01`).lt('fecha', ym.m === 11 ? `${ym.y + 1}-01-01` : `${ym.y}-${String(ym.m + 2).padStart(2, '0')}-01`).order('fecha').order('hora').order('id').range(a, b)),
    [user?.id, clave],
  )
  const nombres = useMemo(() => new Map((tipos.data ?? []).map((t) => [t.id, t.nombre])), [tipos.data])
  const filas = (eventos.data ?? []).filter((e) => (!tipoSel || String(e.tipo_id) === tipoSel) && (!condSel || e.condicion === condSel))
  const mesTxt = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(ym.y, ym.m, 1))
  const mover = (d: number) => { setDiaSel(''); setYm(({ y, m }) => { const n = new Date(y, m + d, 1); return { y: n.getFullYear(), m: n.getMonth() } }) }

  const porDia = useMemo(() => {
    const g = new Map<string, EventoAgenda[]>()
    for (const e of filas) if (!diaSel || e.fecha === diaSel) g.set(e.fecha, [...(g.get(e.fecha) ?? []), e])
    return [...g.entries()]
  }, [filas, diaSel])

  const bajar = async (formato: 'xlsx' | 'pdf') => {
    const tabla = tablaAgendaEquipo(ambito === 'eoe' ? 'Agenda del equipo de orientación' : 'Agenda de equipo directivo', mesTxt, filas, nombres)
    const nombre = `agenda-${ambito === 'eoe' ? 'eoe' : 'directiva'}-${clave}`
    try {
      if (formato === 'xlsx') descargar(buildXlsx(tabla, 'Agenda'), `${nombre}.xlsx`, XLSX_MIME)
      else descargar(await buildPdf(tabla), `${nombre}.pdf`, 'application/pdf')
    } catch { toast.error('No se pudo generar el archivo') }
  }

  const eliminar = async (e: EventoAgenda) => {
    if (!(await confirmar('Eliminar evento', { text: `Se elimina el evento del ${fechaTxt(e.fecha)} (${nombres.get(e.tipo_id) ?? ''}).`, ok: 'Eliminar', danger: true }))) return
    const { error } = await supabase.rpc('agenda_equipo_eliminar', { p_id: e.id })
    if (error) toast.error(error.message)
    else { toast.ok('Evento eliminado'); eventos.reload() }
  }

  if (user?.role !== (ambito === 'eoe' ? 'eoe' : 'escolar')) return null
  return (
    <>
      <PageHeader title={cfg.titulo} subtitle={`Organizá de manera anticipada la agenda del ${ambito === 'eoe' ? 'equipo de orientación' : 'equipo directivo'}.`}
        actions={<button class={BTN_PRIMARY} onClick={() => setEdit({})}><Icon name="plus" class="size-5" />Nuevo evento</button>} />
      <CabeceraCalendario mes={mesTxt} anterior={() => mover(-1)} siguiente={() => mover(1)} hoy={() => { const h = hoyArgentina(); setDiaSel(''); setYm({ y: Number(h.slice(0, 4)), m: Number(h.slice(5, 7)) - 1 }) }} />
      <div class="grid gap-2 sm:grid-cols-4">
        <select class={FIELD} value={tipoSel} onChange={(e) => setTipoSel(e.currentTarget.value)} aria-label="Tipo">
          <option value="">Tipo: todos</option>
          {(tipos.data ?? []).map((t) => <option value={t.id}>{t.nombre}</option>)}
        </select>
        <select class={FIELD} value={condSel} onChange={(e) => setCondSel(e.currentTarget.value)} aria-label="Condición">
          <option value="">Condición: todas</option>
          {CONDICIONES.map((c) => <option value={c.id}>{c.label}</option>)}
        </select>
        <button type="button" class={BTN_SECONDARY} disabled={!filas.length} onClick={() => bajar('xlsx')}><Icon name="download" class="size-5" />Excel</button>
        <button type="button" class={BTN_SECONDARY} disabled={!filas.length} onClick={() => bajar('pdf')}><Icon name="download" class="size-5" />PDF</button>
      </div>
      {(eventos.error || tipos.error) && <div class="mt-3"><Alert tone="error">{eventos.error ?? tipos.error}</Alert></div>}
      <Cuadricula ym={ym} eventos={filas.map((e) => ({ ...e, tipo_nombre: nombres.get(e.tipo_id) }))} sel={diaSel} ambito={ambito} onSel={(f) => setDiaSel(diaSel === f ? '' : f)} />
      <div class="mt-3 space-y-3">
        {eventos.loading && !eventos.data ? <Spinner /> : !porDia.length ? <EmptyState title="Sin eventos" text={diaSel ? 'No hay eventos en este día con los filtros elegidos.' : 'No hay eventos en este mes con los filtros elegidos.'} /> :
          porDia.map(([f, lista]) => (
            <Card key={f} title={diaTxt(f)}>
              <ul class="divide-y divide-slate-100">
                {lista.map((e) => (
                  <li key={e.id} class="flex items-center gap-2 p-3">
                    <button type="button" class="min-w-0 flex-1 text-left" onClick={() => setVer(e)}>
                      <span class="flex flex-wrap items-center gap-2">
                        <span class="font-medium text-slate-900">{nombres.get(e.tipo_id) ?? 'Evento'}</span>
                        <Badge tone={e.condicion === 'emergente' ? 'amber' : 'blue'}>{condicionTxt(e.condicion)}</Badge>
                      </span>
                      <span class="block truncate text-xs text-slate-500">{horarioTxt(e)} · {e.lugar}{e.participantes ? ` · ${e.participantes}` : ''}</span>
                    </button>
                    <RowMenu items={[{ label: 'Editar', onClick: () => setEdit(e) }, { label: 'Eliminar', onClick: () => eliminar(e), danger: true }]} />
                  </li>
                ))}
              </ul>
            </Card>
          ))}
      </div>
      {edit && <Formulario item={edit} tipos={tipos.data ?? []} onClose={() => setEdit(null)} onDone={(fecha) => {
        setEdit(null)
        if (fecha.slice(0, 7) !== clave) setYm({ y: Number(fecha.slice(0, 4)), m: Number(fecha.slice(5, 7)) - 1 })
        else eventos.reload()
      }} />}
      {ver && (
        <Modal title={nombres.get(ver.tipo_id) ?? 'Evento'} onClose={() => setVer(null)}>
          <dl class="space-y-2 text-sm">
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

function Formulario({ item, tipos, onClose, onDone }: { item: Partial<EventoAgenda>; tipos: TipoAgenda[]; onClose(): void; onDone(fecha: string): void }) {
  const hoy = hoyArgentina()
  const [f, setF] = useState({
    fecha: item.fecha ?? '', hora: item.hora?.slice(0, 5) ?? '', fin: item.hora_fin?.slice(0, 5) ?? '', lugar: item.lugar ?? '',
    participantes: item.participantes ?? '', tipo: item.tipo_id ? String(item.tipo_id) : '', condicion: (item.condicion ?? 'planificada') as Condicion, obs: item.observaciones ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })
  const opciones = tipos.filter((t) => t.activo || String(t.id) === f.tipo)
  const emergente = f.condicion === 'emergente'
  const submit = async (e: Event) => {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('agenda_equipo_guardar', {
      p_id: item.id ?? null, p_fecha: f.fecha, p_hora: f.hora, p_hora_fin: f.fin || null, p_lugar: f.lugar, p_participantes: f.participantes,
      p_tipo: Number(f.tipo), p_condicion: f.condicion, p_obs: f.obs,
    })
    setBusy(false)
    if (error) setErr(error.message)
    else { toast.ok(item.id ? 'Evento actualizado' : 'Evento creado'); onDone(f.fecha) }
  }
  return (
    <Modal title={item.id ? 'Editar evento' : 'Nuevo evento'} onClose={onClose}>
      <form onSubmit={submit} class="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <div class="grid gap-3 sm:grid-cols-2">
          <Lbl label="Tipo"><select class={FIELD} value={f.tipo} onChange={set('tipo')} required><option value="">Elegí un tipo</option>{opciones.map((t) => <option value={t.id}>{t.nombre}</option>)}</select></Lbl>
          <Lbl label="Condición"><select class={FIELD} value={f.condicion} onChange={set('condicion')}>{CONDICIONES.map((c) => <option value={c.id}>{c.label}</option>)}</select></Lbl>
          <Lbl label="Fecha"><input class={FIELD} type="date" value={f.fecha} max={emergente ? hoy : undefined} onInput={set('fecha')} required /></Lbl>
          <Lbl label="Hora de inicio"><input class={FIELD} type="time" value={f.hora} onInput={set('hora')} required /></Lbl>
          <Lbl label="Hora de fin (opcional)"><input class={FIELD} type="time" value={f.fin} min={f.hora || undefined} onInput={set('fin')} /></Lbl>
          <Lbl label="Lugar"><input class={FIELD} value={f.lugar} onInput={set('lugar')} required minLength={2} maxLength={200} /></Lbl>
        </div>
        {emergente && <Alert tone="info">Los eventos emergentes no se pueden cargar de manera anticipada: la fecha no puede ser posterior a hoy.</Alert>}
        <Lbl label="Participantes"><input class={FIELD} value={f.participantes} onInput={set('participantes')} maxLength={500} placeholder="Ej.: Equipo directivo, docentes de 3.º" /></Lbl>
        <Lbl label="Observaciones"><textarea class={`${FIELD} min-h-24 py-2`} value={f.obs} onInput={set('obs')} maxLength={2000} /></Lbl>
        <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY} disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  )
}
