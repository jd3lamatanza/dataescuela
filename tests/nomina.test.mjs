import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { parseNomina } from '../src/lib/nomina.ts'

const XLSX = createRequire(import.meta.url)('xlsx')
function escribir(filas) {
  const ws = XLSX.utils.aoa_to_sheet([])
  for (const [celda, valor] of filas) XLSX.utils.sheet_add_aoa(ws, [[valor]], { origin: celda })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Matricula 2026')
  return Uint8Array.from(XLSX.write(wb, { type: 'buffer', bookType: 'xls' })).buffer
}

function libro(curso) {
  const filas = [
    ['D10', 'JORNADA SIMPLE Turno: TARDE'],
    ...(curso ? [['D12', curso]] : []),
    ['D14', 'D - Tipo de sección: SIMPLE'],
    ['G16', 'Estado inscripción'], ['H16', 'Nombre estudiante'], ['I16', 'Documento estudiante'],
    ['G17', 'REGULAR'], ['H17', 'Alumna Ejemplo'], ['I17', '12.345.678'],
    ['G18', 'BAJA'], ['H18', 'Alumno Ejemplo'], ['I18', '23456789'],
    ['D20', 'E - Tipo de sección: SIMPLE'],
    ['G22', 'Estado inscripción'], ['H22', 'Nombre estudiante'], ['I22', 'Documento estudiante'],
    ['G23', 'REGULAR'], ['H23', 'Otra Alumna'], ['I23', '34567890'],
  ]
  return escribir(filas)
}

test('Inicial lee nombre y DNI y usa solo la letra de cada sección', async () => {
  for (const codigo of ['JI', 'JV', 'JU']) {
    const nomina = await parseNomina(libro('TERCERA SECCION'), codigo)
    assert.deepEqual(nomina.rows, [
      { dni: '12345678', nombre: 'Alumna Ejemplo', curso: 'D' },
      { dni: '34567890', nombre: 'Otra Alumna', curso: 'E' },
    ])
    assert.equal(nomina.bajas, 1)
  }
  assert.equal((await parseNomina(libro(null), 'JI')).rows[0].curso, 'D')
})

test('Primaria conserva curso y sección y sigue exigiendo curso', async () => {
  const nomina = await parseNomina(libro('6'), 'PP')
  assert.deepEqual(nomina.rows.map((r) => r.curso), ['6D', '6E'])
  await assert.rejects(parseNomina(libro(null), 'PP'), /Falta el curso/)
})

test('identifica las columnas por encabezado en cada sección y admite informes sin estado', async () => {
  const archivo = escribir([
    ['D12', 'TERCERA SECCION'], ['D14', 'A - Tipo de sección: SIMPLE'],
    ['E16', 'Nombre estudiante'], ['F16', 'Documento estudiante'],
    ['E17', 'Alumna Ejemplo'], ['F17', '12.345.678'],
    ['D20', 'B - Tipo de sección: MÚLTIPLE'],
    ['F22', 'DOCUMENTO ESTUDIANTE'], ['H22', 'Nombre estudiante'], ['J22', 'Estado inscripción'],
    ['F23', '23456789'], ['H23', 'Otra Alumna'], ['J23', 'REGULAR'],
    ['F24', '34567890'], ['H24', 'Alumno Ejemplo'], ['J24', 'BAJA'],
  ])
  const nomina = await parseNomina(archivo, 'JI')
  assert.deepEqual(nomina.rows, [
    { dni: '12345678', nombre: 'Alumna Ejemplo', curso: 'A' },
    { dni: '23456789', nombre: 'Otra Alumna', curso: 'B' },
  ])
  assert.equal(nomina.bajas, 1)
})

test('rechaza encabezados ausentes o ambiguos en lugar de elegir una columna incorrecta', async () => {
  for (const encabezados of [
    [['E16', 'Nombre estudiante']],
    [['E16', 'Nombre estudiante'], ['F16', 'Documento estudiante'], ['G16', 'Otro documento']],
  ]) {
    const archivo = escribir([['D14', 'A - Tipo de sección: SIMPLE'], ...encabezados])
    await assert.rejects(parseNomina(archivo, 'JI'), /no se pudieron identificar las columnas/)
  }
})
