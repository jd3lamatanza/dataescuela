import { useState } from 'preact/hooks'
import { abrirActa, descargarActa, fechaActa, type ActaAbierta } from '../lib/actas'
import { useAuth } from '../lib/auth'
import { useAsync, useDebounced } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import { Alert, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, Pager, RowMenu, Spinner, toast } from '../ui/kit'

type Inspector = { id: string; nombre: string; nivel_o_modalidad: string | null; activo: boolean }
type Fila = { id: string; usuario_id: string; titulo: string; inspector: string; nivel_o_modalidad: string | null; created_at: string; updated_at: string }
type Filtros = { inspector: string; buscar: string; desde: string; hasta: string; orden: string; pagina: number }
const SIZE = 15
const mensaje = (e: unknown) => e instanceof Error ? e.message : 'No se pudo completar la operación.'

export function SupervisionActas() {
  const { user } = useAuth()
  if (!user || user.role !== 'distrital') return null
  return <Listado key={user.id} usuario={user.id} />
}

function Listado({ usuario }: { usuario: string }) {
  const [inspector, setInspector] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [desde, setDesde] = useState(''), [hasta, setHasta] = useState('')
  const [orden, setOrden] = useState('recientes'), [pagina, setPagina] = useState(1)
  const [ocupado, setOcupado] = useState(false)
  const [vista, setVista] = useState<{ acta: ActaAbierta; inspector: string } | null>(null)
  const buscar = useDebounced(busqueda)
  const filtros: Filtros = { inspector, buscar, desde, hasta, orden, pagina }
  const clave = JSON.stringify(filtros)
  const inspectores = useAsync(async () => {
    const r = await supabase.rpc('actas_supervision_inspectores')
    if (r.error) throw r.error
    if (!Array.isArray(r.data)) throw new Error('Respuesta inválida al consultar inspectores.')
    return r.data as Inspector[]
  }, [usuario])
  const config = useAsync(async () => {
    const r = await supabase.from('actas_configuracion').select('membrete').eq('id', true).maybeSingle()
    if (r.error) throw r.error
    return r.data?.membrete ?? ''
  }, [usuario])
  const lista = useAsync(async () => {
    const r = await supabase.rpc('actas_supervision_listar', {
      p_inspector: inspector || null, p_busqueda: buscar, p_desde: desde || null, p_hasta: hasta || null,
      p_orden: orden, p_lim: SIZE, p_offset: (pagina - 1) * SIZE,
    })
    if (r.error) throw r.error
    if (!r.data || !Array.isArray(r.data.filas) || !Number.isSafeInteger(r.data.total)) throw new Error('Respuesta inválida al consultar actas.')
    return { filas: r.data.filas as Fila[], total: r.data.total as number, clave }
  }, [clave, usuario])
  const actual = !lista.error && !lista.loading && buscar === busqueda && lista.data?.clave === clave ? lista.data : null
  const accion = async (fila: Fila, tipo: 'ver' | 'pdf' | 'docx') => {
    if (config.data == null) { toast.error('No se pudo consultar el membrete.'); return }
    setOcupado(true)
    try {
      const acta = await abrirActa(fila.id, fila.usuario_id)
      if (tipo === 'ver') setVista({ acta, inspector: fila.inspector })
      else await descargarActa(acta, config.data, tipo)
    } catch (e) { toast.error(mensaje(e)) } finally { setOcupado(false) }
  }
  return <>
    <PageHeader title="Supervisión de Actas" subtitle="Consulta de las actas de los inspectores. Acceso de solo lectura." />
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Lbl label="Inspector"><select class={FIELD} value={inspector} disabled={inspectores.loading || !!inspectores.error} onChange={(e) => { setInspector(e.currentTarget.value); setPagina(1) }}>
        <option value="">Todos los inspectores</option>
        {inspectores.data?.map((i) => <option key={i.id} value={i.id}>{i.nombre}{i.nivel_o_modalidad ? ` · ${i.nivel_o_modalidad}` : ''}{!i.activo ? ' · inactivo' : ''}</option>)}
      </select></Lbl>
      <Lbl label="Buscar por título"><input class={FIELD} type="search" value={busqueda} onInput={(e) => { setBusqueda(e.currentTarget.value); setPagina(1) }} /></Lbl>
      <Lbl label="Desde"><input class={FIELD} type="date" value={desde} onInput={(e) => { setDesde(e.currentTarget.value); setPagina(1) }} /></Lbl>
      <Lbl label="Hasta"><input class={FIELD} type="date" value={hasta} onInput={(e) => { setHasta(e.currentTarget.value); setPagina(1) }} /></Lbl>
      <Lbl label="Ordenar por"><select class={FIELD} value={orden} onChange={(e) => { setOrden(e.currentTarget.value); setPagina(1) }}>
        <option value="recientes">Más recientes</option><option value="antiguas">Más antiguas</option><option value="titulo">Título</option><option value="inspector">Inspector</option>
      </select></Lbl>
    </div>
    {inspectores.error && <div class="mt-3 space-y-2"><Alert tone="error">{inspectores.error}</Alert><button type="button" class={BTN_SECONDARY} onClick={inspectores.reload}>Reintentar inspectores</button></div>}
    {config.error && <div class="mt-3 space-y-2"><Alert tone="error">{config.error}</Alert><button type="button" class={BTN_SECONDARY} onClick={config.reload}>Reintentar membrete</button></div>}
    {lista.error && <div class="mt-3 space-y-2"><Alert tone="error">{lista.error}</Alert><button type="button" class={BTN_SECONDARY} onClick={lista.reload}>Reintentar actas</button></div>}
    {!actual && !lista.error && <Spinner />}
    {actual && <div class="mt-4">
      <p class="mb-3 text-sm text-slate-500">{actual.total} {actual.total === 1 ? 'acta' : 'actas'}</p>
      <Card>{!actual.filas.length ? <EmptyState title="Sin actas" text="No hay actas con esos criterios." /> :
        <ul class="divide-y divide-slate-100">{actual.filas.map((f) => <li key={f.id} class="flex items-center gap-3 py-3">
          <div class="min-w-0 flex-1"><p class="break-words font-medium text-slate-900">{f.titulo}</p>
            <p class="mt-1 break-words text-sm text-slate-600">{f.inspector}{f.nivel_o_modalidad ? ` · ${f.nivel_o_modalidad}` : ''}</p>
            <p class="mt-1 text-xs text-slate-500">Última edición: {fechaActa(f.updated_at)} · Creación: {fechaActa(f.created_at)}</p>
          </div>
          <RowMenu flotante items={[
            { label: 'Ver acta', icon: 'eye', hidden: ocupado || config.data == null, onClick: () => void accion(f, 'ver') },
            { label: 'Descargar PDF', icon: 'download', hidden: ocupado || config.data == null, onClick: () => void accion(f, 'pdf') },
            { label: 'Descargar DOCX', icon: 'download', hidden: ocupado || config.data == null, onClick: () => void accion(f, 'docx') },
          ]} />
        </li>)}</ul>}</Card>
      <Pager page={pagina} total={actual.total} size={SIZE} onPage={setPagina} />
    </div>}
    {vista && config.data != null && <Modal title={vista.acta.titulo} onClose={() => setVista(null)} wide>
      <p class="mb-4 text-xs text-slate-500">Inspector: {vista.inspector} · Solo lectura</p>
      <article class="space-y-5 rounded-lg border border-slate-200 bg-white p-5 text-sm leading-7 text-slate-800 sm:p-10">
        {config.data.trim() && <p class="whitespace-pre-wrap text-center font-semibold">{config.data}</p>}
        <h3 class="break-words text-center font-semibold">{vista.acta.titulo}</h3>
        <p class="whitespace-pre-wrap">{vista.acta.documento.encabezado}</p>
        {vista.acta.documento.cuerpo.map((p, index) => <p key={index} class="whitespace-pre-wrap">{p.fragmentos.length ? p.fragmentos.map((f, i) =>
          <span key={i} class={`${f.negrita ? 'font-bold ' : ''}${f.cursiva ? 'italic ' : ''}${f.subrayado ? 'underline' : ''}`}>{f.texto}</span>) : '\u00a0'}</p>)}
        <p class="whitespace-pre-wrap">{vista.acta.documento.cierre}</p>
        <div><img class="max-h-24 max-w-48 object-contain" src={`data:${vista.acta.documento.firma.mime};base64,${vista.acta.documento.firma.base64}`} alt="Firma digital" /><p>{vista.acta.documento.firma.nombre}</p></div>
      </article>
    </Modal>}
  </>
}
