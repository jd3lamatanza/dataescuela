import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, Spinner, TabBar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { ValidarPin } from './EoeValidarPin'

interface Identificable { nombre: string; dni: string | null; identificador_temporal: string }
interface Hallado extends Identificable {
  id: string; escuela: string; propio: boolean; con_lectura: boolean; lectura_pendiente: boolean; familia_pendiente: boolean; vinculado: boolean
}
interface Egresante { id: number; dni: string; nombre: string; ciclo: number; curso: string; origen: string; destino: string | null; legajo: Hallado | null }
interface Resultado { legajos: Hallado[]; articulacion: Egresante[] }
interface Solicitud {
  id: string; tipo: 'lectura' | 'grupo_familiar'; direccion: 'enviada' | 'recibida'; estado: 'pendiente' | 'aceptada' | 'rechazada' | 'cancelada'
  legajo_id: string; nombre: string; dni: string | null; identificador_temporal: string; contraparte: string
  propio_nombre: string | null; propio_dni: string | null; detalle: string | null; respuesta: string | null; creado_en: string; resuelto_en: string | null
}
interface Permiso extends Identificable { id: string; legajo_id: string; escuela: string; concedido_en: string; concedido_por?: string }
interface Vinculo {
  id: string; creado_en: string; escuela: string
  propio_nombre: string; propio_dni: string | null; propio_identificador: string
  otro_nombre: string; otro_dni: string | null; otro_identificador: string
}
interface Permisos { concedidos: Permiso[]; recibidos: Permiso[]; vinculos: Vinculo[] }

const TABS: TabItem[] = [
  { id: 'buscar', label: 'Búsqueda', icon: 'search', color: 'sky' },
  { id: 'solicitudes', label: 'Solicitudes', icon: 'inbox', color: 'amber' },
  { id: 'permisos', label: 'Permisos concedidos', icon: 'shield', color: 'violet' },
]
const fecha = (v: string) => new Date(v).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const ident = (l: { dni: string | null; identificador_temporal: string }) => l.dni ? `DNI ${l.dni}` : `Identificador temporal: ${l.identificador_temporal}`
const TIPO = { lectura: 'Acceso de lectura', grupo_familiar: 'Vínculo de grupo familiar' }
const ESTADO: Record<Solicitud['estado'], { texto: string; tono: 'amber' | 'green' | 'red' | 'slate' }> = {
  pendiente: { texto: 'Pendiente', tono: 'amber' }, aceptada: { texto: 'Aceptada', tono: 'green' },
  rechazada: { texto: 'Rechazada', tono: 'red' }, cancelada: { texto: 'Cancelada', tono: 'slate' },
}

async function rpc<T>(nombre: string, args?: Record<string, unknown>) {
  const r = await supabase.rpc(nombre, args)
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}
// Las funciones con PIN devuelven el motivo del rechazo para conservar el conteo de intentos.
async function rpcPin(nombre: string, args: Record<string, unknown>) {
  const error = await rpc<string | null>(nombre, args)
  if (error) throw new Error(error)
}

export function BuscarTrayectoria() {
  const [tab, setTab] = useState('buscar')
  const pendientes = useAsync(() => rpc<Solicitud[]>('eoe_trayectoria_solicitudes'), [tab])
  const recibidas = (pendientes.data ?? []).filter((s) => s.direccion === 'recibida' && s.estado === 'pendiente').length
  const items = TABS.map((t) => t.id === 'solicitudes' ? { ...t, badge: recibidas } : t)
  return <>
    <PageHeader title="Buscar trayectoria" subtitle="Legajos digitales y articulación de todo el distrito" />
    <Alert>Este módulo no muestra legajos: solo indica dónde están y permite pedir acceso de lectura o vincularlos a un grupo familiar. Cada concesión o retiro requiere PIN.</Alert>
    <TabBar class="mt-4" label="Secciones de buscar trayectoria" items={items} active={tab} onChange={setTab} />
    {tab === 'buscar' && <Busqueda />}
    {tab === 'solicitudes' && <Solicitudes data={pendientes.data} error={pendientes.error} loading={pendientes.loading} reload={pendientes.reload} />}
    {tab === 'permisos' && <PermisosConcedidos />}
  </>
}

function Busqueda() {
  const [texto, setTexto] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null), [consulta, setConsulta] = useState('')
  const [solicitud, setSolicitud] = useState<{ legajo: Hallado; tipo: Solicitud['tipo'] } | null>(null)
  const buscar = async (e?: Event) => {
    e?.preventDefault(); setBusy(true); setError('')
    try { setResultado(await rpc<Resultado>('eoe_trayectoria_buscar', { p_texto: texto })); setConsulta(texto.trim()) }
    catch (err) { setResultado(null); setError(err instanceof Error ? err.message : 'No se pudo buscar') }
    finally { setBusy(false) }
  }
  const acciones = (l: Hallado) => l.propio ? <Badge tone="blue">Legajo de tu escuela</Badge> : <div class="flex flex-wrap items-center gap-2">
    {l.con_lectura && <Badge tone="green">Lectura habilitada</Badge>}
    {l.vinculado && <Badge tone="green">Vinculado a tu grupo familiar</Badge>}
    {l.lectura_pendiente && <Badge tone="amber">Lectura solicitada</Badge>}
    {l.familia_pendiente && <Badge tone="amber">Vínculo solicitado</Badge>}
    {!l.con_lectura && !l.lectura_pendiente && <button type="button" class={BTN_SECONDARY} onClick={() => setSolicitud({ legajo: l, tipo: 'lectura' })}><Icon name="eye" class="size-4" />Solicitar lectura</button>}
    {!l.vinculado && !l.familia_pendiente && <button type="button" class={BTN_SECONDARY} onClick={() => setSolicitud({ legajo: l, tipo: 'grupo_familiar' })}><Icon name="users" class="size-4" />Vincular a grupo familiar</button>}
  </div>
  const fila = (l: Hallado) => <div key={l.id} class="space-y-2 rounded-md border border-slate-200 p-3">
    <div class="flex flex-wrap items-center justify-between gap-2"><div class="min-w-0"><p class="font-semibold">{l.nombre}</p><p class="break-all text-sm text-slate-500">{ident(l)}</p></div><Badge tone="green">Legajo digital · {l.escuela}</Badge></div>
    {acciones(l)}
  </div>
  return <div class="mt-4 space-y-4">
    <form class="flex flex-wrap gap-2" onSubmit={buscar}>
      <input class={`${FIELD} min-w-0 flex-1`} type="search" aria-label="Buscar trayectoria" placeholder="Nombre y apellido o DNI" maxLength={100} value={texto} onInput={(e) => setTexto(e.currentTarget.value)} />
      <button class={BTN_PRIMARY} disabled={busy || texto.trim().length < 4}><Icon name="search" class="size-4" />Buscar</button>
    </form>
    {error && <Alert tone="error">{error}</Alert>}
    {busy && <Spinner />}
    {resultado && !busy && <>
      <Card title="Legajos digitales">
        {!resultado.legajos.length ? <EmptyState title="Sin legajo digital" text={`No hay legajos digitales para “${consulta}”.`} /> : <div class="space-y-3">{resultado.legajos.map(fila)}</div>}
      </Card>
      <Card title="Articulación">
        {!resultado.articulacion.length ? <EmptyState title="Sin trayectoria en articulación" text={`No hay otros registros para “${consulta}”.`} /> : <div class="space-y-3">{resultado.articulacion.map((g) => <div key={g.id} class="space-y-2 rounded-md border border-slate-200 p-3">
          <div class="flex flex-wrap items-center justify-between gap-2"><div class="min-w-0"><p class="font-semibold">{g.nombre}</p><p class="text-sm text-slate-500">DNI {g.dni}</p></div>{g.legajo ? <Badge tone="green">Legajo digital · {g.legajo.escuela}</Badge> : <Badge>Sin legajo digital</Badge>}</div>
          <p class="text-sm text-slate-600">Ciclo {g.ciclo} · {g.curso} · Origen {g.origen}{g.destino ? ` · Destino ${g.destino}` : ''}</p>
          {g.legajo && acciones(g.legajo)}
        </div>)}</div>}
      </Card>
    </>}
    {solicitud && <NuevaSolicitud {...solicitud} onClose={() => setSolicitud(null)} onDone={() => { setSolicitud(null); void buscar() }} />}
  </div>
}

function NuevaSolicitud({ legajo, tipo, onClose, onDone }: { legajo: Hallado; tipo: Solicitud['tipo']; onClose(): void; onDone(): void }) {
  const [propio, setPropio] = useState(''), [detalle, setDetalle] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const propios = useAsync(() => tipo === 'grupo_familiar' ? rpc<(Identificable & { id: string })[]>('eoe_trayectoria_legajos_propios') : Promise.resolve([]))
  const enviar = async (e: Event) => {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await rpc('eoe_trayectoria_solicitar', { p_legajo: legajo.id, p_tipo: tipo, p_detalle: detalle, p_propio: tipo === 'grupo_familiar' ? propio : null })
      toast.ok('Solicitud enviada'); onDone()
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo enviar') } finally { setBusy(false) }
  }
  return <Modal title={TIPO[tipo]} onClose={onClose}><form class="space-y-4" onSubmit={enviar}>
    {(error || propios.error) && <Alert tone="error">{error || propios.error}</Alert>}
    <p class="text-sm text-slate-600">Legajo de <strong>{legajo.nombre}</strong> · {legajo.escuela}</p>
    {tipo === 'grupo_familiar' && (propios.loading ? <Spinner /> : <Lbl label="Legajo de tu escuela a vincular">
      <select class={FIELD} required value={propio} onChange={(e) => setPropio(e.currentTarget.value)}>
        <option value="">Seleccionar legajo</option>{propios.data?.map((l) => <option key={l.id} value={l.id}>{l.nombre} · {ident(l)}</option>)}
      </select></Lbl>)}
    <Lbl label="Detalle (opcional)"><textarea class={`${FIELD} min-h-24 py-2`} maxLength={1000} value={detalle} onInput={(e) => setDetalle(e.currentTarget.value)} /></Lbl>
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}><Icon name="x" class="size-4" />Cancelar</button><button class={BTN_PRIMARY} disabled={busy}><Icon name="send" class="size-4" />Enviar solicitud</button></div>
  </form></Modal>
}

function Solicitudes({ data, error, loading, reload }: { data: Solicitud[] | null; error: string | null; loading: boolean; reload(): void }) {
  const [responder, setResponder] = useState<{ s: Solicitud; aceptar: boolean } | null>(null)
  const cancelar = async (s: Solicitud) => {
    try { await rpc('eoe_trayectoria_cancelar', { p_solicitud: s.id }); toast.ok('Solicitud cancelada'); reload() }
    catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo cancelar') }
  }
  if (loading && !data) return <Spinner />
  return <div class="mt-4 space-y-3">
    {error && <Alert tone="error">{error}</Alert>}
    {!data?.length && !error && <Card><EmptyState title="Sin solicitudes" text="Las solicitudes enviadas y recibidas aparecerán acá." /></Card>}
    {data?.map((s) => <Card key={s.id}><div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0"><p class="font-semibold">{TIPO[s.tipo]} · {s.nombre}</p><p class="break-all text-sm text-slate-500">{ident(s)}</p></div>
        <div class="flex gap-2"><Badge tone={s.direccion === 'recibida' ? 'blue' : 'slate'}>{s.direccion === 'recibida' ? 'Recibida' : 'Enviada'}</Badge><Badge tone={ESTADO[s.estado].tono}>{ESTADO[s.estado].texto}</Badge></div>
      </div>
      <p class="text-sm text-slate-600">{s.direccion === 'recibida' ? 'Solicita la escuela' : 'Escuela titular del legajo:'} {s.contraparte} · {fecha(s.creado_en)}</p>
      {s.propio_nombre && <p class="text-sm text-slate-600">Legajo a vincular: {s.propio_nombre}{s.propio_dni ? ` · DNI ${s.propio_dni}` : ''}</p>}
      {s.detalle && <p class="whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{s.detalle}</p>}
      {s.respuesta && <p class="whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm"><strong>Respuesta:</strong> {s.respuesta}</p>}
      {s.estado === 'pendiente' && s.direccion === 'recibida' && <div class="flex flex-wrap gap-2">
        <button type="button" class={BTN_PRIMARY} onClick={() => setResponder({ s, aceptar: true })}><Icon name="check" class="size-4" />Aceptar con PIN</button>
        <button type="button" class={BTN_SECONDARY} onClick={() => setResponder({ s, aceptar: false })}><Icon name="x" class="size-4" />Rechazar</button>
      </div>}
      {s.estado === 'pendiente' && s.direccion === 'enviada' && <button type="button" class={BTN_SECONDARY} onClick={() => cancelar(s)}><Icon name="x" class="size-4" />Cancelar solicitud</button>}
    </div></Card>)}
    {responder && <Responder {...responder} onClose={() => setResponder(null)} onDone={() => { setResponder(null); reload() }} />}
  </div>
}

function Responder({ s, aceptar, onClose, onDone }: { s: Solicitud; aceptar: boolean; onClose(): void; onDone(): void }) {
  const [respuesta, setRespuesta] = useState(''), [pin, setPin] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const enviar = async (integrante: number | null, clave: string | null) => {
    await rpcPin('eoe_trayectoria_responder', { p_solicitud: s.id, p_aceptar: aceptar, p_respuesta: respuesta, p_integrante: integrante, p_pin: clave })
    toast.ok(aceptar ? 'Solicitud aceptada' : 'Solicitud rechazada'); onDone()
  }
  if (pin) return <ValidarPin titulo={aceptar ? 'Aceptar solicitud' : 'Rechazar solicitud'} onClose={() => setPin(false)} onSubmit={enviar} />
  return <Modal title={aceptar ? 'Aceptar solicitud' : 'Rechazar solicitud'} onClose={onClose}><form class="space-y-4" onSubmit={async (e) => {
    e.preventDefault()
    if (aceptar) return setPin(true)
    setBusy(true); setError('')
    try { await enviar(null, null) } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo responder') } finally { setBusy(false) }
  }}>
    {error && <Alert tone="error">{error}</Alert>}
    <p class="text-sm text-slate-600">{TIPO[s.tipo]} de <strong>{s.nombre}</strong> para la escuela {s.contraparte}.</p>
    {aceptar && <Alert tone="warning">{s.tipo === 'lectura' ? 'La escuela podrá leer el legajo hasta que retires el acceso.' : 'Los legajos quedarán vinculados entre escuelas hasta que se retire el vínculo.'}</Alert>}
    <Lbl label="Respuesta (opcional)"><textarea class={`${FIELD} min-h-24 py-2`} maxLength={1000} value={respuesta} onInput={(e) => setRespuesta(e.currentTarget.value)} /></Lbl>
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}><Icon name="x" class="size-4" />Volver</button><button class={BTN_PRIMARY} disabled={busy}><Icon name={aceptar ? 'lock' : 'x'} class="size-4" />{aceptar ? 'Continuar con PIN' : 'Rechazar'}</button></div>
  </form></Modal>
}

function PermisosConcedidos() {
  const { data, error, loading, reload } = useAsync(() => rpc<Permisos>('eoe_trayectoria_permisos'))
  const [retirar, setRetirar] = useState<{ tipo: 'permiso' | 'vinculo'; id: string; titulo: string } | null>(null)
  if (loading && !data) return <Spinner />
  return <div class="mt-4 space-y-4">
    {error && <Alert tone="error">{error}</Alert>}
    {data && <>
      <Card title="Acceso de lectura que concediste">
        {!data.concedidos.length ? <EmptyState title="Sin accesos concedidos" /> : <div class="space-y-3">{data.concedidos.map((p) => <div key={p.id} class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
          <div class="min-w-0"><p class="font-semibold">{p.nombre}</p><p class="break-all text-sm text-slate-500">{ident(p)}</p><p class="text-sm text-slate-600">Escuela {p.escuela} · desde {fecha(p.concedido_en)}{p.concedido_por ? ` · ${p.concedido_por}` : ''}</p></div>
          <button type="button" class={BTN_SECONDARY} onClick={() => setRetirar({ tipo: 'permiso', id: p.id, titulo: `Retirar acceso · ${p.nombre}` })}><Icon name="ban" class="size-4" />Retirar con PIN</button>
        </div>)}</div>}
      </Card>
      <Card title="Vínculos de grupo familiar con otras escuelas">
        {!data.vinculos.length ? <EmptyState title="Sin vínculos" /> : <div class="space-y-3">{data.vinculos.map((v) => <div key={v.id} class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
          <div class="min-w-0"><p class="font-semibold">{v.propio_nombre} ↔ {v.otro_nombre}</p><p class="text-sm text-slate-500">{v.propio_dni ? `DNI ${v.propio_dni}` : v.propio_identificador} · {v.otro_dni ? `DNI ${v.otro_dni}` : v.otro_identificador}</p><p class="text-sm text-slate-600">Escuela {v.escuela} · desde {fecha(v.creado_en)}</p></div>
          <button type="button" class={BTN_SECONDARY} onClick={() => setRetirar({ tipo: 'vinculo', id: v.id, titulo: 'Retirar vínculo familiar' })}><Icon name="ban" class="size-4" />Retirar con PIN</button>
        </div>)}</div>}
      </Card>
      <Card title="Accesos que te concedieron">
        {!data.recibidos.length ? <EmptyState title="Sin accesos recibidos" text="Los legajos compartidos se abren desde Legajo Digital." /> : <div class="space-y-3">{data.recibidos.map((p) => <div key={p.id} class="rounded-md border border-slate-200 p-3">
          <p class="font-semibold">{p.nombre}</p><p class="break-all text-sm text-slate-500">{ident(p)}</p><p class="text-sm text-slate-600">Escuela {p.escuela} · desde {fecha(p.concedido_en)}</p>
        </div>)}</div>}
      </Card>
    </>}
    {retirar && <ValidarPin titulo={retirar.titulo} onClose={() => setRetirar(null)} onSubmit={async (integrante, pin) => {
      await rpcPin(retirar.tipo === 'permiso' ? 'eoe_permiso_retirar' : 'eoe_vinculo_retirar', { [retirar.tipo === 'permiso' ? 'p_permiso' : 'p_vinculo']: retirar.id, p_integrante: integrante, p_pin: pin })
      toast.ok('Retirado'); setRetirar(null); reload()
    }} />}
  </div>
}
