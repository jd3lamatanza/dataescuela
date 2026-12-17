import { Fragment } from 'preact'
import type { ComponentChildren } from 'preact'
import { check, supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/hooks'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, Modal, Spinner, toast } from '../../ui/kit'
import { MESES } from './common'
import { armarReportes, descargarHistorico, type Modo } from './DataEscuela1Reportes'
import { Icon } from '../../ui/Icon'

export function BotonesDescarga({ reportes, titulo, nombre, etiqueta = true }: { reportes: ReturnType<typeof armarReportes>; titulo: string; nombre: string; etiqueta?: boolean }) {
  const bajar = (tipo: 'xlsx' | 'pdf', modo: Modo) => descargarHistorico(tipo, modo, reportes, titulo, nombre).catch((e) => toast.error(e.message))
  const modos: [Modo, string][] = reportes.resumen ? [['general', 'General'], ['resumen', 'Resumen']] : [['general', 'Reporte']]
  return <div class="flex flex-wrap gap-x-4 gap-y-2">
    {modos.map(([modo, texto]) => <div key={modo} class="flex items-center gap-2">
      {etiqueta && <span class="text-sm font-medium text-slate-700">{texto}</span>}
      <button type="button" class={BTN_PRIMARY} onClick={() => bajar('xlsx', modo)}><Icon name="download" class="size-5" />Excel</button>
      <button type="button" class={BTN_SECONDARY} onClick={() => bajar('pdf', modo)}><Icon name="download" class="size-5" />PDF</button>
    </div>)}
  </div>
}

export interface FilaDetalle {
  archivo: string
  fila: number
  secciones: number
  matricula: number
  asistencia: number | null
  datos_originales: (string | number | null)[]
}
export interface EscuelaDetalle { clave: string; cue: string; nombre: string | null }

type Medida = { s: number; m: number; a: number; falta: boolean }
type Item = { f: FilaDetalle; d: FilaDetalle['datos_originales'] }
type Orden = 'sma' | 'msa'

const num = (n: number) => Math.round(n * 100) / 100
const vacio = (): Medida => ({ s: 0, m: 0, a: 0, falta: false })
const sumar = (t: Medida, f: FilaDetalle) => {
  t.s += f.secciones
  t.m += f.matricula
  if (f.asistencia == null) t.falta = true
  else t.a += f.asistencia
  return t
}
const total = (items: Item[]) => items.reduce((t, i) => sumar(t, i.f), vacio())
const texto = (v: unknown) => String(v ?? '—')
const natural = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true })

const ORDEN_TURNOS = ['mañana', 'tarde', 'vespertino', 'jornada completa', 'jornada extendida', 'alternado']
const ABREVIATURAS: Record<string, string> = { 'mañana': 'T.M', tarde: 'T.T', vespertino: 'Vesp', 'jornada completa': 'JC', 'jornada extendida': 'JE' }
const abreviar = (t: string) => ABREVIATURAS[t.toLowerCase()] ?? t
const ordenarTurnos = (turnos: string[]) => [...turnos].sort((a, b) => {
  const i = ORDEN_TURNOS.indexOf(a.toLowerCase()), j = ORDEN_TURNOS.indexOf(b.toLowerCase())
  return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || natural(a, b)
})
const unicos = (valores: string[]) => [...new Set(valores)]

const TH = 'whitespace-nowrap border border-slate-200 bg-slate-50 px-2 py-1.5 text-center text-xs font-semibold uppercase text-slate-600'
const TD = 'whitespace-nowrap border border-slate-200 px-2 py-1.5 text-right'
const TDL = 'whitespace-nowrap border border-slate-200 px-2 py-1.5 text-left font-medium'
const TOT = 'whitespace-nowrap border border-slate-200 bg-amber-50 px-2 py-1.5 text-right font-semibold'

const Tabla = ({ titulo, children }: { titulo?: string; children: ComponentChildren }) => (
  <div class="space-y-1.5">
    {titulo && <h3 class="text-sm font-semibold text-slate-800">{titulo}</h3>}
    <div class="overflow-x-auto"><table class="w-full border-collapse text-sm">{children}</table></div>
  </div>
)
const Celdas = ({ m, orden = 'sma', clase = TD }: { m: Medida; orden?: Orden; clase?: string }) => {
  const celdas = { s: <td class={clase}>{m.s}</td>, m: <td class={clase}>{m.m}</td>, a: <td class={clase}>{m.falta ? '—' : num(m.a)}</td> }
  return <>{(orden.split('') as ('s' | 'm' | 'a')[]).map((k) => celdas[k])}</>
}
const encabezadosMedidas = (orden: Orden, prefijo = '') => (orden.split('') as ('s' | 'm' | 'a')[]).map((k) => (
  <th class={TH}>{prefijo}{k === 's' ? 'Secc' : k === 'm' ? 'Mat' : 'As. Med.'}</th>
))

/** Filas por una dimensión y grupos de columnas por otra (turno o año), con totales por fila y por grupo. */
function Matriz({ items, filaTitulo, fila, grupo, ordenMedidas = 'sma', ordenGrupos }: {
  items: Item[]; filaTitulo: string; fila: (i: Item) => string; grupo: (i: Item) => string; ordenMedidas?: Orden
  ordenGrupos?: (g: string[]) => string[]
}) {
  const filas = unicos(items.map(fila)).sort(natural)
  const grupos = (ordenGrupos ?? ((g) => g.sort(natural)))(unicos(items.map(grupo)))
  const en = (f?: string, g?: string) => items.filter((i) => (f == null || fila(i) === f) && (g == null || grupo(i) === g))
  return <Tabla>
    <thead>
      <tr><th class={TH} rowSpan={2}>{filaTitulo}</th>{grupos.map((g) => <th class={TH} colSpan={3}>{abreviar(g)}</th>)}<th class={TH} colSpan={3}>Totales</th></tr>
      <tr>{grupos.map(() => encabezadosMedidas(ordenMedidas))}{encabezadosMedidas(ordenMedidas)}</tr>
    </thead>
    <tbody>
      {filas.map((f) => <tr>
        <td class={TDL}>{f}</td>
        {grupos.map((g) => <Celdas m={total(en(f, g))} orden={ordenMedidas} />)}
        <Celdas m={total(en(f))} orden={ordenMedidas} clase={TOT} />
      </tr>)}
      <tr><td class={`${TOT} text-left`}>TOTALES</td>
        {grupos.map((g) => <Celdas m={total(en(undefined, g))} orden={ordenMedidas} clase={TOT} />)}
        <Celdas m={total(items)} orden={ordenMedidas} clase={TOT} /></tr>
    </tbody>
  </Tabla>
}

function Simple({ items, titulo, columna }: { items: Item[]; titulo: string; columna: number }) {
  const filas = unicos(items.map((i) => texto(i.d[columna]))).sort(natural)
  return <Tabla>
    <thead><tr><th class={TH}>{titulo}</th>{encabezadosMedidas('sma')}</tr></thead>
    <tbody>
      {filas.map((f) => <tr><td class={TDL}>{f}</td><Celdas m={total(items.filter((i) => texto(i.d[columna]) === f))} /></tr>)}
      <tr><td class={`${TOT} text-left`}>TOTALES</td><Celdas m={total(items)} clase={TOT} /></tr>
    </tbody>
  </Tabla>
}

function Cens({ items, escuela }: { items: Item[]; escuela: string }) {
  const anios = unicos(items.map((i) => texto(i.d[6]))).sort(natural)
  return <Tabla>
    <thead>
      <tr><th class={TH} rowSpan={2}>Escuela</th>{anios.map((a) => <th class={TH} colSpan={3}>{a}</th>)}<th class={TH} colSpan={3}>Totales</th></tr>
      <tr>{anios.map(() => encabezadosMedidas('sma'))}{encabezadosMedidas('sma')}</tr>
    </thead>
    <tbody><tr>
      <td class={TDL}>{escuela}</td>
      {anios.map((a) => <Celdas m={total(items.filter((i) => texto(i.d[6]) === a))} />)}
      <Celdas m={total(items)} clase={TOT} />
    </tr></tbody>
  </Tabla>
}

function Registros({ items, escuela }: { items: Item[]; escuela: string }) {
  return <Tabla>
    <thead><tr><th class={TH}>Escuela</th>{encabezadosMedidas('sma')}</tr></thead>
    <tbody>
      {items.map((i) => <tr><td class={TDL}>{escuela}</td><Celdas m={sumar(vacio(), i.f)} /></tr>)}
      <tr><td class={`${TOT} text-left`}>TOTALES</td><Celdas m={total(items)} clase={TOT} /></tr>
    </tbody>
  </Tabla>
}

function Resumen({ filas }: { filas: [string, ComponentChildren][] }) {
  return <Tabla><tbody>{filas.map(([k, v]) => <tr><td class={TDL}>{k}</td><td class={TD}>{v}</td></tr>)}</tbody></Tabla>
}
const asistenciaTexto = (m: Medida) => (m.falta ? '—' : num(m.a))

function Especial({ items }: { items: Item[] }) {
  const sede = (i: Item) => Number(i.d[10]) || 0
  const inclusion = (i: Item) => Number(i.d[11]) || 0
  const suma = (xs: Item[]) => ({ ...total(xs), sede: xs.reduce((a, i) => a + sede(i), 0), inclusion: xs.reduce((a, i) => a + inclusion(i), 0) })
  const t = suma(items)
  const niveles = unicos(items.map((i) => texto(i.d[6])))
  return <div class="space-y-4">
    <Resumen filas={[['Total Secc', t.s], ['Total Mat Sede', t.sede], ['Total Mat Inclusión', t.inclusion], ['Total Mat', t.m], ['Total As. Med.', asistenciaTexto(t)]]} />
    {niveles.map((nivel) => <Fragment key={nivel}>
      {unicos(items.filter((i) => texto(i.d[6]) === nivel).map((i) => texto(i.d[7]))).map((ciclo) => {
        const delCiclo = items.filter((i) => texto(i.d[6]) === nivel && texto(i.d[7]) === ciclo)
        const tc = suma(delCiclo)
        return <Tabla key={`${nivel}:${ciclo}`} titulo={`Nivel: ${nivel} · Ciclo: ${ciclo}`}>
          <thead><tr><th class={TH}>Discapacidad</th><th class={TH}>Secc</th><th class={TH}>Mat Sede</th><th class={TH}>Mat Inclusión</th><th class={TH}>Total Mat</th><th class={TH}>As. Med.</th></tr></thead>
          <tbody>
            {unicos(delCiclo.map((i) => texto(i.d[8]))).map((d) => {
              const r = suma(delCiclo.filter((i) => texto(i.d[8]) === d))
              return <tr><td class={TDL}>{d}</td><td class={TD}>{r.s}</td><td class={TD}>{r.sede}</td><td class={TD}>{r.inclusion}</td><td class={TD}>{r.m}</td><td class={TD}>{asistenciaTexto(r)}</td></tr>
            })}
            <tr><td class={`${TOT} text-left`}>TOTALES</td><td class={TOT}>{tc.s}</td><td class={TOT}>{tc.sede}</td><td class={TOT}>{tc.inclusion}</td><td class={TOT}>{tc.m}</td><td class={TOT}>{asistenciaTexto(tc)}</td></tr>
          </tbody>
        </Tabla>
      })}
    </Fragment>)}
  </div>
}

function Secundaria({ items }: { items: Item[] }) {
  const t = total(items)
  const basico = items.filter((i) => i.d[7] === 'Ciclo Básico')
  const superior = items.filter((i) => i.d[7] === 'Ciclo Superior')
  const programas = items.filter((i) => i.d[7] !== 'Ciclo Básico' && i.d[7] !== 'Ciclo Superior')
  const porAnio = (xs: Item[], etiqueta: (i: Item) => string, titulo: string, nombre: string) => {
    const anios = unicos(xs.map((i) => texto(i.d[8]))).sort(natural)
    const turnos = ordenarTurnos(unicos(xs.map((i) => texto(i.d[9]))))
    const planes = unicos(xs.map(etiqueta)).sort(natural)
    const de = (p?: string, a?: string, tu?: string) => xs.filter((i) => (p == null || etiqueta(i) === p) && (a == null || texto(i.d[8]) === a) && (tu == null || texto(i.d[9]) === tu))
    return <Tabla titulo={titulo}>
      <thead>
        <tr><th class={TH} rowSpan={3}>{nombre}</th>{anios.map((a) => <th class={TH} colSpan={turnos.length * 3}>{a}</th>)}<th class={TH} colSpan={anios.length * 3}>Subtotales por año</th><th class={TH} colSpan={3} rowSpan={2}>Totales</th></tr>
        <tr>{anios.map(() => turnos.map((tu) => <th class={TH} colSpan={3}>{abreviar(tu)}</th>))}{anios.map((a) => <th class={TH} colSpan={3}>{a}</th>)}</tr>
        <tr>{anios.map(() => turnos.map(() => encabezadosMedidas('sma')))}{anios.map(() => encabezadosMedidas('sma', 'Subt. '))}{encabezadosMedidas('sma')}</tr>
      </thead>
      <tbody>
        {planes.map((p) => <tr>
          <td class={TDL}>{p}</td>
          {anios.map((a) => turnos.map((tu) => <Celdas m={total(de(p, a, tu))} />))}
          {anios.map((a) => <Celdas m={total(de(p, a))} />)}
          <Celdas m={total(de(p))} clase={TOT} />
        </tr>)}
        {planes.length > 1 && <tr>
          <td class={`${TOT} text-left`}>TOTALES</td>
          {anios.map((a) => turnos.map((tu) => <Celdas m={total(de(undefined, a, tu))} clase={TOT} />))}
          {anios.map((a) => <Celdas m={total(de(undefined, a))} clase={TOT} />)}
          <Celdas m={total(xs)} clase={TOT} />
        </tr>}
      </tbody>
    </Tabla>
  }
  return <div class="space-y-4">
    <Resumen filas={[['Total Secc', t.s], ['Total Mat', t.m], ['Total As. Med.', asistenciaTexto(t)]]} />
    {basico.length > 0 && porAnio(basico, () => 'Ciclo Básico', 'Ciclo Básico', 'Ciclo / Plan')}
    {superior.length > 0 && porAnio(superior, (i) => texto(i.d[6]), 'Ciclo Superior', 'Orientación')}
    {programas.length > 0 && <Tabla titulo="Programas">
      <thead><tr><th class={TH}>Programa</th>{encabezadosMedidas('sma')}</tr></thead>
      <tbody>
        {unicos(programas.map((i) => texto(i.d[6]))).map((p) => <tr><td class={TDL}>{p}</td><Celdas m={total(programas.filter((i) => texto(i.d[6]) === p))} /></tr>)}
        <tr><td class={`${TOT} text-left`}>TOTALES</td><Celdas m={total(programas)} clase={TOT} /></tr>
      </tbody>
    </Tabla>}
  </div>
}

// Cada Excel se mostraba con su propio cuadro, igual que en DataEscuela 1.
function Cuadro({ archivo, items, escuela }: { archivo: string; items: Item[]; escuela: string }) {
  switch (archivo) {
    case 'Inicial.xlsx': return <Matriz items={items} filaTitulo="Sala" fila={(i) => texto(i.d[6])} grupo={(i) => texto(i.d[7])} ordenGrupos={ordenarTurnos} />
    case 'Primaria.xlsx':
    case 'Superior.xlsx': return <Matriz items={items} filaTitulo="Año" fila={(i) => texto(i.d[6])} grupo={(i) => texto(i.d[7])} ordenGrupos={ordenarTurnos} />
    case 'Artística.xlsx': return <Matriz items={items} filaTitulo="Curso" fila={(i) => texto(i.d[6])} grupo={(i) => texto(i.d[7])} ordenMedidas="msa" ordenGrupos={ordenarTurnos} />
    case 'Educación Física.xlsx': return <Simple items={items} titulo="Curso" columna={6} />
    case 'CENS.xlsx': return <Cens items={items} escuela={escuela} />
    case 'Especial.xlsx': return <Especial items={items} />
    case 'Secundaria Orientada.xlsx':
    case 'Secundaria Técnica.xlsx': return <Secundaria items={items} />
    default: return <Registros items={items} escuela={escuela} />
  }
}

// Las fechas de Excel son días desde 1899-12-30; 0 o vacío indica que no se registró.
const FECHA: Record<string, number> = {
  'Adultos.xlsx': 8, 'Artística.xlsx': 10, 'CENS.xlsx': 9, 'CFP.xlsx': 8, 'Educación Física.xlsx': 9, 'Especial.xlsx': 12,
  'Inicial.xlsx': 10, 'Primaria.xlsx': 10, 'Superior.xlsx': 10, 'Secundaria Orientada.xlsx': 12, 'Secundaria Técnica.xlsx': 12,
}
const fechaCarga = (f: FilaDetalle) => {
  const serial = f.datos_originales[FECHA[f.archivo] ?? -1]
  return typeof serial === 'number' && serial > 40000 ? new Date(Math.round((serial - 25569) * 86400000)) : null
}

export function DetalleMatricula({ ciclo, mes, escuela, onClose }: { ciclo: number; mes: number; escuela: EscuelaDetalle; onClose(): void }) {
  const { data, error, loading } = useAsync(async () =>
    check(await supabase.rpc('matricula_dataescuela1_detalle', { p_ciclo: ciclo, p_mes: mes, p_clave: escuela.clave, p_cue: escuela.cue })) as FilaDetalle[])
  const nombre = escuela.nombre || escuela.clave
  const fechas = (data ?? []).map(fechaCarga).filter((d): d is Date => !!d)
  const ultima = fechas.length ? new Date(Math.max(...fechas.map((d) => d.getTime()))) : null
  return <Modal wide title={`${nombre} · ${MESES[mes]} ${ciclo}`} onClose={onClose}>
    {loading && !data ? <Spinner /> : error || !data ? <Alert tone="error">{error ?? 'No se pudo cargar el detalle.'}</Alert>
      : !data.length ? <Alert tone="info">No hay filas de carga para este mes.</Alert>
      : <div class="space-y-4">
        <p class="text-sm text-slate-600">{escuela.clave} · CUE {escuela.cue} · <strong class="text-emerald-700">Cargada</strong>{ultima && <> · Fecha de carga: {ultima.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</>}</p>
        <Cuadro archivo={data[0].archivo} escuela={nombre} items={data.map((f) => ({ f, d: f.datos_originales }))} />
        <BotonesDescarga etiqueta={false} reportes={armarReportes(data.map((f) => ({ ...f, clave: escuela.clave })))} titulo={`${nombre} · ${MESES[mes]} ${ciclo}`} nombre={`matricula-${escuela.clave}-${ciclo}-${String(mes).padStart(2, '0')}`} />
      </div>}
  </Modal>
}
