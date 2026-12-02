import type * as XLSXT from 'xlsx'

export interface NominaRow { dni: string; nombre: string; curso: string }
export interface Nomina {
  clave: string | null
  cue: string | null
  ciclo: number | null
  rows: NominaRow[]
  bajas: number
}

const MAX_BYTES = 2 * 1024 * 1024

// Lee el reporte nominal de estudiantes (una sola hoja, bloques por sección). Lanza Error con un mensaje apto para el usuario.
export async function parseNomina(buf: ArrayBuffer, codigo: string): Promise<Nomina> {
  const XLSX = await import("xlsx")
  if (buf.byteLength > MAX_BYTES) throw new Error('El archivo supera los 2 MB')
  let wb: XLSXT.WorkBook
  try {
    wb = XLSX.read(buf, { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false })
  } catch {
    throw new Error('No se pudo leer el archivo. Debe ser el reporte nominal de estudiantes en formato .xls')
  }
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws?.['!ref']) throw new Error('El archivo no tiene datos')
  const range = XLSX.utils.decode_range(ws['!ref'])
  const last = range.e.r + 1
  if (last > 3000) throw new Error('El archivo es demasiado grande')
  const val = (col: string, row: number) => String(ws[col + row]?.v ?? '').replace(/\s+/g, ' ').trim()

  const head = val('B', 3)
  const clave = /Clave provincial:\s*([0-9A-Za-z]+)/i.exec(head)?.[1]?.toUpperCase() ?? null
  const cue = /CUE:\s*(\d+)/i.exec(head)?.[1] ?? null
  const year = /(20\d\d)/.exec(val('E', 6) + ' ' + wb.SheetNames[0])?.[1]

  const rows: NominaRow[] = []
  const inicial = ['JI', 'JV', 'JU'].includes(codigo)
  let bajas = 0
  let curso = ''
  let secciones = 0
  for (let r = 1; r <= last; r++) {
    const d = val('D', r)
    if (!d) continue
    if (/tipo de secci/i.test(d)) {
      const seccion = d[0].toUpperCase()
      if (!inicial && !curso) throw new Error(`Falta el curso sobre la sección de la fila ${r} (celda combinada D:N)`)
      const columnas = { nombre: [] as string[], documento: [] as string[], estado: [] as string[] }
      for (let c = range.s.c; c <= range.e.c; c++) {
        const col = XLSX.utils.encode_col(c)
        const titulo = val(col, r + 2).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        if (/\bnombre\b/.test(titulo)) columnas.nombre.push(col)
        if (/\bdocumento\b/.test(titulo)) columnas.documento.push(col)
        if (/\bestado\b/.test(titulo) && /\binscripcion\b/.test(titulo)) columnas.estado.push(col)
      }
      if (columnas.nombre.length !== 1 || columnas.documento.length !== 1 || columnas.estado.length > 1 || columnas.nombre[0] === columnas.documento[0]) {
        throw new Error(`Formato inesperado: no se pudieron identificar las columnas de la nómina de la sección ${seccion} (fila ${r + 2})`)
      }
      secciones++
      let i = r + 3
      for (; i <= last && val(columnas.nombre[0], i); i++) {
        if (columnas.estado[0] && /baja/i.test(val(columnas.estado[0], i))) { bajas++; continue }
        rows.push({ dni: val(columnas.documento[0], i).replace(/\D/g, ''), nombre: val(columnas.nombre[0], i).slice(0, 120), curso: inicial ? seccion : curso + seccion })
      }
      r = i - 1
    } else if (!/turno/i.test(d) && d.length <= 10) {
      curso = d
    }
  }
  if (!secciones) throw new Error('Formato inesperado: no se encontraron secciones en el archivo')
  return { clave, cue, ciclo: year ? Number(year) : null, rows, bajas }
}
