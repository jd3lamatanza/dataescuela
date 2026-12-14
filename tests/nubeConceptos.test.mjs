import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agruparConceptos, normalizarConcepto } from '../src/lib/nubeConceptos.ts'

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
