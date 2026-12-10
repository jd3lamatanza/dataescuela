import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const js = ts.transpileModule(readFileSync(new URL('../src/lib/qr.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText
const modulo = { exports: {} }
new Function('exports', 'module', 'require', js)(modulo.exports, modulo, require)
const { normalizarEnlace, qrPng, qrSvg } = modulo.exports

test('normaliza enlaces y rechaza esquemas peligrosos o vacíos', () => {
  assert.equal(normalizarEnlace(' https://abc.gob.ar/a?b=1 '), 'https://abc.gob.ar/a?b=1')
  assert.equal(normalizarEnlace('abc.gob.ar'), 'https://abc.gob.ar/')
  for (const malo of ['', '   ', 'javascript:alert(1)', 'ftp://a.com', 'hola', 'https://' + 'a'.repeat(2000) + '.com'])
    assert.throws(() => normalizarEnlace(malo), malo)
})

test('genera PNG y SVG del enlace', async () => {
  assert.match(await qrPng('https://abc.gob.ar/'), /^data:image\/png;base64,/)
  assert.match(await qrSvg('https://abc.gob.ar/'), /^<svg/)
})
