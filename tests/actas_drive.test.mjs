import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as actas from '../supabase/functions/_shared/actas.ts'
import { validarImagen } from '../supabase/functions/_shared/firmas-drive.ts'

const OWNER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const FIRMA = 'iVBORw0KGgo='
const ROOT = '1S-mqzxdUv9EA7JKQWakbl3-rTdBhch7n'

function servicio() {
  const estado = {
    usuario: OWNER, rol: 'areal', real: 'areal', plantilla: { encabezado: 'Encabezado original', cierre: 'Cierre original', updated_at: 'version1' },
    firma: { id: 1, nombre: 'Inspectora', mime: 'image/png', base64: FIRMA, drive_file_id: null },
    filas: new Map(), archivos: new Map(), carpeta: null, propietarioCarpeta: OWNER,
    fallarBorrado: false, fallarRegistro: false, antesDeActualizar: null, subir: 0,
  }
  function consulta(tabla, admin) {
    let operacion = 'select', valores, filtros = []
    const ejecutar = async () => {
      if (tabla === 'actas_plantillas') return { data: estado.plantilla, error: null }
      if (tabla === 'actas_carpetas') return { data: estado.carpeta ? { drive_folder_id: estado.carpeta } : null, error: null }
      if (operacion === 'insert') {
        if (estado.fallarRegistro) return { error: { message: 'registro fallido' } }
        estado.filas.set(valores.id, { ...valores, eliminando: false })
        return { error: null }
      }
      if (operacion === 'update' && estado.antesDeActualizar) {
        const hook = estado.antesDeActualizar
        estado.antesDeActualizar = null
        hook()
      }
      const fila = [...estado.filas.values()].find((f) => filtros.every(([k, v]) => f[k] === v) && (admin || f.usuario_id === estado.usuario))
      if (operacion === 'update' && fila) Object.assign(fila, valores)
      if (operacion === 'delete' && fila) estado.filas.delete(fila.id)
      return { data: fila ? { ...fila } : null, error: null }
    }
    const q = {
      select: () => q,
      eq: (k, v) => { filtros.push([k, v]); return q },
      insert: (v) => { operacion = 'insert'; valores = v; return q },
      update: (v) => { operacion = 'update'; valores = v; return q },
      delete: () => { operacion = 'delete'; return q },
      maybeSingle: ejecutar,
      then: (resolve, reject) => ejecutar().then(resolve, reject),
    }
    return q
  }
  const user = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER } }, error: null }) },
    rpc: async (name) => ({ data: name === 'mi_perfil' ? { id: estado.usuario, role: estado.rol } : name === 'real_role' ? estado.real : 'Inspectora Ejemplo', error: null }),
    from: (tabla) => consulta(tabla, false),
  }
  const admin = {
    rpc: async (name, args) => {
      if (name === 'acreditacion_firmas_usuario') return { data: estado.firma ? [estado.firma] : [], error: null }
      if (name === 'actas_carpeta_reservar') return { data: estado.carpeta ? { estado: 'lista', id: estado.carpeta } : { estado: 'reservada' }, error: null }
      if (name === 'actas_carpeta_confirmar') { estado.carpeta = args.p_carpeta; return { data: true, error: null } }
      return { data: null, error: null }
    },
    from: (tabla) => consulta(tabla, true),
  }
  let handler
  const source = readFileSync(new URL('../supabase/functions/actas-drive/index.ts', import.meta.url), 'utf8')
    .replace("import { createClient } from 'npm:@supabase/supabase-js@2'", 'const createClient = globalThis.createClient')
    .replace("import { descargarFirma, tokenDrive, validarImagen } from '../_shared/firmas-drive.ts'", 'const { descargarFirma, tokenDrive, validarImagen } = globalThis.firmas')
    .replace("import { modificarDocumento, validarCuerpo, validarDocumento, validarTitulo, type DocumentoActa, type FirmaActa } from '../_shared/actas.ts'", 'const { modificarDocumento, validarCuerpo, validarDocumento, validarTitulo } = globalThis.actas')
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  runInNewContext(js, {
    Deno: { env: { get: (name) => ({ APP_PUBLIC_URL: 'https://app.example', SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'admin' })[name] }, serve: (fn) => { handler = fn } },
    createClient: (_url, key) => key === 'anon' ? user : admin,
    firmas: { tokenDrive: async () => 'token-ficticio', validarImagen, descargarFirma: async () => FIRMA },
    actas,
    fetch: async (url, opts = {}) => {
      if (url.includes('upload/drive')) {
        const partes = opts.body.split('\r\n\r\n')
        const metadata = JSON.parse(partes[1].split('\r\n--')[0])
        const documento = JSON.parse(partes[2].split('\r\n--')[0])
        const id = `archivo_ficticio_${++estado.subir}`
        estado.archivos.set(id, { metadata, documento })
        return Response.json({ id })
      }
      if (url.includes('q=')) return Response.json({ files: [] })
      if (opts.method === 'POST') return Response.json({ id: 'carpeta_ficticia' })
      const id = decodeURIComponent(new URL(url).pathname.split('/').pop())
      if (opts.method === 'DELETE') {
        if (estado.fallarBorrado) return new Response(null, { status: 500 })
        estado.archivos.delete(id)
        return new Response(null, { status: 204 })
      }
      if (id === 'carpeta_ficticia') return Response.json({ parents: [ROOT], mimeType: 'application/vnd.google-apps.folder', appProperties: { dataescuela_actas_inspector: estado.propietarioCarpeta } })
      const archivo = estado.archivos.get(id)
      if (!archivo) return new Response(null, { status: 404 })
      if (url.includes('alt=media')) return Response.json(archivo.documento)
      return Response.json({ ...archivo.metadata, size: JSON.stringify(archivo.documento).length })
    },
    Request, Response, URL, Uint8Array, TextEncoder, crypto, console,
  })
  const llamar = (body) => handler(new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer ficticio', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(body.action === 'crear' ? { plantilla_version: 'version1', firma_id: 1 } : {}), ...body }) }))
  return { estado, llamar }
}

const cuerpo = (texto) => [{ fragmentos: [{ texto }] }]

test('crea y edita el acta conservando plantilla y firma originales', async () => {
  const s = servicio()
  const creada = await s.llamar({ action: 'crear', titulo: 'Reunión', cuerpo: cuerpo('Texto original') })
  assert.equal(creada.status, 200)
  const { id, drive_file_id: primera } = await creada.json()
  s.estado.plantilla = { encabezado: 'Nuevo', cierre: 'Nuevo' }
  s.estado.firma = null
  const abierta = await (await s.llamar({ action: 'abrir', id })).json()
  assert.equal(abierta.documento.encabezado, 'Encabezado original')
  assert.equal(abierta.documento.firma.base64, FIRMA)
  const guardada = await s.llamar({ action: 'guardar', id, titulo: 'Editada', cuerpo: cuerpo('Texto editado'), drive_file_id: primera })
  assert.equal(guardada.status, 200)
  const resultado = await guardada.json()
  assert.equal(resultado.documento.cierre, 'Cierre original')
  assert.equal(resultado.documento.firma.base64, FIRMA)
  assert.equal(resultado.documento.cuerpo[0].fragmentos[0].texto, 'Texto editado')
  assert.equal(s.estado.archivos.has(primera), false)
  const obsoleta = await s.llamar({ action: 'guardar', id, titulo: 'Obsoleta', cuerpo: cuerpo('Viejo'), drive_file_id: primera })
  assert.equal(obsoleta.status, 409)
})

test('rechaza otras cuentas y exige plantilla y firma antes de crear', async () => {
  const s = servicio()
  s.estado.firma = null
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 400)
  assert.equal(s.estado.subir, 0)
  s.estado.firma = { id: 1, nombre: 'Inspectora', mime: 'image/png', base64: FIRMA, drive_file_id: null }
  const creada = await (await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).json()
  s.estado.usuario = OTHER
  assert.equal((await s.llamar({ action: 'abrir', id: creada.id })).status, 404)
  s.estado.rol = 'escolar'
  assert.equal((await s.llamar({ action: 'abrir', id: creada.id })).status, 403)
})

test('la eliminación fallida se puede reintentar sin perder el registro', async () => {
  const s = servicio()
  const { id } = await (await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).json()
  s.estado.fallarBorrado = true
  assert.equal((await s.llamar({ action: 'eliminar', id })).status, 503)
  assert.equal(s.estado.filas.get(id).eliminando, true)
  assert.equal((await s.llamar({ action: 'abrir', id })).status, 409)
  s.estado.fallarBorrado = false
  assert.equal((await s.llamar({ action: 'eliminar', id })).status, 200)
  assert.equal(s.estado.filas.has(id), false)
})

test('una escritura concurrente no sobrescribe otra ni deja el archivo nuevo', async () => {
  const s = servicio()
  const { id, drive_file_id } = await (await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).json()
  s.estado.antesDeActualizar = () => { s.estado.filas.get(id).drive_file_id = 'otra_version_ficticia' }
  const r = await s.llamar({ action: 'guardar', id, titulo: 'Cambio', cuerpo: cuerpo('Nuevo'), drive_file_id })
  assert.equal(r.status, 409)
  assert.equal(s.estado.filas.get(id).drive_file_id, 'otra_version_ficticia')
  assert.equal(s.estado.archivos.size, 1)
  assert.equal(s.estado.archivos.has(drive_file_id), true)
})

test('el rol simulado válido respeta la cuenta efectiva y rechaza el rol real no autorizado', async () => {
  const s = servicio()
  s.estado.real = 'distrital'
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 200)
  s.estado.real = 'escolar'
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 403)
})

test('no escribe en otra carpeta y limpia el archivo si falla el registro', async () => {
  const ajena = servicio()
  ajena.estado.propietarioCarpeta = OTHER
  assert.equal((await ajena.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 503)
  assert.equal(ajena.estado.subir, 0)
  const s = servicio()
  s.estado.fallarRegistro = true
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 503)
  assert.equal(s.estado.subir, 1)
  assert.equal(s.estado.archivos.size, 0)
  assert.equal(s.estado.filas.size, 0)
})

test('impide crear un acta si cambió la plantilla o firma vista en el editor', async () => {
  const s = servicio()
  const preparacion = await (await s.llamar({ action: 'preparar' })).json()
  assert.equal(preparacion.encabezado, 'Encabezado original')
  assert.equal(preparacion.firma_id, 1)
  s.estado.plantilla.updated_at = 'version2'
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 409)
  assert.equal(s.estado.subir, 0)
  s.estado.plantilla.updated_at = 'version1'
  s.estado.firma.id = 2
  assert.equal((await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).status, 409)
  assert.equal(s.estado.subir, 0)
})

test('distrital puede leer actas del inspector seleccionado, pero no modificarlas', async () => {
  const s = servicio()
  const { id } = await (await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).json()
  s.estado.usuario = OTHER
  s.estado.rol = 'distrital'
  s.estado.real = 'distrital'
  const lectura = await s.llamar({ action: 'abrir_distrital', id, inspector: OWNER })
  assert.equal(lectura.status, 200)
  assert.equal((await lectura.json()).documento.cuerpo[0].fragmentos[0].texto, 'Texto')
  assert.equal((await s.llamar({ action: 'abrir_distrital', id, inspector: OTHER })).status, 404)
  for (const action of ['abrir', 'preparar', 'crear', 'guardar', 'eliminar']) {
    assert.equal((await s.llamar({ action, id, inspector: OWNER, titulo: 'Cambio', cuerpo: cuerpo('Cambio') })).status, 403)
  }
  assert.equal(s.estado.filas.size, 1)
  assert.equal(s.estado.archivos.size, 1)
  s.estado.rol = 'areal'
  assert.equal((await s.llamar({ action: 'abrir_distrital', id, inspector: OWNER })).status, 403)
  s.estado.rol = 'distrital'
  s.estado.real = 'escolar'
  assert.equal((await s.llamar({ action: 'abrir_distrital', id, inspector: OWNER })).status, 403)
})

test('la supervisión no descarga archivos en proceso de eliminación o carpetas ajenas', async () => {
  const s = servicio()
  const { id } = await (await s.llamar({ action: 'crear', titulo: 'Acta', cuerpo: cuerpo('Texto') })).json()
  s.estado.usuario = OTHER
  s.estado.rol = 'distrital'
  s.estado.real = 'distrital'
  s.estado.filas.get(id).eliminando = true
  assert.equal((await s.llamar({ action: 'abrir_distrital', id, inspector: OWNER })).status, 404)
  s.estado.filas.get(id).eliminando = false
  s.estado.propietarioCarpeta = OTHER
  assert.equal((await s.llamar({ action: 'abrir_distrital', id, inspector: OWNER })).status, 503)
})
