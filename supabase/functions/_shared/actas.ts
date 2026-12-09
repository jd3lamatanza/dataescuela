export type FragmentoActa = { texto: string; negrita?: boolean; cursiva?: boolean; subrayado?: boolean }
export type ParrafoActa = { fragmentos: FragmentoActa[] }
export type FirmaActa = { nombre: string; mime: 'image/png' | 'image/jpeg'; base64: string }
export type DocumentoActa = {
  version: 1
  id: string
  encabezado: string
  cierre: string
  firma: FirmaActa
  cuerpo: ParrafoActa[]
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const controles = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/

function registro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

export function validarTitulo(valor: unknown): string {
  if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > 200 || controles.test(valor)) throw new Error('Ingresá un título válido de hasta 200 caracteres.')
  return valor.trim()
}

export function validarCuerpo(valor: unknown): ParrafoActa[] {
  if (!Array.isArray(valor) || valor.length < 1 || valor.length > 2000) throw new Error('El cuerpo del acta no es válido.')
  let caracteres = 0, cantidad = 0
  const cuerpo = valor.map((parrafo): ParrafoActa => {
    if (!registro(parrafo) || !Array.isArray(parrafo.fragmentos) || parrafo.fragmentos.length > 500) throw new Error('El cuerpo del acta no es válido.')
    return { fragmentos: parrafo.fragmentos.map((fragmento: unknown): FragmentoActa => {
      if (!registro(fragmento) || typeof fragmento.texto !== 'string' || controles.test(fragmento.texto)
        || ['negrita', 'cursiva', 'subrayado'].some((k) => fragmento[k] !== undefined && typeof fragmento[k] !== 'boolean')) {
        throw new Error('El cuerpo del acta no es válido.')
      }
      caracteres += fragmento.texto.length
      cantidad++
      if (caracteres > 200000 || cantidad > 10000) throw new Error('El cuerpo del acta supera el tamaño permitido.')
      return {
        texto: fragmento.texto,
        ...(fragmento.negrita ? { negrita: true } : {}),
        ...(fragmento.cursiva ? { cursiva: true } : {}),
        ...(fragmento.subrayado ? { subrayado: true } : {}),
      }
    }) }
  })
  if (!cuerpo.some((p) => p.fragmentos.some((f) => f.texto.trim()))) throw new Error('Escribí el cuerpo del acta.')
  return cuerpo
}

export function validarDocumento(valor: unknown, id: string): DocumentoActa {
  if (!registro(valor) || valor.version !== 1 || typeof valor.id !== 'string' || !uuid.test(valor.id) || valor.id !== id
    || typeof valor.encabezado !== 'string' || !valor.encabezado.trim() || valor.encabezado.length > 10000 || controles.test(valor.encabezado)
    || typeof valor.cierre !== 'string' || !valor.cierre.trim() || valor.cierre.length > 10000 || controles.test(valor.cierre)
    || !registro(valor.firma) || typeof valor.firma.nombre !== 'string' || !valor.firma.nombre.trim() || valor.firma.nombre.length > 150
    || (valor.firma.mime !== 'image/png' && valor.firma.mime !== 'image/jpeg')
    || typeof valor.firma.base64 !== 'string' || valor.firma.base64.length > 2796204) {
    throw new Error('El documento del acta no es válido.')
  }
  return {
    version: 1, id: valor.id, encabezado: valor.encabezado, cierre: valor.cierre,
    firma: { nombre: valor.firma.nombre, mime: valor.firma.mime, base64: valor.firma.base64 },
    cuerpo: validarCuerpo(valor.cuerpo),
  }
}

export function modificarDocumento(documento: DocumentoActa, cuerpo: unknown): DocumentoActa {
  return { ...documento, cuerpo: validarCuerpo(cuerpo) }
}
