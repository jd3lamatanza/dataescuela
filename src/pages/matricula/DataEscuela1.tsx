import { useState } from 'preact/hooks'
import { check, supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/hooks'
import { useAuth } from '../../lib/auth'
import { Alert, Card, EmptyState, FIELD, Lbl, PageHeader, Spinner, TabBar } from '../../ui/kit'
import { MESES } from './common'

interface Registro {
  clave: string
  cue: string
  ciclo: number
  mes: number
  secciones: number
  matricula: number
  asistencia: number | null
  filas: number
  asistencia_faltante: number
}
interface Grupo { id: number; nombre: string }
interface Codigo { agrupamiento_id: number; codigo: string }

export function DataEscuela1() {
  const { user } = useAuth()
  return <DataEscuela1Contenido key={`${user?.id}:${user?.role}`} />
}

const num = (n: number) => Math.round(n * 100) / 100

function DataEscuela1Contenido() {
  const [ciclo, setCiclo] = useState('')
  const [mes, setMes] = useState('')
  const [grupo, setGrupo] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const { data, error, loading } = useAsync(async () => {
    const [gs, cs] = await Promise.all([
      supabase.from('agrupamientos_matricula').select('id,nombre').order('nombre'),
      supabase.from('agrupamiento_codigos').select('agrupamiento_id,codigo'),
    ])
    const registros: Registro[] = []
    const tamano = 1000
    for (let desde = 0; ; desde += tamano) {
      const pagina = check(await supabase.rpc('matricula_dataescuela1_resumen').range(desde, desde + tamano - 1)) as Registro[]
      registros.push(...pagina)
      if (pagina.length < tamano) break
    }
    return { registros, grupos: check(gs) as Grupo[], codigos: check(cs) as Codigo[] }
  })
  if (loading && !data) return <Spinner />
  if (error || !data) return <Alert tone="error">{error ?? 'No se pudo cargar el histórico.'}</Alert>

  const codigo = (r: Registro) => r.clave.slice(4, 6)
  const codigosGrupo = new Set(data.codigos.filter((c) => String(c.agrupamiento_id) === grupo).map((c) => c.codigo))
  const gruposDisponibles = data.grupos.filter((g) => data.registros.some((r) =>
    data.codigos.some((c) => c.agrupamiento_id === g.id && c.codigo === codigo(r))))
  const registros = data.registros.filter((r) =>
    (!ciclo || String(r.ciclo) === ciclo) && (!mes || String(r.mes) === mes)
    && (!grupo || codigosGrupo.has(codigo(r)))
    && (!busqueda.trim() || `${r.clave} ${r.cue}`.toLowerCase().includes(busqueda.trim().toLowerCase())))
  const total = registros.reduce((a, r) => ({
    secciones: a.secciones + r.secciones,
    matricula: a.matricula + r.matricula,
    asistencia: a.asistencia + (r.asistencia ?? 0),
    incompleta: a.incompleta || r.asistencia_faltante > 0,
  }), { secciones: 0, matricula: 0, asistencia: 0, incompleta: false })

  return <div class="mt-4 space-y-4">
    <p class="text-sm text-slate-600">Datos históricos de DataEscuela 1, de solo lectura y separados de las cargas actuales. Los valores corresponden a la suma de las filas originales de cada escuela y mes.</p>
    <Card>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Lbl label="Ciclo"><select class={FIELD} value={ciclo} onChange={(e) => setCiclo(e.currentTarget.value)}><option value="">Todos</option>{[...new Set(data.registros.map((r) => r.ciclo))].sort((a, b) => b - a).map((a) => <option value={a}>{a}</option>)}</select></Lbl>
        <Lbl label="Mes"><select class={FIELD} value={mes} onChange={(e) => setMes(e.currentTarget.value)}><option value="">Todos</option>{MESES.map((nombre, i) => i > 0 && <option value={i}>{nombre}</option>)}</select></Lbl>
        <Lbl label="Agrupamiento"><select class={FIELD} value={grupo} onChange={(e) => setGrupo(e.currentTarget.value)}><option value="">Todos</option>{gruposDisponibles.map((g) => <option value={g.id}>{g.nombre}</option>)}</select></Lbl>
        <Lbl label="Clave o CUE"><input class={FIELD} value={busqueda} onInput={(e) => setBusqueda(e.currentTarget.value)} /></Lbl>
      </div>
    </Card>
    <Card>
      {!registros.length ? <EmptyState title="Sin datos históricos" text="No hay registros para los filtros seleccionados." /> : <>
        <div class="-m-4 overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr><th class="px-3 py-2">Escuela</th><th class="px-3 py-2">CUE</th><th class="px-3 py-2">Período</th><th class="px-3 py-2 text-right">Secciones</th><th class="px-3 py-2 text-right">Matrícula</th><th class="px-3 py-2 text-right">Asistencia media</th></tr></thead>
            <tbody class="divide-y divide-slate-100">{registros.map((r) => <tr key={`${r.clave}:${r.cue}:${r.ciclo}:${r.mes}`}>
              <td class="whitespace-nowrap px-3 py-2.5 font-medium">{r.clave}</td><td class="px-3 py-2.5">{r.cue}</td>
              <td class="whitespace-nowrap px-3 py-2.5">{MESES[r.mes]} {r.ciclo}</td>
              <td class="px-3 py-2.5 text-right">{r.secciones}</td><td class="px-3 py-2.5 text-right">{r.matricula}</td>
              <td class="px-3 py-2.5 text-right">{r.asistencia == null ? '—' : num(r.asistencia)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {ciclo && mes && <p class="mt-6 text-sm text-slate-600">Total del período mostrado: <strong>{total.secciones}</strong> secciones · <strong>{total.matricula}</strong> matrícula · <strong>{total.incompleta ? '—' : num(total.asistencia)}</strong> asistencia media.</p>}
        {total.incompleta && <p class="mt-2 text-xs text-slate-500">— indica que falta asistencia media en al menos una fila original.</p>}
      </>}
    </Card>
  </div>
}

export function MatriculaHistorica() {
  return <><PageHeader title="Matrícula" subtitle="Consulta histórica" /><TabBar label="Matrícula" items={[{ id: 'dataescuela1', label: 'DataEscuela 1', icon: 'clock', color: 'amber' }]} active="dataescuela1" onChange={() => {}} /><DataEscuela1 /></>
}
