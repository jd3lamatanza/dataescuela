import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agruparConceptos, normalizarConcepto, prepararConceptos, ubicarConceptos } from '../src/lib/nubeConceptos.ts'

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

test('prepara seis tamaños según frecuencia, en orden estable que no depende de la frecuencia', () => {
  const palabras = [6, 5, 4, 3, 2, 1].map((cantidad) => ({ texto: `CONCEPTO ${cantidad}`, cantidad }))
  const bloques = prepararConceptos(palabras)
  assert.deepEqual(bloques.map((p) => p.tamano).sort((a, b) => a - b), [18, 26, 34, 44, 58, 76])
  assert.notDeepEqual(bloques.map((p) => p.cantidad), [6, 5, 4, 3, 2, 1])
  assert.deepEqual(prepararConceptos([...palabras].reverse()), bloques)
})

test('conceptos con la misma frecuencia usan igual tamaño', () => {
  const bloques = prepararConceptos([{ texto: 'UNO', cantidad: 1 }, { texto: 'DOS', cantidad: 1 }])
  assert.equal(bloques[0].tamano, bloques[1].tamano)
})

test('ubica palabras de distintos tamaños sin superposición ni desbordes', () => {
  const cajas = [{ ancho: 150, alto: 30 }, { ancho: 80, alto: 75 }, { ancho: 200, alto: 25 }, { ancho: 90, alto: 50 }, { ancho: 270, alto: 30 }]
  for (const ancho of [300, 800]) {
    const posiciones = ubicarConceptos(cajas, ancho)
    assert.deepEqual(ubicarConceptos(cajas, ancho), posiciones)
    for (const [i, a] of posiciones.entries()) {
      assert.ok(a.x >= 0 && a.x + a.ancho <= ancho && a.y >= 0)
      for (const b of posiciones.slice(i + 1)) {
        assert.ok(a.x + a.ancho + 4 <= b.x || b.x + b.ancho + 4 <= a.x ||
          a.y + a.alto + 4 <= b.y || b.y + b.alto + 4 <= a.y)
      }
    }
  }
})
