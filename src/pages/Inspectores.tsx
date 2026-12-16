import { useMemo, useRef, useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { fechaTxt, hoyArgentina } from '../lib/agendaEquipo'
import { exportarCargaInspectores, porcentajeCarga, type DatosCarga } from '../lib/inspectoresCargaExport'
import { setParams, useRoute } from '../lib/router'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PageHeader, RowMenu, Spinner, TabBar, confirmar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'

interface Insp {
  id: number; user_id: string | null; nombre: string | null; cuil: string; modalidad_id: number | null; nivel_o_modalidad: string | null
  situacion_revista: string | null; revista_id: number | null; cargo_base: string | null; fecha_toma_posesion: string | null; telefono: string | null; email: string | null
  escuelas_asignadas: string[]; activo: boolean; archivado: boolean
}
const TABS: TabItem[] = [
  { id: 'listado', label: 'Inspectores', icon: 'users', color: 'sky' },
  { id: 'archivados', label: 'Archivados', icon: 'archive', color: 'amber' },
  { id: 'carga', label: 'Carga de información', icon: 'chart', color: 'violet' },
]
const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
const dias = (iso: string) => Math.round((Date.parse(DIA.format(new Date())) - Date.parse(DIA.format(new Date(iso)))) / 864e5)

/** Último acceso en lenguaje natural, con un indicador de color según la antigüedad. */
function Acceso({ iso }: { iso?: string | null }) {
  const d = iso ? Math.max(0, dias(iso)) : null
  const [txt, dot, chip] = d === null ? ['Nunca', 'bg-slate-300', 'bg-slate-100 text-slate-600']
    : d === 0 ? ['Hoy', 'bg-emerald-500', 'bg-emerald-50 text-emerald-800']
    : d === 1 ? ['Ayer', 'bg-emerald-400', 'bg-emerald-50 text-emerald-700']
    : d <= 7 ? [`Hace ${d} días`, 'bg-sky-500', 'bg-sky-50 text-sky-800']
    : d <= 30 ? [`Hace ${d} días`, 'bg-amber-500', 'bg-amber-50 text-amber-800']
    : [`Hace ${d} días`, 'bg-rose-500', 'bg-rose-50 text-rose-800']
  return <span title={iso ? new Date(iso).toLocaleString('es-AR') : 'Nunca ingresó'} class={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${chip}`}><span class={`size-2 rounded-full ${dot}`} />{txt}</span>
}

interface Modalidad { id: number; nombre: string }

export function Inspectores() {
  const { params } = useRoute()
  const tab = params.get('tab') === 'carga' ? 'carga' : params.get('tab') === 'archivados' ? 'archivados' : 'listado'
  const [q, setQ] = useState('')
  const [mod, setMod] = useState('')
  const [estado, setEstado] = useState('')
  const [edit, setEdit] = useState<Partial<Insp> | null>(null)
  const [asignar, setAsignar] = useState<Insp | null>(null)
  const { data, loading, error, reload } = useAsync(async () => {
    const [i, m, r, a] = await Promise.all([
      supabase.from('inspectores').select('*').order('nombre'),
      supabase.from('modalidades_inspeccion').select('id, nombre').eq('activo', true).order('orden'),
      supabase.from('catalogos').select('id, nombre').eq('coleccion', 'situacion_revista').eq('activo', true).order('orden'),
      supabase.rpc('inspectores_acceso'),
    ])
    if (i.error) throw i.error
    if (m.error) throw m.error
    if (r.error) throw r.error
    const acceso = new Map(((a.data ?? []) as { user_id: string; ultimo_acceso: string | null }[]).map((x) => [x.user_id, x.ultimo_acceso]))
    return { acceso, insp: i.data as Insp[], mods: m.data as Modalidad[], revistas: r.data as Modalidad[] }
  })

  const run = async (p: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const { error } = await p
    if (error) toast.error(error.message)
    else { toast.ok(ok); reload() }
  }
  const activo = async (i: Insp) => {
    if (i.activo && !(await confirmar('Desactivar inspector', { text: `${i.nombre ?? i.cuil} no podrá ingresar a la aplicación.`, ok: 'Desactivar', danger: true }))) return
    run(supabase.rpc('inspector_activo', { p_id: i.id, p_activo: !i.activo }), i.activo ? 'Inspector desactivado' : 'Inspector activado')
  }
  const archivar = async (i: Insp) => {
    const accion = i.archivado ? 'Restaurar' : 'Archivar'
    if (!(await confirmar(`${accion} inspector`, {
      text: i.archivado ? `${i.nombre ?? i.cuil} volverá al listado y permanecerá inactivo.` : `${i.nombre ?? i.cuil} se moverá a Archivados. Se conservarán sus datos.`,
      ok: accion,
    }))) return
    await run(supabase.rpc('inspector_archivar', { p_id: i.id, p_archivar: !i.archivado }), i.archivado ? 'Inspector restaurado' : 'Inspector archivado')
  }
  const crearUsuario = async (i: Insp) => {
    if (!i.email?.trim()) return toast.error('Primero completá el correo de recuperación del inspector en Editar.')
    if (!(await confirmar('Crear usuario', { text: `Se creará el usuario de ${i.nombre ?? i.cuil} con su CUIL. No se enviará correo automáticamente. Para definir su contraseña, el destinatario necesita un correo registrado y debe solicitar su enlace individual mediante «¿Olvidaste tu contraseña?» en la pantalla de ingreso.`, ok: 'Crear' }))) return
    await run(supabase.rpc('inspector_crear_usuario', { p_id: i.id }), 'Usuario creado')
  }
  const menuArchivado = (i: Insp) => [{ label: 'Restaurar', onClick: () => archivar(i) }]
  const menu = (i: Insp) => [
    { label: 'Editar', onClick: () => setEdit(i) },
    { label: 'Asignar escuelas', onClick: () => setAsignar(i), icon: 'school' as const },
    { label: 'Crear usuario', onClick: () => crearUsuario(i), hidden: !!i.user_id },
    { label: i.activo ? 'Desactivar' : 'Activar', onClick: () => activo(i), danger: i.activo },
    { label: 'Archivar', onClick: () => archivar(i), icon: 'archive' as const, hidden: i.activo },
  ]

  const t = q.trim().toLowerCase()
  const rows = (data?.insp ?? []).filter((i) =>
    i.archivado === (tab === 'archivados') &&
    (!t || `${i.nombre ?? ''} ${i.cuil}`.toLowerCase().includes(t)) &&
    (!mod || String(i.modalidad_id) === mod) &&
    (!estado || (estado === 'act') === i.activo))
  const nombreMod = (i: Insp) => data?.mods.find((m) => m.id === i.modalidad_id)?.nombre ?? i.nivel_o_modalidad ?? '—'
  const badges = (i: Insp) => (
    <span class="inline-flex flex-wrap gap-1">
      <Badge tone={i.activo ? 'green' : 'red'}>{i.activo ? 'Activo' : 'Inactivo'}</Badge>
      {!i.user_id && <Badge tone="amber">Sin usuario</Badge>}
    </span>
  )

  return (
    <>
      <PageHeader title="Inspectores" subtitle="Alta, edición y activación de inspectores. Cada alta crea su usuario areal."
        actions={tab === 'listado' && <button class={BTN_PRIMARY} onClick={() => setEdit({ activo: true })}>Nuevo inspector</button>} />
      <TabBar label="Secciones de inspectores" items={TABS} active={tab} onChange={(id) => { setParams({ tab: id === 'listado' ? null : id }); setEstado('') }} />
      {tab === 'carga' ? <CargaInspectores /> : <>
      <div class="grid gap-2 sm:grid-cols-3">
        <input type="search" class={FIELD} placeholder="Nombre o CUIL" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Buscar" />
        <select class={FIELD} value={mod} onChange={(e) => setMod(e.currentTarget.value)} aria-label="Modalidad">
          <option value="">Todas las modalidades</option>
          {data?.mods.map((m) => <option value={m.id}>{m.nombre}</option>)}
        </select>
        <select class={FIELD} value={estado} onChange={(e) => setEstado(e.currentTarget.value)} aria-label="Estado">
          <option value="">Estado: todos</option><option value="act">Activos</option><option value="ina">Inactivos</option>
        </select>
      </div>
      <Card class="mt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data ? <Spinner /> : !data ? null : rows.length === 0 ? <EmptyState title={tab === 'archivados' ? 'Sin inspectores archivados' : 'Sin inspectores'} text="Probá con otros filtros." /> : (
          <>
            <div class="-m-4 hidden overflow-x-auto md:block">
              <table class="w-full text-left text-sm">
                <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr><th class="px-3 py-2">Nombre</th><th class="px-3 py-2">CUIL</th><th class="px-3 py-2">Modalidad</th><th class="px-3 py-2">Escuelas</th><th class="px-3 py-2">Último acceso</th><th class="px-3 py-2">Estado</th><th class="w-12 px-3 py-2" /></tr></thead>
                <tbody class="divide-y divide-slate-100">
                  {rows.map((i) => (
                    <tr key={i.id} class="hover:bg-slate-50">
                      <td class="px-3 py-2.5 font-medium text-slate-900">{i.nombre ?? '—'}</td>
                      <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{i.cuil}</td>
                      <td class="px-3 py-2.5 text-xs">{nombreMod(i)}</td>
                      <td class="px-3 py-2.5 text-xs">{i.escuelas_asignadas.length}</td>
                      <td class="px-3 py-2.5"><Acceso iso={i.user_id ? data?.acceso.get(i.user_id) : null} /></td>
                      <td class="px-3 py-2.5">{badges(i)}</td>
                      <td class="px-3 py-2.5"><RowMenu items={i.archivado ? menuArchivado(i) : menu(i)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul class="-my-4 divide-y divide-slate-200 md:hidden">
              {rows.map((i) => (
                <li key={i.id} class="space-y-1.5 py-3">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0"><p class="font-semibold">{i.nombre ?? '—'}</p><p class="text-xs text-slate-500"><span class="font-mono">{i.cuil}</span> · {nombreMod(i)} · {i.escuelas_asignadas.length} escuelas</p></div>
                    <RowMenu items={i.archivado ? menuArchivado(i) : menu(i)} />
                  </div>
                  <span class="flex flex-wrap items-center gap-1">{badges(i)}<Acceso iso={i.user_id ? data?.acceso.get(i.user_id) : null} /></span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      </>}
      {asignar && <Asignar i={asignar} onClose={() => setAsignar(null)} onDone={() => { setAsignar(null); reload() }} />}
      {edit && data && <Form i={edit} mods={data.mods} revistas={data.revistas} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </>
  )
}

function CargaInspectores() {
  const lista = useRef<HTMLDivElement>(null)
  const [exportando, setExportando] = useState(false)
  const [periodo, setPeriodo] = useState(() => {
    const hasta = hoyArgentina()
    const fecha = new Date(`${hasta}T00:00:00Z`)
    fecha.setUTCDate(fecha.getUTCDate() - 29)
    return { desde: fecha.toISOString().slice(0, 10), hasta }
  })
  const [filtro, setFiltro] = useState(periodo)
  const { data, error, loading } = useAsync(async () => {
    const r = await supabase.rpc('inspectores_carga', { p_desde: filtro.desde, p_hasta: filtro.hasta })
    if (r.error) throw r.error
    const resultado = r.data as Omit<DatosCarga, 'desde' | 'hasta'> | null
    if (!resultado || !Number.isInteger(resultado.habiles) || resultado.habiles < 0 || !Array.isArray(resultado.filas)) throw new Error('Respuesta inválida al consultar la carga de inspectores.')
    return { ...resultado, ...filtro }
  }, [filtro.desde, filtro.hasta])
  const exportar = async (tipo: 'pdf' | 'png') => {
    if (!data || !lista.current) return toast.error('La lista todavía no está disponible para exportar.')
    setExportando(true)
    try { await exportarCargaInspectores(tipo, data, lista.current) }
    catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
    finally { setExportando(false) }
  }
  const carga = (titulo: string, dias: number, cantidad: number, unidad: string) => {
    const pct = porcentajeCarga(dias, data?.habiles ?? 0)
    return <div class="min-w-0">
      <div class="flex justify-between gap-2 text-sm"><span>{titulo}</span><strong>{pct}%</strong></div>
      <div class="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`Carga de ${titulo.toLowerCase()}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div class={`h-full rounded-full ${pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${pct}%` }} />
      </div>
      <p class="mt-1 text-xs text-slate-500">{dias} de {data?.habiles} días hábiles · {cantidad} {unidad}</p>
    </div>
  }
  return <>
    <form class="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); setFiltro(periodo) }}>
      <Lbl label="Desde"><input class={FIELD} type="date" required max={periodo.hasta || undefined} value={periodo.desde} onInput={(e) => setPeriodo({ ...periodo, desde: e.currentTarget.value })} /></Lbl>
      <Lbl label="Hasta"><input class={FIELD} type="date" required min={periodo.desde || undefined} value={periodo.hasta} onInput={(e) => setPeriodo({ ...periodo, hasta: e.currentTarget.value })} /></Lbl>
      <button class={BTN_PRIMARY}><Icon name="search" />Consultar</button>
    </form>
    {error ? <div class="mt-3"><Alert tone="error">{error}</Alert></div> : loading ? <Spinner /> : data && <>
      <div class="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" class={BTN_SECONDARY} disabled={exportando || !data.filas.length} onClick={() => void exportar('pdf')}><Icon name="download" />Exportar PDF</button>
        <button type="button" class={BTN_SECONDARY} disabled={exportando || !data.filas.length} onClick={() => void exportar('png')}><Icon name="download" />Exportar PNG</button>
      </div>
      <div ref={lista} class="bg-white">
      <p class="mt-3 text-sm font-medium text-slate-700">Carga de información · {fechaTxt(data.desde)} al {fechaTxt(data.hasta)}</p>
      <p class="mt-1 text-xs text-slate-500">Porcentaje de días hábiles con al menos una carga, sin fines de semana ni feriados. Las cantidades incluyen todos los registros del período.</p>
      <Card class="mt-3">
        {!data.filas.length ? <EmptyState title="Sin inspectores" /> : <ul class="-my-4 divide-y divide-slate-200">
          {data.filas.map((i) => <li key={i.id} class="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div class="min-w-0"><p class="font-semibold text-slate-900">{i.nombre}</p><div class="mt-1 flex flex-wrap gap-1">
              {!i.activo && <Badge tone="red">Inactivo</Badge>}{!i.user_id && <Badge tone="amber">Sin usuario</Badge>}
            </div></div>
            {i.user_id ? <div class="grid gap-3 sm:grid-cols-2">{carga('Labores', i.labores_dias, i.labores, 'labor(es)')}{carga('Agenda', i.agenda_dias, i.agenda, 'evento(s)')}</div>
              : <p class="text-sm text-slate-500">Sin usuario asociado para consultar la carga.</p>}
          </li>)}
        </ul>}
      </Card>
      </div>
    </>}
  </>
}

function Form({ i, mods, revistas, onClose, onDone }: { i: Partial<Insp>; mods: Modalidad[]; revistas: Modalidad[]; onClose(): void; onDone(): void }) {
  const [f, setF] = useState({
    nombre: i.nombre ?? '', cuil: i.cuil ?? '', modalidad: i.modalidad_id ? String(i.modalidad_id) : '', revista: i.revista_id ? String(i.revista_id) : '',
    cargo: i.cargo_base ?? '', toma: i.fecha_toma_posesion ?? '', telefono: i.telefono ?? '', email: i.email ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })

  const submit = async (e: Event) => {
    e.preventDefault()
    if (!f.modalidad) return setErr('Elegí la modalidad')
    if (!f.revista) return setErr('Elegí la situación de revista')
    const args = { p_nombre: f.nombre, p_cuil: f.cuil, p_modalidad: Number(f.modalidad), p_revista: Number(f.revista), p_cargo: f.cargo, p_toma: f.toma, p_telefono: f.telefono, p_email: f.email }
    const { error } = i.id ? await supabase.rpc('inspector_editar', { p_id: i.id, ...args }) : await supabase.rpc('inspector_crear', args)
    if (error) return setErr(error.message)
    toast.ok(i.id ? 'Inspector actualizado' : 'Inspector creado (usuario: su CUIL)'); onDone()
  }

  return (
    <Modal title={i.id ? 'Editar inspector' : 'Nuevo inspector'} onClose={onClose} wide>
      <form onSubmit={submit} class="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <div class="grid gap-3 sm:grid-cols-2">
          <Lbl label="Apellido y nombre"><input class={FIELD} value={f.nombre} onInput={set('nombre')} required maxLength={200} /></Lbl>
          <Lbl label="CUIL (usuario de acceso)"><input class={FIELD + ' font-mono'} value={f.cuil} onInput={(e) => setF({ ...f, cuil: e.currentTarget.value.replace(/\D/g, '') })} required maxLength={11} minLength={11} inputMode="numeric" /></Lbl>
          <Lbl label="Modalidad">
            <select class={FIELD} value={f.modalidad} onChange={(e) => setF({ ...f, modalidad: e.currentTarget.value })} required>
              <option value="">Elegir…</option>
              {mods.map((m) => <option value={m.id}>{m.nombre}</option>)}
            </select>
          </Lbl>
          <Lbl label="Correo (recuperación de clave)"><input class={FIELD} type="email" value={f.email} onInput={set('email')} required={!i.id} maxLength={254} autocomplete="email" /></Lbl>
          <Lbl label="Teléfono"><input class={FIELD} type="tel" value={f.telefono} onInput={set('telefono')} maxLength={40} /></Lbl>
          <Lbl label="Situación de revista">
            <select class={FIELD} value={f.revista} onChange={(e) => setF({ ...f, revista: e.currentTarget.value })} required>
              <option value="">Elegir…</option>
              {revistas.map((m) => <option value={m.id}>{m.nombre}</option>)}
            </select>
          </Lbl>
          <Lbl label="Cargo base"><input class={FIELD} value={f.cargo} onInput={set('cargo')} maxLength={120} /></Lbl>
          <Lbl label="Toma de posesión (dd/mm/aaaa)"><input class={FIELD} value={f.toma} onInput={set('toma')} maxLength={10} placeholder="dd/mm/aaaa" /></Lbl>
        </div>
        {!i.id && <p class="text-xs text-slate-500">Se crea el usuario con rol Areal: usuario = CUIL. No se enviará correo automáticamente. Para definir su contraseña, el destinatario necesita un correo registrado y debe solicitar su enlace individual mediante «¿Olvidaste tu contraseña?» en la pantalla de ingreso.</p>}
        <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY}>Guardar</button></div>
      </form>
    </Modal>
  )
}

interface Esc { id: number; clave: string; cue: string; tipo: string | null; numero: number | null; nombre: string | null }

function Asignar({ i, onClose, onDone }: { i: Insp; onClose(): void; onDone(): void }) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(i.escuelas_asignadas))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const { data, loading, error } = useAsync(async () => {
    const r = await supabase.from('escuelas').select('id,clave,cue,tipo,numero,nombre').not('clave', 'is', null).order('clave')
    if (r.error) throw r.error
    return r.data as Esc[]
  })

  // Una fila por clave provincial (varias sedes pueden compartirla), agrupadas por tipo
  const grupos = useMemo(() => {
    const t = q.trim().toLowerCase()
    const vistas = new Set<string>()
    const m = new Map<string, Esc[]>()
    for (const e of data ?? []) {
      if (vistas.has(e.clave)) continue
      if (t && !`${e.clave} ${e.nombre ?? ''} ${e.numero ?? ''} ${e.cue}`.toLowerCase().includes(t)) continue
      vistas.add(e.clave)
      const k = e.tipo ?? 'Sin tipo'
      m.set(k, [...(m.get(k) ?? []), e])
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))
  }, [data, q])

  const toggle = (clave: string) => { const n = new Set(sel); n.has(clave) ? n.delete(clave) : n.add(clave); setSel(n) }
  const toggleGrupo = (es: Esc[]) => {
    const n = new Set(sel)
    const todas = es.every((e) => n.has(e.clave))
    es.forEach((e) => (todas ? n.delete(e.clave) : n.add(e.clave)))
    setSel(n)
  }
  const guardar = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('inspector_asignar', { p_id: i.id, p_claves: [...sel] })
    setBusy(false)
    if (error) return toast.error(error.message)
    toast.ok('Escuelas asignadas'); onDone()
  }

  return (
    <Modal title={`Asignar escuelas · ${i.nombre ?? i.cuil}`} onClose={onClose} wide>
      <div class="space-y-3">
        <input type="search" class={FIELD} placeholder="Buscar por clave, número, nombre o CUE" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Buscar escuela" />
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data ? <Spinner /> : grupos.length === 0 ? <EmptyState title="Sin escuelas" text="Probá con otra búsqueda." /> : (
          <div class="max-h-[55dvh] space-y-3 overflow-y-auto rounded-md border border-slate-200 p-2">
            {grupos.map(([tipo, es]) => (
              <section key={tipo}>
                <label class="sticky top-0 flex min-h-11 cursor-pointer items-center gap-3 bg-slate-100 px-2 text-xs font-semibold uppercase text-slate-600">
                  <input type="checkbox" class="size-5" checked={es.every((e) => sel.has(e.clave))} onChange={() => toggleGrupo(es)} aria-label={`Seleccionar todas: ${tipo}`} />
                  <span class="flex-1">{tipo}</span><span>{es.filter((e) => sel.has(e.clave)).length}/{es.length}</span>
                </label>
                <ul class="divide-y divide-slate-100">
                  {es.map((e) => (
                    <li key={e.clave}>
                      <label class="flex min-h-11 cursor-pointer items-center gap-3 px-2 py-1.5 text-sm hover:bg-slate-50">
                        <input type="checkbox" class="size-5 shrink-0" checked={sel.has(e.clave)} onChange={() => toggle(e.clave)} />
                        <span class="shrink-0 font-mono text-xs text-slate-500">{e.clave}</span>
                        <span class="min-w-0 flex-1 truncate">{e.numero ? `N° ${e.numero} ` : ''}{e.nombre ?? ''}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm text-slate-600">{sel.size} seleccionadas</span>
          <div class="flex gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button type="button" class={BTN_PRIMARY} disabled={busy || !data} onClick={guardar}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
        </div>
      </div>
    </Modal>
  )
}
