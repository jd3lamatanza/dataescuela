import { leerPdf, MAX_PDF_BYTES } from '../../lib/pdfEditor'

export interface ArchivoPdf { nombre: string; bytes: Uint8Array; paginas: number }

export const formatoBytes = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
export const sinExtension = (nombre: string) => nombre.replace(/\.pdf$/i, '')

export async function leerArchivos(files: FileList | File[]): Promise<ArchivoPdf[]> {
  const salida: ArchivoPdf[] = []
  for (const f of Array.from(files)) {
    if (f.size > MAX_PDF_BYTES) throw new Error(`«${f.name}» supera los 100 MB.`)
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) throw new Error(`«${f.name}» no es un PDF.`)
    const bytes = new Uint8Array(await f.arrayBuffer())
    salida.push({ nombre: f.name, bytes, paginas: await leerPdf(bytes) })
  }
  return salida
}

export const SelectorPdf = ({ multiple = false, onFiles, disabled }: { multiple?: boolean; onFiles(files: FileList): void; disabled?: boolean }) =>
  <input type="file" accept="application/pdf,.pdf" multiple={multiple} disabled={disabled} aria-label={multiple ? 'Cargar PDF' : 'Cargar un PDF'}
    class="block w-full text-sm text-slate-700 file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-slate-300 file:bg-white file:px-4 file:text-sm file:font-medium hover:file:bg-slate-50"
    onChange={(e) => { const i = e.currentTarget; if (i.files?.length) { onFiles(i.files); i.value = '' } }} />
