import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agruparConceptos } from '../src/lib/nubeConceptos.ts'

test('agrupa conceptos sin distinguir mayúsculas y ordena por frecuencia', () => {
  assert.deepEqual(agruparConceptos([
    { texto: 'Aprender' }, { texto: 'respeto' }, { texto: 'APRENDER' }, { texto: 'RESPETO' }, { texto: 'aprender' },
  ]), [
    { texto: 'Aprender', cantidad: 3 },
    { texto: 'respeto', cantidad: 2 },
  ])
})

test('una pizarra sin participaciones no produce conceptos', () => {
  assert.deepEqual(agruparConceptos([]), [])
})
