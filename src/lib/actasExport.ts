import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib'
import { strToU8, zipSync } from 'fflate'
import type { DocumentoActa, FragmentoActa, ParrafoActa } from '../../supabase/functions/_shared/actas'

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const texto = (s: string): ParrafoActa[] => s.split(/\r?\n/).map((linea) => ({ fragmentos: [{ texto: linea }] }))
const bytesFirma = (d: DocumentoActa) => Uint8Array.from(atob(d.firma.base64), (c) => c.charCodeAt(0))

async function firmaEn(pdf: PDFDocument, d: DocumentoActa) {
  const bytes = bytesFirma(d)
  return d.firma.mime === 'image/png' ? pdf.embedPng(bytes) : pdf.embedJpg(bytes)
}

function contenido(d: DocumentoActa, titulo: string, membrete: string): ParrafoActa[] {
  return [
    ...(membrete.trim() ? [...texto(membrete), { fragmentos: [] }] : []),
    { fragmentos: [{ texto: titulo, negrita: true }] },
    { fragmentos: [] },
    ...texto(d.encabezado), { fragmentos: [] },
    ...d.cuerpo, { fragmentos: [] },
    ...texto(d.cierre), { fragmentos: [] },
  ]
}

export async function crearPdfActa(d: DocumentoActa, titulo: string, membrete: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const fuentes = await Promise.all([StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique].map((f) => pdf.embedFont(f)))
  const firma = await firmaEn(pdf, d)
  const W = 595.28, H = 841.89, M = 57, size = 11, linea = 16
  let pagina = pdf.addPage([W, H]), x = M, y = H - M
  const nuevaLinea = () => { x = M; y -= linea; if (y < M + linea) { pagina = pdf.addPage([W, H]); y = H - M } }
  const fuente = (f: FragmentoActa): PDFFont => fuentes[(f.negrita ? 1 : 0) + (f.cursiva ? 2 : 0)]
  const imprimir = (parte: string, f: FragmentoActa) => {
    const font = fuente(f)
    let ancho: number
    try { ancho = font.widthOfTextAtSize(parte, size) }
    catch { throw new Error('El acta contiene caracteres que no se pueden representar en PDF. Revisá el texto antes de descargar.') }
    if (x + ancho > W - M && x > M) nuevaLinea()
    if (ancho > W - 2 * M) {
      for (const caracter of parte) imprimir(caracter, f)
      return
    }
    if (parte) {
      pagina.drawText(parte, { x, y, size, font })
      if (f.subrayado) pagina.drawLine({ start: { x, y: y - 2 }, end: { x: x + ancho, y: y - 2 }, thickness: 0.6 })
      x += ancho
    }
  }
  for (const parrafo of contenido(d, titulo, membrete)) {
    for (const fragmento of parrafo.fragmentos) {
      const partes = fragmento.texto.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split(/(\n| +)/)
      for (const parte of partes) {
        if (parte === '\n') nuevaLinea()
        else imprimir(parte, fragmento)
      }
    }
    nuevaLinea()
  }
  const escala = Math.min(150 / firma.width, 75 / firma.height, 1)
  const ancho = firma.width * escala, alto = firma.height * escala
  if (y - alto - linea < M) { pagina = pdf.addPage([W, H]); y = H - M }
  pagina.drawImage(firma, { x: M, y: y - alto, width: ancho, height: alto })
  y -= alto + linea
  x = M
  for (const parte of d.firma.nombre.split(/( +)/)) imprimir(parte, { texto: parte })
  return pdf.save()
}

const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${s}`)
const run = (f: FragmentoActa) => {
  const estilo = `${f.negrita ? '<w:b/>' : ''}${f.cursiva ? '<w:i/>' : ''}${f.subrayado ? '<w:u w:val="single"/>' : ''}`
  const partes = f.texto.replace(/\r\n?/g, '\n').split('\n').map((p) => `<w:t xml:space="preserve">${esc(p)}</w:t>`).join('<w:br/>')
  return `<w:r>${estilo ? `<w:rPr>${estilo}</w:rPr>` : ''}${partes}</w:r>`
}

export async function crearDocxActa(d: DocumentoActa, titulo: string, membrete: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const imagen = await firmaEn(pdf, d)
  const escala = Math.min(144 / imagen.width, 72 / imagen.height, 1)
  const cx = Math.round(imagen.width * escala * 12700), cy = Math.round(imagen.height * escala * 12700)
  const extension = d.firma.mime === 'image/png' ? 'png' : 'jpg'
  const parrafos = contenido(d, titulo, membrete).map((p) => `<w:p>${p.fragmentos.map(run).join('')}</w:p>`).join('')
  const dibujo = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Firma"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Firma"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdFirma"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  const document = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${parrafos}${dibujo}<w:p>${run({ texto: d.firma.nombre })}</w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`
  return zipSync({
    '[Content_Types].xml': xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="${extension}" ContentType="${d.firma.mime}"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': xml(document),
    'word/_rels/document.xml.rels': xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdFirma" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/firma.${extension}"/></Relationships>`),
    [`word/media/firma.${extension}`]: bytesFirma(d),
  })
}
