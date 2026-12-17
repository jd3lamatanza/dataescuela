import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAsync, useDebounced } from '../lib/hooks'
import { go, setParams, useRoute } from '../lib/router'
import { Alert, Badge, Card, EmptyState, FIELD, PageHeader, Pager, PAGE_SIZE, RowMenu, Spinner, TabBar, Toggle, BTN_SECONDARY, confirmar, toast, type TabItem } from '../ui/kit'
import { Equipo, TIPOS, type TipoEquipo } from '../ui/Equipo'
import { FichaEscuela, nombreEscuela } from '../ui/FichaEscuela'
import { useState } from 'preact/hooks'
import { periodoActual } from './matricula/Escolar'
import { buildEscuelasXlsx, buildListadoXlsx, direccionEscuela, tablaEscuelas, type EscuelaListado } from '../lib/escuelasListado'
import { agruparEquiposPorEscuela, cargoEquipo, escuelaEquipo, esVacanteDirectivo, fechaEquipo, filtrarEquipos, leerCargosDirectivos, leerEquipos, leerInspectoresEquipos, ocultarDatosVacante, otraEscuelaEquipo, tablaEquipos } from '../lib/equiposListado'
import { buildPdf } from '../lib/export'
import { descargar, XLSX_MIME } from '../lib/download'
import { BRAND } from '../modules'
import { Icon } from '../ui/Icon'
import { cargarCuposEav, CuposEav } from '../ui/CuposEav'
import { blanquearPin, estadosPin } from '../lib/eoePinDistrital'
import { DeclaracionesIncompatibilidadEscuela } from './IncompatibilidadHoraria'

const ORDEN: Record<string, [string, string[]]> = {
  clave: ['Clave', ['clave', 'numero']], cue: ['CUE', ['cue']], codigo: ['Código', ['codigo', 'numero']], numero: ['Número', ['numero', 'clave']],
  nivel: ['Nivel', ['nivel', 'numero']], modalidad: ['Modalidad', ['modalidad', 'numero']], localidad: ['Localidad', ['localidad', 'numero']],
}
const VISTAS = [
  { id: 'ficha', label: 'Ficha de Escuela' },
  ...(Object.keys(TIPOS) as TipoEquipo[]).map((k) => ({ id: k, label: TIPOS[k].titulo })),
  { id: 'incompatibilidad', label: 'Incompatibilidad Horaria' },
]
const TABS: TabItem[] = [
  { id: 'escuelas', label: 'Escuelas', icon: 'school', color: 'sky' },
  { id: 'directivo', label: 'Equipos directivos', icon: 'users', color: 'cyan' },
  { id: 'orientacion', label: 'Equipos de orientación', icon: 'users', color: 'violet' },
  { id: 'esi', label: 'Referentes ESI', icon: 'users', color: 'rose' },
]

export function Escuelas() {
  const { user } = useAuth()
  const { params } = useRoute()
  const eid = Number(params.get('e')) || 0
  if (eid) return <Detalle id={eid} vista={params.get('v') ?? 'ficha'} from={params.get('from')} />
  const tab = user?.role === 'distrital' && TABS.some((t) => t.id === params.get('tab')) ? params.get('tab')! : 'escuelas'
  return <>
    {user?.role === 'distrital' && <TabBar items={TABS} active={tab} label="Listados de escuelas y equipos"
      onChange={(id) => setParams({ tab: id === 'escuelas' ? null : id })} />}
    {tab === 'escuelas' ? <Listado /> : <ListadoEquipos key={tab} tipo={tab as TipoEquipo} />}
  </>
}

function ListadoEquipos({ tipo }: { tipo: TipoEquipo }) {
  const { user } = useAuth()
  const [q, setQ] = useState('')
  const [nivel, setNivel] = useState('')
  const [modalidad, setModalidad] = useState('')
  const [inspector, setInspector] = useState('')
  const [cargosSeleccionados, setCargosSeleccionados] = useState<Set<string> | null>(null)
  const [provisionalesComoVacantes, setProvisionalesComoVacantes] = useState(false)
  const [soloVacantes, setSoloVacantes] = useState(false)
  const [vacantesVacias, setVacantesVacias] = useState(false)
  const [localidad, setLocalidad] = useState('')
  const [page, setPage] = useState(1)
  const [exportando, setExportando] = useState(false)
  const dq = useDebounced(q)
  const { data, loading, error, reload } = useAsync(async () => {
    const [filas, inspectores, cargos] = await Promise.all([
      leerEquipos(supabase, tipo),
      tipo === 'directivo' ? leerInspectoresEquipos(supabase) : Promise.resolve([]),
      tipo === 'directivo' ? leerCargosDirectivos(supabase) : Promise.resolve([]),
    ])
    if (tipo !== 'orientacion' || user?.role !== 'distrital') return { filas, inspectores, cargos }
    const pines = await estadosPin(filas.map((r) => r.id))
    return { filas: filas.map((r) => ({ ...r, tiene_pin: pines[r.id] })), inspectores, cargos }
  }, [tipo, user?.id, user?.role])
  const cargosDisponibles = [...new Set([...(data?.cargos ?? []), ...(data?.filas ?? []).map(cargoEquipo)])]
    .sort((a, b) => (a || 'Sin cargo').localeCompare(b || 'Sin cargo', 'es-AR'))
  const inspectorSeleccionado = data?.inspectores.find((i) => String(i.id) === inspector)
  const filtros = { busqueda: dq, nivel, localidad, modalidad, clavesInspector: inspector ? new Set(inspectorSeleccionado?.escuelas_asignadas ?? []) : null,
    inspectorNombre: inspectorSeleccionado ? inspectorSeleccionado.nombre || inspectorSeleccionado.cuil : '',
    cargos: cargosSeleccionados, provisionalesComoVacantes, soloVacantes, vacantesVacias }
  const filtradas = filtrarEquipos(data?.filas ?? [], filtros)
  const grupos = tipo === 'directivo' ? agruparEquiposPorEscuela(filtradas) : []
  const filas = tipo === 'directivo' ? grupos.flatMap((grupo) => grupo.integrantes) : filtradas
  const niveles = [...new Set((data?.filas ?? []).map((r) => r.escuela.nivel).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'es-AR'))
  const modalidades = [...new Set((data?.filas ?? []).map((r) => r.escuela.modalidad).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'es-AR'))
  const localidades = [...new Set((data?.filas ?? []).map((r) => r.escuela.localidad).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'es-AR'))
  const totalPaginas = tipo === 'directivo' ? grupos.length : filas.length
  const pagina = Math.min(page, Math.max(1, Math.ceil(totalPaginas / PAGE_SIZE)))
  const titulo = TABS.find((t) => t.id === tipo)!.label
  const listo = !loading && !error && dq === q && !!data
  const exportar = async (formato: 'xlsx' | 'pdf') => {
    setExportando(true)
    try {
      const tabla = tablaEquipos(filas, tipo, filtros, BRAND.org)
      const nombre = tipo === 'directivo' ? 'equipos-directivos' : tipo === 'orientacion' ? 'equipos-orientacion' : 'referentes-esi'
      if (formato === 'xlsx') descargar(await buildListadoXlsx(tabla, BRAND.name, 'Listado'), `${nombre}.xlsx`, XLSX_MIME)
      else {
        const respuesta = await fetch(`${import.meta.env.BASE_URL}icon-192.png?v=2`)
        if (!respuesta.ok) throw new Error('No se pudo cargar el logo de la aplicación.')
        descargar(await buildPdf(tabla, { brand: { name: BRAND.name, logo: new Uint8Array(await respuesta.arrayBuffer()) }, maxCellLines: 12 }), `${nombre}.pdf`, 'application/pdf')
      }
    } catch (e) {
      const mensaje = e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)
      toast.error(`No se pudo exportar el listado: ${mensaje}`)
    } finally { setExportando(false) }
  }
  return <>
    <PageHeader title={titulo} subtitle={`${filas.length} registro(s) en el listado`} />
    <div class={`grid gap-2 sm:grid-cols-2 ${tipo === 'directivo' ? 'lg:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-[1fr_auto_auto_auto]'}`}>
      <input type="search" class={FIELD} value={q} maxLength={80} aria-label="Buscar" placeholder="Nombre, DNI, CUIL, cargo o escuela"
        onInput={(e) => { setQ(e.currentTarget.value); setPage(1) }} />
      <select class={FIELD} aria-label="Nivel" value={nivel} onChange={(e) => { setNivel(e.currentTarget.value); setPage(1) }}><option value="">Todos los niveles</option>{niveles.map((n) => <option key={n}>{n}</option>)}</select>
      {tipo === 'directivo' && <>
        <select class={FIELD} aria-label="Modalidad" value={modalidad} onChange={(e) => { setModalidad(e.currentTarget.value); setPage(1) }}><option value="">Todas las modalidades</option>{modalidades.map((m) => <option key={m}>{m}</option>)}</select>
        <select class={FIELD} aria-label="Inspector" value={inspector} onChange={(e) => { setInspector(e.currentTarget.value); setPage(1) }}><option value="">Todos los inspectores</option>{data?.inspectores.map((i) => <option key={i.id} value={i.id}>{i.nombre || i.cuil}</option>)}</select>
      </>}
      <select class={FIELD} aria-label="Localidad" value={localidad} onChange={(e) => { setLocalidad(e.currentTarget.value); setPage(1) }}><option value="">Todas las localidades</option>{localidades.map((l) => <option key={l}>{l}</option>)}</select>
      <button class={BTN_SECONDARY} onClick={() => { setQ(''); setNivel(''); setModalidad(''); setInspector(''); setCargosSeleccionados(null); setLocalidad(''); setProvisionalesComoVacantes(false); setSoloVacantes(false); setVacantesVacias(false); setPage(1) }}>Limpiar</button>
    </div>
    {tipo === 'directivo' && <fieldset class="mt-3 rounded-md border border-slate-200 bg-white px-3 pb-2">
      <legend class="px-1 text-sm font-medium text-slate-700">Cargos a listar</legend>
      <div class="flex flex-wrap gap-x-5 gap-y-1">
        <label class="inline-flex min-h-9 items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" class="size-4 accent-sky-600" checked={cargosSeleccionados === null} disabled={!data || !cargosDisponibles.length}
            onChange={(e) => { setCargosSeleccionados(e.currentTarget.checked ? null : new Set()); setPage(1) }} />
          Todos los cargos
        </label>
        {cargosDisponibles.map((cargo) => <label key={cargo} class="inline-flex min-h-9 items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" class="size-4 accent-sky-600" checked={cargosSeleccionados === null || cargosSeleccionados.has(cargo)}
            onChange={(e) => {
              const seleccion = new Set(cargosSeleccionados ?? cargosDisponibles)
              if (e.currentTarget.checked) seleccion.add(cargo); else seleccion.delete(cargo)
              setCargosSeleccionados(seleccion.size === cargosDisponibles.length ? null : seleccion)
              setPage(1)
            }} />
          {cargo || 'Sin cargo'}
        </label>)}
      </div>
    </fieldset>}
    {tipo === 'directivo' && <div class="mt-3 flex flex-wrap gap-x-6 gap-y-2">
      <Toggle label="Mostrar Provisionales como vacantes" checked={provisionalesComoVacantes} onChange={(v) => { setProvisionalesComoVacantes(v); setPage(1) }} />
      <Toggle label="Mostrar sólo vacantes" checked={soloVacantes} onChange={(v) => { setSoloVacantes(v); setPage(1) }} />
      <Toggle label="Mostrar Vacantes Vacías" checked={vacantesVacias} onChange={(v) => { setVacantesVacias(v); setPage(1) }} />
    </div>}
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" class={BTN_SECONDARY} disabled={!listo || exportando || !filas.length} onClick={() => void exportar('xlsx')}><Icon name="download" class="size-4" />Excel</button>
      <button type="button" class={BTN_SECONDARY} disabled={!listo || exportando || !filas.length} onClick={() => void exportar('pdf')}><Icon name="download" class="size-4" />PDF</button>
      <span class="text-xs text-slate-500">Se exportan todos los resultados filtrados.</span>
    </div>
    {error && <div class="mt-3"><Alert tone="error">{error}</Alert></div>}
    {tipo === 'directivo' && (!loading || !!data) && !error && grupos.length > 0 ? <div class="mt-3 space-y-3">
      {grupos.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE).map((grupo) => <Card key={grupo.escuelaId}>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">{escuelaEquipo(grupo.escuela)}</h2>
            <p class="text-xs text-slate-600">{grupo.escuela.clave || 'Sin clave'} · CUE {grupo.escuela.cue}</p>
            <p class="text-xs text-slate-500">{[grupo.escuela.nivel, grupo.escuela.modalidad, grupo.escuela.localidad].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" class={BTN_SECONDARY} onClick={() => setParams({ e: grupo.escuelaId, v: tipo })}>Ver escuela</button>
        </div>
        <ul class="mt-3 divide-y divide-slate-200 border-t border-slate-200">
          {grupo.integrantes.map((r) => <li key={r.id} class="py-3 last:pb-0">
            {ocultarDatosVacante(r, filtros) ? <>
              <p class="font-semibold">{cargoEquipo(r)}</p>
              <div class="mt-1"><Badge tone="amber">Vacante</Badge></div>
            </> : <>
              <p class="text-xs text-slate-600">{[cargoEquipo(r), r.revista?.nombre].filter(Boolean).join(' · ')}</p>
              <p class="font-semibold">{r.apellido_nombre}</p>
              {(provisionalesComoVacantes || soloVacantes) && esVacanteDirectivo(r) && <div class="mt-1"><Badge tone="amber">Vacante cubierta por provisional</Badge></div>}
              <p class="text-xs text-slate-600">{[r.toma_posesion && `Toma ${fechaEquipo(r.toma_posesion)}`, r.cuil && `CUIL ${r.cuil}`].filter(Boolean).join(' · ')}</p>
              <p class="text-xs text-slate-500">{[r.telefono, r.email, r.cargo_base && `Cargo base: ${r.cargo_base}`].filter(Boolean).join(' · ')}</p>
            </>}
          </li>)}
        </ul>
      </Card>)}
    </div> : <Card class="mt-3">
      {loading && !data ? <Spinner /> : error ? <p class="text-sm text-slate-500">No se pudo cargar el listado.</p> : !filas.length ? <EmptyState title="Sin resultados" text="Probá con otros filtros." /> :
        <ul class="-my-4 divide-y divide-slate-200">
          {filas.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE).map((r) => <li key={r.id} class="flex items-start justify-between gap-3 py-3">
            <div class="min-w-0">
              <p class="font-semibold">{r.apellido_nombre}</p>
              <p class="text-xs text-slate-600">{escuelaEquipo(r.escuela)} · {r.escuela.clave || 'Sin clave'} · CUE {r.escuela.cue}</p>
              <p class="text-xs text-slate-500">{[r.escuela.nivel, r.escuela.localidad].filter(Boolean).join(' · ')}</p>
              {tipo === 'esi'
                ? <><p class="text-xs text-slate-600">{[r.dni && `DNI ${r.dni}`, cargoEquipo(r), r.area, r.turno].filter(Boolean).join(' · ')}</p><p class="text-xs text-slate-500">Otra escuela: {otraEscuelaEquipo(r)}</p></>
                : <><p class="text-xs text-slate-600">{[cargoEquipo(r), r.revista?.nombre, r.toma_posesion && `Toma ${fechaEquipo(r.toma_posesion)}`, r.cuil && `CUIL ${r.cuil}`].filter(Boolean).join(' · ')}</p><p class="text-xs text-slate-500">{[r.telefono, r.email, r.cargo_base && `Cargo base: ${r.cargo_base}`].filter(Boolean).join(' · ')}</p></>}
              {tipo === 'orientacion' && user?.role === 'distrital' && <div class="mt-1"><Badge tone={r.tiene_pin ? 'green' : 'amber'}>{r.tiene_pin === undefined ? 'PIN no disponible' : r.tiene_pin ? 'PIN configurado' : 'Sin PIN'}</Badge></div>}
            </div>
            {tipo === 'orientacion' && user?.role === 'distrital' ? <RowMenu flotante items={[
              { label: 'Ver escuela', icon: 'eye', onClick: () => setParams({ e: r.escuela_id, v: tipo }) },
              { label: 'Blanquear PIN', icon: 'unlock', danger: true, hidden: !r.tiene_pin, onClick: async () => { if (await blanquearPin(r.escuela_id, r.id, r.apellido_nombre)) reload() } },
            ]} /> : <button type="button" class={BTN_SECONDARY} onClick={() => setParams({ e: r.escuela_id, v: tipo })}>Ver escuela</button>}
          </li>)}
        </ul>}
    </Card>}
    <Pager page={pagina} total={totalPaginas} onPage={setPage} />
  </>
}

function Listado() {
  const { user } = useAuth()
  const { params } = useRoute()
  const [q, setQ] = useState(params.get('q') ?? '')
  const dq = useDebounced(q)
  const nivel = params.get('nivel') ?? ''
  const localidad = params.get('localidad') ?? ''
  const orden = params.get('orden') && ORDEN[params.get('orden')!] ? params.get('orden')! : 'clave'
  const desc = params.get('dir') === 'desc'
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [exportando, setExportando] = useState(false)
  const [editarCupos, setEditarCupos] = useState<{ id: number; nombre: string; cupos: number | null } | null>(null)

  const niveles = useAsync(async () => {
    const r = await supabase.from('escuelas').select('nivel')
    if (r.error) throw r.error
    return [...new Set((r.data ?? []).map((x) => x.nivel).filter(Boolean) as string[])].sort()
  }, [user?.id, user?.role])
  const localidades = useAsync(async () => {
    const resultado: string[] = []
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from('escuelas').select('localidad').order('id').range(offset, offset + 499)
      if (error) throw error
      resultado.push(...data.map((e) => e.localidad).filter((v): v is string => !!v))
      if (data.length < 500) break
    }
    return [...new Set(resultado)].sort((a, b) => a.localeCompare(b, 'es-AR'))
  }, [user?.id, user?.role])
  const consulta = (busqueda: string) => {
    let s = supabase.from('escuelas').select('id,clave,cue,codigo,numero,nivel,modalidad,localidad,calle,nu_calle,te', { count: 'exact' })
    if (nivel) s = s.eq('nivel', nivel)
    if (localidad) s = s.eq('localidad', localidad)
    const t = busqueda.trim().slice(0, 80).replace(/[,()%*\\]/g, ' ')
    if (t) s = s.or(['clave', 'cue', 'codigo', 'nivel', 'modalidad', 'localidad'].map((k) => `${k}.ilike.%${t}%`).concat(/^\d+$/.test(t) ? [`numero.eq.${t}`] : []).join(','))
    ORDEN[orden][1].forEach((c, i) => { s = s.order(c, { ascending: i === 0 ? !desc : true, nullsFirst: false }) })
    return s.order('id')
  }
  const { data, loading, error, reload } = useAsync(async () => {
    const r = await consulta(dq).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    if (r.error) throw r.error
    const cupos = user?.role === 'distrital' ? await cargarCuposEav(r.data.map((e) => e.id)) : {}
    return { rows: r.data, total: r.count ?? 0, cupos }
  }, [dq, nivel, localidad, orden, desc, page, user?.id, user?.role])

  const exportar = async (tipo: 'xlsx' | 'pdf') => {
    setExportando(true)
    try {
      const rows: EscuelaListado[] = []
      const cupos: Record<number, number> = {}
      for (let offset = 0; ; offset += 500) {
        const r = await consulta(q).range(offset, offset + 499)
        if (r.error) throw r.error
        rows.push(...r.data)
        if (user?.role === 'distrital') Object.assign(cupos, await cargarCuposEav(r.data.map((e) => e.id)))
        if (r.data.length < 500) break
      }
      if (!rows.length) { toast.info('No hay escuelas para exportar con estos filtros.'); return }
      const tabla = tablaEscuelas(rows, { localidad, nivel, busqueda: q.trim() }, BRAND.org, user?.role === 'distrital' ? cupos : undefined)
      if (tipo === 'xlsx') descargar(await buildEscuelasXlsx(tabla, BRAND.name), 'listado-escuelas.xlsx', XLSX_MIME)
      else {
        const respuesta = await fetch(`${import.meta.env.BASE_URL}icon-192.png?v=2`)
        if (!respuesta.ok) throw new Error('No se pudo cargar el logo de la aplicación.')
        const pdf = await buildPdf(tabla, { brand: { name: BRAND.name, logo: new Uint8Array(await respuesta.arrayBuffer()) }, maxCellLines: 12 })
        descargar(pdf, 'listado-escuelas.pdf', 'application/pdf')
      }
    } catch (e) {
      const mensaje = e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)
      toast.error(`No se pudo exportar el listado: ${mensaje}`)
    }
    finally { setExportando(false) }
  }

  const jefatura = user?.role === 'distrital'
  const ver = (id: number, v = 'ficha') => setParams({ e: id, v: v === 'ficha' ? null : v })
  const verAgenda = (cue: string, ambito: 'directivo' | 'eoe') => {
    const params = new URLSearchParams({ cue, from: 'escuelas' })
    if (jefatura && ambito === 'eoe') params.set('a', 'eoe')
    const ruta = jefatura ? '/agenda-supervision-distrito' : ambito === 'eoe' ? '/agenda-eoes' : '/agenda-directivos'
    go(`${ruta}?${params}`)
  }
  const reset = async (e: { id: number; clave: string | null; cue: string }, rol: 'escolar' | 'eav' | 'eoe') => {
    const cuenta = { escolar: 'Escuela', eav: 'EAV', eoe: 'EOE' }[rol]
    if (!(await confirmar(`Restablecer contraseña ${cuenta}`, { text: `Se restablecerá la contraseña ${cuenta} de ${e.clave || e.cue} y se cerrarán sus sesiones. El estado de la cuenta no cambiará. No se enviará correo automáticamente. Para definir su contraseña, el destinatario necesita un correo registrado y debe solicitar su enlace individual mediante «¿Olvidaste tu contraseña?» en la pantalla de ingreso.`, ok: 'Restablecer', danger: true }))) return
    const { error } = await supabase.rpc('escuela_reset_cuenta', { p_escuela: e.id, p_rol: rol })
    if (error) return toast.error(error.message)
    toast.ok(`Contraseña ${cuenta} restablecida`)
  }
  const habilitarMatricula = async (e: { id: number; clave: string }) => {
    const per = await periodoActual()
    const { data: on, error } = await supabase.rpc('matricula_habilitar', { p_escuela: e.id, p_ciclo: per.ciclo, p_mes: per.mes })
    if (error) return toast.error(error.message)
    toast.ok(on ? `Carga de matrícula habilitada para ${e.clave}` : `Carga de matrícula deshabilitada para ${e.clave}`)
  }
  const Menu = ({ e }: { e: any }) => (
    <RowMenu flotante items={[
      { label: 'Ficha de Escuela', onClick: () => ver(e.id) },
      { label: 'Equipo Directivo', onClick: () => ver(e.id, 'directivo') },
      { label: 'Equipo de Orientación', onClick: () => ver(e.id, 'orientacion') },
      { label: 'Agenda de Directivos', icon: 'calendar', onClick: () => verAgenda(e.cue, 'directivo') },
      { label: 'Agenda de Orientación', icon: 'calendar', hidden: !jefatura && !user?.psicologia, onClick: () => verAgenda(e.cue, 'eoe') },
      { label: 'Referentes ESI', onClick: () => ver(e.id, 'esi') },
      { label: 'Asignar cupos EAV', hidden: !jefatura, onClick: () => setEditarCupos({ id: e.id, nombre: [e.codigo, e.numero, e.clave].filter(Boolean).join(' · ') || e.cue, cupos: data?.cupos[e.id] ?? null }) },
      { label: 'Habilitar/Deshabilitar carga de matrícula', icon: 'unlock', sep: true, hidden: !jefatura, onClick: () => habilitarMatricula(e) },
      { label: 'Restablecer contraseña Escuela', danger: true, hidden: !jefatura, onClick: () => reset(e, 'escolar') },
      { label: 'Restablecer contraseña EAV', danger: true, hidden: !jefatura, onClick: () => reset(e, 'eav') },
      { label: 'Restablecer contraseña EOE', danger: true, hidden: !jefatura, onClick: () => reset(e, 'eoe') },
    ]} />
  )

  return (
    <>
      <PageHeader title="Escuelas" subtitle={`Padrón de escuelas · ${data?.total ?? 0} en el listado`} />
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto_auto]">
        <input type="search" class={FIELD} placeholder="Clave, CUE, código, número, nivel o localidad" value={q} maxLength={80} aria-label="Buscar"
          onInput={(e) => { setQ(e.currentTarget.value); setParams({ q: e.currentTarget.value, page: null }) }} />
        <select class={FIELD} value={nivel} aria-label="Nivel" onChange={(e) => setParams({ nivel: e.currentTarget.value, page: null })}><option value="">Todos los niveles</option>{niveles.data?.map((n) => <option key={n} value={n}>{n}</option>)}</select>
        <select class={FIELD} value={localidad} aria-label="Localidad" onChange={(e) => setParams({ localidad: e.currentTarget.value, page: null })}><option value="">Todas las localidades</option>{localidades.data?.map((l) => <option key={l} value={l}>{l}</option>)}</select>
        <select class={FIELD} value={orden} aria-label="Ordenar por" onChange={(e) => setParams({ orden: e.currentTarget.value, page: null })}>{Object.entries(ORDEN).map(([k, [l]]) => <option key={k} value={k}>Orden: {l}</option>)}</select>
        <select class={FIELD} value={desc ? 'desc' : 'asc'} aria-label="Dirección" onChange={(e) => setParams({ dir: e.currentTarget.value === 'desc' ? 'desc' : null, page: null })}><option value="asc">Ascendente</option><option value="desc">Descendente</option></select>
        <button class={BTN_SECONDARY} onClick={() => { setQ(''); setParams({ q: null, nivel: null, localidad: null, orden: null, dir: null, page: null }) }}>Limpiar</button>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" class={BTN_SECONDARY} disabled={exportando || loading || !data?.total} onClick={() => void exportar('xlsx')}><Icon name="download" class="size-4" />Excel</button>
        <button type="button" class={BTN_SECONDARY} disabled={exportando || loading || !data?.total} onClick={() => void exportar('pdf')}><Icon name="download" class="size-4" />PDF</button>
      </div>
      {localidades.error && <div class="mt-3"><Alert tone="error">No se pudieron cargar las localidades: {localidades.error}</Alert></div>}
      {niveles.error && <div class="mt-3"><Alert tone="error">No se pudieron cargar los niveles: {niveles.error}</Alert></div>}
      {error && <div class="mt-3"><Alert tone="error">{error}</Alert></div>}
      <Card class="mt-3">
        {loading && !data ? <Spinner /> : !data?.rows.length ? <EmptyState title="Sin resultados" text="Probá con otros filtros." /> : (
          <>
            <div class="-m-4 hidden overflow-x-auto md:block">
              <table class="w-full text-left text-sm">
                <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Clave', 'CUE', 'Código', 'Número', 'Nivel', 'Modalidad', 'Localidad', 'Dirección', 'Teléfono', ...(jefatura ? ['Cupos EAV'] : []), ''].map((h) => <th key={h} class="px-3 py-2">{h}</th>)}</tr></thead>
                <tbody class="divide-y divide-slate-100">
                  {data.rows.map((e) => (
                    <tr key={e.id} class="hover:bg-slate-50">
                      <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-medium">{e.clave}</td>
                      <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{e.cue}</td>
                      <td class="px-3 py-2.5 text-xs">{e.codigo}</td><td class="px-3 py-2.5 text-xs">{e.numero}</td>
                      <td class="px-3 py-2.5 text-xs">{e.nivel}</td><td class="px-3 py-2.5 text-xs">{e.modalidad}</td><td class="px-3 py-2.5 text-xs">{e.localidad}</td>
                      <td class="px-3 py-2.5 text-xs">{direccionEscuela(e) || '—'}</td><td class="px-3 py-2.5 text-xs">{e.te || '—'}</td>
                      {jefatura && <td class="px-3 py-2.5 text-xs">{data.cupos[e.id] ?? 'Sin asignar'}</td>}
                      <td class="px-3 py-2.5"><Menu e={e} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul class="-my-4 divide-y divide-slate-200 md:hidden">
              {data.rows.map((e) => (
                <li key={e.id} class="flex items-start justify-between gap-2 py-3">
                  <div class="min-w-0">
                    <p class="font-semibold">{e.codigo} {e.numero}</p>
                    <p class="font-mono text-xs text-slate-500">{e.clave} · CUE {e.cue}</p>
                    <p class="text-xs text-slate-600">{[e.nivel, e.modalidad].filter(Boolean).join(' · ')}</p>
                    <p class="text-xs text-slate-500">{e.localidad}</p>
                    <p class="text-xs text-slate-600">Dirección: {direccionEscuela(e) || '—'}</p><p class="text-xs text-slate-600">Teléfono: {e.te || '—'}</p>
                    {jefatura && <p class="text-xs text-slate-600">Cupos EAV: {data.cupos[e.id] ?? 'Sin asignar'}</p>}
                  </div>
                  <Menu e={e} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <Pager page={page} total={data?.total ?? 0} onPage={(p) => setParams({ page: p > 1 ? p : null })} />
      {editarCupos && <CuposEav escuela={editarCupos} cupos={editarCupos.cupos} onClose={() => setEditarCupos(null)} onDone={() => { setEditarCupos(null); reload() }} />}
    </>
  )
}

function Detalle({ id, vista, from }: { id: number; vista: string; from: string | null }) {
  const { data, error } = useAsync(async () => {
    const r = await supabase.from('escuelas').select('id,clave,cue,tipo,numero,nombre').eq('id', id).maybeSingle()
    if (r.error) throw r.error
    if (!r.data) throw new Error('La escuela no existe o no está asignada a tu área')
    return r.data
  }, [id])
  const v = VISTAS.some((x) => x.id === vista) ? vista : 'ficha'
  const volver = () => from === 'eav' ? go('/eav') : setParams({ e: null, v: null, from: null })
  return (
    <>
      <button class="inline-flex min-h-11 items-center text-sm font-medium text-blue-700 hover:underline" onClick={volver}>← Volver al listado</button>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <PageHeader title={VISTAS.find((x) => x.id === v)!.label} subtitle={`${data.clave} · ${nombreEscuela(data)}`} />
          <nav class="flex gap-2 overflow-x-auto text-sm">
            {VISTAS.map((x) => <button key={x.id} onClick={() => setParams({ v: x.id === 'ficha' ? null : x.id })} class={`min-h-10 whitespace-nowrap rounded-full px-3 font-medium ${x.id === v ? 'bg-sky-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{x.label}</button>)}
          </nav>
          <div class="mt-3">{v === 'ficha' ? <FichaEscuela id={id} onCancel={volver} />
            : v === 'incompatibilidad' ? <DeclaracionesIncompatibilidadEscuela escuelaId={id} />
            : <Equipo escuelaId={id} tipo={v as TipoEquipo} />}</div>
        </>
      )}
    </>
  )
}
