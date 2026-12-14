import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agruparConceptos, distribuirConceptos, normalizarConcepto } from '../src/lib/nubeConceptos.ts'

test('normaliza mayúsculas, tildes, espacios y símbolos conservando la Ñ y números', () => {
  assert.equal(normalizarConcepto('  NiñO  áéíóú ü N\u0303! 2026 😊  '), 'NIÑO AEIOU U Ñ 2026')
  assert.equal(normalizarConcepto('hola ! mundo'), 'HOLA MUNDO')
  assert.equal(normalizarConcepto('¿¡🌟?!'), '')
})

test('agrupa conceptos normalizados y ordena por frecuencia', () => {
  assert.deepEqual(agruparConceptos([
    { texto: 'Aprendér!' }, { texto: 'respeto' }, { texto: 'APRENDER' }, { texto: 'RESPETO' }, { texto: 'aprender' }, { texto: '💡' },
  ]), [
    { texto: 'APRENDER', cantidad: 3 },
    { texto: 'RESPETO', cantidad: 2 },
  ])
})

test('una pizarra sin participaciones no produce conceptos', () => {
  assert.deepEqual(agruparConceptos([]), [])
})

test('distribuye los conceptos por columnas independientes con seis tamaños fijos', () => {
  const palabras = [6, 5, 4, 3, 2, 1].map((cantidad) => ({ texto: `CONCEPTO ${cantidad}`, cantidad }))
  const columnas = distribuirConceptos(palabras, 1250)
  assert.equal(columnas.length, 3)
  assert.equal(columnas[1][0].texto, 'CONCEPTO 6')
  assert.deepEqual(columnas.flat().map((p) => p.tamano).sort((a, b) => a - b), [18, 26, 34, 44, 58, 76])
  assert.equal(new Set(columnas.flat().map((p) => p.texto)).size, palabras.length)
  assert.equal(distribuirConceptos(palabras, 320).length, 1)
  assert.equal(distribuirConceptos(palabras, 900).length, 2)
})

test('conceptos con la misma frecuencia usan igual tamaño', () => {
  const bloques = distribuirConceptos([{ texto: 'UNO', cantidad: 1 }, { texto: 'DOS', cantidad: 1 }], 600).flat()
  assert.equal(bloques[0].tamano, bloques[1].tamano)
})
