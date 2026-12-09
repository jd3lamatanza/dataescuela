import { useEffect, useState } from 'preact/hooks'
import { validarDocumento } from '../../supabase/functions/_shared/actas'
import { useAuth } from '../lib/auth'
import { crearDocxActa, crearPdfActa } from '../lib/actasExport'
import { descargar } from '../lib/download'
import { llamarDrive } from '../lib/drive'
import { useAsync, useDebounced } from '../lib/hooks'
import { sincronizarLabor, subirProbanza } from '../lib/labores'
import { supabase } from '../lib/supabase'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, Pager, RowMenu, Spinner, TabBar, confirmar, toast } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { EditorActa, type ActaAbierta, type PreparacionActa } from './EditorActa'
import { FormularioLabor } from './Labores'
import { PlantillaActa } from './PlantillaActa'

type Fila = { id: string; titulo: string; created_at: string; updated_at: string; eliminando: boolean }
type Adjunto = { archivo: File; tipo: 'existente' | 'nueva' }
const SIZE = 15
const mensaje = (e: unknown) => e instanceof Error ? e.message : 'No se pudo completar la operación.'
const llamar = async (body: Record<string, unknown>) => (await llamarDrive('actas-drive', body)).json()
const nombreArchivo = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 150) || 'Acta'
const fecha = (s: string) => new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(s))

async function abrir(id: string): Promise<ActaAbierta> {
  const data = await llamar({ action: 'abrir', id })
  if (typeof data.titulo !== 'string' || typeof data.drive_file_id !== 'string') throw new Error('Respuesta inválida al abrir el acta.')
  return { titulo: data.titulo, documento: validarDocumento(data.documento, id), drive_file_id: data.drive_file_id }
}

export function MisActas() {
  const { user } = useAuth()
  if (!user || user.role !== 'areal') return null
  return <ModuloActas key={user.id} usuario={user.id} />
}

function ModuloActas({ usuario }: { usuario: string }) {
  const [tab, setTab] = useState('lista')
  const [pagina, setPagina] = useState(1), [busqueda, setBusqueda] = useState('')
  const [desde, setDesde] = useState(''), [hasta, setHasta] = useState(''), [orden, setOrden] = useState('recientes')
  const buscar = useDebounced(busqueda)
  const [abierta, setAbierta] = useState<ActaAbierta | null>(null)
  const [preparacion, setPreparacion] = useState<PreparacionActa | null>(null)
  const [sucio, setSucio] = useState(false), [ocupado, setOcupado] = useState(false)
  const [adjunto, setAdjunto] = useState<Adjunto | null>(null)
  const config = useAsync(async () => {
    const r = await supabase.from('actas_configuracion').select('membrete').eq('id', true).maybeSingle()
    if (r.error) throw r.error
    return r.data?.membrete ?? ''
  }, [usuario])
  const cats = useAsync(async () => {
    const r = await supabase.from('catalogos').select('id,nombre,coleccion').in('coleccion', ['labor_lugar', 'labor_tipo', 'labor_dimension', 'labor_evento']).eq('activo', true).order('orden')
    if (r.error) throw r.error
    return r.data as { id: number; nombre: string; coleccion: string }[]
  }, [])
  const lista = useAsync(async () => {
    const r = await supabase.rpc('actas_listar', { p_busqueda: buscar, p_desde: desde || null, p_hasta: hasta || null, p_orden: orden, p_lim: SIZE, p_offset: (pagina - 1) * SIZE })
    if (r.error) throw r.error
    if (!r.data || !Array.isArray(r.data.filas) || !Number.isSafeInteger(r.data.total)) throw new Error('Respuesta inválida al consultar las actas.')
    return { filas: r.data.filas as Fila[], total: r.data.total as number }
  }, [pagina, buscar, desde, hasta, orden])
  useEffect(() => {
    if (!sucio) return
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    addEventListener('beforeunload', aviso)
    return () => removeEventListener('beforeunload', aviso)
  }, [sucio])
  const salirEditor = async () => !sucio || await confirmar('Descartar cambios', { text: 'Los cambios sin guardar se perderán.', ok: 'Descartar', danger: true })
  const cambiarTab = async (destino: string) => {
    if (ocupado || destino === tab) return
    if (tab === 'redactar' && !(await salirEditor())) return
    setSucio(false)
    if (destino === 'redactar') { await nueva(); return }
    setTab(destino)
  }
  const nueva = async () => {
    setOcupado(true)
    try {
      const datos = await llamar({ action: 'preparar' })
      if (typeof datos.encabezado !== 'string' || typeof datos.cierre !== 'string' || typeof datos.version !== 'string'
        || !Number.isSafeInteger(datos.firma_id) || !datos.firma || typeof datos.firma.base64 !== 'string'
        || !['image/png', 'image/jpeg'].includes(datos.firma.mime) || typeof datos.firma.nombre !== 'string') throw new Error('Respuesta inválida al consultar la plantilla.')
      setAbierta(null); setPreparacion(datos as PreparacionActa); setTab('redactar')
    } catch (e) { toast.error(mensaje(e)) } finally { setOcupado(false) }
  }
  const editar = async (id: string) => {
    setOcupado(true)
    try { setAbierta(await abrir(id)); setPreparacion(null); setSucio(false); setTab('redactar') }
    catch (e) { toast.error(mensaje(e)) } finally { setOcupado(false) }
  }
  const eliminar = async (f: Fila) => {
    if (!(await confirmar('Eliminar acta', { text: `Se eliminará «${f.titulo}» de Google Drive. Las copias ya adjuntadas a labores no se modificarán.`, ok: 'Eliminar', danger: true }))) return
    setOcupado(true)
    try { await llamar({ action: 'eliminar', id: f.id }); toast.ok('Acta eliminada'); if (pagina > 1 && lista.data?.filas.length === 1) setPagina(pagina - 1); else lista.reload() }
    catch (e) { toast.error(mensaje(e)); lista.reload() } finally { setOcupado(false) }
  }
  const archivoPdf = async (f: Fila) => {
    if (config.data == null) throw new Error('No se pudo consultar el membrete.')
    const acta = await abrir(f.id)
    const bytes = await crearPdfActa(acta.documento, acta.titulo, config.data)
    return new File([Uint8Array.from(bytes)], `${nombreArchivo(acta.titulo)}.pdf`, { type: 'application/pdf' })
  }
  const exportar = async (f: Fila, tipo: 'pdf' | 'docx') => {
    setOcupado(true)
    try {
      if (config.data == null) throw new Error('No se pudo consultar el membrete.')
      const acta = await abrir(f.id)
      const bytes = tipo === 'pdf' ? await crearPdfActa(acta.documento, acta.titulo, config.data) : await crearDocxActa(acta.documento, acta.titulo, config.data)
      descargar(bytes, `${nombreArchivo(acta.titulo)}.${tipo}`, tipo === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    } catch (e) { toast.error(mensaje(e)) } finally { setOcupado(false) }
  }
  const adjuntar = async (f: Fila, tipo: Adjunto['tipo']) => {
    setOcupado(true)
    try { setAdjunto({ archivo: await archivoPdf(f), tipo }) }
    catch (e) { toast.error(mensaje(e)) } finally { setOcupado(false) }
  }
  return <>
    <PageHeader title="Mis Actas" subtitle="Redactá y conservá tus actas de supervisión." />
    <TabBar label="Mis Actas" active={tab} onChange={(v) => void cambiarTab(v)} items={[
      { id: 'lista', label: 'Mis Actas', icon: 'list', color: 'sky' },
      { id: 'redactar', label: 'Redactar', icon: 'edit', color: 'emerald' },
      { id: 'plantilla', label: 'Plantilla', icon: 'settings', color: 'violet' },
    ]} />
    {config.error && <div class="mt-4"><Alert tone="error">{config.error}</Alert></div>}
    {tab === 'plantilla' && <div class="mt-4"><PlantillaActa usuario={usuario} /></div>}
    {tab === 'redactar' && config.data != null && <div class="mt-4"><EditorActa key={abierta?.documento.id ?? 'nueva'} abierta={abierta} preparacion={preparacion} membrete={config.data} onDirty={setSucio} onGuardado={() => { setTab('lista'); lista.reload() }} /></div>}
    {tab === 'lista' && <div class="mt-4 space-y-4">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Lbl label="Buscar por título"><input class={FIELD} type="search" value={busqueda} onInput={(e) => { setBusqueda(e.currentTarget.value); setPagina(1) }} /></Lbl>
        <Lbl label="Desde"><input class={FIELD} type="date" value={desde} onInput={(e) => { setDesde(e.currentTarget.value); setPagina(1) }} /></Lbl>
        <Lbl label="Hasta"><input class={FIELD} type="date" value={hasta} onInput={(e) => { setHasta(e.currentTarget.value); setPagina(1) }} /></Lbl>
        <Lbl label="Ordenar por"><select class={FIELD} value={orden} onChange={(e) => { setOrden(e.currentTarget.value); setPagina(1) }}><option value="recientes">Más recientes</option><option value="antiguas">Más antiguas</option><option value="titulo">Título</option></select></Lbl>
      </div>
      <div class="flex justify-end"><button type="button" class={BTN_PRIMARY} disabled={ocupado || config.data == null} onClick={() => void nueva()}><Icon name="plus" />Redactar acta</button></div>
      {lista.error && <Alert tone="error">{lista.error}</Alert>}
      {lista.loading || buscar !== busqueda ? <Spinner /> : !lista.error && lista.data && <Card>
        {!lista.data.filas.length ? <EmptyState title="Sin actas" text="No hay actas con esos criterios." /> : <ul class="divide-y divide-slate-100">
          {lista.data.filas.map((f) => <li key={f.id} class="flex items-center gap-3 py-3">
            <div class="min-w-0 flex-1"><p class="break-words font-medium text-slate-900">{f.titulo}</p><p class="mt-1 text-xs text-slate-500">Última edición: {fecha(f.updated_at)} · Creación: {fecha(f.created_at)}</p>{f.eliminando && <p class="text-xs text-amber-700">Eliminación pendiente: reintentá desde el menú.</p>}</div>
            <RowMenu flotante items={[
              { label: 'Editar', icon: 'edit', hidden: f.eliminando || ocupado, onClick: () => void editar(f.id) },
              { label: 'Descargar PDF', icon: 'download', hidden: f.eliminando || ocupado, onClick: () => void exportar(f, 'pdf') },
              { label: 'Descargar DOCX', icon: 'download', hidden: f.eliminando || ocupado, onClick: () => void exportar(f, 'docx') },
              { label: 'Adjuntar a una Labor Existente', icon: 'attachment', sep: true, hidden: f.eliminando || ocupado, onClick: () => void adjuntar(f, 'existente') },
              { label: 'Adjuntar a una Labor Nueva', icon: 'plus', hidden: f.eliminando || ocupado, onClick: () => void adjuntar(f, 'nueva') },
              { label: f.eliminando ? 'Reintentar eliminación' : 'Eliminar', icon: 'trash', sep: true, danger: true, hidden: ocupado, onClick: () => void eliminar(f) },
            ]} />
          </li>)}
        </ul>}
      </Card>}
      <Pager page={pagina} total={lista.data?.total ?? 0} size={SIZE} onPage={setPagina} />
    </div>}
    {adjunto?.tipo === 'existente' && <AdjuntarExistente archivo={adjunto.archivo} usuario={usuario} onClose={() => setAdjunto(null)} />}
    {adjunto?.tipo === 'nueva' && (cats.error ? <Modal title="Nueva labor" onClose={() => setAdjunto(null)}><Alert tone="error">{cats.error}</Alert></Modal>
      : cats.data ? <FormularioLabor item={{}} cats={cats.data} adjunto={adjunto.archivo} onClose={() => setAdjunto(null)} onDone={() => setAdjunto(null)} />
        : <Modal title="Nueva labor" onClose={() => setAdjunto(null)}><Spinner /></Modal>)}
  </>
}

function AdjuntarExistente({ archivo, usuario, onClose }: { archivo: File; usuario: string; onClose(): void }) {
  const [busqueda, setBusqueda] = useState(''), [pagina, setPagina] = useState(1)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [subido, setSubido] = useState<number | null>(null)
  const buscar = useDebounced(busqueda)
  const lista = useAsync(async () => {
    let q = supabase.from('labores').select('id,motivo,fecha', { count: 'exact' }).eq('user_id', usuario).order('fecha', { ascending: false }).order('id', { ascending: false })
    if (buscar.trim()) q = q.ilike('motivo', `%${buscar.trim().replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`)
    const r = await q.range((pagina - 1) * SIZE, pagina * SIZE - 1)
    if (r.error) throw r.error
    return { filas: r.data as { id: number; motivo: string; fecha: string }[], total: r.count ?? 0 }
  }, [usuario, buscar, pagina])
  const adjuntar = async (id: number) => {
    setBusy(true); setError('')
    let archivoAdjuntado = subido !== null
    try {
      if (subido === null) {
        await sincronizarLabor(id)
        await subirProbanza(id, archivo, () => {})
        setSubido(id)
        archivoAdjuntado = true
      }
      await sincronizarLabor(id)
      toast.ok('Copia PDF adjuntada a la labor'); onClose()
    } catch (e) { setError(archivoAdjuntado ? `El archivo se adjuntó, pero no se pudo actualizar la labor. Reintentá: ${mensaje(e)}` : mensaje(e)) }
    finally { setBusy(false) }
  }
  return <Modal title="Adjuntar a una labor existente" onClose={busy ? () => {} : onClose} wide>
    <p class="mb-3 text-sm text-slate-600">Se guardará una copia PDF independiente en la probanza. Solo podés modificar las labores de las que sos autor.</p>
    {error && <div class="mb-3"><Alert tone="error">{error}</Alert></div>}
    {subido !== null ? <button type="button" class={BTN_PRIMARY} disabled={busy} onClick={() => void adjuntar(subido)}>Reintentar actualización</button> : <>
      <Lbl label="Buscar por motivo"><input class={FIELD} type="search" value={busqueda} onInput={(e) => { setBusqueda(e.currentTarget.value); setPagina(1) }} /></Lbl>
      {lista.error && <Alert tone="error">{lista.error}</Alert>}
      {lista.loading || buscar !== busqueda ? <Spinner /> : lista.data && <div class="mt-3 space-y-2">
        {!lista.data.filas.length && <EmptyState title="Sin labores propias" />}
        {lista.data.filas.map((l) => <div key={l.id} class="flex items-center gap-3 rounded-lg border border-slate-200 p-3"><div class="min-w-0 flex-1"><p class="break-words font-medium">{l.motivo}</p><p class="text-xs text-slate-500">{l.fecha}</p></div><button type="button" class={BTN_SECONDARY} disabled={busy} onClick={() => void adjuntar(l.id)}><Icon name="attachment" />Adjuntar</button></div>)}
        <Pager page={pagina} total={lista.data.total} size={SIZE} onPage={setPagina} />
      </div>}
    </>}
  </Modal>
}
