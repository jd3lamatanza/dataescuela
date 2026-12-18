import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { mensaje } from './estadisticaDatos'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, Card, confirmar, EmptyState, FIELD, Lbl, Modal, PageHeader, RowMenu, Spinner, TabBar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'

interface DatosEmail {
  salidas_destino: string
  sistema_remitente: string
  respuesta: string
  nombre_remitente: string
}

const TABS: TabItem[] = [
  { id: 'email', label: 'Email', icon: 'settings', color: 'sky' },
  { id: 'correos-sad', label: 'Correos de SAD 1 y 2', icon: 'mail', color: 'cyan' },
  { id: 'actas', label: 'Membrete de actas', icon: 'book', color: 'violet' },
  { id: 'gemini', label: 'API Gemini', icon: 'star', color: 'emerald' },
  { id: 'pin', label: 'PIN de labores', icon: 'shield', color: 'amber' },
]

const MODELOS_GEMINI = [
  ['gemini-flash-latest', 'Gemini Flash (actual)'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'],
  ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen'],
  ['gemini-4-neon', 'Gemini 4 Neon'],
  ['gemini-4-carbon', 'Gemini 4 Carbon'],
]

async function cargar() {
  const { data, error } = await supabase.from('configuracion_email').select('salidas_destino,sistema_remitente,respuesta,nombre_remitente').eq('id', true).maybeSingle()
  if (error) throw error
  return data as DatosEmail | null
}

export function Configuracion() {
  const [tab, setTab] = useState('email')
  const { data, error, loading, reload } = useAsync(async () => ({ valor: await cargar() }), [])
  return <>
    <PageHeader title="Configuración" subtitle="Parámetros generales del sistema" />
    <TabBar label="Configuración" items={TABS} active={tab} onChange={setTab} />
    {tab === 'email' ? <>
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? <Spinner /> : data && <Formulario key={JSON.stringify(data.valor)} inicial={data.valor} onGuardado={reload} />}
    </> : tab === 'correos-sad' ? <CorreosSad /> : tab === 'actas' ? <Membrete /> : tab === 'pin' ? <PinLabores /> : <Gemini />}
  </>
}

interface CorreoSad { id: string; sad: 1 | 2; nombre: string; email: string }

function CorreosSad() {
  const [editando, setEditando] = useState<CorreoSad | 'nuevo' | null>(null)
  const [eliminando, setEliminando] = useState(false)
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.from('correos_sad').select('id,sad,nombre,email').order('sad').order('nombre').order('id')
    if (r.error) throw r.error
    return r.data as CorreoSad[]
  }, [])
  const eliminar = async (correo: CorreoSad) => {
    if (!(await confirmar('Eliminar correo', { text: `Se eliminará ${correo.nombre} (${correo.email}) de SAD ${correo.sad}.`, ok: 'Eliminar', danger: true }))) return
    setEliminando(true)
    try {
      const { data: borrado, error: err } = await supabase.from('correos_sad').delete().eq('id', correo.id).select('id').maybeSingle()
      if (err) throw err
      if (!borrado) throw new Error('El contacto ya no existe o no tenés permiso para eliminarlo.')
      toast.ok('Correo eliminado'); reload()
    } catch (err) { toast.error(mensaje(err)) }
    finally { setEliminando(false) }
  }
  return <>
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-slate-600">Contactos de correo de SAD 1 y SAD 2.</p>
      <button type="button" class={BTN_PRIMARY} onClick={() => setEditando('nuevo')}><Icon name="plus" />Agregar correo</button>
    </div>
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data ? <Spinner /> : data && <div class="grid gap-3 lg:grid-cols-2">
      {([1, 2] as const).map((sad) => {
        const filas = data.filter((c) => c.sad === sad)
        return <Card key={sad} title={`SAD ${sad}`}>
          {!filas.length ? <EmptyState title="Sin correos" text="Todavía no hay contactos para esta SAD." /> :
            <ul class="-my-4 divide-y divide-slate-200">{filas.map((c) => <li key={c.id} class="flex items-center justify-between gap-3 py-3">
              <div class="min-w-0"><p class="break-words font-medium">{c.nombre}</p><p class="break-all text-sm text-slate-600">{c.email}</p></div>
              <RowMenu flotante items={[
                { label: 'Editar', onClick: () => setEditando(c) },
                { label: 'Eliminar', danger: true, hidden: eliminando, onClick: () => void eliminar(c) },
              ]} />
            </li>)}</ul>}
        </Card>
      })}
    </div>}
    {editando && <FormularioCorreoSad correo={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)} onGuardado={() => { setEditando(null); reload() }} />}
  </>
}

function FormularioCorreoSad({ correo, onClose, onGuardado }: { correo: CorreoSad | null; onClose(): void; onGuardado(): void }) {
  const [sad, setSad] = useState<1 | 2>(correo?.sad ?? 1)
  const [nombre, setNombre] = useState(correo?.nombre ?? '')
  const [email, setEmail] = useState(correo?.email ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const guardar = async (e: Event) => {
    e.preventDefault(); setError('')
    const valores = { sad, nombre: nombre.trim(), email: email.trim() }
    if (!valores.nombre || /[\x00-\x1f\x7f<>]/.test(valores.nombre)) { setError('Ingresá un nombre válido.'); return }
    setGuardando(true)
    try {
      const consulta = correo
        ? supabase.from('correos_sad').update(valores).eq('id', correo.id)
        : supabase.from('correos_sad').insert(valores)
      const { data, error: err } = await consulta.select('id').maybeSingle()
      if (err) throw err
      if (!data) throw new Error('El contacto ya no existe o no tenés permiso para guardarlo.')
      toast.ok(correo ? 'Correo actualizado' : 'Correo agregado')
      onGuardado()
    } catch (err) { setError(mensaje(err)) }
    finally { setGuardando(false) }
  }
  return <Modal title={correo ? 'Editar correo' : 'Agregar correo'} onClose={onClose}>
    <form class="space-y-4" onSubmit={guardar}>
      {error && <Alert tone="error">{error}</Alert>}
      <Lbl label="SAD"><select class={FIELD} value={sad} disabled={guardando} onChange={(e) => setSad(e.currentTarget.value === '2' ? 2 : 1)}><option value="1">SAD 1</option><option value="2">SAD 2</option></select></Lbl>
      <Lbl label="Nombre"><input class={FIELD} required maxLength={120} value={nombre} disabled={guardando} onInput={(e) => setNombre(e.currentTarget.value)} /></Lbl>
      <Lbl label="Correo electrónico"><input class={FIELD} type="email" required maxLength={254} value={email} disabled={guardando} onInput={(e) => setEmail(e.currentTarget.value)} /></Lbl>
      <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} disabled={guardando} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button></div>
    </form>
  </Modal>
}

function PinLabores() {
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.rpc('labor_pin_configurado')
    if (r.error) throw r.error
    return r.data === true
  }, [])
  const [anterior, setAnterior] = useState('')
  const [nuevo, setNuevo] = useState('')
  const [repetir, setRepetir] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
  if (error) return <Alert tone="error">{error}</Alert>
  if (loading && data === undefined) return <Spinner />
  const guardar = async (e: Event) => {
    e.preventDefault(); setErr('')
    if (nuevo !== repetir) return setErr('Los PIN nuevos no coinciden.')
    setGuardando(true)
    const r = await supabase.rpc('labor_pin_guardar', { p_nuevo: nuevo, p_anterior: data ? anterior : null })
    setGuardando(false)
    if (r.error) return setErr(r.error.message)
    if (r.data) { setAnterior(''); return setErr(String(r.data)) }
    setAnterior(''); setNuevo(''); setRepetir('')
    toast.ok('PIN guardado'); reload()
  }
  return <Card title="PIN de labores" class="max-w-xl">
    <p class="mb-4 text-sm text-slate-600">Este PIN se solicita para cambiar el estado de una labor. {data ? 'Ya hay un PIN configurado; para cambiarlo ingresá el actual.' : 'Todavía no hay un PIN configurado: hasta que lo definas no se podrá cambiar el estado de las labores.'} Se guarda cifrado y no se vuelve a mostrar.</p>
    <form onSubmit={guardar} class="space-y-4">
      {err && <Alert tone="error">{err}</Alert>}
      {data && <Lbl label="PIN actual"><input class={FIELD} type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,8}" maxLength={8} required value={anterior} onInput={(e) => setAnterior(e.currentTarget.value)} /></Lbl>}
      <Lbl label="PIN nuevo (4 a 8 números)"><input class={FIELD} type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4,8}" maxLength={8} required value={nuevo} onInput={(e) => setNuevo(e.currentTarget.value)} /></Lbl>
      <Lbl label="Repetir PIN nuevo"><input class={FIELD} type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4,8}" maxLength={8} required value={repetir} onInput={(e) => setRepetir(e.currentTarget.value)} /></Lbl>
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={guardando}>{guardando ? 'Guardando…' : data ? 'Cambiar PIN' : 'Definir PIN'}</button></div>
    </form>
  </Card>
}

function Gemini() {
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.rpc('gemini_config_obtener')
    if (r.error) throw r.error
    if (typeof r.data?.prompt !== 'string' || typeof r.data?.modelo !== 'string' || typeof r.data?.clave_configurada !== 'boolean') throw new Error('Respuesta inválida al consultar la configuración.')
    return { prompt: r.data.prompt as string, modelo: r.data.modelo as string, configurada: r.data.clave_configurada as boolean }
  }, [])
  if (error) return <Alert tone="error">{error}</Alert>
  if (loading || !data) return <Spinner />
  return <FormularioGemini key={JSON.stringify(data)} inicial={data.prompt} modeloInicial={data.modelo} configurada={data.configurada} onGuardado={reload} />
}

function FormularioGemini({ inicial, modeloInicial, configurada, onGuardado }: { inicial: string; modeloInicial: string; configurada: boolean; onGuardado(): void }) {
  const [prompt, setPrompt] = useState(inicial)
  const [modelo, setModelo] = useState(modeloInicial)
  const [clave, setClave] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const guardar = async (e: Event) => {
    e.preventDefault(); setError(''); setGuardando(true)
    try {
      const { error: err } = await supabase.rpc('gemini_config_guardar', { p_prompt: prompt.trim(), p_clave: clave.trim() || null, p_modelo: modelo })
      if (err) throw err
      setClave('')
      toast.ok('Configuración de Gemini guardada')
      onGuardado()
    } catch (err) {
      if (err && typeof err === 'object' && 'message' in err && err.message === 'Clave de API inválida') {
        setError('La clave tiene un formato inválido. Pegá únicamente la clave, sin espacios ni comillas.')
      } else {
        setError('No se pudo guardar la configuración de Gemini. Intentá nuevamente.')
      }
    }
    finally { setGuardando(false) }
  }
  return <Card title="API Gemini" class="max-w-3xl">
    <div class="mb-4 space-y-2 text-sm text-slate-600">
      <p>El asistente utiliza la API de Google Gemini para redactar el cuerpo de las actas.</p>
      <p>{configurada ? 'Hay una clave configurada. Dejá el campo vacío para conservarla.' : 'Todavía no hay una clave configurada.'} La clave se guarda cifrada y no se vuelve a mostrar.</p>
    </div>
    <form onSubmit={guardar} class="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Lbl label={configurada ? 'Reemplazar clave API' : 'Clave API'}><input class={FIELD} type="password" autoComplete="new-password" maxLength={512} value={clave} disabled={guardando} onInput={(e) => setClave(e.currentTarget.value)} /></Lbl>
      <Lbl label="Modelo"><select class={FIELD} value={modelo} disabled={guardando} onChange={(e) => setModelo(e.currentTarget.value)}>
        {!MODELOS_GEMINI.some(([id]) => id === modelo) && <option value={modelo}>{modelo}</option>}
        {MODELOS_GEMINI.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
      </select></Lbl>
      <p class="text-sm text-slate-500">La disponibilidad, la cuota y el costo dependen del modelo y del proyecto de Google.</p>
      <Lbl label="Personalización del prompt"><textarea class={FIELD} rows={6} value={prompt} disabled={guardando} onInput={(e) => setPrompt(e.currentTarget.value)} /></Lbl>
      <p class="text-sm text-slate-500">Indicá el estilo o las pautas de redacción. Estas instrucciones se enviarán junto con el resumen que escriba el inspector.</p>
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar configuración'}</button></div>
    </form>
  </Card>
}

function Membrete() {
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.from('actas_configuracion').select('membrete').eq('id', true).maybeSingle()
    if (r.error) throw r.error
    return { membrete: r.data?.membrete ?? '' }
  }, [])
  if (error) return <Alert tone="error">{error}</Alert>
  if (loading || !data) return <Spinner />
  return <FormularioMembrete key={data.membrete} inicial={data.membrete} onGuardado={reload} />
}

function FormularioMembrete({ inicial, onGuardado }: { inicial: string; onGuardado(): void }) {
  const [membrete, setMembrete] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const guardar = async (e: Event) => {
    e.preventDefault()
    setError(''); setGuardando(true)
    try {
      const { error: err } = await supabase.from('actas_configuracion').upsert({ id: true, membrete: membrete.trim(), updated_at: new Date().toISOString() })
      if (err) throw err
      toast.ok('Membrete guardado')
      onGuardado()
    } catch (err) { setError(mensaje(err)) }
    finally { setGuardando(false) }
  }
  return <Card title="Membrete de actas" class="max-w-3xl">
    <p class="mb-4 text-sm text-slate-600">El texto se mostrará en las actas de los inspectores. Dejalo vacío para no mostrar membrete.</p>
    <form onSubmit={guardar} class="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Lbl label="Membrete"><textarea class={FIELD} rows={5} maxLength={4000} value={membrete} disabled={guardando} onInput={(e) => setMembrete(e.currentTarget.value)} /></Lbl>
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar membrete'}</button></div>
    </form>
  </Card>
}

function Formulario({ inicial, onGuardado }: { inicial: DatosEmail | null; onGuardado(): void }) {
  const [f, setF] = useState<DatosEmail>(inicial ?? { salidas_destino: '', sistema_remitente: '', respuesta: '', nombre_remitente: '' })
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const cambiar = (k: keyof DatosEmail) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })
  const guardar = async (e: Event) => {
    e.preventDefault()
    setError('')
    const valores: DatosEmail = { salidas_destino: f.salidas_destino.trim(), sistema_remitente: f.sistema_remitente.trim(), respuesta: f.respuesta.trim(), nombre_remitente: f.nombre_remitente.trim() }
    if (/[\x00-\x1f\x7f<>]/.test(valores.nombre_remitente)) { setError('El nombre del remitente contiene caracteres no permitidos.'); return }
    setGuardando(true)
    try {
      const { error: err } = await supabase.from('configuracion_email').upsert({ id: true, ...valores, updated_at: new Date().toISOString() })
      if (err) throw err
      toast.ok('Configuración de email guardada')
      onGuardado()
    } catch (err) { setError(mensaje(err)) }
    finally { setGuardando(false) }
  }
  return <Card title="Email" class="max-w-3xl">
    <p class="mb-4 text-sm text-slate-600">Estas direcciones se usan para los correos de salidas educativas, recuperación de acceso y disposiciones a SAD. La dirección del sistema debe ser la cuenta SMTP configurada o un alias autorizado en Gmail; este formulario no modifica las credenciales SMTP.</p>
    {!inicial && <div class="mb-4"><Alert tone="info">Aún no se guardó una configuración. Hasta entonces se usan las direcciones configuradas previamente en el servidor.</Alert></div>}
    <form onSubmit={guardar} class="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Lbl label="Bandeja entrante de salidas educativas"><input class={FIELD} type="email" required maxLength={254} value={f.salidas_destino} onInput={cambiar('salidas_destino')} /></Lbl>
      <Lbl label="Bandeja de sistema (remitente)"><input class={FIELD} type="email" required maxLength={254} value={f.sistema_remitente} onInput={cambiar('sistema_remitente')} /></Lbl>
      <Lbl label="Dirección de respuesta predeterminada"><input class={FIELD} type="email" required maxLength={254} value={f.respuesta} onInput={cambiar('respuesta')} /></Lbl>
      <Lbl label="Nombre del remitente"><input class={FIELD} required maxLength={120} value={f.nombre_remitente} onInput={cambiar('nombre_remitente')} /></Lbl>
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar configuración'}</button></div>
    </form>
  </Card>
}
