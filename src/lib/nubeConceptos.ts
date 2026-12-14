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

function hashTexto(texto: string) {
  let hash = 2166136261
  for (const letra of texto) hash = Math.imul(hash ^ letra.codePointAt(0)!, 16777619)
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  return hash >>> 0
}

export function prepararConceptos(palabras: readonly Concepto[]): BloqueConcepto[] {
  if (!palabras.length) return []
  const max = palabras.reduce((n, p) => Math.max(n, p.cantidad), palabras[0].cantidad)
  const min = palabras.reduce((n, p) => Math.min(n, p.cantidad), palabras[0].cantidad)
  const colores = ['#0369a1', '#7c3aed', '#be185d', '#047857', '#c2410c', '#4338ca']
  return palabras.map((p) => {
    const nivel = max === min ? 2 : Math.round(5 * (p.cantidad - min) / (max - min))
    return { ...p, tamano: TAMANOS[nivel], color: colores[hashTexto(p.texto) % colores.length] }
  }).sort((a, b) => hashTexto(a.texto) - hashTexto(b.texto) || a.texto.localeCompare(b.texto, 'es'))
}

type Rectangulo = { ancho: number; alto: number }
export type PosicionConcepto = Rectangulo & { x: number; y: number }

export function ubicarConceptos(rectangulos: readonly Rectangulo[], ancho: number): PosicionConcepto[] {
  const ubicados: PosicionConcepto[] = []
  const margen = 4
  rectangulos.forEach((rect, indice) => {
    const disponible = Math.max(0, ancho - rect.ancho)
    const candidatos: number[] = []
    for (let i = 0; i < 16; i++) candidatos.push(disponible * (hashTexto(`${indice}-${i}`) / 0xffffffff))
    candidatos.push(0, disponible, disponible / 2)
    for (const anterior of ubicados.slice(-8)) {
      candidatos.push(Math.max(0, Math.min(disponible, anterior.x + anterior.ancho + margen)))
      candidatos.push(Math.max(0, Math.min(disponible, anterior.x - rect.ancho - margen)))
    }
    let mejorX = candidatos[0], mejorY = Infinity
    for (const x of candidatos) {
      let y = 0
      for (const anterior of ubicados) {
        if (x < anterior.x + anterior.ancho + margen && x + rect.ancho + margen > anterior.x) {
          y = Math.max(y, anterior.y + anterior.alto + margen)
        }
      }
      if (y < mejorY) { mejorX = x; mejorY = y }
    }
    ubicados.push({ ...rect, x: mejorX, y: mejorY })
  })
  if (!ubicados.length) return ubicados
  const izquierda = ubicados.reduce((n, p) => Math.min(n, p.x), Infinity)
  const derecha = ubicados.reduce((n, p) => Math.max(n, p.x + p.ancho), 0)
  const ajuste = (ancho - (derecha - izquierda)) / 2 - izquierda
  return ubicados.map((p) => ({ ...p, x: p.x + ajuste }))
}
