import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modificarDocumento, validarCuerpo, validarDocumento, validarTitulo } from '../supabase/functions/_shared/actas.ts'

const id = '00000000-0000-4000-8000-000000000001'
const cuerpo = [{ fragmentos: [{ texto: 'Reunión', negrita: true }, { texto: ' formal', cursiva: true }] }]
const documento = {
  version: 1, id, encabezado: 'Encabezado original', cierre: 'Cierre original',
  firma: { nombre: 'Inspectora', mime: 'image/png', base64: 'firma-original' }, cuerpo,
}

test('el cuerpo conserva texto y formato sin incorporar propiedades ajenas', () => {
  assert.deepEqual(validarCuerpo([{ fragmentos: [{ texto: '<script>', negrita: true, extra: 'ignorar' }] }]),
    [{ fragmentos: [{ texto: '<script>', negrita: true }] }])
  assert.equal(validarTitulo('  Acta de reunión  '), 'Acta de reunión')
})

test('rechaza documentos vacíos, mal formados o excesivos', () => {
  for (const valor of [[], [{ fragmentos: [{ texto: '  ' }] }], [{ fragmentos: [{ texto: 'a', negrita: 'sí' }] }],
    [{ fragmentos: [{ texto: 'a'.repeat(200001) }] }], [{ fragmentos: [{ texto: '\u0000' }] }]]) {
    assert.throws(() => validarCuerpo(valor))
  }
  assert.throws(() => validarTitulo(' '.repeat(5)))
  assert.throws(() => validarDocumento(documento, '00000000-0000-4000-8000-000000000002'))
})

test('la edición conserva las instantáneas de la plantilla y firma', () => {
  const original = validarDocumento(documento, id)
  const editado = modificarDocumento(original, [{ fragmentos: [{ texto: 'Texto nuevo', subrayado: true }] }])
  assert.equal(editado.encabezado, 'Encabezado original')
  assert.equal(editado.cierre, 'Cierre original')
  assert.deepEqual(editado.firma, documento.firma)
  assert.deepEqual(editado.cuerpo, [{ fragmentos: [{ texto: 'Texto nuevo', subrayado: true }] }])
})
