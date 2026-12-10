import QRCode from 'qrcode'

export const MAX_ENLACE = 2000

/** Normaliza el enlace pegado; solo admite http(s). */
export function normalizarEnlace(valor: string): string {
  const texto = valor.trim()
  if (!texto) throw new Error('Pegá un enlace.')
  if (texto.length > MAX_ENLACE) throw new Error(`El enlace admite hasta ${MAX_ENLACE} caracteres.`)
  let url: URL
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(texto) ? texto : `https://${texto}`) } catch { throw new Error('El enlace no es válido.') }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Solo se admiten enlaces http o https.')
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw new Error('El enlace no es válido.')
  return url.href
}

export const qrPng = (enlace: string) => QRCode.toDataURL(enlace, { width: 1024, margin: 2, errorCorrectionLevel: 'M' })
export const qrSvg = (enlace: string) => QRCode.toString(enlace, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })
