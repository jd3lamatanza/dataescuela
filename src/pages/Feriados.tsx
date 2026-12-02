import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, RowMenu, Spinner, TabBar, confirmar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'

interface Feriado { id: number; fecha: string; nombre: string; tipo: 'feriado' | 'asueto'; origen: 'api' | 'manual' }
type FilaApi = { fecha: string; nombre: string; tipo: string }

const TABS: TabItem[] = [
  { id: 'calendario', label: 'Calendario', icon: 'calendar', color: 'sky' },
  { id: 'listado', label: 'Listado', icon: 'list', color: 'violet' },
]
const TIPOS = { feriado: { label: 'Feriado', tone: 'red', celda: 'bg-red-100 text-red-800 border-red-300' }, asueto: { label: 'Asueto', tone: 'amber', celda: 'bg-amber-100 text-amber-800 border-amber-300' } } as const
const pad = (n: number) => String(n).padStart(2, '0')
const fechaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'))

async function leerApi(anio: number): Promise<FilaApi[]> {
  const r = await fetch(`https://api.argentinadatos.com/v1/feriados/${anio}`, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`La API respondió ${r.status}`)
  const datos: unknown = await r.json()
  if (!Array.isArray(datos) || !datos.length) throw new Error('La API no devolvió feriados para ese año')
  return datos.map((d) => {
    const { fecha, nombre, tipo } = d as Record<string, unknown>
    if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || typeof nombre !== 'string') throw new Error('Formato inesperado en la respuesta de la API')
    return { fecha, nombre, tipo: typeof tipo === 'string' ? tipo : '' }
  })
}

export function Feriados() {
  const [tab, setTab] = useState('calendario')
  const [ym, setYm] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }))
  const [edit, setEdit] = useState<Partial<Feriado> | null>(null)
  const [actualizando, setActualizando] = useState(false)
  const { data, error, loading, reload } = useAsync(async () => {
    const { data, error } = await supabase.from('feriados').select('id,fecha,nombre,tipo,origen').gte('fecha', `${ym.y}-01-01`).lte('fecha', `${ym.y}-12-31`).order('fecha')
    if (error) throw error
    return data as Feriado[]
  }, [ym.y])

  const actualizar = async () => {
    if (!(await confirmar(`Actualizar feriados ${ym.y}`, { text: 'Se reemplazan los feriados importados de la API para ese año. Los cargados manualmente no se modifican.', ok: 'Actualizar' }))) return
    setActualizando(true)
    try {
      const filas = await leerApi(ym.y)
      const { data, error } = await supabase.rpc('feriados_importar', { p_anio: ym.y, p_filas: filas })
      if (error) throw error
      const r = data as { importados: number; eliminados: number }
      toast.ok(`${r.importados} feriado(s) importados${r.eliminados ? `, ${r.eliminados} obsoleto(s) eliminados` : ''}`)
      reload()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo actualizar') }
    setActualizando(false)
  }

  return (
    <>
      <PageHeader title="Feriados" subtitle="Feriados y asuetos del calendario escolar"
        actions={<div class="flex flex-wrap gap-2">
          <button class={BTN_SECONDARY} disabled={actualizando} onClick={actualizar}><Icon name="transfer" class="size-5" />{actualizando ? 'Actualizando…' : 'Actualizar feriados'}</button>
          <button class={BTN_PRIMARY} onClick={() => setEdit({ tipo: 'feriado' })}><Icon name="plus" class="size-5" />Cargar manualmente</button>
        </div>} />
      <TabBar label="Feriados" items={TABS} active={tab} onChange={setTab} />
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? <Spinner /> : tab === 'calendario'
        ? <Calendario ym={ym} setYm={setYm} lista={data ?? []} />
        : <Listado anio={ym.y} setAnio={(y) => setYm({ ...ym, y })} lista={data ?? []} onEdit={setEdit} onChange={reload} />}
      {edit && <Formulario f={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </>
  )
}

function Calendario({ ym, setYm, lista }: { ym: { y: number; m: number }; setYm(v: { y: number; m: number }): void; lista: Feriado[] }) {
  const mes = `${ym.y}-${pad(ym.m + 1)}`
  const delMes = lista.filter((f) => f.fecha.startsWith(mes))
  const porDia = new Map<string, Feriado[]>()
  for (const f of delMes) porDia.set(f.fecha, [...(porDia.get(f.fecha) ?? []), f])
  const vacios = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7
  const mover = (d: number) => { const n = new Date(ym.y, ym.m + d, 1); setYm({ y: n.getFullYear(), m: n.getMonth() }) }
  const titulo = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(ym.y, ym.m, 1))
  return (
    <Card>
      <div class="mb-3 flex items-center justify-between">
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(-1)} aria-label="Mes anterior"><Icon name="chevl" class="size-5" /></button>
        <h2 class="font-semibold capitalize text-slate-800">{titulo}</h2>
        <button type="button" class={BTN_SECONDARY} onClick={() => mover(1)} aria-label="Mes siguiente"><Icon name="chevr" class="size-5" /></button>
      </div>
      <div class="grid grid-cols-7 gap-1 text-center text-xs">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i} class="font-medium text-slate-500">{d}</span>)}
        {Array.from({ length: vacios }, (_, i) => <span key={`v${i}`} />)}
        {Array.from({ length: new Date(ym.y, ym.m + 1, 0).getDate() }, (_, i) => {
          const fs = porDia.get(`${mes}-${pad(i + 1)}`)
          const clase = fs ? TIPOS[fs[0].tipo].celda : 'border-transparent text-slate-700'
          return <span key={i} title={fs?.map((f) => f.nombre).join(', ')} class={`flex h-11 items-center justify-center rounded-lg border text-sm ${clase}`}>{i + 1}</span>
        })}
      </div>
      <div class="mt-3 flex gap-3 text-xs text-slate-600">
        <span class="flex items-center gap-1"><span class="size-3 rounded border border-red-300 bg-red-100" />Feriado</span>
        <span class="flex items-center gap-1"><span class="size-3 rounded border border-amber-300 bg-amber-100" />Asueto</span>
      </div>
      <ul class="mt-4 divide-y divide-slate-100">
        {delMes.length ? delMes.map((f) => (
          <li key={f.id} class="flex items-center justify-between gap-2 py-2">
            <span class="min-w-0"><span class="block text-sm font-medium text-slate-900">{f.nombre}</span><span class="block text-xs capitalize text-slate-500">{fechaTxt(f.fecha)}</span></span>
            <Badge tone={TIPOS[f.tipo].tone}>{TIPOS[f.tipo].label}</Badge>
          </li>
        )) : <li class="py-2 text-sm text-slate-500">No hay feriados ni asuetos este mes.</li>}
      </ul>
    </Card>
  )
}

function Listado({ anio, setAnio, lista, onEdit, onChange }: { anio: number; setAnio(y: number): void; lista: Feriado[]; onEdit(f: Feriado): void; onChange(): void }) {
  const eliminar = async (f: Feriado) => {
    if (!(await confirmar('Eliminar feriado', { text: `${f.nombre} (${f.fecha.split('-').reverse().join('/')})`, ok: 'Eliminar', danger: true }))) return
    const { error } = await supabase.rpc('feriado_eliminar', { p_id: f.id })
    if (error) return toast.error(error.message)
    toast.ok('Feriado eliminado'); onChange()
  }
  return (
    <Card>
      <div class="mb-3 max-w-40"><Lbl label="Año"><input class={FIELD} type="number" min={2000} max={2100} value={anio} onChange={(e) => { const y = Number(e.currentTarget.value); if (y >= 2000 && y <= 2100) setAnio(y) }} /></Lbl></div>
      {!lista.length ? <EmptyState title="Sin feriados" text="Actualizá desde la API o cargalos manualmente." /> : (
        <ul class="divide-y divide-slate-100">
          {lista.map((f) => (
            <li key={f.id} class="flex items-center justify-between gap-2 py-3">
              <span class="min-w-0"><span class="block text-sm font-medium text-slate-900">{f.nombre}</span><span class="block text-xs capitalize text-slate-500">{fechaTxt(f.fecha)}</span></span>
              <span class="flex shrink-0 items-center gap-2">
                <Badge tone={TIPOS[f.tipo].tone}>{TIPOS[f.tipo].label}</Badge>
                {f.origen === 'manual' && <Badge tone="slate">Manual</Badge>}
                <RowMenu items={[{ label: 'Editar', onClick: () => onEdit(f) }, { label: 'Eliminar', onClick: () => eliminar(f) }]} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Formulario({ f, onClose, onDone }: { f: Partial<Feriado>; onClose(): void; onDone(): void }) {
  const [fecha, setFecha] = useState(f.fecha ?? '')
  const [nombre, setNombre] = useState(f.nombre ?? '')
  const [tipo, setTipo] = useState<'feriado' | 'asueto'>(f.tipo ?? 'feriado')
  const [err, setErr] = useState('')
  const guardar = async (e: Event) => {
    e.preventDefault()
    setErr('')
    const { error } = await supabase.rpc('feriado_guardar', { p_id: f.id ?? null, p_fecha: fecha, p_nombre: nombre, p_tipo: tipo })
    if (error) return setErr(error.message)
    toast.ok(f.id ? 'Feriado actualizado' : 'Feriado cargado'); onDone()
  }
  return (
    <Modal title={f.id ? 'Editar feriado' : 'Cargar feriado'} onClose={onClose}>
      <form onSubmit={guardar} class="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <Lbl label="Tipo">
          <select class={FIELD} value={tipo} onChange={(e) => setTipo(e.currentTarget.value as 'feriado' | 'asueto')}>
            <option value="feriado">Feriado</option><option value="asueto">Asueto</option>
          </select>
        </Lbl>
        <Lbl label="Fecha"><input class={FIELD} type="date" required value={fecha} onInput={(e) => setFecha(e.currentTarget.value)} /></Lbl>
        <Lbl label="Nombre"><input class={FIELD} required minLength={3} maxLength={150} value={nombre} onInput={(e) => setNombre(e.currentTarget.value)} /></Lbl>
        <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY}>Guardar</button></div>
      </form>
    </Modal>
  )
}
