import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { check, supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/hooks'
import { useAuth } from '../../lib/auth'
import { Alert, Card, EmptyState, FIELD, Lbl, PageHeader, Spinner, TabBar } from '../../ui/kit'
import { MESES } from './common'

interface Registro {
  clave: string
  cue: string
  nombre: string | null
  secciones: number
  matricula: number
  asistencia: number | null
  filas: number
  asistencia_faltante: number
}
interface Grupo { id: number; nombre: string }
interface Codigo { agrupamiento_id: number; codigo: string }
interface Periodo { ciclo: number; mes: number }

const num = (n: number) => Math.round(n * 100) / 100

interface Fila { archivo: string; fila: number; secciones: number; matricula: number; asistencia: number | null; datos_originales: (string | number | null)[] }
interface Estructura { columnas: [string, number][]; fecha: number; sede?: number; inclusion?: number }
const ORIENTACION: Estructura = { columnas: [['Orientación', 6], ['Ciclo', 7], ['Año', 8], ['Turno', 9]], fecha: 12 }
// Posición de cada dato en la fila original de cada Excel.
const ESTRUCTURAS: Record<string, Estructura> = {
  'Adultos.xlsx': { columnas: [], fecha: 8 },
  'Artística.xlsx': { columnas: [['Curso', 6], ['Turno', 7]], fecha: 10 },
  'CENS.xlsx': { columnas: [['Año', 6]], fecha: 9 },
  'CFP.xlsx': { columnas: [], fecha: 8 },
  'Educación Física.xlsx': { columnas: [['Curso', 6]], fecha: 9 },
  'Especial.xlsx': { columnas: [['Nivel', 6], ['Ciclo', 7], ['Discapacidad', 8]], fecha: 12, sede: 10, inclusion: 11 },
  'Inicial.xlsx': { columnas: [['Sala', 6], ['Turno', 7]], fecha: 10 },
  'Primaria.xlsx': { columnas: [['Año', 6], ['Turno', 7]], fecha: 10 },
  'Superior.xlsx': { columnas: [['Año', 6], ['Turno', 7]], fecha: 10 },
  'Secundaria Orientada.xlsx': ORIENTACION,
  'Secundaria Técnica.xlsx': ORIENTACION,
}

// Las fechas de Excel son días desde 1899-12-30; 0 o vacío indica que no se registró.
const fechaCarga = (serial: unknown) => typeof serial === 'number' && serial > 40000
  ? new Date(Math.round((serial - 25569) * 86400000)) : null

export function DataEscuela1() {
  const { user } = useAuth()
  return <DataEscuela1Contenido key={`${user?.id}:${user?.role}`} />
}

function DataEscuela1Contenido() {
  const [grupo, setGrupo] = useState('')
  const [periodo, setPeriodo] = useState('')
  const base = useAsync(async () => {
    const [gs, cs, ps] = await Promise.all([
      supabase.from('agrupamientos_matricula').select('id,nombre').order('nombre'),
      supabase.from('agrupamiento_codigos').select('agrupamiento_id,codigo'),
      supabase.rpc('matricula_dataescuela1_periodos'),
    ])
    const codigos = check(cs) as Codigo[]
    const grupos = (check(gs) as Grupo[]).filter((g) => codigos.some((c) => c.agrupamiento_id === g.id))
    return { grupos, codigos, periodos: check(ps) as Periodo[] }
  })
  const datos = base.data
  useEffect(() => {
    if (!datos) return
    if (!grupo && datos.grupos.length) setGrupo(String(datos.grupos[0].id))
    if (!periodo && datos.periodos.length) setPeriodo(`${datos.periodos[0].ciclo}-${datos.periodos[0].mes}`)
  }, [datos])
  if (base.loading && !datos) return <Spinner />
  if (base.error || !datos) return <Alert tone="error">{base.error ?? 'No se pudo cargar el histórico.'}</Alert>
  if (!datos.periodos.length || !datos.grupos.length) return <EmptyState title="Sin datos históricos" text="Todavía no hay datos históricos disponibles." />

  return <div class="mt-4 space-y-4">
    <p class="text-sm text-slate-600">Datos históricos de DataEscuela 1, de solo lectura y separados de las cargas actuales. Los valores corresponden a la suma de las filas originales de cada escuela en el mes elegido.</p>
    <TabBar label="Agrupamientos" class="mb-0" active={grupo} onChange={setGrupo}
      items={datos.grupos.map((g) => ({ id: String(g.id), label: g.nombre, icon: 'clock' as const, color: 'amber' as const }))} />
    <Card>
      <Lbl label="Mes">
        <select class={FIELD} value={periodo} onChange={(e) => setPeriodo(e.currentTarget.value)}>
          {datos.periodos.map((p) => <option value={`${p.ciclo}-${p.mes}`}>{MESES[p.mes]} {p.ciclo}</option>)}
        </select>
      </Lbl>
    </Card>
    {grupo && periodo && <Escuelas key={`${grupo}:${periodo}`} periodo={periodo}
      codigos={datos.codigos.filter((c) => String(c.agrupamiento_id) === grupo).map((c) => c.codigo)} />}
  </div>
}

function Detalle({ periodo, registro }: { periodo: string; registro: Registro }) {
  const { data, error, loading } = useAsync(async () => {
    const [ciclo, mes] = periodo.split('-').map(Number)
    return check(await supabase.rpc('matricula_dataescuela1_detalle', { p_ciclo: ciclo, p_mes: mes, p_clave: registro.clave, p_cue: registro.cue })) as Fila[]
  })
  if (loading && !data) return <Spinner />
  if (error || !data) return <Alert tone="error">{error ?? 'No se pudo cargar el detalle.'}</Alert>
  if (!data.length) return <Alert tone="info">No hay filas de carga para este mes.</Alert>
  const estructura = (f: Fila) => ESTRUCTURAS[f.archivo] ?? { columnas: [], fecha: -1 }
  const columnas = estructura(data[0]).columnas
  const conInclusion = data.some((f) => estructura(f).inclusion != null)
  const fechas = data.map((f) => fechaCarga(f.datos_originales[estructura(f).fecha])).filter((d): d is Date => !!d)
  const ultima = fechas.length ? new Date(Math.max(...fechas.map((d) => d.getTime()))) : null
  const total = data.reduce((a, f) => ({ s: a.s + f.secciones, m: a.m + f.matricula, a: a.a + (f.asistencia ?? 0), falta: a.falta || f.asistencia == null }), { s: 0, m: 0, a: 0, falta: false })
  const col = 'px-3 py-2'

  return <div class="space-y-3">
    <p class="text-sm text-slate-600"><strong class="text-emerald-700">Cargada</strong>{ultima && <> · Fecha de carga: {ultima.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</>}</p>
    <div class="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr>
          <th class={col}>Registro</th>
          {columnas.map(([titulo]) => <th class={col}>{titulo}</th>)}
          <th class={`${col} text-right`}>Secciones</th>
          {conInclusion ? <><th class={`${col} text-right`}>Matrícula sede</th><th class={`${col} text-right`}>Matrícula inclusión</th><th class={`${col} text-right`}>Total matrícula</th></> : <th class={`${col} text-right`}>Matrícula</th>}
          <th class={`${col} text-right`}>Asist. media</th>
        </tr></thead>
        <tbody class="divide-y divide-slate-100">{data.map((f, i) => {
          const e = estructura(f)
          return <tr key={`${f.archivo}:${f.fila}`}>
            <td class={col}>{i + 1}</td>
            {columnas.map(([, idx]) => <td class={col}>{f.datos_originales[idx] ?? '—'}</td>)}
            <td class={`${col} text-right`}>{f.secciones}</td>
            {conInclusion ? <><td class={`${col} text-right`}>{e.sede != null ? f.datos_originales[e.sede] : '—'}</td><td class={`${col} text-right`}>{e.inclusion != null ? f.datos_originales[e.inclusion] : '—'}</td><td class={`${col} text-right`}>{f.matricula}</td></> : <td class={`${col} text-right`}>{f.matricula}</td>}
            <td class={`${col} text-right`}>{f.asistencia == null ? '—' : num(f.asistencia)}</td>
          </tr>
        })}</tbody>
        <tfoot class="border-t border-slate-200 bg-amber-50 font-semibold"><tr>
          <td class={col} colSpan={1 + columnas.length}>Totales</td>
          <td class={`${col} text-right`}>{total.s}</td>
          {conInclusion && <><td class={col} /><td class={col} /></>}
          <td class={`${col} text-right`}>{total.m}</td>
          <td class={`${col} text-right`}>{total.falta ? '—' : num(total.a)}</td>
        </tr></tfoot>
      </table>
    </div>
  </div>
}

function Escuelas({ periodo, codigos }: { periodo: string; codigos: string[] }) {
  const [busqueda, setBusqueda] = useState('')
  const [abierta, setAbierta] = useState('')
  const { data, error, loading } = useAsync(async () => {
    const [ciclo, mes] = periodo.split('-').map(Number)
    return check(await supabase.rpc('matricula_dataescuela1_mes', { p_ciclo: ciclo, p_mes: mes, p_codigos: codigos })) as Registro[]
  })
  if (loading && !data) return <Spinner />
  if (error || !data) return <Alert tone="error">{error ?? 'No se pudo cargar el mes.'}</Alert>
  const q = busqueda.trim().toLowerCase()
  const registros = data.filter((r) => !q || `${r.clave} ${r.cue} ${r.nombre ?? ''}`.toLowerCase().includes(q))
  const total = registros.reduce((a, r) => ({
    secciones: a.secciones + r.secciones,
    matricula: a.matricula + r.matricula,
    asistencia: a.asistencia + (r.asistencia ?? 0),
    incompleta: a.incompleta || r.asistencia_faltante > 0,
  }), { secciones: 0, matricula: 0, asistencia: 0, incompleta: false })

  return <Card>
    <div class="mb-4 max-w-sm"><Lbl label="Buscar por escuela, clave o CUE"><input class={FIELD} value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} /></Lbl></div>
    {!registros.length ? <EmptyState title="Sin datos históricos" text="No hay escuelas con carga en este agrupamiento y mes." /> : <>
      <div class="-mx-4 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr><th class="px-3 py-2">Escuela</th><th class="px-3 py-2">CUE</th><th class="px-3 py-2 text-right">Secciones</th><th class="px-3 py-2 text-right">Matrícula</th><th class="px-3 py-2 text-right">Asistencia media</th></tr></thead>
          <tbody class="divide-y divide-slate-100">{registros.map((r) => {
            const clave = `${r.clave}:${r.cue}`
            const abierto = abierta === clave
            return <Fragment key={clave}>
              <tr class="cursor-pointer hover:bg-slate-50">
                <td class="px-3 py-2.5">
                  <button type="button" class="text-left" aria-expanded={abierto} onClick={() => setAbierta(abierto ? '' : clave)}>
                    <span class="whitespace-nowrap font-medium">{r.clave}</span>{r.nombre && <span class="block text-xs text-slate-500">{r.nombre}</span>}
                  </button>
                </td>
                <td class="px-3 py-2.5">{r.cue}</td>
                <td class="px-3 py-2.5 text-right">{r.secciones}</td><td class="px-3 py-2.5 text-right">{r.matricula}</td>
                <td class="px-3 py-2.5 text-right">{r.asistencia == null ? '—' : num(r.asistencia)}</td>
              </tr>
              {abierto && <tr><td colSpan={5} class="bg-slate-50 px-3 py-4"><Detalle periodo={periodo} registro={r} /></td></tr>}
            </Fragment>
          })}</tbody>
        </table>
      </div>
      <p class="mt-6 text-sm text-slate-600">Total: <strong>{registros.length}</strong> escuelas · <strong>{total.secciones}</strong> secciones · <strong>{total.matricula}</strong> matrícula · <strong>{total.incompleta ? '—' : num(total.asistencia)}</strong> asistencia media.</p>
      {total.incompleta && <p class="mt-2 text-xs text-slate-500">— indica que falta asistencia media en al menos una fila original.</p>}
    </>}
  </Card>
}

export function MatriculaHistorica() {
  return <><PageHeader title="Matrícula" subtitle="Consulta histórica" /><TabBar label="Matrícula" items={[{ id: 'dataescuela1', label: 'DataEscuela 1', icon: 'clock', color: 'amber' }]} active="dataescuela1" onChange={() => {}} /><DataEscuela1 /></>
}
