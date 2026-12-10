import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const js = ts.transpileModule(readFileSync(new URL('../src/lib/pdfEditor.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const m = { exports: {} }
new Function('exports', 'module', 'require', js)(m.exports, m, require)
const { parsearPaginas, unir, extraer, dividir, aplicarAnotaciones, leerPdf, optimizar } = m.exports
const { PDFDocument } = require('pdf-lib')

const crear = async (n) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([200 + i, 300]); return d.save() }
const tamanos = async (b) => (await PDFDocument.load(b)).getPages().map((p) => p.getWidth())
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'))

test('parsea rangos respetando el orden y validando límites', () => {
  assert.deepEqual(parsearPaginas('1-3, 5', 6), [0, 1, 2, 4])
  assert.deepEqual(parsearPaginas('3,1,2,3', 6), [2, 0, 1])
  assert.deepEqual(parsearPaginas('5-', 6), [4, 5])
  assert.deepEqual(parsearPaginas('-2', 6), [0, 1])
  for (const malo of ['', '0', '7', '3-2', 'a', '1-9']) assert.throws(() => parsearPaginas(malo, 6), malo)
})

test('une, extrae, divide y reordena páginas', async () => {
  const a = await crear(2), b = await crear(3)
  assert.deepEqual(await tamanos(await unir([a, b])), [200, 201, 200, 201, 202])
  await assert.rejects(unir([a]))
  assert.deepEqual(await tamanos(await extraer(b, [2, 0])), [202, 200])
  const partes = await dividir(b, '1-2; 3', 3)
  assert.equal(partes.length, 2)
  assert.equal((await dividir(b, '', 3)).length, 3)
  assert.equal(await leerPdf(b), 3)
  assert.equal(await leerPdf(await optimizar(b)), 3)
})

test('rechaza archivos que no son PDF', async () => {
  await assert.rejects(leerPdf(new TextEncoder().encode('no soy un pdf')), /No se pudo leer/)
})

test('aplica texto, reemplazo e imagen sin alterar la cantidad de páginas', async () => {
  const base = await crear(2)
  const salida = await aplicarAnotaciones(base, [
    { tipo: 'texto', pagina: 0, x: 20, y: 100, texto: 'Hola áéñ € ', tamano: 12 },
    { tipo: 'texto', pagina: 1, x: 20, y: 100, texto: 'Nuevo', tamano: 10, cubrir: { ancho: 40, alto: 10 } },
    { tipo: 'imagen', pagina: 0, x: 10, y: 10, ancho: 50, alto: 50, bytes: PNG, formato: 'png' },
  ])
  assert.equal(await leerPdf(salida), 2)
  assert.ok(salida.length > base.length)
  await assert.rejects(aplicarAnotaciones(base, [{ tipo: 'texto', pagina: 5, x: 0, y: 0, texto: 'x', tamano: 10 }]))
})
