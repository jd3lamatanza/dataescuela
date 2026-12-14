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
