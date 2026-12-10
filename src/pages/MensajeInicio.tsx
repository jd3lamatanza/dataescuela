import { useEffect, useRef, useState } from 'preact/hooks'
import { useAsync } from '../lib/hooks'
import { eliminarMensaje, guardarMensaje, listarMensajes, ROLES_MENSAJE, sanitizarHtml, urlSegura, type MensajeInicio, type RolMensaje } from '../lib/mensajeInicio'
import { Alert, BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, Card, FIELD, Lbl, PageHeader, Spinner, TabBar, confirmar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'

const TABS: TabItem[] = [
  { id: 'escolar', label: 'Escuelas', icon: 'building', color: 'sky' },
  { id: 'areal', label: 'Inspectores', icon: 'shield', color: 'violet' },
  { id: 'eoe', label: 'EOE', icon: 'users', color: 'cyan' },
]

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())

export function MensajeInicioConfig() {
  const [tab, setTab] = useState<RolMensaje>('escolar')
  const { data, error, loading, reload } = useAsync(listarMensajes)
  const rol = ROLES_MENSAJE.find((r) => r.id === tab)!
  return (
    <>
      <PageHeader title="Mensaje de Inicio" subtitle="Card que se muestra en el Home de cada rol mientras el mensaje esté vigente" />
      <TabBar label="Destinatarios" items={TABS} active={tab} onChange={(id) => setTab(id as RolMensaje)} />
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? <Spinner /> : data && <Formulario key={tab} rol={tab} etiqueta={rol.label} actual={data.find((m) => m.rol === tab) ?? null} onChange={reload} />}
    </>
  )
}

function Formulario({ rol, etiqueta, actual, onChange }: { rol: RolMensaje; etiqueta: string; actual: MensajeInicio | null; onChange(): void }) {
  const editor = useRef<HTMLDivElement>(null)
  const [titulo, setTitulo] = useState(actual?.titulo ?? '')
  const [inicio, setInicio] = useState(actual?.fecha_inicio ?? hoy())
  const [fin, setFin] = useState(actual?.fecha_fin ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (editor.current) editor.current.innerHTML = sanitizarHtml(actual?.cuerpo ?? '') }, [])

  const formato = (cmd: string, valor?: string) => { editor.current?.focus(); document.execCommand(cmd, false, valor) }
  const enlace = () => {
    const url = urlSegura(window.prompt('Dirección del enlace (https://…)') ?? '')
    if (url) formato('createLink', url)
  }
  const guardar = async (e: Event) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await guardarMensaje(rol, { titulo, cuerpo: editor.current?.innerHTML ?? '', inicio, fin })
      toast.ok('Mensaje guardado'); onChange()
    } catch (err) { setError(err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : 'No se pudo guardar') }
    finally { setBusy(false) }
  }
  const quitar = async () => {
    if (!(await confirmar('Quitar mensaje', { text: `Se dejará de mostrar el mensaje a ${etiqueta}.`, ok: 'Quitar' }))) return
    setBusy(true)
    try { await eliminarMensaje(rol); toast.ok('Mensaje eliminado'); onChange() }
    catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo eliminar') }
    finally { setBusy(false) }
  }
  const botones = [['bold', 'Negrita', 'N', 'font-bold'], ['italic', 'Cursiva', 'C', 'italic'], ['underline', 'Subrayado', 'S', 'underline']] as const

  return (
    <Card>
      <form class="space-y-4 p-4" onSubmit={guardar}>
        <p class="text-sm text-slate-600">{actual ? `Mensaje configurado para ${etiqueta}.` : `No hay mensaje configurado para ${etiqueta}: no se muestra ningún card.`}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <Lbl label="Título"><input class={FIELD} value={titulo} maxLength={200} required disabled={busy} onInput={(e) => setTitulo(e.currentTarget.value)} /></Lbl>
        <div>
          <span class="mb-1 block text-sm font-medium text-slate-700">Mensaje</span>
          <div class="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div class="flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50 p-2" role="toolbar" aria-label="Formato del texto">
              {botones.map(([cmd, label, letra, clase]) => <button type="button" key={cmd} class={`${BTN_SECONDARY} min-w-11 ${clase}`} aria-label={label} disabled={busy}
                onMouseDown={(e) => e.preventDefault()} onClick={() => formato(cmd)}>{letra}</button>)}
              <button type="button" class={BTN_SECONDARY} aria-label="Lista con viñetas" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => formato('insertUnorderedList')}><Icon name="list" class="size-5" /></button>
              <button type="button" class={BTN_SECONDARY} aria-label="Lista numerada" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => formato('insertOrderedList')}>1.</button>
              <button type="button" class={BTN_SECONDARY} aria-label="Insertar enlace" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={enlace}>Enlace</button>
            </div>
            <div ref={editor} contentEditable={!busy} role="textbox" aria-label="Cuerpo del mensaje" aria-multiline="true"
              class="min-h-40 p-3 text-sm leading-6 text-slate-800 outline-none [&_a]:text-sky-700 [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
              onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? '') }}
              onDrop={(e) => e.preventDefault()} />
          </div>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <Lbl label="Fecha de inicio"><input type="date" class={FIELD} value={inicio} required disabled={busy} onInput={(e) => setInicio(e.currentTarget.value)} /></Lbl>
          <Lbl label="Fecha de finalización"><input type="date" class={FIELD} value={fin} min={inicio} required disabled={busy} onInput={(e) => setFin(e.currentTarget.value)} /></Lbl>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
          {actual && <button type="button" class={BTN_DANGER} disabled={busy} onClick={quitar}>Quitar mensaje</button>}
          <button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Guardando…' : 'Guardar mensaje'}</button>
        </div>
      </form>
    </Card>
  )
}
