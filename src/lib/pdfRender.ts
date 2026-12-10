import type { PDFDocumentProxy } from 'pdfjs-dist'

// pdfjs pesa bastante: se carga recién al abrir el módulo.
let pdfjs: Promise<typeof import('pdfjs-dist')> | null = null
export const cargarPdfjs = () => pdfjs ??= (async () => {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  return lib
})()

export async function abrirPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const lib = await cargarPdfjs()
  return lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
}

export interface TextoPdf { texto: string; x: number; y: number; ancho: number; alto: number }

export async function renderizar(doc: PDFDocumentProxy, numero: number, escala: number) {
  const pagina = await doc.getPage(numero)
  const vista = pagina.getViewport({ scale: escala })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(vista.width); canvas.height = Math.ceil(vista.height)
  await pagina.render({ canvasContext: canvas.getContext('2d')!, viewport: vista }).promise
  return { canvas, rotacion: pagina.rotate, base: pagina.getViewport({ scale: 1 }) }
}

/** Fragmentos de texto en coordenadas de usuario PDF (origen abajo a la izquierda). */
export async function textosDePagina(doc: PDFDocumentProxy, numero: number): Promise<TextoPdf[]> {
  const contenido = await (await doc.getPage(numero)).getTextContent()
  return contenido.items.flatMap((it) => 'str' in it && it.str.trim()
    ? [{ texto: it.str, x: it.transform[4], y: it.transform[5], ancho: it.width, alto: it.height || Math.abs(it.transform[3]) }] : [])
}

/** Comprime rasterizando cada página a JPEG; el texto deja de ser seleccionable. */
export async function comprimirPdf(doc: PDFDocumentProxy, escala: number, calidad: number, avance: (n: number) => void) {
  const paginas = []
  for (let n = 1; n <= doc.numPages; n++) {
    const { canvas, base } = await renderizar(doc, n, escala)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', calidad))
    if (!blob) throw new Error('No se pudo comprimir una página.')
    paginas.push({ jpg: new Uint8Array(await blob.arrayBuffer()), ancho: base.width, alto: base.height })
    avance(n)
  }
  return paginas
}
