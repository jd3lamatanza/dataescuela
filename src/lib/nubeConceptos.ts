export function agruparConceptos(palabras: readonly { texto: string }[]) {
  const conteos = new Map<string, { texto: string; cantidad: number }>()
  for (const p of palabras) {
    const clave = p.texto.toLocaleLowerCase('es')
    const item = conteos.get(clave)
    if (item) item.cantidad++
    else conteos.set(clave, { texto: p.texto, cantidad: 1 })
  }
  return [...conteos.values()].sort((a, b) => b.cantidad - a.cantidad || a.texto.localeCompare(b.texto, 'es'))
}
