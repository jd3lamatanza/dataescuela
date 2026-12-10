import { useEffect, useRef, useState } from 'preact/hooks'
import { validarCuerpo, validarTitulo, type FirmaActa, type FragmentoActa, type ParrafoActa } from '../../supabase/functions/_shared/actas'
import type { ActaAbierta } from '../lib/actas'
import { llamarDrive } from '../lib/drive'
import { redactarConGemini } from '../lib/geminiActas'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, FIELD, Lbl, Modal, confirmar, toast } from '../ui/kit'
import { Icon } from '../ui/Icon'

export type PreparacionActa = { encabezado: string; cierre: string; firma: FirmaActa; version: string; firma_id: number }

function mostrar(editor: HTMLElement, parrafos: ParrafoActa[]) {
  editor.replaceChildren()
  for (const p of parrafos) {
    const linea = document.createElement('div')
    for (const f of p.fragmentos) {
      let nodo: Node = document.createTextNode(f.texto)
      for (const [activo, tag] of [[f.negrita, 'strong'], [f.cursiva, 'em'], [f.subrayado, 'u']] as const) {
        if (activo) { const el = document.createElement(tag); el.append(nodo); nodo = el }
      }
      linea.append(nodo)
    }
    if (!linea.hasChildNodes()) linea.append(document.createElement('br'))
    editor.append(linea)
  }
}

function leer(editor: HTMLElement): ParrafoActa[] {
  const resultado: ParrafoActa[] = []
  let actual: FragmentoActa[] = []
  const agregar = (n: Node, estilo: Omit<FragmentoActa, 'texto'> = {}) => {
    if (n.nodeType === Node.TEXT_NODE) { actual.push({ texto: n.textContent ?? '', ...estilo }); return }
    if (!(n instanceof HTMLElement)) return
    if (n.tagName === 'BR') { actual.push({ texto: '\n', ...estilo }); return }
    const nuevo = {
      ...estilo,
      ...(['B', 'STRONG'].includes(n.tagName) || n.style.fontWeight === 'bold' ? { negrita: true } : {}),
      ...(['I', 'EM'].includes(n.tagName) || n.style.fontStyle === 'italic' ? { cursiva: true } : {}),
      ...(n.tagName === 'U' || n.style.textDecorationLine.includes('underline') ? { subrayado: true } : {}),
    }
    for (const hijo of n.childNodes) agregar(hijo, nuevo)
  }
  for (const nodo of editor.childNodes) {
    if (nodo instanceof HTMLElement && ['DIV', 'P'].includes(nodo.tagName)) {
      if (actual.length) { resultado.push({ fragmentos: actual }); actual = [] }
      for (const hijo of nodo.childNodes) agregar(hijo)
      resultado.push({ fragmentos: actual }); actual = []
    } else agregar(nodo)
  }
  if (actual.length) resultado.push({ fragmentos: actual })
  return resultado.length ? resultado : [{ fragmentos: [] }]
}

export function EditorActa({ abierta, preparacion, membrete, onGuardado, onDirty }: {
  abierta: ActaAbierta | null; preparacion: PreparacionActa | null; membrete: string
  onGuardado(): void; onDirty(sucio: boolean): void
}) {
  const editor = useRef<HTMLDivElement>(null)
  const [titulo, setTitulo] = useState(abierta?.titulo ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asistente, setAsistente] = useState(false)
  const [resumen, setResumen] = useState('')
  const [errorAsistente, setErrorAsistente] = useState('')
  const peticion = useRef<AbortController | null>(null)
  const fijo = abierta?.documento ?? preparacion
  useEffect(() => { if (editor.current) mostrar(editor.current, abierta?.documento.cuerpo ?? [{ fragmentos: [] }]) }, [])
  useEffect(() => () => peticion.current?.abort(), [])
  if (!fijo) return <Alert tone="error">No se pudo cargar la plantilla.</Alert>
  const generar = async () => {
    setErrorAsistente('')
    if (!resumen.trim()) { setErrorAsistente('Escribí los puntos esenciales del acta.'); return }
    if (!editor.current) { setErrorAsistente('No se pudo acceder al editor.'); return }
    if (editor.current.innerText.trim() && !(await confirmar('Reemplazar el cuerpo', {
      text: 'El texto actual del cuerpo se reemplazará por la redacción del asistente.', ok: 'Continuar',
    }))) return
    const controller = new AbortController()
    peticion.current = controller
    setBusy(true)
    try {
      const texto = await redactarConGemini(resumen, controller.signal)
      if (controller.signal.aborted) return
      const cuerpo = validarCuerpo(texto.replace(/\r\n?/g, '\n').split('\n').map((linea) => ({ fragmentos: linea ? [{ texto: linea }] : [] })))
      if (!editor.current) throw new Error('No se pudo acceder al editor.')
      mostrar(editor.current, cuerpo)
      onDirty(true); setAsistente(false); setResumen('')
    } catch (e) {
      if (!controller.signal.aborted) setErrorAsistente(e instanceof Error ? e.message : 'No se pudo redactar el acta.')
    } finally {
      if (!controller.signal.aborted) { setBusy(false); peticion.current = null }
    }
  }
  const guardar = async (e: Event) => {
    e.preventDefault(); setError('')
    try {
      if (!editor.current) throw new Error('No se pudo leer el editor.')
      const cuerpo = validarCuerpo(leer(editor.current))
      const nombre = validarTitulo(titulo)
      setBusy(true)
      const body = abierta
        ? { action: 'guardar', id: abierta.documento.id, titulo: nombre, cuerpo, drive_file_id: abierta.drive_file_id }
        : { action: 'crear', titulo: nombre, cuerpo, plantilla_version: preparacion?.version, firma_id: preparacion?.firma_id }
      const r = await llamarDrive('actas-drive', body)
      const data = await r.json()
      if (typeof data.advertencia === 'string') toast.info(data.advertencia)
      else toast.ok('Acta guardada')
      onDirty(false); onGuardado()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el acta.') }
    finally { setBusy(false) }
  }
  return <form class="space-y-4" onSubmit={guardar}>
    {error && <Alert tone="error">{error}</Alert>}
    <Lbl label="Título del acta"><input class={FIELD} value={titulo} maxLength={200} required disabled={busy} onInput={(e) => { setTitulo(e.currentTarget.value); onDirty(true) }} /></Lbl>
    <div class="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div class="flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50 p-2" aria-label="Formato del texto">
        {([['bold', 'Negrita', 'N'], ['italic', 'Cursiva', 'C'], ['underline', 'Subrayado', 'S']] as const).map(([cmd, label, letra]) =>
          <button type="button" class={`${BTN_SECONDARY} min-w-11 ${cmd === 'bold' ? 'font-bold' : cmd === 'italic' ? 'italic' : 'underline'}`}
            aria-label={label} disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => { editor.current?.focus(); document.execCommand(cmd); onDirty(true) }}>{letra}</button>)}
        <button type="button" class={BTN_SECONDARY} disabled={busy} onClick={() => { setErrorAsistente(''); setAsistente(true) }}><Icon name="star" />Asistente</button>
      </div>
      <div class="space-y-5 p-5 text-sm leading-7 text-slate-800 sm:p-10">
        {membrete.trim() && <div class="whitespace-pre-wrap text-center font-semibold">{membrete}</div>}
        <div class="whitespace-pre-wrap">{fijo.encabezado}</div>
        <div ref={editor} contentEditable={!busy} role="textbox" aria-label="Cuerpo del acta" aria-multiline="true"
          class="min-h-64 whitespace-pre-wrap rounded border border-slate-200 p-3 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
          onInput={() => onDirty(true)}
          onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? ''); onDirty(true) }}
          onDrop={(e) => e.preventDefault()} />
        <div class="whitespace-pre-wrap">{fijo.cierre}</div>
        <div><img class="max-h-24 max-w-48 object-contain" src={`data:${fijo.firma.mime};base64,${fijo.firma.base64}`} alt="Firma digital" /><p>{fijo.firma.nombre}</p></div>
      </div>
    </div>
    <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Guardando…' : 'Guardar acta'}</button></div>
    {asistente && <Modal title="Asistente de redacción" onClose={busy ? () => {} : () => setAsistente(false)}>
      <p class="mb-3 text-sm text-slate-600">Resumí los puntos esenciales. El resumen y las pautas distritales se enviarán a Google Gemini. No incluyas información confidencial ni datos sensibles.</p>
      {errorAsistente && <div class="mb-3"><Alert tone="error">{errorAsistente}</Alert></div>}
      <Lbl label="Puntos esenciales del acta"><textarea class={FIELD} rows={7} maxLength={10000} value={resumen} disabled={busy} onInput={(e) => setResumen(e.currentTarget.value)} /></Lbl>
      <p class="mt-2 text-sm text-slate-500">Revisá la redacción antes de guardar el acta.</p>
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" class={BTN_SECONDARY} disabled={busy} onClick={() => setAsistente(false)}>Cancelar</button>
        <button type="button" class={BTN_PRIMARY} disabled={busy} onClick={() => void generar()}><Icon name="star" />{busy ? 'Redactando…' : 'Redactar acta'}</button>
      </div>
    </Modal>}
  </form>
}
