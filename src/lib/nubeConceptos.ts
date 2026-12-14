export function normalizarConcepto(texto: string) {
  return texto.toUpperCase().normalize('NFD')
    .replace(/N\u0303/g, 'Ñ')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[^A-ZÑ0-9 ]/g, '')
    .replace(/ +/g, ' ')
    .trim()
}

export function agruparConceptos(palabras: readonly { texto: string }[]) {
  const conteos = new Map<string, { texto: string; cantidad: number }>()
  for (const p of palabras) {
    const clave = normalizarConcepto(p.texto)
    if (!clave) continue
    const item = conteos.get(clave)
    if (item) item.cantidad++
    else conteos.set(clave, { texto: clave, cantidad: 1 })
  }
  return [...conteos.values()].sort((a, b) => b.cantidad - a.cantidad || a.texto.localeCompare(b.texto, 'es'))
}

const TAMANOS = [18, 26, 34, 44, 58, 76] as const
type Concepto = { texto: string; cantidad: number }
export type BloqueConcepto = Concepto & { tamano: number; color: string }

export function distribuirConceptos(palabras: readonly Concepto[], ancho: number): BloqueConcepto[][] {
  const cantidad = Math.max(1, Math.min(palabras.length, ancho >= 1200 ? 3 : ancho >= 800 ? 2 : 1))
  const columnas: BloqueConcepto[][] = Array.from({ length: cantidad }, () => [])
  if (!palabras.length) return columnas
  const alturas = Array<number>(cantidad).fill(0)
  const orden = Array.from({ length: cantidad }, (_, i) => i)
    .sort((a, b) => Math.abs(a - (cantidad - 1) / 2) - Math.abs(b - (cantidad - 1) / 2))
  const max = palabras.reduce((n, p) => Math.max(n, p.cantidad), palabras[0].cantidad)
  const min = palabras.reduce((n, p) => Math.min(n, p.cantidad), palabras[0].cantidad)
  const colores = ['#0369a1', '#7c3aed', '#be185d', '#047857', '#c2410c', '#4338ca']
  const anchoColumna = Math.max(1, (ancho - 12 * (cantidad - 1)) / cantidad - 24)
  palabras.forEach((p, i) => {
    const nivel = max === min ? 2 : Math.round(5 * (p.cantidad - min) / (max - min))
    const tamano = TAMANOS[nivel]
    const columna = orden.reduce((mejor, actual) => alturas[actual] < alturas[mejor] ? actual : mejor)
    columnas[columna].push({ ...p, tamano, color: colores[i % colores.length] })
    alturas[columna] += 36 + tamano * 1.15 * Math.max(1, Math.ceil(p.texto.length * tamano * 0.58 / anchoColumna))
  })
  return columnas
}
