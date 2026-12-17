import type { RepGrupo, RepTabla } from '../../lib/export'

export interface FilaHistorica {
  clave: string
  archivo: string
  secciones: number
  matricula: number
  asistencia: number | null
  datos_originales: (string | number | null)[]
}
type Dato = FilaHistorica['datos_originales']

interface Cfg {
  grupo(d: Dato): { sup?: string; label: string }
  turno?(d: Dato): string
  inclusion?: boolean
}

const texto = (v: unknown) => String(v ?? '—')
const natural = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true })
const unicos = <T,>(xs: T[]) => [...new Set(xs)]
const redondear = (n: number) => Math.round(n * 100) / 100

const TURNOS = ['mañana', 'tarde', 'vespertino', 'jornada completa', 'jornada extendida', 'alternado']
const SIGLAS: Record<string, string> = { 'mañana': 'T.M', tarde: 'T.T', vespertino: 'Vesp', 'jornada completa': 'JC', 'jornada extendida': 'JE' }
export const siglaTurno = (t: string) => SIGLAS[t.toLowerCase()] ?? t
const ordenarTurnos = (ts: string[]) => [...ts].sort((a, b) => {
  const i = TURNOS.indexOf(a.toLowerCase()), j = TURNOS.indexOf(b.toLowerCase())
  return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || natural(a, b)
})

const SECUNDARIA: Cfg = {
  grupo: (d) => d[7] === 'Ciclo Básico' || d[7] === 'Ciclo Superior' ? { sup: texto(d[7]), label: texto(d[8]) } : { sup: 'Programas', label: texto(d[6]) },
  turno: (d) => texto(d[9]),
}
const POR_TURNO = (columna: number): Cfg => ({ grupo: (d) => ({ label: texto(d[6]) }), turno: (d) => texto(d[columna]) })
const SIN_TURNO: Cfg = { grupo: (d) => ({ label: texto(d[6]) }) }

// Posición de cada dato en la fila original de cada Excel.
const CONFIG: Record<string, Cfg> = {
  'Inicial.xlsx': POR_TURNO(7),
  'Primaria.xlsx': POR_TURNO(7),
  'Superior.xlsx': POR_TURNO(7),
  'Artística.xlsx': POR_TURNO(7),
  'Educación Física.xlsx': SIN_TURNO,
  'CENS.xlsx': SIN_TURNO,
  'Adultos.xlsx': { grupo: () => ({ label: 'Registros' }) },
  'CFP.xlsx': { grupo: () => ({ label: 'Registros' }) },
  'Especial.xlsx': { grupo: (d) => ({ sup: texto(d[6]), label: texto(d[7]) }), inclusion: true },
  'Secundaria Orientada.xlsx': SECUNDARIA,
  'Secundaria Técnica.xlsx': SECUNDARIA,
}

const ORDEN_SUP = ['Ciclo Básico', 'Ciclo Superior', 'Programas']

function medidas(items: FilaHistorica[], cfg: Cfg) {
  const s = items.reduce((a, f) => a + f.secciones, 0)
  const a = redondear(items.reduce((x, f) => x + (f.asistencia ?? 0), 0))
  if (!cfg.inclusion) return [s, items.reduce((x, f) => x + f.matricula, 0), a]
  const sede = items.reduce((x, f) => x + (Number(f.datos_originales[10]) || 0), 0)
  const inclusion = items.reduce((x, f) => x + (Number(f.datos_originales[11]) || 0), 0)
  return [s, sede, inclusion, a]
}

function tabla(titulo: string, cfg: Cfg, items: FilaHistorica[], conTurnos: boolean): RepTabla {
  const claves = unicos(items.map((f) => cfg.grupo(f.datos_originales)).map((g) => `${g.sup ?? ''}\u0000${g.label}`))
    .map((k) => { const [sup, label] = k.split('\u0000'); return { sup: sup || undefined, label } })
    .sort((a, b) => (ORDEN_SUP.indexOf(a.sup ?? '') - ORDEN_SUP.indexOf(b.sup ?? '')) || natural(a.sup ?? '', b.sup ?? '') || natural(a.label, b.label))
  const turnos = conTurnos && cfg.turno ? ordenarTurnos(unicos(items.map((f) => cfg.turno!(f.datos_originales)))) : []
  const conSup = claves.some((g) => g.sup)
  const grupos: RepGrupo[] = [
    ...claves.map((g) => ({ ...(conSup ? { sup: g.sup } : {}), label: g.label, subs: turnos.map(siglaTurno) })),
    { ...(conSup ? { sup: 'Totales' } : {}), label: 'Total', subs: turnos.length ? [...claves.map((g) => g.label), 'Total'] : [] },
  ]
  const delGrupo = (xs: FilaHistorica[], g: { sup?: string; label: string }) => xs.filter((f) => { const x = cfg.grupo(f.datos_originales); return x.sup === g.sup && x.label === g.label })
  const metricas = cfg.inclusion ? ['Sec.', 'Matr. sede', 'Matr. con inclusión', 'Asist.'] : undefined
  const escuelas = unicos(items.map((f) => f.clave)).sort(natural)
  const filas = escuelas.map((clave) => {
    const xs = items.filter((f) => f.clave === clave)
    const vals = turnos.length
      ? [
        ...claves.flatMap((g) => turnos.map((t) => medidas(delGrupo(xs, g).filter((f) => cfg.turno!(f.datos_originales) === t), cfg))),
        ...claves.map((g) => medidas(delGrupo(xs, g), cfg)),
        medidas(xs, cfg),
      ]
      : [...claves.map((g) => medidas(delGrupo(xs, g), cfg)), medidas(xs, cfg)]
    return { label: clave, vals: vals.flat() }
  })
  const n = filas[0]?.vals.length ?? 0
  return { titulo, metricas, primera: 'Escuela', grupos, filas, total: Array.from({ length: n }, (_, i) => redondear(filas.reduce((a, f) => a + f.vals[i], 0))) }
}

export interface Reportes { general: RepTabla[]; resumen: RepTabla[] | null; especial: boolean }

/** Reportes de un agrupamiento: General (con turnos, si el Excel los tiene) y Resumen (sin turnos) */
export function armarReportes(filas: FilaHistorica[]): Reportes {
  const porArchivo = unicos(filas.map((f) => f.archivo))
  const varios = porArchivo.length > 1
  const general: RepTabla[] = []
  const resumen: RepTabla[] = []
  let hayResumen = false
  for (const archivo of porArchivo) {
    const cfg = CONFIG[archivo] ?? SIN_TURNO
    const items = filas.filter((f) => f.archivo === archivo)
    const nombre = varios ? archivo.replace(/\.xlsx$/, '') : 'General'
    general.push(tabla(nombre, cfg, items, true))
    if (cfg.turno) { hayResumen = true; resumen.push(tabla(varios ? nombre : 'Resumen', cfg, items, false)) }
  }
  return { general, resumen: hayResumen ? resumen : null, especial: porArchivo.some((a) => CONFIG[a]?.inclusion) }
}

export type Modo = 'general' | 'resumen'
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\W+/g, '_')

export async function descargarHistorico(tipo: 'xlsx' | 'pdf', modo: Modo, reportes: Reportes, titulo: string, nombre: string) {
  const tablas = modo === 'resumen' ? reportes.resumen : reportes.general
  if (!tablas) return
  const nota = reportes.especial ? 'Matrícula total = matrícula sede + matrícula con inclusión · ' : ''
  const { descargarReporte } = await import('../../lib/download')
  await descargarReporte(tipo, `${titulo} · ${modo === 'resumen' ? 'Resumen' : 'General'}`, `${nota}DataEscuela 1 · ${new Date().toLocaleDateString('es-AR')}`, tablas, `${sinTildes(nombre)}-${modo}`)
}
