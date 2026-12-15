import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import QRCode from 'qrcode'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { crearAficheAcreditacion } from '../src/lib/acreditacionAfiche.ts'

const evento = {
  id: '12345678-0000-0000-0000-123456789012', nombre: 'Jornada de articulación educativa',
  lugar: 'Escuela Primaria N° 15', fecha: '2026-12-15', hora_inicio: '09:00:00', hora_fin: '12:00:00',
  descripcion: 'Encuentro de equipos de conducción y orientación.', estado: 'activo',
}
const enlace = `https://jd3lamatanza.github.io/dataescuela/#/registro-acreditacion?id=${evento.id}`
const marca = { nombre: 'DataEscuela v2', organizacion: 'Jefatura Distrital 3 - La Matanza' }

async function abrir(e = evento) {
  const bytes = await crearAficheAcreditacion(e, enlace, marca)
  return getDocument({ data: bytes, useSystemFonts: true }).promise
}

test('el afiche A4 incluye los datos completos sobre el QR y la información de la app debajo', async () => {
  const pdf = await abrir()
  assert.equal(pdf.numPages, 1)
  const page = await pdf.getPage(1)
  assert.equal(Math.round(page.view[2]), 595)
  assert.equal(Math.round(page.view[3]), 842)
  const items = (await page.getTextContent()).items.filter((x) => x.str)
  assert.deepEqual(items.map((x) => x.str), [
    'ACREDITACIÓN JD3', evento.nombre, 'Fecha: 15/12/2026 · Horario: 09:00 a 12:00',
    `Lugar: ${evento.lugar}`, evento.descripcion,
    `${marca.nombre} · ${marca.organizacion}`, 'https://jd3lamatanza.github.io/dataescuela/',
  ])
  for (const item of items.slice(0, -2)) assert.ok(item.transform[5] > 603)
  for (const item of items.slice(-2)) assert.ok(item.transform[5] < 72)
})

test('el QR vectorial usa el enlace exacto y el ancho disponible con margen de lectura', async () => {
  const pdf = await abrir()
  const page = await pdf.getPage(1)
  const ops = await page.getOperatorList()
  const matriz = QRCode.create(enlace, { errorCorrectionLevel: 'M' }).modules
  const modulo = (595.28 - 64) / (matriz.size + 8)
  const esperados = []
  for (let fila = 0; fila < matriz.size; fila++) {
    for (let columna = 0; columna < matriz.size; columna++) {
      if (matriz.get(fila, columna)) esperados.push([32 + (columna + 4) * modulo, 72 + (matriz.size + 3 - fila) * modulo])
    }
  }
  const ubicaciones = []
  for (let i = 3; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] === OPS.constructPath && ops.fnArray[i - 3] === OPS.transform && ops.argsArray[i - 3][4] >= 32 && ops.argsArray[i - 3][5] >= 72) ubicaciones.push(ops.argsArray[i - 3].slice(4, 6))
  }
  assert.equal(ubicaciones.length, esperados.length)
  esperados.forEach((pos, i) => {
    assert.ok(Math.abs(ubicaciones[i][0] - pos[0]) < 0.001)
    assert.ok(Math.abs(ubicaciones[i][1] - pos[1]) < 0.001)
  })
})

test('el afiche conserva textos extensos sin cortarlos ni superponerlos al QR', async () => {
  const largo = { ...evento, nombre: 'W'.repeat(200), lugar: 'W'.repeat(200), descripcion: 'W'.repeat(1000) }
  const pdf = await abrir(largo)
  const items = (await (await pdf.getPage(1)).getTextContent()).items.filter((x) => x.str)
  assert.ok(items.filter((x) => x.transform[5] > 603).map((x) => x.str).join('').includes('W'.repeat(1000)))
  assert.equal(pdf.numPages, 1)
})

test('informa si el texto contiene caracteres que no admite la fuente PDF', async () => {
  await assert.rejects(() => abrir({ ...evento, nombre: 'Evento 😀' }), /caracteres que no se pueden representar/)
})

test('el botón de cada evento descarga el afiche tanto para areal como distrital', async () => {
  for (const areal of [true, false]) {
    const descargas = []
    const solicitudes = []
    const eventoSinAutor = { ...evento, autor_id: 'autor-no-disponible' }
    const jsx = (type, props) => ({ type, props: props ?? {} })
    const modules = {
      'preact/jsx-runtime': { jsx, jsxs: jsx },
      'preact/hooks': { useState: (v) => [v, () => {}], useMemo: (f) => f() },
      '../lib/acreditacion': { linkEvento: (id) => `https://example.test/registro?id=${id}` },
      '../lib/acreditacionAfiche': { crearAficheAcreditacion: async (...args) => { solicitudes.push(args); return new Uint8Array([1]) } },
      '../lib/download': { descargar: (...args) => descargas.push(args) },
      '../modules': { BRAND: { name: marca.nombre, org: marca.organizacion } },
      '../ui/kit': { Card: 'Card', BTN_SECONDARY: 'secundario' },
    }
    const source = readFileSync(new URL('../src/pages/Acreditacion.tsx', import.meta.url), 'utf8')
      .replace('function Eventos(', 'export function Eventos(').replaceAll('import.meta.env.BASE_URL', '"/"')
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, jsxImportSource: 'preact', target: ts.ScriptTarget.ES2022 } }).outputText
    const exports = {}
    runInNewContext(js, { exports, Intl, Date, URLSearchParams, Uint8Array, require: (id) => modules[id] ?? {} })
    const arbol = exports.Eventos({
      eventos: [eventoSinAutor], reload() {}, areal, usuario: 'inspector', tieneFirma: true,
      filtros: { q: '', estado: '', autor: '', orden: 'fecha', desc: false, pagina: 1 }, onFiltros() {},
      autores: new Map(), nombreAutor: () => 'Jefatura Distrital',
    })
    const nodos = (n) => !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodos) : [n, ...nodos(n.props?.children)]
    const grupo = nodos(arbol).find((n) => n.type === 'span' && Array.isArray(n.props.children) && n.props.children.some((c) => c?.props?.icon === 'grid'))
    assert.ok(grupo)
    const acciones = grupo.props.children
    const qr = acciones.findIndex((n) => n?.props?.icon === 'grid')
    const boton = acciones[qr + 1]
    assert.equal(boton.props.icon, 'download')
    assert.equal(boton.props.label, `Descargar afiche PDF: ${evento.nombre}`)
    assert.equal(boton.type(boton.props).props['aria-label'], boton.props.label)
    boton.props.onClick()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(solicitudes[0][0], eventoSinAutor)
    assert.equal(solicitudes[0][1], `https://example.test/registro?id=${evento.id}`)
    assert.equal(descargas[0][1], `afiche-acreditacion-${evento.id}.pdf`)
    assert.equal(descargas[0][2], 'application/pdf')
  }
})
