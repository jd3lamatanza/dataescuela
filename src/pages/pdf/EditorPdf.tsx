import { useEffect, useRef, useState } from 'preact/hooks'
import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist'
import { aplicarAnotaciones, type Anotacion } from '../../lib/pdfEditor'
import { abrirPdf, renderizar, textosDePagina, type TextoPdf } from '../../lib/pdfRender'
import { descargar } from '../../lib/download'
import { Alert, BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, Card, FIELD, Lbl } from '../../ui/kit'
import { leerArchivos, SelectorPdf, sinExtension, type ArchivoPdf } from './comun'

type Modo = 'texto' | 'editar' | 'imagen'
type Item = { a: Anotacion; url?: string }
interface Pendiente { x: number; y: number; texto: string; tamano: number; cubrir?: { ancho: number; alto: number } }
interface ImagenElegida { bytes: Uint8Array; formato: 'png' | 'jpg'; url: string; proporcion: number }
const ESCALA = 1.3

async function prepararImagen(f: File): Promise<ImagenElegida> {
  if (!f.type.startsWith('image/')) throw new Error('Elegí un archivo de imagen.')
  const bitmap = await createImageBitmap(f).catch(() => { throw new Error('No se pudo leer la imagen.') })
  let bytes = new Uint8Array(await f.arrayBuffer())
  let formato: 'png' | 'jpg' = f.type === 'image/jpeg' ? 'jpg' : 'png'
  if (f.type !== 'image/jpeg' && f.type !== 'image/png') {
    const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height
    c.getContext('2d')!.drawImage(bitmap, 0, 0)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
    if (!blob) throw new Error('No se pudo convertir la imagen.')
    bytes = new Uint8Array(await blob.arrayBuffer()); formato = 'png'
  }
  return { bytes, formato, proporcion: bitmap.height / bitmap.width, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: formato === 'png' ? 'image/png' : 'image/jpeg' })) }
}

export function EditorPdf() {
  const [archivo, setArchivo] = useState<ArchivoPdf | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [pagina, setPagina] = useState(1)
  const [vista, setVista] = useState<PageViewport | null>(null)
  const [rotada, setRotada] = useState(false)
  const [textos, setTextos] = useState<TextoPdf[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [modo, setModo] = useState<Modo>('texto')
  const [pendiente, setPendiente] = useState<Pendiente | null>(null)
  const [imagen, setImagen] = useState<ImagenElegida | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lienzo = useRef<HTMLDivElement>(null)

  useEffect(() => () => { void doc?.destroy() }, [doc])
  useEffect(() => () => { items.forEach((i) => i.url && URL.revokeObjectURL(i.url)) }, [])
  useEffect(() => {
    if (!doc) return
    let vigente = true
    setError('')
    ;(async () => {
      const [r, t] = await Promise.all([renderizar(doc, pagina, ESCALA), textosDePagina(doc, pagina)])
      if (!vigente || !lienzo.current) return
      lienzo.current.replaceChildren(r.canvas)
      r.canvas.style.cssText = 'display:block;width:100%;height:auto'
      setVista(r.base); setRotada(r.rotacion !== 0); setTextos(t)
    })().catch((e) => vigente && setError(e instanceof Error ? e.message : 'No se pudo mostrar la página.'))
    return () => { vigente = false }
  }, [doc, pagina])

  const run = async (fn: () => Promise<void>) => {
    setError(''); setBusy(true)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar la operación.') } finally { setBusy(false) }
  }
  const cargar = (f: FileList) => run(async () => {
    const [a] = await leerArchivos(f)
    items.forEach((i) => i.url && URL.revokeObjectURL(i.url))
    setItems([]); setPendiente(null); setVista(null); setPagina(1)
    setDoc(await abrirPdf(a.bytes)); setArchivo(a)
  })
  const aPdf = (clientX: number, clientY: number) => {
    const r = lienzo.current!.getBoundingClientRect()
    return vista!.convertToPdfPoint(((clientX - r.left) / r.width) * vista!.width, ((clientY - r.top) / r.height) * vista!.height)
  }
  const colocar = (e: MouseEvent) => {
    if (!vista || rotada || busy) return
    const [x, y] = aPdf(e.clientX, e.clientY)
    if (modo === 'texto') setPendiente({ x, y, texto: '', tamano: 12 })
    else if (modo === 'imagen' && imagen) {
      const ancho = Math.min(150, vista.width / 2)
      const alto = ancho * imagen.proporcion
      setItems([...items, { a: { tipo: 'imagen', pagina: pagina - 1, x, y: y - alto, ancho, alto, bytes: imagen.bytes, formato: imagen.formato }, url: imagen.url }])
    }
  }
  const elegirTexto = (t: TextoPdf) => setPendiente({ x: t.x, y: t.y, texto: t.texto, tamano: Math.round(t.alto * 10) / 10 || 12, cubrir: { ancho: t.ancho, alto: t.alto } })
  const aceptar = () => {
    if (!pendiente) return
    if (!pendiente.texto.trim() && !pendiente.cubrir) return setPendiente(null)
    setItems([...items, { a: { tipo: 'texto', pagina: pagina - 1, ...pendiente } }]); setPendiente(null)
  }
  const pos = (x: number, y: number) => { const [px, py] = vista!.convertToViewportPoint(x, y); return { left: `${(px / vista!.width) * 100}%`, top: `${(py / vista!.height) * 100}%` } }
  const pct = (n: number, total: number) => `${(n / total) * 100}%`
  const delPagina = items.map((it, i) => ({ it, i })).filter(({ it }) => it.a.pagina === pagina - 1)

  return <Card><div class="space-y-4 p-4">
    {error && <Alert tone="error">{error}</Alert>}
    <SelectorPdf disabled={busy} onFiles={cargar} />
    {archivo && doc && <>
      <div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Herramientas de edición">
        {([['texto', 'Agregar texto'], ['editar', 'Editar texto existente'], ['imagen', 'Insertar imagen']] as const).map(([id, label]) =>
          <button type="button" key={id} class={modo === id ? BTN_PRIMARY : BTN_SECONDARY} aria-pressed={modo === id} onClick={() => { setModo(id); setPendiente(null) }}>{label}</button>)}
        <span class="ml-auto flex items-center gap-2 text-sm">
          <button type="button" class={BTN_SECONDARY} disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} aria-label="Página anterior">←</button>
          Página {pagina} de {archivo.paginas}
          <button type="button" class={BTN_SECONDARY} disabled={pagina >= archivo.paginas} onClick={() => setPagina(pagina + 1)} aria-label="Página siguiente">→</button>
        </span>
      </div>
      {modo === 'imagen' && <div class="space-y-1"><input type="file" accept="image/*" aria-label="Elegir imagen" class="block w-full text-sm"
        onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void run(async () => setImagen(await prepararImagen(f))) }} />
        <p class="text-sm text-slate-500">{imagen ? 'Tocá la página para colocar la imagen.' : 'Elegí una imagen y luego tocá la página.'}</p></div>}
      {modo === 'texto' && <p class="text-sm text-slate-500">Tocá la página donde querés escribir.</p>}
      {modo === 'editar' && <p class="text-sm text-slate-500">Tocá un texto resaltado para reemplazarlo. El nuevo texto usa la fuente Helvetica, en negro, y tapa el original con blanco.</p>}
      {rotada && <Alert tone="warning">Esta página está rotada: no se puede editar. Podés usar las demás herramientas.</Alert>}
      <div class="max-h-[75vh] overflow-auto rounded border border-slate-300 bg-slate-100 p-2">
        <div class="relative mx-auto bg-white shadow" style={{ width: vista ? `${vista.width * ESCALA}px` : undefined, maxWidth: 'none' }}>
          <div ref={lienzo} />
          {vista && !rotada && <div class={`absolute inset-0 ${modo === 'editar' ? '' : 'cursor-crosshair'}`} onClick={modo === 'editar' ? undefined : colocar}>
            {modo === 'editar' && textos.map((t, i) => <button type="button" key={i} aria-label={`Editar «${t.texto}»`} class="absolute border border-sky-400 bg-sky-300/20 hover:bg-sky-300/50"
              style={{ ...pos(t.x, t.y + t.alto), width: pct(t.ancho, vista.width), height: pct(t.alto * 1.2, vista.height) }} onClick={() => elegirTexto(t)} />)}
            {delPagina.map(({ it, i }) => it.a.tipo === 'imagen'
              ? <img key={i} src={it.url} alt="Imagen insertada" class="absolute outline outline-1 outline-sky-400" style={{ ...pos(it.a.x, it.a.y + it.a.alto), width: pct(it.a.ancho, vista.width) }} />
              : <div key={i} class="pointer-events-none absolute whitespace-pre font-sans text-black outline outline-1 outline-sky-300"
                style={{ ...pos(it.a.x, it.a.y + it.a.tamano), fontSize: `${it.a.tamano * ESCALA}px`, lineHeight: 1.2, background: it.a.cubrir ? '#fff' : undefined,
                  minWidth: it.a.cubrir ? pct(it.a.cubrir.ancho, vista.width) : undefined }}>{it.a.texto}</div>)}
          </div>}
        </div>
      </div>
      {pendiente && <div class="space-y-3 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
        <Lbl label={pendiente.cubrir ? 'Nuevo texto (vacío = borrar el original)' : 'Texto'}><textarea class={FIELD} rows={3} value={pendiente.texto} onInput={(e) => setPendiente({ ...pendiente, texto: e.currentTarget.value })} /></Lbl>
        <Lbl label="Tamaño (pt)"><input class={FIELD} type="number" min={4} max={120} step={0.5} value={pendiente.tamano} onInput={(e) => setPendiente({ ...pendiente, tamano: Math.min(120, Math.max(4, Number(e.currentTarget.value) || 12)) })} /></Lbl>
        <div class="flex gap-2"><button type="button" class={BTN_PRIMARY} onClick={aceptar}>Aplicar</button><button type="button" class={BTN_SECONDARY} onClick={() => setPendiente(null)}>Cancelar</button></div>
      </div>}
      {items.length > 0 && <div class="space-y-2">
        <h3 class="text-sm font-semibold text-slate-700">Cambios ({items.length})</h3>
        <ul class="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm">
          {items.map((it, i) => <li key={i} class="flex items-center gap-2 p-2">
            <span class="min-w-0 flex-1 truncate">Pág. {it.a.pagina + 1}: {it.a.tipo === 'imagen' ? 'imagen' : it.a.cubrir ? `reemplazo por «${it.a.texto}»` : `texto «${it.a.texto}»`}</span>
            <button type="button" class={BTN_DANGER} onClick={() => { if (it.url && it.a.tipo === 'imagen' && !items.some((o, j) => j !== i && o.url === it.url)) URL.revokeObjectURL(it.url); setItems(items.filter((_, j) => j !== i)) }}>Quitar</button>
          </li>)}
        </ul>
      </div>}
      <button class={BTN_PRIMARY} disabled={busy || !items.length} onClick={() => run(async () => descargar(await aplicarAnotaciones(archivo.bytes, items.map((i) => i.a)), `${sinExtension(archivo.nombre)}-editado.pdf`, 'application/pdf'))}>
        {busy ? 'Procesando…' : 'Descargar PDF editado'}</button>
    </>}
  </div></Card>
}
