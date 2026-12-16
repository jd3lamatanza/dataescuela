import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync, useDebounced } from '../lib/hooks'
import { cargarEscuelas, descargarConstancia, escuelasParaRegistro, fechaEvento, linkEvento, personaVacia, registrarManual, type DatosPersona, type Evento, type Persona, type Progreso } from '../lib/acreditacion'
import { escuelasYCargos, estadoConstancia, tablaAcreditados } from '../lib/acreditacionListado'
import { crearAficheAcreditacion } from '../lib/acreditacionAfiche'
import { buildListadoXlsx } from '../lib/escuelasListado'
import { buildPdf } from '../lib/export'
import { descargar, XLSX_MIME } from '../lib/download'
import { BRAND } from '../modules'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, Pager, Spinner, confirmar, toast } from '../ui/kit'
import { Icon, type IconKey } from '../ui/Icon'
import { CamposAcreditacion } from './RegistroAcreditacion'
import { useAuth } from '../lib/auth'
import { go, useRoute } from '../lib/router'
import { AcreditacionEscolar } from './AcreditacionEscolar'
import type { Escuela } from '../lib/escuelaEtiqueta'
import type { EscuelaCargo } from '../lib/acreditacionTipos'

const errorText = (e: unknown) => e instanceof Error ? e.message : typeof e === 'object' && e !== null && 'message' in e ? String(e.message) : 'No se pudo completar la operación.'
const datosEvento = () => ({ nombre: '', lugar: '', fecha: '', hora_inicio: '', hora_fin: '', descripcion: '' })
const ICON_BUTTON = 'inline-flex size-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50'

function AccionIcono({ icon, label, onClick, disabled = false, danger = false }: { icon: IconKey; label: string; onClick(): void; disabled?: boolean; danger?: boolean }) {
  return <button type="button" class={`${ICON_BUTTON} ${danger ? 'hover:border-red-300 hover:bg-red-50 hover:text-red-700' : ''}`} aria-label={label} title={label} disabled={disabled} onClick={onClick}><Icon name={icon} /></button>
}

async function eventos(): Promise<Evento[]> {
  const { data, error } = await supabase.from('acreditacion_eventos').select('id,nombre,lugar,fecha,hora_inicio,hora_fin,descripcion,estado,firmas_configuradas,autor_id').order('fecha', { ascending: false })
  if (error) throw error
  return data as Evento[]
}

export function Acreditacion() {
  const { user } = useAuth()
  if (!user) return null
  return user.role === 'escolar' ? <AcreditacionEscolar /> : <AcreditacionDistrital areal={user.role === 'areal'} usuario={user.id} />
}

const BASE = '/acreditacion'
const ESTADOS = { pendiente: { texto: 'Sin iniciar', tone: 'amber', icon: 'clock' }, activo: { texto: 'Acreditación activa', tone: 'green', icon: 'check' }, finalizado: { texto: 'Finalizado', tone: 'slate', icon: 'lock' } } as const
const ORDEN_ESTADO = { activo: 0, pendiente: 1, finalizado: 2 } as const
type Orden = 'fecha' | 'nombre' | 'estado' | 'autor'
interface Filtros { q: string; estado: string; autor: string; orden: Orden; desc: boolean; pagina: number }
const FILTROS_INICIALES: Filtros = { q: '', estado: '', autor: '', orden: 'fecha', desc: true, pagina: 1 }
const POR_PAGINA = 8
const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function AcreditacionDistrital({ areal, usuario }: { areal: boolean; usuario: string }) {
  const { params } = useRoute()
  const [firmasVersion, setFirmasVersion] = useState(0)
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIALES)
  const { data, error, loading, reload } = useAsync(eventos, [])
  const autores = useAsync(async () => {
    const r = await supabase.rpc('acreditacion_autores')
    if (r.error) throw r.error
    return new Map((r.data as { id: string; nombre: string }[]).map((a) => [a.id, a.nombre]))
  }, [])
  const firmas = useAsync(() => areal ? listarFirmas() : Promise.resolve([]), [areal, firmasVersion])
  const vista = params.get('v') ?? ''
  const evento = data?.find((e) => e.id === params.get('ev'))
  const volver = () => go(BASE)
  const nombreAutor = (e: Evento) => (e.autor_id ? autores.data?.get(e.autor_id) : null) ?? 'Jefatura Distrital'

  if (vista === 'firmas') return <>
    <BotonVolver onClick={volver} />
    <PageHeader title="Firmas digitales" subtitle="Imágenes que se usan en las constancias de los eventos" />
    <Firmas areal={areal} onChange={() => setFirmasVersion((v) => v + 1)} />
  </>
  if ((vista === 'acreditados' || (vista === 'constancias' && !areal)) && params.get('ev')) return <>
    <BotonVolver onClick={volver} />
    {loading && !data ? <Spinner /> : !evento ? <EmptyState title="Evento inexistente" text="No se encontró el evento solicitado." /> : <>
      <PageHeader title={vista === 'acreditados' ? 'Acreditados' : 'Envío de constancias'} subtitle={evento.nombre} />
      <ResumenEvento evento={evento} autor={nombreAutor(evento)} />
      {vista === 'acreditados' ? <Personas key={evento.id} evento={evento} manual={!areal} areal={areal} /> : <Envios key={evento.id} evento={evento} reloadEventos={reload} onBusyChange={() => {}} />}
    </>}
  </>
  return <>
    <PageHeader title="Acreditación" subtitle="Eventos, asistencia y constancias" />
    {error && <Alert tone="error">{error}</Alert>}
    {areal && firmas.error && <Alert tone="error">{firmas.error}</Alert>}
    {loading && !data ? <Spinner /> : data && <Eventos eventos={data} reload={reload} areal={areal} usuario={usuario} tieneFirma={!areal || !!firmas.data?.length} filtros={filtros} onFiltros={setFiltros} autores={autores.data ?? new Map()} nombreAutor={nombreAutor} />}
  </>
}

function BotonVolver({ onClick }: { onClick(): void }) {
  return <button type="button" class={`${BTN_SECONDARY} mb-3`} onClick={onClick}><Icon name="chevl" class="size-5" />Volver a eventos</button>
}

function ResumenEvento({ evento, autor }: { evento: Evento; autor: string }) {
  const est = ESTADOS[evento.estado as keyof typeof ESTADOS] ?? ESTADOS.pendiente
  return <Card class="mb-4"><div class="flex flex-wrap items-center justify-between gap-2">
    <div class="min-w-0 space-y-1 text-sm text-slate-600">
      <p class="flex items-start gap-1.5"><Icon name="calendar" class="mt-0.5 size-4 shrink-0" />{fechaEvento(evento)} · {evento.lugar}</p>
      <p class="flex items-start gap-1.5"><Icon name="user-settings" class="mt-0.5 size-4 shrink-0" />Autor: {autor}</p>
    </div>
    <Badge tone={est.tone}><Icon name={est.icon} class="mr-1 size-4" />{est.texto}</Badge>
  </div></Card>
}

function Eventos({ eventos: lista, reload, areal, usuario, tieneFirma, filtros, onFiltros, autores, nombreAutor }: { eventos: Evento[]; reload(): void; areal: boolean; usuario: string; tieneFirma: boolean; filtros: Filtros; onFiltros(f: Filtros): void; autores: Map<string, string>; nombreAutor(e: Evento): string }) {
  const [editando, setEditando] = useState<Evento | 'nuevo' | null>(null)
  const [qr, setQr] = useState<Evento | null>(null)
  const [configurando, setConfigurando] = useState<Evento | null>(null)
  const [descargando, setDescargando] = useState<string | null>(null)
  const [agregando, setAgregando] = useState<Evento | null>(null)
  const cambiar = (patch: Partial<Filtros>) => onFiltros({ ...filtros, pagina: 1, ...patch })
  const cambiarEstado = async (e: Evento, estado: 'activo' | 'finalizado') => {
    const texto = estado === 'finalizado' ? (areal ? 'Se cerrará la acreditación por QR.' : 'Se cerrará la acreditación por QR. Podrás agregar personas manualmente y enviar constancias.') : 'Se habilitará nuevamente la acreditación mediante el QR.'
    if (!(await confirmar(estado === 'finalizado' ? 'Finalizar evento' : 'Iniciar acreditación', { text: texto }))) return
    const r = await supabase.rpc('acreditacion_estado_evento', { p_id: e.id, p_estado: estado })
    if (r.error) toast.error(r.error.message); else { toast.ok('Estado actualizado'); reload() }
  }
  const eliminar = async (e: Evento) => {
    if (!(await confirmar('Eliminar evento', { text: `¿Eliminar ${e.nombre}? No es posible eliminar eventos con acreditados.`, danger: true }))) return
    const r = await supabase.rpc('acreditacion_eliminar_evento', { p_id: e.id })
    if (r.error) toast.error(r.error.message); else { toast.ok('Evento eliminado'); reload() }
  }
  const descargarAfiche = async (e: Evento) => {
    setDescargando(e.id)
    try {
      const pdf = await crearAficheAcreditacion(e, linkEvento(e.id), { nombre: BRAND.name, organizacion: BRAND.org })
      descargar(pdf, `afiche-acreditacion-${e.id}.pdf`, 'application/pdf')
    } catch (error) {
      toast.error(`No se pudo descargar el afiche: ${errorText(error)}`)
    } finally { setDescargando(null) }
  }
  const idsAutores = [...new Set(lista.map((e) => e.autor_id ?? ''))]
  const visibles = useMemo(() => {
    const q = sinTildes(filtros.q.trim())
    const filas = lista.filter((e) => (!filtros.estado || e.estado === filtros.estado) && (!filtros.autor || (e.autor_id ?? '') === filtros.autor)
      && (!q || sinTildes(`${e.nombre} ${e.lugar} ${nombreAutor(e)}`).includes(q)))
    const clave = (e: Evento) => filtros.orden === 'nombre' ? sinTildes(e.nombre) : filtros.orden === 'autor' ? sinTildes(nombreAutor(e))
      : filtros.orden === 'estado' ? ORDEN_ESTADO[e.estado as keyof typeof ORDEN_ESTADO] ?? 9 : `${e.fecha} ${e.hora_inicio}`
    return filas.sort((a, b) => { const x = clave(a), y = clave(b); return (x < y ? -1 : x > y ? 1 : 0) * (filtros.desc ? -1 : 1) })
  }, [lista, filtros.q, filtros.estado, filtros.autor, filtros.orden, filtros.desc, autores])
  const pagina = visibles.slice((filtros.pagina - 1) * POR_PAGINA, filtros.pagina * POR_PAGINA)
  const ir = (v: string, e?: Evento) => go(`${BASE}?v=${v}${e ? `&ev=${e.id}` : ''}`)

  return <>
    {areal && !tieneFirma && <div class="mb-3"><Alert tone="info">Cargá tu firma digital para crear o gestionar tus eventos.</Alert></div>}
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div class="relative min-w-0 flex-1 basis-56"><Icon name="search" class="pointer-events-none absolute left-3 top-3 size-5 text-slate-400" /><input class={`${FIELD} pl-10`} type="search" aria-label="Buscar eventos" placeholder="Buscar por evento, lugar o autor" value={filtros.q} onInput={(e) => cambiar({ q: e.currentTarget.value })} /></div>
      <button type="button" class={BTN_SECONDARY} onClick={() => ir('firmas')}><Icon name="edit" />Firmas digitales</button>
      <button class={BTN_PRIMARY} disabled={!tieneFirma} onClick={() => setEditando('nuevo')}><Icon name="plus" />Crear evento</button>
    </div>
    <div class="mb-4 grid gap-2 sm:grid-cols-4">
      <select class={FIELD} aria-label="Estado" value={filtros.estado} onChange={(e) => cambiar({ estado: e.currentTarget.value })}>
        <option value="">Estado: todos</option><option value="pendiente">Sin iniciar</option><option value="activo">Acreditación activa</option><option value="finalizado">Finalizado</option>
      </select>
      <select class={FIELD} aria-label="Autor" value={filtros.autor} onChange={(e) => cambiar({ autor: e.currentTarget.value })}>
        <option value="">Autor: todos</option>
        {idsAutores.map((id) => <option key={id} value={id}>{id ? autores.get(id) ?? 'Usuario' : 'Jefatura Distrital'}{id === usuario ? ' (yo)' : ''}</option>)}
      </select>
      <select class={FIELD} aria-label="Ordenar por" value={filtros.orden} onChange={(e) => cambiar({ orden: e.currentTarget.value as Orden })}>
        <option value="fecha">Ordenar por fecha</option><option value="nombre">Ordenar por nombre</option><option value="estado">Ordenar por estado</option><option value="autor">Ordenar por autor</option>
      </select>
      <button type="button" class={BTN_SECONDARY} onClick={() => cambiar({ desc: !filtros.desc, pagina: filtros.pagina })}><Icon name={filtros.desc ? 'arrow-down' : 'arrow-up'} />{filtros.desc ? 'Descendente' : 'Ascendente'}</button>
    </div>
    {!lista.length ? <EmptyState title="Todavía no hay eventos" text="Creá un evento para comenzar." /> : !visibles.length ? <EmptyState title="Sin resultados" text="Ningún evento coincide con los filtros." /> : <ul class="space-y-3">{pagina.map((e) => {
      const est = ESTADOS[e.estado as keyof typeof ESTADOS] ?? ESTADOS.pendiente
      const [anio, mes, dia] = e.fecha.split('-')
      const propio = !areal || e.autor_id === usuario
      return <li key={e.id}><Card>
        <div class="flex gap-3">
          <div class="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-sky-50 text-sky-800"><span class="text-xl font-bold leading-none">{dia}</span><span class="text-[11px] uppercase">{new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' }).format(new Date(`${anio}-${mes}-${dia}T00:00:00Z`))}</span></div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-start justify-between gap-2"><h2 class="min-w-0 break-words font-semibold text-slate-900">{e.nombre}</h2><Badge tone={est.tone}><Icon name={est.icon} class="mr-1 size-4" />{est.texto}</Badge></div>
            <p class="mt-1 text-sm text-slate-600">{e.hora_inicio.slice(0, 5)} a {e.hora_fin.slice(0, 5)} · {e.lugar}</p>
            <p class="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500"><Icon name="user-settings" class="size-4 shrink-0" />Autor: {nombreAutor(e)}</p>
            {e.descripcion && <p class="mt-1 line-clamp-2 text-sm text-slate-500">{e.descripcion}</p>}
          </div>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button type="button" class={BTN_SECONDARY} onClick={() => ir('acreditados', e)}><Icon name="users" />Acreditados</button>
          {!areal && e.estado === 'finalizado' && <button type="button" class={BTN_SECONDARY} aria-label={`Agregar acreditado a ${e.nombre}`} onClick={() => setAgregando(e)}><Icon name="plus" />Agregar acreditado</button>}
          {!areal && <button type="button" class={BTN_SECONDARY} onClick={() => ir('constancias', e)}><Icon name="send" />Constancias</button>}
          {!areal && !e.firmas_configuradas && <button type="button" class={BTN_SECONDARY} onClick={() => setConfigurando(e)}><Icon name="edit" />Configurar firmas</button>}
          <span class="ml-auto flex flex-wrap gap-2">
            <AccionIcono icon="grid" label={`Compartir QR de ${e.nombre}`} onClick={() => setQr(e)} />
            <AccionIcono icon="download" label={`${descargando === e.id ? 'Generando afiche PDF' : 'Descargar afiche PDF'}: ${e.nombre}`} disabled={descargando !== null} onClick={() => void descargarAfiche(e)} />
            {propio && <>{e.estado !== 'finalizado' && <><AccionIcono icon="edit" disabled={!tieneFirma} label={`Editar ${e.nombre}`} onClick={() => setEditando(e)} /><AccionIcono icon="trash" disabled={!tieneFirma} label={`Eliminar ${e.nombre}`} danger onClick={() => eliminar(e)} /></>}
              <AccionIcono icon={e.estado === 'activo' ? 'lock' : 'power'} disabled={!tieneFirma} label={`${e.estado === 'activo' ? 'Finalizar evento' : e.estado === 'finalizado' ? 'Reabrir evento' : 'Iniciar acreditación'}: ${e.nombre}`} onClick={() => cambiarEstado(e, e.estado === 'activo' ? 'finalizado' : 'activo')} /></>}
          </span>
        </div>
      </Card></li>
    })}</ul>}
    <Pager page={filtros.pagina} total={visibles.length} size={POR_PAGINA} onPage={(p) => onFiltros({ ...filtros, pagina: p })} />
    {editando && <EventoForm evento={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)} onDone={() => { setEditando(null); reload() }} />}
    {agregando && <RegistroManual evento={agregando.id} onClose={() => setAgregando(null)} onDone={() => { setAgregando(null); reload() }} />}
    {qr && <EventoQr evento={qr} onClose={() => setQr(null)} />}
    {configurando && <ConfigurarFirmas evento={configurando} onClose={() => setConfigurando(null)} onDone={() => { setConfigurando(null); reload() }} />}
  </>
}

function EventoForm({ evento, onClose, onDone }: { evento: Evento | null; onClose(): void; onDone(): void }) {
  const [form, setForm] = useState(() => evento ? { nombre: evento.nombre, lugar: evento.lugar, fecha: evento.fecha, hora_inicio: evento.hora_inicio.slice(0, 5), hora_fin: evento.hora_fin.slice(0, 5), descripcion: evento.descripcion } : datosEvento())
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [firmas, setFirmas] = useState<number[]>([])
  const set = (k: keyof typeof form) => (e: Event) => setForm((v) => ({ ...v, [k]: (e.currentTarget as HTMLInputElement).value }))
  const guardar = async (e: Event) => {
    e.preventDefault(); setError('')
    if (form.hora_inicio >= form.hora_fin) { setError('La hora de finalización debe ser posterior al inicio.'); return }
    if (!evento && !firmas.length) { setError('Seleccioná las firmas del evento.'); return }
    if (!evento && !(await confirmar('Crear evento', { text: 'Las firmas quedarán fijas y no podrán modificarse para este evento.' }))) return
    setBusy(true)
    try {
      await gestionarFirmas({ action: 'guardar_evento', evento: { id: evento?.id ?? null, ...form }, firmas })
      toast.ok('Evento guardado'); onDone()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return <Modal title={evento ? 'Editar evento' : 'Crear evento'} onClose={onClose}><form class="space-y-4" onSubmit={guardar}>
    {error && <Alert tone="error">{error}</Alert>}
    <Lbl label="Nombre"><input class={FIELD} required minLength={3} maxLength={200} value={form.nombre} onInput={set('nombre')} /></Lbl>
    <Lbl label="Lugar"><input class={FIELD} required minLength={3} maxLength={200} value={form.lugar} onInput={set('lugar')} /></Lbl>
    <Lbl label="Fecha"><input class={FIELD} type="date" required value={form.fecha} onInput={set('fecha')} /></Lbl>
    <div class="grid grid-cols-2 gap-3"><Lbl label="Hora de inicio"><input class={FIELD} type="time" required value={form.hora_inicio} onInput={set('hora_inicio')} /></Lbl><Lbl label="Hora de finalización"><input class={FIELD} type="time" required value={form.hora_fin} onInput={set('hora_fin')} /></Lbl></div>
    <Lbl label="Descripción breve"><textarea class={FIELD} required maxLength={1000} value={form.descripcion} onInput={set('descripcion')} /></Lbl>
    {!evento && <SelectorFirmas seleccion={firmas} onChange={setFirmas} disabled={busy} />}
    <button class={BTN_PRIMARY} disabled={busy}><Icon name="check" />{busy ? 'Guardando…' : 'Guardar evento'}</button>
  </form></Modal>
}

function EventoQr({ evento, onClose }: { evento: Evento; onClose(): void }) {
  const [qr, setQr] = useState(''), [error, setError] = useState('')
  const url = linkEvento(evento.id)
  useEffect(() => {
    let vivo = true
    import('qrcode').then(({ default: q }) => q.toDataURL(url, { width: 512, margin: 2 })).then((data) => { if (vivo) setQr(data) }).catch((e) => { if (vivo) setError(errorText(e)) })
    return () => { vivo = false }
  }, [url])
  return <Modal title="Compartir acreditación" onClose={onClose}><div class="space-y-3 text-center">
    <p>{evento.nombre}</p>{error && <Alert tone="error">{error}</Alert>}
    {qr ? <img src={qr} alt="Código QR de acreditación" class="mx-auto w-64 max-w-full" /> : !error && <Spinner />}
    <a class="block break-all text-sm text-sky-700 underline" href={url}>{url}</a>
    {qr && <a class={BTN_PRIMARY} href={qr} download={`qr-acreditacion-${evento.id}.png`}><Icon name="download" />Descargar QR</a>}
  </div></Modal>
}

async function enviarConstancia(evento: string, persona: number) {
  const r = await supabase.functions.invoke('acreditacion-constancia', { body: { evento, persona } })
  if (r.error) {
    let detalle = r.error.message
    if (r.error.context instanceof Response) {
      const body = await r.error.context.json().catch(() => null)
      if (typeof body?.error === 'string') detalle = body.error
    }
    throw new Error(detalle)
  }
}

type PersonaConsulta = Omit<Persona, 'escuela' | 'adicionales'> & {
  escuela: Escuela | Escuela[] | null
  adicionales: (Omit<EscuelaCargo, 'escuela'> & { escuela: Escuela | Escuela[] | null })[]
}
const normalizarPersona = (p: PersonaConsulta): Persona => ({
  ...p, escuela: Array.isArray(p.escuela) ? p.escuela[0] ?? null : p.escuela,
  adicionales: p.adicionales.map((a) => ({ ...a, escuela: Array.isArray(a.escuela) ? a.escuela[0] ?? null : a.escuela })),
})

function Personas({ evento, manual, areal = false, refreshKey = 0, envioOcupado = false, onEnvioBusy, onEnvioTerminado }: { evento: Evento; manual?: boolean; areal?: boolean; refreshKey?: number; envioOcupado?: boolean; onEnvioBusy?(busy: boolean): void; onEnvioTerminado?(): void }) {
  const [q, setQ] = useState(''), [page, setPage] = useState(1), [abrir, setAbrir] = useState(false)
  const [editando, setEditando] = useState<Persona | null>(null)
  const [eliminando, setEliminando] = useState<Persona | null>(null)
  const [exportando, setExportando] = useState(false)
  const [descargandoId, setDescargandoId] = useState<number | null>(null)
  const [enviandoId, setEnviandoId] = useState<number | null>(null)
  const filtro = q.trim().replace(/[,()%*\\]/g, ' ').slice(0, 80)
  const query = useDebounced(filtro)
  const consulta = (busqueda: string) => {
    let request = areal
      ? supabase.rpc('acreditacion_areal_personas', { p_evento: evento.id }, { count: 'exact' }).select('*')
      : supabase.from('acreditacion_personas').select('id,nombre,dni,cargo,escuela_id,escuela_externa,email,constancia_enviada_en,envio_estado,envio_iniciado_en,escuela:escuelas(id,nombre,tipo,numero,codigo,localidad,eav,clave),adicionales:acreditacion_escuelas_adicionales(orden,cargo,escuela_id,escuela_externa,escuela:escuelas(id,nombre,tipo,numero,codigo,localidad,eav,clave))', { count: 'exact' }).eq('evento_id', evento.id)
    if (busqueda) request = request.or(`nombre.ilike.%${busqueda}%,dni.ilike.%${busqueda}%,cargos_busqueda.ilike.%${busqueda}%,email.ilike.%${busqueda}%`)
    return request.order('id', { ascending: false })
  }
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await consulta(query).range((page - 1) * 15, page * 15 - 1)
    if (r.error) throw r.error
    const personas = (r.data as PersonaConsulta[]).map(normalizarPersona)
    return { personas, total: r.count ?? 0 }
  }, [evento.id, query, page, refreshKey])
  const enviarIndividual = async (p: Persona) => {
    const incierto = p.envio_estado === 'incierto' || p.envio_estado === 'enviando'
    if (!(await confirmar('Enviar constancia', { text: `Se enviará la constancia de ${p.nombre} a ${p.email}.${incierto ? ' El envío anterior no se confirmó; reintentar podría duplicar el correo.' : ''}`, ok: 'Enviar' }))) return
    setEnviandoId(p.id); onEnvioBusy?.(true)
    try { await enviarConstancia(evento.id, p.id); toast.ok('Constancia enviada') }
    catch (e) { toast.error(`No se pudo enviar la constancia: ${errorText(e)}`) }
    finally { reload(); onEnvioTerminado?.(); onEnvioBusy?.(false); setEnviandoId(null) }
  }
  const bajarConstancia = async (p: Persona) => {
    setDescargandoId(p.id)
    try { await descargarConstancia(evento.id, p.id, p.dni) }
    catch (e) { toast.error(`No se pudo descargar la constancia: ${errorText(e)}`) }
    finally { setDescargandoId(null) }
  }
  const exportar = async (tipo: 'xlsx' | 'pdf') => {
    setExportando(true)
    try {
      const personas: Persona[] = []
      for (let offset = 0; ; offset += 500) {
        const r = await consulta(filtro).range(offset, offset + 499)
        if (r.error) throw r.error
        personas.push(...(r.data as PersonaConsulta[]).map(normalizarPersona))
        if (r.data.length < 500) break
      }
      if (!personas.length) { toast.info('No hay acreditados para exportar con esta búsqueda.'); return }
      const tabla = tablaAcreditados(evento, personas, filtro, BRAND.org)
      const nombre = `acreditados-${evento.fecha}-${evento.id}`
      if (tipo === 'xlsx') descargar(await buildListadoXlsx(tabla, BRAND.name, 'Acreditados'), `${nombre}.xlsx`, XLSX_MIME)
      else {
        const respuesta = await fetch(`${import.meta.env.BASE_URL}icon-192.png?v=2`)
        if (!respuesta.ok) throw new Error('No se pudo cargar el logo de la aplicación.')
        descargar(await buildPdf(tabla, { brand: { name: BRAND.name, logo: new Uint8Array(await respuesta.arrayBuffer()) }, maxCellLines: 60 }), `${nombre}.pdf`, 'application/pdf')
      }
    } catch (e) { toast.error(`No se pudo exportar el listado: ${errorText(e)}`) }
    finally { setExportando(false) }
  }
  return <div class="mt-4"><div class="mb-3 flex flex-wrap items-center gap-2"><div class="relative min-w-0 flex-1 basis-64"><Icon name="search" class="pointer-events-none absolute left-3 top-3 size-5 text-slate-400" /><input class={`${FIELD} pl-10`} aria-label="Buscar acreditados" type="search" placeholder="Buscar por nombre, DNI, cargo o correo" value={q} onInput={(e) => { setQ(e.currentTarget.value); setPage(1) }} /></div>
    {manual && <button class={BTN_PRIMARY} disabled={envioOcupado} onClick={() => setAbrir(true)}><Icon name="plus" />Agregar acreditado</button>}
    <button type="button" class={BTN_SECONDARY} aria-label="Exportar acreditados a Excel" disabled={exportando || loading || !!error || query !== filtro || !data?.total} onClick={() => exportar('xlsx')}><Icon name="download" />Excel</button>
    <button type="button" class={BTN_SECONDARY} aria-label="Exportar acreditados a PDF" disabled={exportando || loading || !!error || query !== filtro || !data?.total} onClick={() => exportar('pdf')}><Icon name="download" />PDF</button>
    </div>
    <p class="mb-3 text-xs text-slate-500">{exportando ? 'Preparando exportación…' : 'Las exportaciones incluyen todos los resultados de la búsqueda, no solo esta página, con una fila por escuela.'}</p>
    {!evento.firmas_configuradas && <div class="mb-3"><Alert tone="warning">Para descargar las constancias, primero deben configurarse las firmas del evento.</Alert></div>}
    {error && <Alert tone="error">{error}</Alert>}{loading && !data ? <Spinner /> : !data?.personas.length ? <EmptyState title="Sin acreditados" text={query ? 'No hay resultados para esta búsqueda.' : 'Todavía no hay personas acreditadas en este evento.'} /> : <div class="space-y-2">{data.personas.map((p) => { const estado = estadoConstancia(p)
      const vencido = p.envio_estado === 'enviando' && !!p.envio_iniciado_en && new Date(p.envio_iniciado_en).getTime() < Date.now() - 10 * 60 * 1000
      const disponible = !p.constancia_enviada_en && (p.envio_estado === 'pendiente' || p.envio_estado === 'incierto' || vencido)
      const motivo = evento.estado !== 'finalizado' ? 'El evento debe estar finalizado.' : !evento.firmas_configuradas ? 'Configurá las firmas del evento.' : !disponible ? 'La constancia ya fue enviada o tiene un envío en curso.' : ''
      return <article key={p.id} class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-2"><div class="flex min-w-0 gap-3"><span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700"><Icon name="users" /></span><div class="min-w-0"><h3 class="break-words font-semibold text-slate-900">{p.nombre}</h3><p class="text-sm text-slate-500">DNI {p.dni}</p></div></div><Badge tone={estado.tone}><Icon name={estado.icon} class="mr-1 size-4" />Constancia {estado.texto.toLowerCase()}</Badge></div>
      <div class="mt-3 grid gap-1.5 text-sm text-slate-600 sm:ml-13">{escuelasYCargos(p).map((e, i) => <p key={i} class="flex items-start gap-2"><Icon name="school" class="mt-0.5 size-4 shrink-0" /><span class="break-words">{e.escuela} · {e.cargo}</span></p>)}<p class="flex items-start gap-2"><Icon name="mail" class="mt-0.5 size-4 shrink-0" /><span class="break-all">{p.email}</span></p>{estado.detalle && <p class="flex items-start gap-2 text-xs"><Icon name={estado.icon} class="size-4 shrink-0" />{estado.detalle}</p>}</div>
      <div class="mt-3 flex flex-wrap gap-2">
        {!areal && <button type="button" class={BTN_SECONDARY} aria-label={`Editar acreditado ${p.nombre}`} disabled={p.envio_estado === 'enviando' || envioOcupado || enviandoId !== null} title={p.envio_estado === 'enviando' ? 'No se puede editar mientras se envía la constancia.' : 'Editar acreditado'} onClick={() => setEditando(p)}><Icon name="edit" />Editar</button>}
        {manual && <button type="button" class={BTN_SECONDARY} aria-label={`Eliminar acreditado ${p.nombre}`} disabled={p.envio_estado === 'enviando' || envioOcupado || enviandoId !== null} title={p.envio_estado === 'enviando' ? 'No se puede eliminar mientras se envía la constancia.' : 'Eliminar acreditado'} onClick={() => setEliminando(p)}><Icon name="trash" />Eliminar</button>}
        <button type="button" class={BTN_SECONDARY} aria-label={`Descargar constancia de ${p.nombre}`} title={!evento.firmas_configuradas ? 'Configurá las firmas del evento.' : 'Descargar constancia PDF'} disabled={!evento.firmas_configuradas || descargandoId !== null} onClick={() => bajarConstancia(p)}><Icon name="download" />{descargandoId === p.id ? 'Descargando…' : 'Constancia PDF'}</button>
        {!areal && <button type="button" class={BTN_SECONDARY} aria-label={`Enviar constancia de ${p.nombre}`} title={motivo || 'Enviar constancia por correo'} disabled={!!motivo || enviandoId !== null || envioOcupado || loading || !!error} onClick={() => enviarIndividual(p)}><Icon name="send" />{enviandoId === p.id ? 'Enviando…' : 'Enviar constancia'}</button>}
      </div>
      {!areal && motivo && <p class="mt-1 text-xs text-slate-500">{motivo}</p>}
    </article> })}</div>}
    <Pager page={page} total={data?.total ?? 0} onPage={setPage} />
    {abrir && <RegistroManual evento={evento.id} onClose={() => setAbrir(false)} onDone={() => { setAbrir(false); reload(); onEnvioTerminado?.() }} />}
    {editando && <EditarAcreditado evento={evento.id} persona={editando} onClose={() => setEditando(null)} onDone={() => { setEditando(null); reload(); onEnvioTerminado?.() }} />}
    {eliminando && <EliminarAcreditado evento={evento.id} persona={eliminando} onClose={() => setEliminando(null)} onDone={() => { setEliminando(null); reload(); onEnvioTerminado?.() }} />}
  </div>
}

function EditarAcreditado({ evento, persona, onClose, onDone }: { evento: string; persona: Persona; onClose(): void; onDone(): void }) {
  const escuelas = useAsync(cargarEscuelas, [])
  const [form, setForm] = useState<DatosPersona>(() => ({
    nombre: persona.nombre, dni: persona.dni, email: persona.email,
    escuelas: [persona, ...persona.adicionales.slice().sort((a, b) => a.orden - b.orden)].map((e) => ({
      cargo: e.cargo, escuela: e.escuela_id == null ? '' : String(e.escuela_id), externa: e.escuela_id == null, escuelaExterna: e.escuela_externa ?? '',
    })),
  }))
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const guardar = async (e: Event) => {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      const r = await supabase.rpc('acreditacion_editar_persona', { p_evento: evento, p_persona: persona.id, p_nombre: form.nombre, p_dni: form.dni, p_email: form.email, p_escuelas: escuelasParaRegistro(form) })
      if (r.error) throw r.error
      toast.ok('Acreditado actualizado'); onDone()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return <Modal title="Editar acreditado" onClose={onClose}><div class="eav-public" style="min-height:0;padding:0;background:white">
    {escuelas.error && <Alert tone="error">{escuelas.error}</Alert>}
    {persona.constancia_enviada_en && <Alert tone="info">Si modificás los datos, la constancia quedará pendiente para volver a enviarla. No se enviará automáticamente.</Alert>}
    {persona.envio_estado === 'incierto' && <Alert tone="warning">El envío anterior no se confirmó. Al reintentar podría duplicarse el correo.</Alert>}
    {escuelas.data && <form onSubmit={guardar} class="space-y-4">{error && <Alert tone="error">{error}</Alert>}<CamposAcreditacion form={form} setForm={setForm} escuelas={escuelas.data} permitirExterna /><button class={BTN_PRIMARY} disabled={busy}><Icon name="check" />{busy ? 'Guardando…' : 'Guardar cambios'}</button></form>}
    {escuelas.loading && !escuelas.data && <Spinner />}
  </div></Modal>
}

function EliminarAcreditado({ evento, persona, onClose, onDone }: { evento: string; persona: Persona; onClose(): void; onDone(): void }) {
  const [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const eliminar = async (e: Event) => {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      const r = await supabase.rpc('acreditacion_persona_eliminar', { p_evento: evento, p_persona: persona.id, p_pin: pin })
      if (r.error) throw r.error
      if (r.data) { setPin(''); setError(String(r.data)); return }
      toast.ok('Acreditado eliminado'); onDone()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return <Modal title="Eliminar acreditado" onClose={busy ? () => {} : onClose}>
    <form onSubmit={eliminar} class="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <p class="text-sm text-slate-700">Vas a eliminar a <strong>{persona.nombre}</strong> (DNI {persona.dni}) de este evento. Esta acción no se puede deshacer.</p>
      {persona.constancia_enviada_en && <Alert tone="warning">La constancia ya enviada no se puede retirar del correo del destinatario.</Alert>}
      <Lbl label="PIN de Jefatura"><input class={FIELD} type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,8}" maxLength={8} required value={pin} onInput={(e) => setPin(e.currentTarget.value)} /></Lbl>
      <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" class={BTN_PRIMARY} disabled={busy}><Icon name="trash" />{busy ? 'Eliminando…' : 'Confirmar eliminación'}</button></div>
    </form>
  </Modal>
}

function RegistroManual({ evento, onClose, onDone }: { evento: string; onClose(): void; onDone(): void }) {
  const escuelas = useAsync(cargarEscuelas, [])
  const [form, setForm] = useState(personaVacia), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const guardar = async (e: Event) => {
    e.preventDefault(); setError(''); setBusy(true)
    try { await registrarManual(evento, form); toast.ok('Acreditación registrada'); onDone() }
    catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return <Modal title="Agregar acreditado" onClose={onClose}><div class="eav-public" style="min-height:0;padding:0;background:white">
    {escuelas.error && <Alert tone="error">{escuelas.error}</Alert>}
    {!escuelas.data ? <Spinner /> : <form onSubmit={guardar} class="space-y-4">{error && <Alert tone="error">{error}</Alert>}<CamposAcreditacion form={form} setForm={setForm} escuelas={escuelas.data} /><button class={BTN_PRIMARY} disabled={busy}><Icon name="check" />{busy ? 'Guardando…' : 'Guardar acreditación'}</button></form>}
  </div></Modal>
}

type Firma = { id: number; nombre: string; mime: string }

async function gestionarFirmas(body: Record<string, unknown>) {
  const r = await supabase.functions.invoke('acreditacion-firmas', { body })
  if (r.error) {
    let mensaje = r.error.message
    if (r.error.context instanceof Response) {
      const detalle = await r.error.context.json().catch(() => null)
      if (typeof detalle?.error === 'string') mensaje = detalle.error
    }
    throw new Error(mensaje)
  }
  return r.data
}

async function listarFirmas(): Promise<Firma[]> {
  const data = await gestionarFirmas({ action: 'listar' })
  if (!Array.isArray(data?.firmas)) throw new Error('No se pudo leer la biblioteca de firmas.')
  return data.firmas
}

function SelectorFirmas({ seleccion, onChange, disabled }: { seleccion: number[]; onChange(ids: number[]): void; disabled: boolean }) {
  const { data, error, loading } = useAsync(listarFirmas, [])
  return <div class="space-y-2">
    <p class="text-sm font-semibold">Firmas del evento</p>
    <p class="text-sm text-slate-600">Elegí de una a seis firmas. Quedarán fijas para todas las constancias del evento.</p>
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data && <Spinner />}
    {data && !data.length && <Alert tone="info">Cargá firmas en la pestaña Firma Digital antes de continuar.</Alert>}
    {data && data.length > 0 && <fieldset disabled={disabled} class="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
      <legend class="sr-only">Seleccionar firmas</legend>
      {data.map((firma) => <label key={firma.id} class="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm hover:bg-slate-50">
        <input type="checkbox" class="size-4 accent-sky-600" checked={seleccion.includes(firma.id)}
          disabled={!seleccion.includes(firma.id) && seleccion.length >= 6}
          onChange={(e) => onChange(e.currentTarget.checked ? [...seleccion, firma.id] : seleccion.filter((id) => id !== firma.id))} />
        <span>{firma.nombre}</span>
      </label>)}
    </fieldset>}
  </div>
}

function ConfigurarFirmas({ evento, onClose, onDone }: { evento: Evento; onClose(): void; onDone(): void }) {
  const [seleccion, setSeleccion] = useState<number[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const guardar = async () => {
    if (!seleccion.length) { setError('Seleccioná las firmas del evento.'); return }
    if (!(await confirmar('Fijar firmas', { text: 'Las firmas quedarán fijas y no podrán modificarse para este evento.' }))) return
    setBusy(true); setError('')
    try { await gestionarFirmas({ action: 'configurar_evento', id: evento.id, firmas: seleccion }); toast.ok('Firmas configuradas'); onDone() }
    catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return <Modal title={`Configurar firmas: ${evento.nombre}`} onClose={onClose}>
    {error && <div class="mb-3"><Alert tone="error">{error}</Alert></div>}
    <SelectorFirmas seleccion={seleccion} onChange={setSeleccion} disabled={busy} />
    <button type="button" class={`${BTN_PRIMARY} mt-4`} disabled={busy} onClick={guardar}><Icon name="check" />{busy ? 'Guardando…' : 'Fijar firmas'}</button>
  </Modal>
}

export function Firmas({ areal, onChange }: { areal: boolean; onChange?(): void }) {
  const { user } = useAuth()
  const { data, error, loading, reload } = useAsync(listarFirmas, [])
  const [busy, setBusy] = useState(false)
  const [nombre, setNombre] = useState(''), [file, setFile] = useState<File | null>(null), [fileVersion, setFileVersion] = useState(0)
  const cargar = async (e: Event) => {
    e.preventDefault()
    if (!file || (!areal && !nombre.trim())) { toast.error(areal ? 'Elegí una imagen.' : 'Ingresá un nombre y elegí una imagen.'); return }
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024 || !file.size) { toast.error('Elegí una imagen PNG o JPEG de hasta 2 MB.'); return }
    setBusy(true)
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('No se pudo leer la imagen.'))
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.split(',')[1]) : reject(new Error('No se pudo leer la imagen.'))
        reader.readAsDataURL(file)
      })
      await gestionarFirmas({ action: 'cargar', ...(!areal ? { nombre: nombre.trim() } : {}), mime: file.type, base64 })
      setNombre(''); setFile(null); setFileVersion((v) => v + 1)
      toast.ok('Firma guardada'); reload(); onChange?.()
    } catch (e) { toast.error(errorText(e)) } finally { setBusy(false) }
  }
  const eliminar = async (id: number) => {
    if (!(await confirmar('Eliminar imagen de firma', { text: 'Ya no estará disponible para eventos nuevos. Los eventos existentes conservan sus firmas.', danger: true }))) return
    setBusy(true)
    try { await gestionarFirmas({ action: 'eliminar', id }); toast.ok('Firma eliminada'); reload(); onChange?.() }
    catch (e) { toast.error(errorText(e)) } finally { setBusy(false) }
  }
  return <Card title="Biblioteca de firmas digitales">
    <p class="mb-3 text-sm text-slate-600">{areal ? 'Podés cargar una firma PNG o JPEG de hasta 2 MB. Para cambiarla, eliminá la anterior y cargá la nueva.' : 'Guardá imágenes PNG o JPEG de hasta 2 MB en Google Drive y elegí cuáles usar al crear cada evento.'}</p>
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data && <Spinner />}
    <ul class="mb-3 space-y-2">{data?.map((f) => <li key={f.id} class="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm"><span class="flex min-w-0 items-center gap-2 break-all"><Icon name="attachment" class="size-4 shrink-0 text-sky-600" />{f.nombre}</span><AccionIcono icon="trash" label={`Quitar imagen ${f.nombre}`} danger disabled={busy} onClick={() => eliminar(f.id)} /></li>)}</ul>
    {areal && data?.length ? <p class="text-sm text-slate-600">Ya tenés una firma cargada.</p> : <form class="space-y-3" onSubmit={cargar}>
      {areal ? <p class="text-sm text-slate-600">Nombre de la firma: <strong>{user?.name}</strong></p> : <Lbl label="Nombre de la firma"><input class={FIELD} value={nombre} maxLength={150} required disabled={busy} onInput={(e) => setNombre(e.currentTarget.value)} /></Lbl>}
      <Lbl label="Imagen PNG o JPEG"><input key={fileVersion} type="file" accept="image/png,image/jpeg" class={FIELD} required disabled={busy} onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)} /></Lbl>
      <button class={BTN_PRIMARY} type="submit" disabled={busy || loading || !!error}><Icon name="plus" />{busy ? 'Guardando…' : 'Guardar firma'}</button>
    </form>}
  </Card>
}

function Envios({ evento, reloadEventos, onBusyChange }: { evento: Evento; reloadEventos(): void; onBusyChange(busy: boolean): void }) {
  const [version, setVersion] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [elegirDestinatarios, setElegirDestinatarios] = useState(false)
  const [parcial, setParcial] = useState<Progreso | null>(null)
  const vivo = useRef(true)
  useEffect(() => () => { vivo.current = false }, [])
  const progreso = useAsync(async () => {
    const r = await supabase.rpc('acreditacion_progreso_envios', { p_evento: evento.id }).single()
    if (r.error) throw r.error
    return r.data as Progreso
  }, [evento.id, version])
  const valor = parcial ?? progreso.data
  const finalizar = async () => {
    if (!(await confirmar('Confirmar finalización', { text: 'Se cerrará la acreditación por QR. Podrás agregar personas manualmente y enviar constancias.' }))) return
    const r = await supabase.rpc('acreditacion_estado_evento', { p_id: evento.id, p_estado: 'finalizado' })
    if (r.error) setError(r.error.message); else { toast.ok('Evento finalizado'); reloadEventos() }
  }
  const enviar = async (soloFuera: boolean) => {
    if (evento.estado !== 'finalizado') { setError('Debés confirmar la finalización del evento antes de enviar constancias.'); return }
    if (!evento.firmas_configuradas) { setError('Configurá las firmas de este evento desde la lista de eventos.'); return }
    setElegirDestinatarios(false)
    if (!(await confirmar('Enviar constancias', { text: `Se enviarán hasta 100 constancias pendientes ${soloFuera ? 'a quienes declararon al menos una escuela fuera de JD3' : 'a todos los acreditados'}, una a la vez. Un reintento de un envío sin confirmar podría duplicar el correo.`, ok: 'Iniciar envío' }))) return
    setError(''); setBusy(true); onBusyChange(true)
    try {
      const candidatos = await supabase.rpc('acreditacion_candidatos_envio', { p_evento: evento.id, p_solo_fuera_jd3: soloFuera })
      if (candidatos.error) throw candidatos.error
      if (!candidatos.data.length) {
        toast.info(soloFuera ? 'No hay constancias pendientes de acreditados con escuelas fuera de JD3.' : 'No hay constancias pendientes para enviar.')
        return
      }
      for (const persona of candidatos.data) {
        if (!vivo.current) break
        await enviarConstancia(evento.id, persona.id)
        const p = await supabase.rpc('acreditacion_progreso_envios', { p_evento: evento.id }).single()
        if (p.error) throw p.error
        if (vivo.current) setParcial(p.data as Progreso)
      }
      if (vivo.current) toast.ok(candidatos.data.length === 100 ? 'Tanda de 100 constancias completada.' : 'Tanda de constancias completada.')
    } catch (e) { if (vivo.current) setError(errorText(e)) }
    finally { if (vivo.current) { setBusy(false); onBusyChange(false); setParcial(null); setVersion((v) => v + 1) } }
  }
  return <div class="space-y-4">
    <Card title="Envío de constancias">
      {evento.estado !== 'finalizado' && <div class="mb-3"><Alert tone="warning">Confirmá la finalización del evento para habilitar el envío. El QR dejará de aceptar registros.</Alert></div>}
      {!evento.firmas_configuradas && <div class="mb-3"><Alert tone="warning">Configurá las firmas de este evento desde la lista de eventos.</Alert></div>}
      {error && <div class="mb-3"><Alert tone="error">{error}</Alert></div>}
      {progreso.error && <Alert tone="error">{progreso.error}</Alert>}
      {valor && <div class="space-y-2"><p class="flex flex-wrap items-center gap-2 font-semibold"><Icon name="send" class="size-5 text-sky-600" />{valor.enviados} de {valor.total} enviados · {valor.pendientes} pendientes (todos los acreditados)</p>
        <progress class="w-full" max={Math.max(valor.total, 1)} value={valor.enviados} aria-label="Progreso del envío de constancias" />
        {valor.inciertos > 0 && <p class="text-sm text-amber-700">{valor.inciertos} envío(s) sin confirmar se consideran pendientes. Al reintentarlos podrían duplicarse.</p>}
        {valor.en_curso > 0 && <p class="text-sm">Hay un envío en curso. Esperá antes de continuar.</p>}
      </div>}
      <div class="mt-4 flex flex-wrap gap-2">
        {evento.estado === 'activo' && <button class={BTN_SECONDARY} disabled={busy} onClick={finalizar}><Icon name="lock" />Confirmar finalización</button>}
        <button class={BTN_PRIMARY} disabled={busy || !evento.firmas_configuradas || evento.estado !== 'finalizado' || !valor || !valor.pendientes || !!valor.en_curso} onClick={() => setElegirDestinatarios(true)}><Icon name="send" />{busy ? 'Enviando…' : 'Enviar constancias'}</button>
      </div>
      {busy && <p class="mt-2 text-sm text-slate-600">No cierres esta pantalla hasta completar la tanda. Si salís, podrás continuar luego.</p>}
    </Card>
    {elegirDestinatarios && <Modal title="Elegir destinatarios" onClose={() => setElegirDestinatarios(false)}>
      <p class="mb-4 text-sm text-slate-600">Elegí a quiénes enviar las constancias pendientes de este evento.</p>
      <div class="flex flex-col gap-2">
        <button type="button" class={BTN_PRIMARY} onClick={() => enviar(false)}><Icon name="users" />Enviar a todos</button>
        <button type="button" class={BTN_SECONDARY} onClick={() => enviar(true)}><Icon name="school" />Enviar sólo fuera de JD3</button>
      </div>
      <p class="mt-3 text-xs text-slate-500">Se incluye a quien declaró al menos una escuela fuera de JD3, aunque también pertenezca a una escuela de JD3.</p>
    </Modal>}
    <Personas evento={evento} manual refreshKey={version} envioOcupado={busy} onEnvioBusy={(valor) => { setBusy(valor); onBusyChange(valor) }} onEnvioTerminado={() => setVersion((v) => v + 1)} />
  </div>
}
