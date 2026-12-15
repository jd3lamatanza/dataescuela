import { descargar } from './download'
import { buildPdf, type Table } from './export'
import { fechaTxt } from './agendaEquipo'

export interface FilaCarga {
  id: number; user_id: string | null; nombre: string; activo: boolean
  labores: number; labores_dias: number; agenda: number; agenda_dias: number
}
export interface DatosCarga { habiles: number; filas: FilaCarga[]; desde: string; hasta: string }

export const porcentajeCarga = (dias: number, habiles: number) => habiles > 0 ? Math.round(dias * 100 / habiles) : 0

export function tablaCargaInspectores(datos: DatosCarga): Table {
  const carga = (dias: number, total: number, unidad: string) =>
    `${porcentajeCarga(dias, datos.habiles)}% · ${dias} de ${datos.habiles} días hábiles · ${total} ${unidad}`
  return {
    title: 'Carga de información de inspectores',
    subtitle: `Desde ${fechaTxt(datos.desde)} hasta ${fechaTxt(datos.hasta)} · ${datos.habiles} días hábiles (sin feriados ni fines de semana) · Cantidades totales del período`,
    headers: ['Inspector', 'Estado', 'Labores', 'Agenda'],
    widths: [32, 12, 28, 28],
    rows: datos.filas.map((i) => [
      i.nombre, i.activo ? 'Activo' : 'Inactivo',
      i.user_id ? carga(i.labores_dias, i.labores, 'labor(es)') : 'Sin usuario',
      i.user_id ? carga(i.agenda_dias, i.agenda, 'evento(s)') : 'Sin usuario',
    ]),
  }
}

export async function exportarCargaInspectores(tipo: 'pdf' | 'png', datos: DatosCarga, elemento: HTMLElement) {
  const nombre = `carga-inspectores-${datos.desde}-${datos.hasta}`
  if (tipo === 'pdf') {
    descargar(await buildPdf(tablaCargaInspectores(datos), { maxCellLines: 20 }), `${nombre}.pdf`, 'application/pdf')
    return
  }
  const { width, height } = elemento.getBoundingClientRect()
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384 || width * height > 16000000) {
    throw new Error('La lista es demasiado grande para una imagen PNG. Descargala en PDF.')
  }
  const { default: html2canvas } = await import('html2canvas-pro')
  const canvas = await html2canvas(elemento, { backgroundColor: '#ffffff', scale: 1 })
  if (canvas.width + 1 < width || canvas.height + 1 < height) throw new Error('No se pudo capturar la lista completa.')
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('No se pudo generar la imagen PNG.')), 'image/png'))
  descargar(new Uint8Array(await blob.arrayBuffer()), `${nombre}.png`, 'image/png')
}
