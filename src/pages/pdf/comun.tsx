import type { ComponentChildren } from 'preact'
import { leerPdf, MAX_PDF_BYTES } from '../../lib/pdfEditor'
import { Icon, type IconKey } from '../../ui/Icon'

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

const BASE = 'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:cursor-not-allowed disabled:opacity-40'
const VARIANTES = {
  barra: 'text-slate-700 hover:bg-white hover:shadow-sm',
  activo: 'bg-white text-sky-700 shadow-sm ring-1 ring-sky-300',
  primario: 'bg-gradient-to-b from-cyan-500 to-sky-600 font-semibold text-white shadow-sm hover:from-cyan-600 hover:to-sky-700',
  peligro: 'text-red-600 hover:bg-red-50',
} as const
export const claseBoton = (variante: keyof typeof VARIANTES) => `${BASE} ${VARIANTES[variante]}`

/** Botón de barra de herramientas: ícono + texto (el texto se oculta en pantallas angostas si `compacto`). */
export const BtnIcono = ({ icon, label, variante = 'barra', compacto, solo, ...rest }: {
  icon: IconKey; label: string; variante?: keyof typeof VARIANTES; compacto?: boolean; solo?: boolean
  onClick?(): void; disabled?: boolean; pressed?: boolean; type?: 'button' | 'submit'
}) => (
  <button type={rest.type ?? 'button'} class={claseBoton(rest.pressed ? 'activo' : variante)} title={label} aria-label={label} aria-pressed={rest.pressed}
    disabled={rest.disabled} onClick={rest.onClick}>
    <Icon name={icon} class="size-5" />{!solo && <span class={compacto ? 'hidden sm:inline' : ''}>{label}</span>}
  </button>
)

export const Barra = ({ label, children, class: cls = '' }: { label: string; children?: ComponentChildren; class?: string }) => (
  <div role="toolbar" aria-label={label} class={`flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1.5 ${cls}`}>{children}</div>
)
export const Separador = () => <span class="mx-1 hidden h-6 w-px bg-slate-300 sm:block" aria-hidden="true" />

/** Reemplaza el input nativo por un botón con ícono; el input queda accesible pero oculto. */
export const BotonArchivo = ({ multiple = false, accept = 'application/pdf,.pdf', icon = 'file-upload', texto, aria, onFiles, disabled }: {
  multiple?: boolean; accept?: string; icon?: IconKey; texto: string; aria: string; onFiles(files: FileList): void; disabled?: boolean
}) => (
  <label class={`${claseBoton('barra')} cursor-pointer focus-within:ring-2 focus-within:ring-sky-500/60 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
    <input type="file" class="sr-only" accept={accept} multiple={multiple} disabled={disabled} aria-label={aria}
      onChange={(e) => { const i = e.currentTarget; if (i.files?.length) { onFiles(i.files); i.value = '' } }} />
    <Icon name={icon} class="size-5" />{texto}
  </label>
)

export const SelectorPdf = ({ multiple = false, onFiles, disabled, nombre }: { multiple?: boolean; onFiles(files: FileList): void; disabled?: boolean; nombre?: string }) => (
  <Barra label="Cargar PDF">
    <BotonArchivo multiple={multiple} disabled={disabled} onFiles={onFiles} aria={multiple ? 'Cargar PDF' : 'Cargar un PDF'} texto={multiple ? 'Agregar PDF' : nombre ? 'Cambiar PDF' : 'Abrir PDF'} />
    {nombre && <><Separador /><span class="min-w-0 truncate px-2 text-sm text-slate-600">{nombre}</span></>}
  </Barra>
)
