import { useEffect, useState } from 'preact/hooks'
import { check, supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/hooks'
import { useAuth } from '../../lib/auth'
import { Alert, Card, EmptyState, FIELD, Lbl, PageHeader, Spinner, TabBar } from '../../ui/kit'
import { MESES } from './common'
import { BotonesDescarga, DetalleMatricula } from './DataEscuela1Detalle'
import { armarReportes, type FilaHistorica } from './DataEscuela1Reportes'

const PAGINA = 1000

// Las respuestas están limitadas a 1000 filas, por eso se piden por páginas.
async function filasDelMes(ciclo: number, mes: number, codigos: string[]) {
  const out: FilaHistorica[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const pagina = check(await supabase.rpc('matricula_dataescuela1_filas', { p_ciclo: ciclo, p_mes: mes, p_codigos: codigos }).range(desde, desde + PAGINA - 1)) as FilaHistorica[]
    out.push(...pagina)
    if (pagina.length < PAGINA) return out
  }
}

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
    {grupo && periodo && <Escuelas key={`${grupo}:${periodo}`} periodo={periodo} nombre={datos.grupos.find((g) => String(g.id) === grupo)?.nombre ?? ''}
      codigos={datos.codigos.filter((c) => String(c.agrupamiento_id) === grupo).map((c) => c.codigo)} />}
  </div>
}

function ReportesMes({ ciclo, mes, codigos, nombre }: { ciclo: number; mes: number; codigos: string[]; nombre: string }) {
  const { data, error, loading } = useAsync(async () => armarReportes(await filasDelMes(ciclo, mes, codigos)))
  return <div class="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-800">Reportes de {nombre} · {MESES[mes]} {ciclo}</h3>
    {loading && !data ? <Spinner /> : error || !data ? <Alert tone="error">{error ?? 'No se pudieron preparar los reportes.'}</Alert>
      : !data.general[0]?.filas.length ? <p class="text-sm text-slate-500">No hay datos para reportar.</p>
      : <BotonesDescarga reportes={data} titulo={`Matrícula ${nombre} · ${MESES[mes]} ${ciclo}`} nombre={`matricula-${nombre}-${ciclo}-${String(mes).padStart(2, '0')}`} />}
  </div>
}

function Escuelas({ periodo, codigos, nombre }: { periodo: string; codigos: string[]; nombre: string }) {
  const [busqueda, setBusqueda] = useState('')
  const [abierta, setAbierta] = useState<Registro | null>(null)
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
    <ReportesMes ciclo={Number(periodo.split('-')[0])} mes={Number(periodo.split('-')[1])} codigos={codigos} nombre={nombre} />
    <div class="mb-4 max-w-sm"><Lbl label="Buscar por escuela, clave o CUE"><input class={FIELD} value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} /></Lbl></div>
    {!registros.length ? <EmptyState title="Sin datos históricos" text="No hay escuelas con carga en este agrupamiento y mes." /> : <>
      <div class="-mx-4 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr><th class="px-3 py-2">Escuela</th><th class="px-3 py-2">CUE</th><th class="px-3 py-2 text-right">Secciones</th><th class="px-3 py-2 text-right">Matrícula</th><th class="px-3 py-2 text-right">Asistencia media</th></tr></thead>
          <tbody class="divide-y divide-slate-100">{registros.map((r) => {
            const abrir = () => setAbierta(r)
            return <tr key={`${r.clave}:${r.cue}`} tabIndex={0} class="cursor-pointer hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
              onClick={abrir} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir() } }}>
              <td class="px-3 py-2.5">
                <span class="whitespace-nowrap font-medium">{r.clave}</span>{r.nombre && <span class="block text-xs text-slate-500">{r.nombre}</span>}
              </td>
              <td class="px-3 py-2.5">{r.cue}</td>
              <td class="px-3 py-2.5 text-right">{r.secciones}</td><td class="px-3 py-2.5 text-right">{r.matricula}</td>
              <td class="px-3 py-2.5 text-right">{r.asistencia == null ? '—' : num(r.asistencia)}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <p class="mt-6 text-sm text-slate-600">Total: <strong>{registros.length}</strong> escuelas · <strong>{total.secciones}</strong> secciones · <strong>{total.matricula}</strong> matrícula · <strong>{total.incompleta ? '—' : num(total.asistencia)}</strong> asistencia media.</p>
      {total.incompleta && <p class="mt-2 text-xs text-slate-500">— indica que falta asistencia media en al menos una fila original.</p>}
    </>}
    {abierta && <DetalleMatricula ciclo={Number(periodo.split('-')[0])} mes={Number(periodo.split('-')[1])} escuela={abierta} onClose={() => setAbierta(null)} />}
  </Card>
}

export function MatriculaHistorica() {
  return <><PageHeader title="Matrícula" subtitle="Consulta histórica" /><TabBar label="Matrícula" items={[{ id: 'dataescuela1', label: 'DataEscuela 1', icon: 'clock', color: 'amber' }]} active="dataescuela1" onChange={() => {}} /><DataEscuela1 /></>
}
