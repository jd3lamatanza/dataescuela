import QRCode from 'qrcode'
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import type { Evento } from './acreditacionTipos'

function lineas(texto: string, fuente: PDFFont, tamano: number, ancho: number): string[] {
  const palabras = texto.trim().split(/\s+/).filter(Boolean)
  const resultado: string[] = []
  let actual = ''
  const medir = (s: string) => {
    try { return fuente.widthOfTextAtSize(s, tamano) }
    catch { throw new Error('El evento contiene caracteres que no se pueden representar en el PDF. Revisá sus datos antes de descargar.') }
  }
  for (const palabra of palabras) {
    for (const caracter of palabra) {
      if (medir(caracter) > ancho) throw new Error('No se pudo ajustar el texto del evento al afiche.')
    }
    let resto = palabra
    while (resto) {
      const candidato = actual ? `${actual} ${resto}` : resto
      if (medir(candidato) <= ancho) { actual = candidato; break }
      if (actual) { resultado.push(actual); actual = ''; continue }
      let largo = 1
      while (largo < resto.length && medir(resto.slice(0, largo + 1)) <= ancho) largo++
      resultado.push(resto.slice(0, largo))
      resto = resto.slice(largo)
    }
  }
  if (actual) resultado.push(actual)
  return resultado
}

export async function crearAficheAcreditacion(evento: Evento, autor: string, enlace: string, marca: { nombre: string; organizacion: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const fuente = await pdf.embedFont(StandardFonts.Helvetica)
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold)
  const pagina = pdf.addPage([595.28, 841.89])
  const ancho = pagina.getWidth(), alto = pagina.getHeight(), margen = 32
  const qrAncho = ancho - 2 * margen, qrAbajo = 72, qrArriba = qrAbajo + qrAncho
  const fecha = evento.fecha.split('-').reverse().join('/')
  const horario = `${evento.hora_inicio.slice(0, 5)} a ${evento.hora_fin.slice(0, 5)}`
  const sitio = new URL(enlace)
  const sitioApp = `${sitio.origin}${sitio.pathname}`
  const textos = [
    { texto: 'ACREDITACIÓN JD3', fuente: negrita, tamano: 23, espacio: 6 },
    { texto: evento.nombre, fuente: negrita, tamano: 17, espacio: 5 },
    { texto: `Fecha: ${fecha}   ·   Horario: ${horario}`, fuente, tamano: 11, espacio: 2 },
    { texto: `Lugar: ${evento.lugar}`, fuente, tamano: 11, espacio: 2 },
    { texto: `Autor: ${autor}`, fuente, tamano: 10, espacio: 2 },
    { texto: evento.descripcion, fuente, tamano: 10, espacio: 0 },
  ]
  const disponible = alto - margen - qrArriba - 8
  let escala = 1
  let bloques: { texto: string[]; fuente: PDFFont; tamano: number; linea: number; espacio: number }[] = []
  while (escala >= 0.4) {
    bloques = textos.map((t) => {
      const tamano = t.tamano * escala
      return { texto: lineas(t.texto, t.fuente, tamano, qrAncho), fuente: t.fuente, tamano, linea: tamano * 1.2, espacio: t.espacio * escala }
    })
    if (bloques.reduce((total, b) => total + b.texto.length * b.linea + b.espacio, 0) <= disponible) break
    escala -= 0.05
  }
  if (escala < 0.4) throw new Error('Los datos del evento son demasiado extensos para un afiche de una página. Acortalos e intentá nuevamente.')
  let y = alto - margen
  for (const bloque of bloques) {
    for (const texto of bloque.texto) {
      y -= bloque.linea
      pagina.drawText(texto, { x: (ancho - bloque.fuente.widthOfTextAtSize(texto, bloque.tamano)) / 2, y, font: bloque.fuente, size: bloque.tamano, color: rgb(0.08, 0.13, 0.22) })
    }
    y -= bloque.espacio
  }

  const matriz = QRCode.create(enlace, { errorCorrectionLevel: 'M' }).modules
  const zona = 4
  const modulo = qrAncho / (matriz.size + zona * 2)
  for (let fila = 0; fila < matriz.size; fila++) {
    for (let columna = 0; columna < matriz.size; columna++) {
      if (matriz.get(fila, columna)) pagina.drawRectangle({
        x: margen + (columna + zona) * modulo,
        y: qrAbajo + (matriz.size + zona - fila - 1) * modulo,
        width: modulo + 0.01, height: modulo + 0.01, color: rgb(0, 0, 0), borderWidth: 0,
      })
    }
  }

  const pie = [`${marca.nombre} · ${marca.organizacion}`, sitioApp]
  pie.forEach((texto, i) => pagina.drawText(texto, { x: (ancho - fuente.widthOfTextAtSize(texto, 10)) / 2, y: 40 - i * 14, font: fuente, size: 10, color: rgb(0.25, 0.3, 0.38) }))
  return pdf.save()
}
