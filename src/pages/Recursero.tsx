import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { buscarDireccion, estiloCategoria, promedioTxt, REPORTES_PARA_ELIMINAR, type CategoriaRecurso, type ComentarioRecurso, type Recurso, type ResultadoDireccion } from '../lib/recursero'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, RowMenu, Spinner, TabBar, confirmar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { MapaEscolar } from './MapaEscolar'

const TABS: TabItem[] = [
  { id: 'mapa', label: 'Mapa', icon: 'map', color: 'cyan' },
  { id: 'lista', label: 'Recursos', icon: 'list', color: 'violet' },
]
const CENTRO: L.LatLngExpression = [-34.79, -58.64]
// El ícono por defecto de Leaflet apunta a imágenes que el empaquetador no resuelve; se dibuja con CSS.
const ICONO_UBICACION = L.divIcon({ className: 'marcador-ubicacion', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 28] })

async function llamar<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const r = await supabase.rpc(fn, args)
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export function Recursero() {
  const [tab, setTab] = useState('mapa')
  const [categoria, setCategoria] = useState(''), [busqueda, setBusqueda] = useState('')
  const [ver, setVer] = useState<number | null>(null)
  const [edit, setEdit] = useState<Partial<Recurso> | null>(null)
  const categorias = useAsync(() => llamar<CategoriaRecurso[]>('recurso_categorias_listar'), [])
  const recursos = useAsync(() => llamar<Recurso[]>('recursos_listar'), [])
  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLocaleLowerCase()
    return (recursos.data ?? []).filter((r) => (!categoria || String(r.categoria_id) === categoria)
      && (!q || `${r.nombre} ${r.direccion} ${r.categoria} ${r.contacto} ${r.observaciones}`.toLocaleLowerCase().includes(q)))
  }, [recursos.data, categoria, busqueda])
  const actual = recursos.data?.find((r) => r.id === ver) ?? null

  const eliminar = async (r: Recurso) => {
    if (!(await confirmar('Eliminar recurso', { text: `Se elimina «${r.nombre}».`, ok: 'Eliminar', danger: true }))) return
    try { await llamar('recurso_eliminar', { p_id: r.id }); toast.ok('Recurso eliminado'); setVer(null); recursos.reload() } catch (e) { toast.error((e as Error).message) }
  }

  return <div class="recursero">
    <PageHeader title="Recursero" subtitle="Recursos disponibles en el territorio. Todos pueden cargarlos y valorarlos."
      actions={<button type="button" class={BTN_PRIMARY} onClick={() => setEdit({})}><Icon name="plus" class="size-5" />Nuevo recurso</button>} />
    <TabBar items={TABS} active={tab} onChange={setTab} label="Secciones del recursero" class="mb-3" />
    <div class="mb-3 grid gap-2 sm:grid-cols-2">
      <select class={FIELD} aria-label="Categoría" value={categoria} onChange={(e) => setCategoria(e.currentTarget.value)}>
        <option value="">Categoría: todas</option>
        {(categorias.data ?? []).map((c) => <option key={c.id} value={c.id}>{estiloCategoria(c.nombre).icono} {c.nombre}</option>)}
      </select>
      {tab === 'lista' && <input class={FIELD} type="search" aria-label="Buscar recurso" placeholder="Buscar por nombre, dirección o contacto" value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} />}
    </div>
    {(recursos.error || categorias.error) && <Alert tone="error">{recursos.error ?? categorias.error}</Alert>}
    {tab === 'mapa' && <>
      <p class="mb-2 text-xs text-slate-600"><span class="mr-1 inline-block size-2.5 rounded-full bg-sky-600" />Escuelas (azul según nivel) · Recursos: ícono y color según categoría · {filtrados.length} recurso(s)</p>
      <MapaEscolar recursos={filtrados} onRecurso={(r) => setVer(r.id)} />
    </>}
    {tab === 'lista' && (recursos.loading && !recursos.data ? <Spinner /> : !filtrados.length ? <EmptyState title="Sin recursos" text="No hay recursos con esos filtros. Cargá el primero con «Nuevo recurso»." /> :
      <div class="space-y-2">{filtrados.map((r) => {
        const e = estiloCategoria(r.categoria)
        return <Card key={r.id}><div class="flex items-start gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-full text-lg text-white" style={{ backgroundColor: e.color }} aria-hidden="true">{e.icono}</span>
          <button type="button" class="min-w-0 flex-1 text-left" onClick={() => setVer(r.id)}>
            <span class="block font-semibold text-slate-900">{r.nombre}</span>
            <span class="block text-sm text-slate-600">{r.categoria} · {r.direccion}</span>
            <span class="block text-xs text-slate-500">{promedioTxt(r)}{r.comentarios ? ` · ${r.comentarios} comentario(s)` : ''} · Cargó: {r.cargado_por}</span>
          </button>
          <RowMenu items={[{ label: 'Ver detalle', onClick: () => setVer(r.id) },
            ...(r.editable ? [{ label: 'Editar', onClick: () => setEdit(r) }, { label: 'Eliminar', onClick: () => eliminar(r), danger: true }] : [])]} />
        </div></Card>
      })}</div>)}
    {actual && <Detalle recurso={actual} onClose={() => setVer(null)} onChanged={recursos.reload} onEdit={() => { setEdit(actual); setVer(null) }} onDelete={() => eliminar(actual)} />}
    {edit && <Formulario item={edit} categorias={categorias.data ?? []} onClose={() => setEdit(null)} onDone={() => { setEdit(null); recursos.reload() }} />}
  </div>
}

function Estrellas({ valor, onChange }: { valor: number | null; onChange(n: number): void }) {
  return <div class="flex gap-1" role="group" aria-label="Valoración de 1 a 5 estrellas">
    {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} estrella${n > 1 ? 's' : ''}`} aria-pressed={valor === n}
      class={`size-11 text-2xl ${valor != null && n <= valor ? 'text-amber-500' : 'text-slate-300'}`} onClick={() => onChange(n)}>★</button>)}
  </div>
}

function Detalle({ recurso: r, onClose, onChanged, onEdit, onDelete }: { recurso: Recurso; onClose(): void; onChanged(): void; onEdit(): void; onDelete(): void }) {
  const [busy, setBusy] = useState(false)
  const e = estiloCategoria(r.categoria)
  const correr = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn() } catch (err) { toast.error((err as Error).message) }
    setBusy(false)
  }
  const valorar = (n: number) => correr(async () => { await llamar('recurso_valorar', { p_id: r.id, p_estrellas: n }); onChanged() })
  const reportar = () => correr(async () => {
    if (r.reportado) { await llamar('recurso_quitar_reporte', { p_id: r.id }); onChanged(); return }
    if (!(await confirmar('Reportar como inválido', { text: 'Usalo si el recurso no existe, está duplicado o sus datos son incorrectos. Con 10 reportes se elimina automáticamente.', ok: 'Reportar' }))) return
    const eliminado = await llamar<boolean>('recurso_reportar', { p_id: r.id })
    if (eliminado) { toast.ok('El recurso alcanzó 10 reportes y fue eliminado'); onClose() }
    onChanged()
  })
  const dato = (t: string, v: string) => <div><dt class="text-xs uppercase text-slate-500">{t}</dt><dd class="break-words">{v || <span class="text-slate-400">Sin dato</span>}</dd></div>
  return <Modal title={`${e.icono} ${r.nombre}`} onClose={onClose}>
    <dl class="space-y-2 text-sm">
      {dato('Categoría', r.categoria)}
      {dato('Dirección', r.direccion)}
      <div><dt class="text-xs uppercase text-slate-500">Teléfono</dt><dd>{r.telefono ? <a class="text-sky-700 underline" href={`tel:${r.telefono}`}>{r.telefono}</a> : <span class="text-slate-400">Sin dato</span>}</dd></div>
      <div><dt class="text-xs uppercase text-slate-500">Email</dt><dd class="break-all">{r.email ? <a class="text-sky-700 underline" href={`mailto:${r.email}`}>{r.email}</a> : <span class="text-slate-400">Sin dato</span>}</dd></div>
      {dato('Persona de contacto', r.contacto)}
      {dato('Cargado por', `${r.cargado_por} · ${new Date(r.cargado_en).toLocaleDateString('es-AR')}`)}
      {dato('Observaciones', r.observaciones)}
      {dato('Valoración', promedioTxt(r))}
    </dl>
    <div class="mt-4"><p class="text-sm font-medium text-slate-700">Tu valoración</p><Estrellas valor={r.mi_valoracion} onChange={valorar} /></div>
    <div class="mt-4 flex flex-wrap items-center gap-2">
      <button type="button" class={BTN_SECONDARY} disabled={busy} onClick={reportar}><Icon name="alert" class="size-4" />{r.reportado ? 'Quitar mi reporte' : 'Reportar como inválido'}</button>
      <Badge tone={r.reportes >= 5 ? 'amber' : 'slate'}>Reportes: {r.reportes}/{REPORTES_PARA_ELIMINAR}</Badge>
    </div>
    <Comentarios recursoId={r.id} onChanged={onChanged} />
    {r.editable && <div class="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
      <button type="button" class={BTN_SECONDARY} onClick={onEdit}>Editar</button>
      <button type="button" class={BTN_SECONDARY} onClick={onDelete}>Eliminar</button>
    </div>}
  </Modal>
}

function Comentarios({ recursoId, onChanged }: { recursoId: number; onChanged(): void }) {
  const [texto, setTexto] = useState(''), [busy, setBusy] = useState(false)
  const lista = useAsync(() => llamar<ComentarioRecurso[]>('recurso_comentarios_listar', { p_id: recursoId }), [recursoId])
  const enviar = async (e: Event) => {
    e.preventDefault()
    if (!texto.trim()) return
    setBusy(true)
    try { await llamar('recurso_comentar', { p_id: recursoId, p_texto: texto }); setTexto(''); lista.reload(); onChanged() } catch (err) { toast.error((err as Error).message) }
    setBusy(false)
  }
  const borrar = async (c: ComentarioRecurso) => {
    if (!(await confirmar('Eliminar comentario', { ok: 'Eliminar', danger: true }))) return
    try { await llamar('recurso_comentario_eliminar', { p_id: c.id }); lista.reload(); onChanged() } catch (err) { toast.error((err as Error).message) }
  }
  return <section class="mt-4 border-t border-slate-100 pt-3" aria-label="Comentarios">
    <h3 class="text-sm font-semibold text-slate-800">Comentarios{lista.data ? ` (${lista.data.length})` : ''}</h3>
    {lista.error && <Alert tone="error">{lista.error}</Alert>}
    {lista.loading && !lista.data ? <Spinner /> : !lista.data?.length ? <p class="mt-2 text-sm text-slate-500">Todavía no hay comentarios.</p> :
      <ul class="mt-2 space-y-2">{lista.data.map((c) => <li key={c.id} class="rounded-md bg-slate-50 p-2 text-sm">
        <p class="whitespace-pre-line break-words">{c.texto}</p>
        <p class="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500"><span>{c.autor} · {new Date(c.creado_en).toLocaleDateString('es-AR')}</span>
          {c.eliminable && <button type="button" class="min-h-9 px-2 text-rose-700 underline" onClick={() => borrar(c)}>Eliminar</button>}</p>
      </li>)}</ul>}
    <form class="mt-3 space-y-2" onSubmit={enviar}>
      <textarea class={`${FIELD} min-h-20 py-2`} aria-label="Nuevo comentario" placeholder="Escribí un comentario" maxLength={1000} value={texto} onInput={(e) => setTexto(e.currentTarget.value)} />
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={busy || !texto.trim()}>Comentar</button></div>
    </form>
  </section>
}

function SelectorUbicacion({ lat, lng, onChange }: { lat: number | null; lng: number | null; onChange(lat: number, lng: number): void }) {
  const cont = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const marca = useRef<L.Marker | null>(null)
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    if (!cont.current) return
    const m = L.map(cont.current).setView(lat != null && lng != null ? [lat, lng] : CENTRO, lat != null ? 16 : 11)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m)
    m.on('click', (ev: L.LeafletMouseEvent) => cb.current(ev.latlng.lat, ev.latlng.lng))
    mapa.current = m
    const t = setTimeout(() => m.invalidateSize(), 150)
    return () => { clearTimeout(t); m.remove(); mapa.current = null; marca.current = null }
  }, [])
  useEffect(() => {
    const m = mapa.current
    if (!m || lat == null || lng == null) return
    if (!marca.current) {
      marca.current = L.marker([lat, lng], { draggable: true, icon: ICONO_UBICACION }).addTo(m)
      marca.current.on('dragend', () => { const p = marca.current!.getLatLng(); cb.current(p.lat, p.lng) })
    } else marca.current.setLatLng([lat, lng])
    m.setView([lat, lng], Math.max(m.getZoom(), 16))
  }, [lat, lng])
  return <div ref={cont} class="selector-ubicacion" aria-label="Mapa para ubicar el recurso" />
}

function Formulario({ item, categorias, onClose, onDone }: { item: Partial<Recurso>; categorias: CategoriaRecurso[]; onClose(): void; onDone(): void }) {
  const [f, setF] = useState({
    nombre: item.nombre ?? '', categoria: item.categoria_id ? String(item.categoria_id) : '', direccion: item.direccion ?? '',
    telefono: item.telefono ?? '', email: item.email ?? '', contacto: item.contacto ?? '', obs: item.observaciones ?? '',
  })
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(item.latitud != null && item.longitud != null ? { lat: item.latitud, lng: item.longitud } : null)
  const [resultados, setResultados] = useState<ResultadoDireccion[]>([])
  const [buscando, setBuscando] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })
  const buscar = async () => {
    setBuscando(true); setErr('')
    try {
      const r = await buscarDireccion(f.direccion)
      setResultados(r)
      if (!r.length) setErr('No se encontró esa dirección. Probá con otra o tocá el mapa para ubicarla.')
    } catch (e) { setErr((e as Error).message) }
    setBuscando(false)
  }
  const submit = async (e: Event) => {
    e.preventDefault()
    if (!pos) return setErr('Ubicá el recurso en el mapa: buscá la dirección o tocá el punto exacto.')
    setBusy(true); setErr('')
    try {
      await llamar('recurso_guardar', {
        p_id: item.id ?? null, p_nombre: f.nombre, p_categoria: Number(f.categoria), p_direccion: f.direccion, p_lat: pos.lat, p_lng: pos.lng,
        p_telefono: f.telefono, p_email: f.email, p_contacto: f.contacto, p_obs: f.obs,
      })
      toast.ok(item.id ? 'Recurso actualizado' : 'Recurso cargado')
      onDone()
    } catch (e2) { setErr((e2 as Error).message); setBusy(false) }
  }
  return <Modal title={item.id ? 'Editar recurso' : 'Nuevo recurso'} onClose={onClose} wide>
    <form class="space-y-4" onSubmit={submit}>
      {err && <Alert tone="error">{err}</Alert>}
      <div class="grid gap-3 sm:grid-cols-2">
        <Lbl label="Nombre"><input class={FIELD} value={f.nombre} onInput={set('nombre')} required minLength={3} maxLength={150} /></Lbl>
        <Lbl label="Categoría"><select class={FIELD} value={f.categoria} onChange={set('categoria')} required><option value="">Elegí una categoría</option>{categorias.map((c) => <option key={c.id} value={c.id}>{estiloCategoria(c.nombre).icono} {c.nombre}</option>)}</select></Lbl>
        <Lbl label="Teléfono"><input class={FIELD} type="tel" value={f.telefono} onInput={set('telefono')} maxLength={40} /></Lbl>
        <Lbl label="Email"><input class={FIELD} type="email" value={f.email} onInput={set('email')} maxLength={200} /></Lbl>
        <Lbl label="Persona de contacto"><input class={FIELD} value={f.contacto} onInput={set('contacto')} maxLength={150} /></Lbl>
      </div>
      <Lbl label="Observaciones"><textarea class={`${FIELD} min-h-20 py-2`} value={f.obs} onInput={set('obs')} maxLength={1000} placeholder="Horarios, requisitos, cómo derivar, etc." /></Lbl>
      <div class="space-y-2">
        <Lbl label="Dirección (calle, número, localidad)"><div class="flex gap-2">
          <input class={FIELD} value={f.direccion} onInput={set('direccion')} required minLength={3} maxLength={250} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar() } }} />
          <button type="button" class={BTN_SECONDARY} disabled={buscando || f.direccion.trim().length < 3} onClick={buscar}><Icon name="search" class="size-4" />Buscar</button>
        </div></Lbl>
        {!!resultados.length && <ul class="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
          {resultados.map((r) => <li key={`${r.lat},${r.lng}`}><button type="button" class="block min-h-11 w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => { setPos({ lat: r.lat, lng: r.lng }); setResultados([]) }}>{r.nombre}</button></li>)}
        </ul>}
        <p class="text-xs text-slate-500">La ubicación en el mapa es obligatoria: elegí un resultado de la búsqueda o tocá el punto exacto en el mapa (el marcador se puede arrastrar).</p>
        <SelectorUbicacion lat={pos?.lat ?? null} lng={pos?.lng ?? null} onChange={(lat, lng) => setPos({ lat, lng })} />
        {pos ? <p class="text-xs text-emerald-700">Ubicación elegida: {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}</p> : <p class="text-xs text-amber-700">Todavía no ubicaste el recurso.</p>}
      </div>
      <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY} disabled={busy}>Guardar</button></div>
    </form>
  </Modal>
}
