import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

/** Todo el procesamiento ocurre en el navegador: los PDF nunca se envían ni se almacenan en línea. */
export const MAX_PDF_BYTES = 100 * 1024 * 1024

export type Anotacion =
  | { tipo: 'texto'; pagina: number; x: number; y: number; texto: string; tamano: number; cubrir?: { ancho: number; alto: number } }
  | { tipo: 'imagen'; pagina: number; x: number; y: number; ancho: number; alto: number; bytes: Uint8Array; formato: 'png' | 'jpg' }

const cargar = (bytes: Uint8Array) => PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false })

export async function leerPdf(bytes: Uint8Array): Promise<number> {
  if (bytes.length > MAX_PDF_BYTES) throw new Error('El archivo supera los 100 MB.')
  try { return (await cargar(bytes)).getPageCount() }
  catch (e) {
    throw new Error(e instanceof Error && /encrypted/i.test(e.message) ? 'El PDF está protegido con contraseña.' : 'No se pudo leer el PDF: el archivo está dañado o no es un PDF.')
  }
}

/** Interpreta "1-3, 5, 8-" (1-based). Devuelve índices 0-based sin repetir, en el orden indicado. */
export function parsearPaginas(texto: string, total: number): number[] {
  const salida: number[] = []
  for (const parte of texto.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(parte) ?? /^(\d+)$/.exec(parte)
    if (!m) throw new Error(`Rango inválido: «${parte}».`)
    const desde = m[1] === '' ? 1 : Number(m[1])
    const hasta = m.length === 2 ? desde : m[2] === '' ? total : Number(m[2])
    if (desde < 1 || hasta > total || desde > hasta) throw new Error(`El rango «${parte}» está fuera del documento (1 a ${total}).`)
    for (let i = desde; i <= hasta; i++) if (!salida.includes(i - 1)) salida.push(i - 1)
  }
  if (!salida.length) throw new Error('Indicá al menos una página.')
  return salida
}

export async function unir(archivos: Uint8Array[]): Promise<Uint8Array> {
  if (archivos.length < 2) throw new Error('Cargá al menos dos PDF para unirlos.')
  const salida = await PDFDocument.create()
  for (const bytes of archivos) {
    const origen = await cargar(bytes)
    for (const p of await salida.copyPages(origen, origen.getPageIndices())) salida.addPage(p)
  }
  return salida.save()
}

export async function extraer(bytes: Uint8Array, paginas: number[]): Promise<Uint8Array> {
  const origen = await cargar(bytes)
  const salida = await PDFDocument.create()
  for (const p of await salida.copyPages(origen, paginas)) salida.addPage(p)
  return salida.save()
}

/** Una página por archivo, o un archivo por cada grupo de rangos separados por «;». */
export async function dividir(bytes: Uint8Array, rangos: string, total: number): Promise<{ nombre: string; bytes: Uint8Array }[]> {
  const grupos = rangos.trim() ? rangos.split(';').map((g) => g.trim()).filter(Boolean) : Array.from({ length: total }, (_, i) => String(i + 1))
  const salidas = []
  for (const g of grupos) salidas.push({ nombre: g.replace(/\s+/g, ''), bytes: await extraer(bytes, parsearPaginas(g, total)) })
  return salidas
}

export async function optimizar(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await cargar(bytes)
  return doc.save({ useObjectStreams: true })
}

/** Reconstruye el PDF a partir de imágenes JPEG ya rasterizadas, conservando el tamaño de cada página. */
export async function desdeImagenes(paginas: { jpg: Uint8Array; ancho: number; alto: number }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const p of paginas) {
    const img = await doc.embedJpg(p.jpg)
    doc.addPage([p.ancho, p.alto]).drawImage(img, { x: 0, y: 0, width: p.ancho, height: p.alto })
  }
  return doc.save({ useObjectStreams: true })
}

export async function aplicarAnotaciones(bytes: Uint8Array, anotaciones: Anotacion[]): Promise<Uint8Array> {
  const doc = await cargar(bytes)
  const fuente = await doc.embedFont(StandardFonts.Helvetica)
  const paginas = doc.getPages()
  for (const a of anotaciones) {
    const pagina = paginas[a.pagina]
    if (!pagina) throw new Error('Una anotación apunta a una página inexistente.')
    if (a.tipo === 'texto') {
      if (a.cubrir) pagina.drawRectangle({ x: a.x - 1, y: a.y - a.tamano * 0.25, width: a.cubrir.ancho + 2, height: a.cubrir.alto + a.tamano * 0.1, color: rgb(1, 1, 1) })
      if (!a.texto.trim()) continue
      // La fuente estándar solo cubre Latin-1: se reemplazan los caracteres que no puede dibujar.
      const texto = a.texto.replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '?')
      texto.split('\n').forEach((linea, i) => pagina.drawText(linea, { x: a.x, y: a.y - i * a.tamano * 1.2, size: a.tamano, font: fuente, color: rgb(0, 0, 0) }))
    } else {
      const img = a.formato === 'png' ? await doc.embedPng(a.bytes) : await doc.embedJpg(a.bytes)
      pagina.drawImage(img, { x: a.x, y: a.y, width: a.ancho, height: a.alto })
    }
  }
  return doc.save({ useObjectStreams: true })
}
