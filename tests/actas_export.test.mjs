import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { PDFDocument } from 'pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { crearPdfActa, crearDocxActa } from '../src/lib/actasExport.ts'

const firma = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGNgYGD4//8/GDMwAAAp5AX71ZPZmwAAAABJRU5ErkJggg=='
const acta = {
  version: 1, id: '00000000-0000-4000-8000-000000000001',
  encabezado: 'En la ciudad de La Matanza', cierre: 'Se firma la presente.',
  firma: { nombre: 'Inspectora Pérez', mime: 'image/png', base64: firma },
  cuerpo: [{ fragmentos: [{ texto: 'Reunión formal', negrita: true }, { texto: ' y compromiso', cursiva: true, subrayado: true }] }],
}

test('el PDF conserva membrete, cuerpo, cierre y firma, incluso en varias páginas', async () => {
  const extensa = { ...acta, cuerpo: Array.from({ length: 95 }, (_, i) => ({ fragmentos: [{ texto: `Párrafo ${i + 1} - contenido de prueba.` }] })) }
  const bytes = await crearPdfActa(extensa, 'Acta de reunión', 'Jefatura Distrital 3')
  const pdf = await PDFDocument.load(bytes)
  assert.ok(pdf.getPageCount() >= 2)
  const text = execFileSync('pdftotext', ['-', '-'], { input: bytes }).toString()
  for (const fragmento of ['Jefatura Distrital 3', 'Acta de reunión', 'En la ciudad de La Matanza', 'Párrafo 1', 'Párrafo 95', 'Se firma la presente.', 'Inspectora Pérez']) {
    assert.ok(text.includes(fragmento), `Falta ${fragmento}`)
  }
})

test('el DOCX conserva formato, imagen de firma y texto escapado', async () => {
  const d = { ...acta, cuerpo: [{ fragmentos: [{ texto: 'Uno < dos & tres', negrita: true, subrayado: true }] }] }
  const zip = unzipSync(await crearDocxActa(d, 'Acta', 'Jefatura'))
  const document = strFromU8(zip['word/document.xml'])
  assert.match(document, /Uno &lt; dos &amp; tres/)
  assert.match(document, /<w:b\/>/)
  assert.match(document, /<w:u w:val="single"\/>/)
  assert.match(document, /r:embed="rIdFirma"/)
  assert.deepEqual(zip['word/media/firma.png'], Uint8Array.from(atob(firma), (c) => c.charCodeAt(0)))
})

test('el PDF informa explícitamente caracteres no soportados', async () => {
  await assert.rejects(() => crearPdfActa({ ...acta, cuerpo: [{ fragmentos: [{ texto: '漢字' }] }] }, 'Acta', ''), /caracteres/)
})
