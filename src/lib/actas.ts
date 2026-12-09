import { validarDocumento, type DocumentoActa } from '../../supabase/functions/_shared/actas'
import { crearDocxActa, crearPdfActa } from './actasExport'
import { descargar } from './download'
import { llamarDrive } from './drive'

export type ActaAbierta = { titulo: string; documento: DocumentoActa; drive_file_id: string }
export const nombreArchivoActa = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 150) || 'Acta'
export const fechaActa = (s: string) => new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(s))

export async function abrirActa(id: string, inspector?: string): Promise<ActaAbierta> {
  const body = inspector ? { action: 'abrir_distrital', id, inspector } : { action: 'abrir', id }
  const data = await (await llamarDrive('actas-drive', body)).json()
  if (typeof data.titulo !== 'string' || typeof data.drive_file_id !== 'string') throw new Error('Respuesta inválida al abrir el acta.')
  return { titulo: data.titulo, documento: validarDocumento(data.documento, id), drive_file_id: data.drive_file_id }
}

export async function descargarActa(acta: ActaAbierta, membrete: string, tipo: 'pdf' | 'docx') {
  const bytes = tipo === 'pdf' ? await crearPdfActa(acta.documento, acta.titulo, membrete) : await crearDocxActa(acta.documento, acta.titulo, membrete)
  descargar(bytes, `${nombreArchivoActa(acta.titulo)}.${tipo}`, tipo === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
}
