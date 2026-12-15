import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function cargar({ canvasWidth = 100, blob = new Blob(['png']), pdfError = null } = {}) {
  const llamadas = []
  const canvas = { width: canvasWidth, height: 200, toBlob: (cb) => cb(blob) }
  const modules = {
    './download': { descargar: (bytes, nombre, mime) => llamadas.push({ bytes, nombre, mime }) },
    './export': { buildPdf: async (tabla) => { if (pdfError) throw pdfError; llamadas.push({ tabla }); return new Uint8Array([37, 80, 68, 70]) } },
    './agendaEquipo': { fechaTxt: (s) => s.split('-').reverse().join('/') },
    'html2canvas-pro': { default: async () => canvas },
  }
  const source = readFileSync(new URL('../src/lib/inspectoresCargaExport.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, require: (id) => modules[id], Blob, Uint8Array })
  return { ...exports, llamadas }
}

const datos = {
  desde: '2024-12-12', hasta: '2025-01-10', habiles: 20,
  filas: [
    { id: 1, nombre: 'Ángela Pérez', activo: true, user_id: 'a', labores: 6, labores_dias: 4, agenda: 9, agenda_dias: 5 },
    { id: 2, nombre: 'Inspector sin usuario', activo: false, user_id: null, labores: 0, labores_dias: 0, agenda: 0, agenda_dias: 0 },
  ],
}
const elemento = { getBoundingClientRect: () => ({ width: 100, height: 200 }) }

test('el PDF incluye período aplicado, porcentajes, cantidades y usuarios sin cuenta', async () => {
  const c = cargar()
  await c.exportarCargaInspectores('pdf', datos, elemento)
  const tabla = c.llamadas[0].tabla
  assert.match(tabla.subtitle, /12\/12\/2024.*10\/01\/2025/)
  assert.equal(tabla.rows.length, 2)
  assert.match(tabla.rows[0][2], /20%.*4 de 20.*6 labor/)
  assert.match(tabla.rows[0][3], /25%.*5 de 20.*9 evento/)
  assert.equal(tabla.rows[1][1], 'Inactivo')
  assert.equal(tabla.rows[1][2], 'Sin usuario')
  assert.equal(c.llamadas[1].mime, 'application/pdf')
  assert.equal(c.llamadas[1].nombre, 'carga-inspectores-2024-12-12-2025-01-10.pdf')
})

test('el PNG captura la lista completa y señala fallas sin descargar una imagen parcial', async () => {
  const c = cargar()
  await c.exportarCargaInspectores('png', datos, elemento)
  assert.equal(c.llamadas[0].mime, 'image/png')
  assert.equal(c.llamadas[0].nombre, 'carga-inspectores-2024-12-12-2025-01-10.png')
  const recortado = cargar({ canvasWidth: 50 })
  await assert.rejects(recortado.exportarCargaInspectores('png', datos, elemento), /lista completa/)
  assert.equal(recortado.llamadas.length, 0)
  const sinBlob = cargar({ blob: null })
  await assert.rejects(sinBlob.exportarCargaInspectores('png', datos, elemento), /No se pudo generar/)
  const grande = { getBoundingClientRect: () => ({ width: 1200, height: 17000 }) }
  await assert.rejects(c.exportarCargaInspectores('png', datos, grande), /demasiado grande/)
})
