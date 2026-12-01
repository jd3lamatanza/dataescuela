import { useEffect, useRef, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, confirmar, EmptyState, FIELD, Lbl, Modal, PageHeader, Spinner, TabBar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { ValidarPin } from './EoeValidarPin'
import { LegajoArchivos, sincronizarCarpetaLegajo } from './LegajoArchivos'
import { LegajoTransferencias } from './LegajoTransferencias'

interface Legajo { id: string; nombre: string; dni: string | null; identificador_temporal: string }
interface Intervencion { id: number; fecha: string; texto: string; firmante_nombre: string; firmado_en: string }
interface Auditoria { id: number; accion: string; integrante_nombre: string | null; fecha: string; detalle: string | null }
interface Ficha {
  fecha_nacimiento: string | null; nacionalidad: string | null; lugar_nacimiento: string | null; genero: string | null; domicilio: string | null
  telefono: string | null; email: string | null; condicion_escolar: string | null; tiene_ppi: boolean; matricula_compartida: boolean
  perimetral: boolean; perimetral_vencimiento: string | null; perimetral_autorizados: string | null; servicio_local: boolean; judicializado: boolean
}
interface Detalle extends Legajo { ficha: Ficha | null; intervenciones: Intervencion[]; auditoria: Auditoria[] }
interface DetalleCompartido extends Legajo { escuela: string; ficha: Ficha | null; intervenciones: Intervencion[] }
interface Compartido extends Legajo { escuela: string; concedido_en: string }
interface VinculoExterno { id: string; nombre: string; dni: string | null; identificador_temporal: string; escuela_nombre: string; otro_id: string; con_lectura: boolean }
interface Abierto { legajo: Legajo; token: string; vence: number }
interface Familiar extends Legajo { vinculado: boolean; otro_grupo: boolean }
const fecha = (v: string) => new Date(v).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const fechaDia = (v: string) => v.split('-').reverse().join('/')
const SECCIONES: TabItem[] = [
  { id: 'legajos', label: 'Legajos', icon: 'books', color: 'sky' },
  { id: 'compartidos', label: 'Legajos Compartidos', icon: 'eye', color: 'violet' },
  { id: 'transferencias', label: 'Solicitudes', icon: 'transfer', color: 'amber' },
]
const DETALLE_TABS: TabItem[] = [
  { id: 'ficha', label: 'Ficha de datos', icon: 'id-card', color: 'cyan' },
  { id: 'intervenciones', label: 'Intervenciones', icon: 'note', color: 'sky' },
  { id: 'documentacion', label: 'Documentación', icon: 'folder-star', color: 'amber' },
  { id: 'familia', label: 'Grupo familiar', icon: 'users', color: 'violet' },
  { id: 'historial', label: 'Historial', icon: 'clock', color: 'indigo' },
]
const COMPARTIDO_TABS: TabItem[] = DETALLE_TABS.filter((t) => ['ficha', 'intervenciones', 'documentacion'].includes(t.id))
const ACCIONES: Record<string, string> = {
  creacion: 'Creación', apertura: 'Apertura', intervencion: 'Intervención', identificacion: 'Asignación de DNI', documentacion: 'Documento agregado',
  transferencia: 'Transferencia', grupo_familiar_asociado: 'Grupo familiar: asociación', grupo_familiar_desvinculado: 'Grupo familiar: desvinculación',
  ficha: 'Ficha de datos actualizada', acceso_concedido: 'Acceso de lectura concedido', acceso_retirado: 'Acceso de lectura retirado',
  vinculo_concedido: 'Vínculo familiar entre escuelas', vinculo_retirado: 'Vínculo familiar retirado', solicitud_rechazada: 'Solicitud rechazada',
  apertura_compartida: 'Lectura desde otra escuela',
}

async function cerrarAcceso(token: string) {
  const r = await supabase.rpc('eoe_legajo_cerrar', { p_token: token })
  if (r.error) throw new Error(r.error.message)
}

export function LegajoDigital() {
  const [nuevo, setNuevo] = useState(false)
  const [abrir, setAbrir] = useState<Legajo | null>(null)
  const [abierto, setAbierto] = useState<Abierto | null>(null)
  const [compartido, setCompartido] = useState<Abierto | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [tab, setTab] = useState('legajos')
  useEffect(() => {
    if (!abierto) return
    return () => { void cerrarAcceso(abierto.token).catch(() => toast.error('No se pudo cerrar el acceso al legajo en el servidor.')) }
  }, [abierto?.token])
  useEffect(() => {
    if (!compartido) return
    return () => { void cerrarAcceso(compartido.token).catch(() => toast.error('No se pudo cerrar el acceso al legajo en el servidor.')) }
  }, [compartido?.token])
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.rpc('eoe_legajos_listar')
    if (r.error) throw r.error
    return r.data as Legajo[]
  })
  if (compartido) return <VistaCompartido key={compartido.token} abierto={compartido} onClose={() => setCompartido(null)} />
  if (abierto) return <VistaLegajo key={`${abierto.legajo.id}-${abierto.token}`} abierto={abierto} onNavigate={setAbierto} onClose={() => { setAbierto(null); reload() }} />
  const filtrados = (data ?? []).filter((l) => `${l.nombre} ${l.dni ?? l.identificador_temporal}`.toLocaleLowerCase().includes(busqueda.trim().toLocaleLowerCase()))
  return <>
    <PageHeader title="Legajo Digital" subtitle="Intervenciones del Equipo de Orientación" actions={tab === 'legajos' && <button type="button" class={BTN_PRIMARY} onClick={() => setNuevo(true)}><Icon name="plus" class="size-4" />Crear legajo</button>} />
    <Alert>Los legajos se abren con PIN y registran cada acceso.</Alert>
    <TabBar class="mt-4" label="Secciones de legajo digital" items={SECCIONES} active={tab} onChange={setTab} />
    {tab === 'transferencias' ? <div class="mt-4"><LegajoTransferencias /></div> : tab === 'compartidos' ? <Compartidos onOpen={setCompartido} /> : <>
    <div class="mt-4"><input class={FIELD} type="search" aria-label="Buscar legajo" placeholder="Buscar por nombre, DNI o identificador" value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} /></div>
    {error && <div class="mt-3"><Alert tone="error">{error}</Alert></div>}
    {loading && !data ? <Spinner /> : <div class="mt-3 space-y-2">
      {!filtrados.length && !error && <Card><EmptyState title="Sin legajos" text="No hay resultados para mostrar." /></Card>}
      {filtrados.map((l) => <Card key={l.id}><div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0"><p class="font-semibold">{l.nombre}</p><p class="break-all text-sm text-slate-500">{l.dni ? `DNI ${l.dni}` : `Identificador temporal: ${l.identificador_temporal}`}</p></div>
        <button type="button" class={BTN_SECONDARY} onClick={() => setAbrir(l)}><Icon name="lock" class="size-4" />Abrir con PIN</button>
      </div></Card>)}
    </div>}
    {nuevo && <CrearLegajo onClose={() => setNuevo(false)} onDone={() => { setNuevo(false); reload() }} />}
    {abrir && <ValidarPin titulo={`Abrir legajo · ${abrir.nombre}`} onClose={() => setAbrir(null)} onSubmit={async (integrante, pin) => {
      const r = await supabase.rpc('eoe_legajo_abrir', { p_legajo: abrir.id, p_integrante: integrante, p_pin: pin })
      if (r.error) throw new Error(r.error.message)
      const respuesta = r.data as { error?: string; token?: string }
      if (respuesta.error) throw new Error(respuesta.error)
      if (!respuesta.token) throw new Error('No se pudo abrir el legajo.')
      setAbierto({ legajo: abrir, token: respuesta.token, vence: Date.now() + 15 * 60 * 1000 }); setAbrir(null)
    }} />}
    </>}
  </>
}

function CrearLegajo({ onClose, onDone }: { onClose(): void; onDone(): void }) {
  const [nombre, setNombre] = useState(''), [dni, setDni] = useState(''), [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const guardar = async (e: Event) => {
    e.preventDefault(); setBusy(true); setError('')
    const r = await supabase.rpc('eoe_legajo_crear', { p_nombre: nombre, p_dni: dni.trim() || null })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    toast.ok('Legajo creado'); onDone()
  }
  return <Modal title="Crear legajo" onClose={onClose}><form class="space-y-4" onSubmit={guardar}>
    {error && <Alert tone="error">{error}</Alert>}
    <Lbl label="Apellido y nombre"><input class={FIELD} required minLength={3} maxLength={200} value={nombre} onInput={(e) => setNombre(e.currentTarget.value)} /></Lbl>
    <Lbl label="DNI (opcional)"><input class={FIELD} inputMode="numeric" pattern="[0-9]{6,9}" maxLength={9} value={dni} onInput={(e) => setDni(e.currentTarget.value)} /></Lbl>
    <p class="text-sm text-slate-500">Si no tiene DNI, se asignará un identificador temporal.</p>
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}><Icon name="x" class="size-4" />Cancelar</button><button class={BTN_PRIMARY} disabled={busy}><Icon name="plus" class="size-4" />Crear</button></div>
  </form></Modal>
}

function VistaLegajo({ abierto, onClose, onNavigate }: { abierto: Abierto; onClose(): void; onNavigate(v: Abierto): void }) {
  const [intervenir, setIntervenir] = useState(false)
  const [identificar, setIdentificar] = useState(false)
  const [vencido, setVencido] = useState(false)
  const [tab, setTab] = useState('ficha')
  const [cerrando, setCerrando] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVencido(true), Math.max(0, abierto.vence - Date.now()))
    return () => clearTimeout(timer)
  }, [abierto.vence])
  const cerrar = async () => {
    setCerrando(true)
    try { await cerrarAcceso(abierto.token) }
    catch { toast.error('No se pudo cerrar el acceso en el servidor; vencerá automáticamente.') }
    onClose()
  }
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.rpc('eoe_legajo_detalle', { p_legajo: abierto.legajo.id, p_token: abierto.token })
    if (r.error) throw r.error
    return r.data as Detalle
  })
  if (vencido) return <><button type="button" disabled={cerrando} class={`${BTN_SECONDARY} mb-3`} onClick={cerrar}><Icon name="chevl" class="size-4" />Volver</button><Alert tone="warning">El acceso venció. Abrí el legajo nuevamente con tu PIN.</Alert></>
  return <>
    <button type="button" disabled={cerrando} class={`${BTN_SECONDARY} mb-3`} onClick={cerrar}><Icon name="chevl" class="size-4" />Cerrar legajo</button>
    <PageHeader title={data?.nombre ?? abierto.legajo.nombre} subtitle={data?.dni ? `DNI ${data.dni}` : data ? `Identificador temporal: ${data.identificador_temporal}` : 'Legajo Digital'} />
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data ? <Spinner /> : !error && data && <>
      <div class="mb-4 flex flex-wrap gap-2">
        <Badge tone="blue">Acceso temporal</Badge>
        {!data.dni && <button type="button" class={BTN_SECONDARY} onClick={() => setIdentificar(true)}><Icon name="id-card" class="size-4" />Asignar DNI</button>}
        <button type="button" class={BTN_PRIMARY} onClick={() => setIntervenir(true)}><Icon name="plus" class="size-4" />Nueva intervención</button>
      </div>
      <TabBar label="Secciones del legajo" items={DETALLE_TABS} active={tab} onChange={setTab} />
      {tab === 'ficha' && <FichaDatos legajo={data} token={abierto.token} onSaved={reload} />}
      {tab === 'intervenciones' && <Card title="Intervenciones">
        {!data.intervenciones.length ? <EmptyState title="Sin intervenciones" /> : <Intervenciones items={data.intervenciones} />}
      </Card>}
      {tab === 'documentacion' && <Card title="Documentación"><LegajoArchivos tipo="legajo" referencia={data.id} token={abierto.token} editable onChanged={reload} /></Card>}
      {tab === 'familia' && <GrupoFamiliar abierto={abierto} onNavigate={onNavigate} onChanged={reload} />}
      {tab === 'historial' && <Card title="Historial del legajo">
        <ul class="divide-y divide-slate-100">{data.auditoria.map((a) => <li key={a.id} class="py-2 text-sm"><p class="font-medium">{ACCIONES[a.accion] ?? a.accion}{a.detalle ? ` · ${a.detalle}` : ''}</p><p class="text-xs text-slate-500">{fecha(a.fecha)}{a.integrante_nombre ? ` · ${a.integrante_nombre}` : ''}</p></li>)}</ul>
      </Card>}
      {intervenir && <NuevaIntervencion abierto={abierto} onClose={() => setIntervenir(false)} onDone={() => { setIntervenir(false); reload() }} />}
      {identificar && <AsignarDni abierto={abierto} onClose={() => setIdentificar(false)} onDone={() => { setIdentificar(false); reload() }} />}
    </>}
  </>
}

function GrupoFamiliar({ abierto, onNavigate, onChanged }: { abierto: Abierto; onNavigate(v: Abierto): void; onChanged(): void }) {
  const [busqueda, setBusqueda] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  const lista = useAsync(async () => {
    const r = await supabase.rpc('eoe_grupo_familiar_listar', { p_legajo: abierto.legajo.id, p_token: abierto.token })
    if (r.error) throw r.error
    return r.data as Familiar[]
  })
  const externos = useAsync(async () => {
    const r = await supabase.rpc('eoe_vinculos_legajo', { p_legajo: abierto.legajo.id, p_token: abierto.token })
    if (r.error) throw r.error
    return r.data as VinculoExterno[]
  })
  const familiares = lista.data?.filter((l) => l.vinculado) ?? []
  const consulta = busqueda.trim().toLocaleLowerCase()
  const candidatos = consulta ? (lista.data ?? []).filter((l) => !l.vinculado && `${l.nombre} ${l.dni ?? l.identificador_temporal}`.toLocaleLowerCase().includes(consulta)) : []
  const cambiar = async (l: Familiar, quitar: boolean) => {
    const mensaje = quitar
      ? `${l.nombre} dejará de pertenecer a este grupo familiar.`
      : l.otro_grupo ? `${l.nombre} ya integra otro grupo familiar. Se unirán ambos grupos completos.` : `Se asociará a ${l.nombre} con este grupo familiar.`
    if (!await confirmar(quitar ? 'Desvincular legajo' : 'Asociar legajo', { text: mensaje, ok: quitar ? 'Desvincular' : 'Asociar', danger: quitar })) return
    setBusy(true); setError('')
    const r = await supabase.rpc(quitar ? 'eoe_grupo_familiar_desvincular' : 'eoe_grupo_familiar_asociar', { p_legajo: abierto.legajo.id, p_token: abierto.token, p_otro: l.id })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    toast.ok(quitar ? 'Legajo desvinculado' : 'Legajo asociado'); setBusqueda(''); lista.reload(); onChanged()
  }
  const navegar = async (l: Familiar) => {
    setBusy(true); setError('')
    const r = await supabase.rpc('eoe_grupo_familiar_abrir', { p_legajo: abierto.legajo.id, p_token: abierto.token, p_otro: l.id })
    if (r.error) { if (mounted.current) { setBusy(false); setError(r.error.message) }; return }
    const resultado = r.data as { token?: string; legajo?: Legajo }
    if (!resultado.token || !resultado.legajo) { if (mounted.current) { setBusy(false); setError('No se pudo abrir el legajo familiar.') }; return }
    if (!mounted.current) {
      void cerrarAcceso(resultado.token).catch(() => toast.error('No se pudo cerrar el acceso al legajo en el servidor.'))
      return
    }
    onNavigate({ legajo: resultado.legajo, token: resultado.token, vence: abierto.vence })
  }
  const identificacion = (l: Legajo) => l.dni ? `DNI ${l.dni}` : `Identificador temporal: ${l.identificador_temporal}`
  return <div class="space-y-4">
    <Alert>Solo se pueden asociar legajos de esta escuela. Cada apertura queda registrada y el acceso conserva el vencimiento del primer PIN. Si un legajo se transfiere, se desvincula del grupo.</Alert>
    {(error || lista.error) && <Alert tone="error">{error || lista.error}</Alert>}
    {lista.loading && !lista.data ? <Spinner /> : !lista.error && <>
      <Card title="Legajos del grupo familiar">
        {!familiares.length ? <EmptyState title="Sin legajos asociados" text="Buscá otro legajo para formar un grupo familiar." /> : <div class="space-y-3">{familiares.map((l) => <div key={l.id} class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
          <div class="min-w-0"><p class="font-semibold">{l.nombre}</p><p class="break-all text-sm text-slate-500">{identificacion(l)}</p></div>
          <div class="flex flex-wrap gap-2"><button type="button" disabled={busy} class={BTN_SECONDARY} onClick={() => cambiar(l, true)}><Icon name="x" class="size-4" />Desvincular</button><button type="button" disabled={busy} class={BTN_PRIMARY} onClick={() => navegar(l)}><Icon name="eye" class="size-4" />Abrir legajo</button></div>
        </div>)}</div>}
      </Card>
      {!!externos.data?.length && <Card title="Vinculados en otras escuelas">
        <div class="space-y-3">{externos.data.map((v) => <div key={v.id} class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
          <div class="min-w-0"><p class="font-semibold">{v.nombre}</p><p class="break-all text-sm text-slate-500">{identificacion(v)} · Escuela {v.escuela_nombre}</p></div>
          {v.con_lectura ? <Badge tone="green">Lectura habilitada en Legajos Compartidos</Badge> : <Badge>Solo vínculo</Badge>}
        </div>)}</div>
      </Card>}
      <Card title="Asociar otro legajo">
        <input class={FIELD} type="search" aria-label="Buscar legajo para asociar" placeholder="Buscar por nombre, DNI o identificador" value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} />
        {consulta && <div class="mt-3 space-y-2">{!candidatos.length ? <p class="text-sm text-slate-500">No se encontraron otros legajos.</p> : candidatos.map((l) => <div key={l.id} class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
          <div class="min-w-0"><p class="font-semibold">{l.nombre}</p><p class="break-all text-sm text-slate-500">{identificacion(l)}</p>{l.otro_grupo && <Badge tone="amber">Ya pertenece a otro grupo</Badge>}</div>
          <button type="button" disabled={busy} class={BTN_SECONDARY} onClick={() => cambiar(l, false)}><Icon name="plus" class="size-4" />Asociar</button>
        </div>)}</div>}
      </Card>
    </>}
  </div>
}

function AsignarDni({ abierto, onClose, onDone }: { abierto: Abierto; onClose(): void; onDone(): void }) {
  const [dni, setDni] = useState(''), [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const guardar = async (e: Event) => {
    e.preventDefault(); setBusy(true); setError('')
    const r = await supabase.rpc('eoe_legajo_identificar', { p_legajo: abierto.legajo.id, p_token: abierto.token, p_dni: dni })
    if (r.error) { setBusy(false); return setError(r.error.message) }
    try {
      await sincronizarCarpetaLegajo(abierto.legajo.id, abierto.token)
      toast.ok('DNI asignado')
    } catch {
      toast.error('El DNI se asignó, pero no se pudo actualizar la carpeta en Drive. Volvé a intentar desde Documentación.')
    } finally { setBusy(false); onDone() }
  }
  return <Modal title="Asignar DNI" onClose={onClose}><form class="space-y-4" onSubmit={guardar}>
    {error && <Alert tone="error">{error}</Alert>}
    <Lbl label="DNI del estudiante"><input class={FIELD} required inputMode="numeric" pattern="[0-9]{6,9}" maxLength={9} value={dni} onInput={(e) => setDni(e.currentTarget.value)} /></Lbl>
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}><Icon name="x" class="size-4" />Cancelar</button><button class={BTN_PRIMARY} disabled={busy}><Icon name="check" class="size-4" />Asignar</button></div>
  </form></Modal>
}

function NuevaIntervencion({ abierto, onClose, onDone }: { abierto: Abierto; onClose(): void; onDone(): void }) {
  const [dia, setDia] = useState(''), [texto, setTexto] = useState(''), [firmar, setFirmar] = useState(false)
  const [error, setError] = useState('')
  if (firmar) return <ValidarPin titulo="Firmar intervención" onClose={() => setFirmar(false)} onSubmit={async (integrante, pin) => {
    const r = await supabase.rpc('eoe_legajo_intervenir', { p_legajo: abierto.legajo.id, p_token: abierto.token, p_fecha: dia, p_texto: texto, p_integrante: integrante, p_pin: pin })
    if (r.error) throw new Error(r.error.message)
    if (r.data) throw new Error(String(r.data))
    toast.ok('Intervención firmada'); onDone()
  }} />
  return <Modal title="Nueva intervención" onClose={onClose}><form class="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!texto.trim()) return setError('Completá la intervención.'); setFirmar(true) }}>
    {error && <Alert tone="error">{error}</Alert>}
    <Lbl label="Fecha"><input class={FIELD} type="date" required value={dia} onInput={(e) => setDia(e.currentTarget.value)} /></Lbl>
    <Lbl label="Intervención"><textarea class={`${FIELD} min-h-32 py-2`} required maxLength={20000} value={texto} onInput={(e) => setTexto(e.currentTarget.value)} /></Lbl>
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}><Icon name="x" class="size-4" />Cancelar</button><button class={BTN_PRIMARY}><Icon name="document-seal" class="size-4" />Firmar con PIN</button></div>
  </form></Modal>
}

function Intervenciones({ items }: { items: Intervencion[] }) {
  return <ul class="divide-y divide-slate-100">{items.map((i) => <li key={i.id} class="py-3"><p class="text-sm font-semibold">{fechaDia(i.fecha)} · {i.firmante_nombre}</p><p class="mt-2 whitespace-pre-wrap text-sm text-slate-700">{i.texto}</p><p class="mt-2 text-xs text-slate-500">Firmada el {fecha(i.firmado_en)}</p></li>)}</ul>
}

const SI_NO = (v: boolean) => v ? 'Sí' : 'No'
const FICHA_VACIA: Ficha = {
  fecha_nacimiento: null, nacionalidad: null, lugar_nacimiento: null, genero: null, domicilio: null, telefono: null, email: null, condicion_escolar: null,
  tiene_ppi: false, matricula_compartida: false, perimetral: false, perimetral_vencimiento: null, perimetral_autorizados: null, servicio_local: false, judicializado: false,
}
const CONDICIONES = ['Vinculado', 'En Riesgo de Desvinculación', 'Desvinculado']

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  return <div><dt class="text-xs uppercase text-slate-500">{etiqueta}</dt><dd class="break-words text-sm">{valor || <span class="text-slate-400">Sin dato</span>}</dd></div>
}

function FichaLectura({ legajo, ficha }: { legajo: Legajo; ficha: Ficha | null }) {
  const f = ficha ?? FICHA_VACIA
  return <dl class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    <Dato etiqueta="Nombre y apellido" valor={legajo.nombre} />
    <Dato etiqueta="DNI" valor={legajo.dni} />
    <Dato etiqueta="Fecha de nacimiento" valor={f.fecha_nacimiento ? fechaDia(f.fecha_nacimiento) : null} />
    <Dato etiqueta="Nacionalidad" valor={f.nacionalidad} />
    <Dato etiqueta="Lugar de nacimiento" valor={f.lugar_nacimiento} />
    <Dato etiqueta="Género autopercibido" valor={f.genero} />
    <Dato etiqueta="Domicilio real" valor={f.domicilio} />
    <Dato etiqueta="Teléfono" valor={f.telefono} />
    <Dato etiqueta="Email" valor={f.email} />
    <Dato etiqueta="Condición escolar" valor={f.condicion_escolar} />
    <Dato etiqueta="Tiene PPI" valor={SI_NO(f.tiene_ppi)} />
    <Dato etiqueta="Matrícula compartida (Educación Especial y Común)" valor={SI_NO(f.matricula_compartida)} />
    <Dato etiqueta="Posee perimetral" valor={f.perimetral ? `Sí · vence ${f.perimetral_vencimiento ? fechaDia(f.perimetral_vencimiento) : 'sin fecha'}` : 'No'} />
    {f.perimetral && <Dato etiqueta="Personas autorizadas a retirar" valor={f.perimetral_autorizados} />}
    <Dato etiqueta="Presentación en el Servicio Local" valor={SI_NO(f.servicio_local)} />
    <Dato etiqueta="Judicializado" valor={SI_NO(f.judicializado)} />
  </dl>
}

function Interruptor({ etiqueta, valor, onChange }: { etiqueta: string; valor: boolean; onChange(v: boolean): void }) {
  return <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" role="switch" class="size-5" checked={valor} onChange={(e) => onChange(e.currentTarget.checked)} />{etiqueta}</label>
}

function FichaDatos({ legajo, token, onSaved }: { legajo: Detalle; token: string; onSaved(): void }) {
  const [editando, setEditando] = useState(false)
  const [f, setF] = useState<Ficha>(legajo.ficha ?? FICHA_VACIA)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const campo = <K extends keyof Ficha>(k: K, v: Ficha[K]) => setF((a) => ({ ...a, [k]: v }))
  const texto = (k: 'lugar_nacimiento' | 'genero' | 'domicilio' | 'telefono' | 'email', etiqueta: string, max: number, tipo = 'text') =>
    <Lbl label={etiqueta}><input class={FIELD} type={tipo} maxLength={max} value={f[k] ?? ''} onInput={(e) => campo(k, e.currentTarget.value)} /></Lbl>
  const guardar = async (e: Event) => {
    e.preventDefault(); setBusy(true); setError('')
    const r = await supabase.rpc('eoe_legajo_ficha_guardar', { p_legajo: legajo.id, p_token: token, p_datos: f })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    toast.ok('Ficha guardada'); setEditando(false); onSaved()
  }
  if (!editando) return <Card title="Ficha de datos" action={<button type="button" class={BTN_SECONDARY} onClick={() => { setF(legajo.ficha ?? FICHA_VACIA); setEditando(true) }}><Icon name="edit" class="size-4" />Editar</button>}>
    <FichaLectura legajo={legajo} ficha={legajo.ficha} />
  </Card>
  return <Card title="Editar ficha de datos"><form class="space-y-4" onSubmit={guardar}>
    {error && <Alert tone="error">{error}</Alert>}
    <p class="text-sm text-slate-500">El nombre y el DNI se gestionan desde el legajo.</p>
    <div class="grid gap-4 sm:grid-cols-2">
      <Lbl label="Fecha de nacimiento"><input class={FIELD} type="date" max={new Date().toISOString().slice(0, 10)} value={f.fecha_nacimiento ?? ''} onInput={(e) => campo('fecha_nacimiento', e.currentTarget.value || null)} /></Lbl>
      <Lbl label="Nacionalidad"><select class={FIELD} value={f.nacionalidad ?? ''} onChange={(e) => campo('nacionalidad', e.currentTarget.value || null)}><option value="">Sin dato</option><option>Argentino</option><option>Extranjero</option></select></Lbl>
      {texto('lugar_nacimiento', 'Lugar de nacimiento', 200)}
      {texto('genero', 'Género autopercibido', 100)}
      {texto('domicilio', 'Domicilio real', 300)}
      {texto('telefono', 'Teléfono', 40, 'tel')}
      {texto('email', 'Email', 200, 'email')}
      <Lbl label="Condición escolar"><select class={FIELD} value={f.condicion_escolar ?? ''} onChange={(e) => campo('condicion_escolar', e.currentTarget.value || null)}><option value="">Sin dato</option>{CONDICIONES.map((c) => <option key={c}>{c}</option>)}</select></Lbl>
    </div>
    <div class="grid gap-1 sm:grid-cols-2">
      <Interruptor etiqueta="Tiene PPI" valor={f.tiene_ppi} onChange={(v) => campo('tiene_ppi', v)} />
      <Interruptor etiqueta="Matrícula compartida entre Educación Especial y Común" valor={f.matricula_compartida} onChange={(v) => campo('matricula_compartida', v)} />
      <Interruptor etiqueta="Posee perimetral" valor={f.perimetral} onChange={(v) => setF((a) => ({ ...a, perimetral: v, ...(v ? {} : { perimetral_vencimiento: null, perimetral_autorizados: null }) }))} />
      <Interruptor etiqueta="Presentación en el Servicio Local" valor={f.servicio_local} onChange={(v) => campo('servicio_local', v)} />
      <Interruptor etiqueta="Judicializado" valor={f.judicializado} onChange={(v) => campo('judicializado', v)} />
    </div>
    {f.perimetral && <div class="grid gap-4 sm:grid-cols-2">
      <Lbl label="Fecha de vencimiento de la perimetral"><input class={FIELD} type="date" value={f.perimetral_vencimiento ?? ''} onInput={(e) => campo('perimetral_vencimiento', e.currentTarget.value || null)} /></Lbl>
      <Lbl label="Personas autorizadas a retirar"><textarea class={`${FIELD} min-h-20 py-2`} maxLength={500} value={f.perimetral_autorizados ?? ''} onInput={(e) => campo('perimetral_autorizados', e.currentTarget.value || null)} /></Lbl>
    </div>}
    <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={() => setEditando(false)}><Icon name="x" class="size-4" />Cancelar</button><button class={BTN_PRIMARY} disabled={busy}><Icon name="check" class="size-4" />Guardar</button></div>
  </form></Card>
}

function Compartidos({ onOpen }: { onOpen(v: Abierto): void }) {
  const [abrir, setAbrir] = useState<Compartido | null>(null), [busqueda, setBusqueda] = useState('')
  const { data, error, loading } = useAsync(async () => {
    const r = await supabase.rpc('eoe_compartidos_listar')
    if (r.error) throw r.error
    return r.data as Compartido[]
  })
  const filtrados = (data ?? []).filter((l) => `${l.nombre} ${l.dni ?? ''} ${l.escuela}`.toLocaleLowerCase().includes(busqueda.trim().toLocaleLowerCase()))
  return <div class="mt-4 space-y-3">
    <Alert>Son legajos de otras escuelas que te autorizaron a leer. No se pueden modificar y cada apertura queda registrada en el historial de la escuela titular. La escuela puede retirar el acceso en cualquier momento.</Alert>
    <input class={FIELD} type="search" aria-label="Buscar legajo compartido" placeholder="Buscar por nombre, DNI o escuela" value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} />
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data ? <Spinner /> : !filtrados.length && !error ? <Card><EmptyState title="Sin legajos compartidos" text="Pedí acceso desde Buscar Trayectoria." /></Card> : filtrados.map((l) => <Card key={l.id}><div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0"><p class="font-semibold">{l.nombre}</p><p class="break-all text-sm text-slate-500">{l.dni ? `DNI ${l.dni}` : `Identificador temporal: ${l.identificador_temporal}`} · Escuela {l.escuela}</p></div>
      <button type="button" class={BTN_SECONDARY} onClick={() => setAbrir(l)}><Icon name="lock" class="size-4" />Abrir con PIN</button>
    </div></Card>)}
    {abrir && <ValidarPin titulo={`Abrir legajo compartido · ${abrir.nombre}`} onClose={() => setAbrir(null)} onSubmit={async (integrante, pin) => {
      const r = await supabase.rpc('eoe_compartido_abrir', { p_legajo: abrir.id, p_integrante: integrante, p_pin: pin })
      if (r.error) throw new Error(r.error.message)
      const respuesta = r.data as { error?: string; token?: string }
      if (respuesta.error) throw new Error(respuesta.error)
      if (!respuesta.token) throw new Error('No se pudo abrir el legajo.')
      onOpen({ legajo: abrir, token: respuesta.token, vence: Date.now() + 15 * 60 * 1000 }); setAbrir(null)
    }} />}
  </div>
}

function VistaCompartido({ abierto, onClose }: { abierto: Abierto; onClose(): void }) {
  const [vencido, setVencido] = useState(false), [tab, setTab] = useState('ficha'), [cerrando, setCerrando] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVencido(true), Math.max(0, abierto.vence - Date.now()))
    return () => clearTimeout(timer)
  }, [abierto.vence])
  const cerrar = async () => {
    setCerrando(true)
    try { await cerrarAcceso(abierto.token) } catch { toast.error('No se pudo cerrar el acceso en el servidor; vencerá automáticamente.') }
    onClose()
  }
  const { data, error, loading } = useAsync(async () => {
    const r = await supabase.rpc('eoe_compartido_detalle', { p_legajo: abierto.legajo.id, p_token: abierto.token })
    if (r.error) throw r.error
    return r.data as DetalleCompartido
  })
  if (vencido) return <><button type="button" disabled={cerrando} class={`${BTN_SECONDARY} mb-3`} onClick={cerrar}><Icon name="chevl" class="size-4" />Volver</button><Alert tone="warning">El acceso venció. Abrí el legajo nuevamente con tu PIN.</Alert></>
  return <>
    <button type="button" disabled={cerrando} class={`${BTN_SECONDARY} mb-3`} onClick={cerrar}><Icon name="chevl" class="size-4" />Cerrar legajo</button>
    <PageHeader title={data?.nombre ?? abierto.legajo.nombre} subtitle={data ? `${data.dni ? `DNI ${data.dni}` : `Identificador temporal: ${data.identificador_temporal}`} · Escuela ${data.escuela}` : 'Legajo compartido'} />
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data ? <Spinner /> : !error && data && <>
      <div class="mb-4 flex flex-wrap gap-2"><Badge tone="blue">Acceso temporal</Badge><Badge tone="amber">Solo lectura</Badge></div>
      <TabBar label="Secciones del legajo compartido" items={COMPARTIDO_TABS} active={tab} onChange={setTab} />
      {tab === 'ficha' && <Card title="Ficha de datos"><FichaLectura legajo={data} ficha={data.ficha} /></Card>}
      {tab === 'intervenciones' && <Card title="Intervenciones">{!data.intervenciones.length ? <EmptyState title="Sin intervenciones" /> : <Intervenciones items={data.intervenciones} />}</Card>}
      {tab === 'documentacion' && <Card title="Documentación"><LegajoArchivos tipo="legajo" referencia={data.id} token={abierto.token} editable={false} permitirNueva={false} /></Card>}
    </>}
  </>
}
