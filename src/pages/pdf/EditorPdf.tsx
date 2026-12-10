import { useEffect, useRef, useState } from 'preact/hooks'
import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist'
import { aplicarAnotaciones, type Anotacion } from '../../lib/pdfEditor'
import { abrirPdf, renderizar, textosDePagina, type TextoPdf } from '../../lib/pdfRender'
import { descargar } from '../../lib/download'
import { Alert, Card, FIELD, Lbl, Modal } from '../../ui/kit'
import { Barra, BotonArchivo, BtnIcono, leerArchivos, Separador, sinExtension, type ArchivoPdf } from './comun'

type Modo = 'texto' | 'editar' | 'imagen'
type Item = { a: Anotacion; url?: string }
interface Pendiente { indice?: number; x: number; y: number; texto: string; tamano: number; cubrir?: { ancho: number; alto: number } }
interface ImagenElegida { bytes: Uint8Array; formato: 'png' | 'jpg'; url: string; proporcion: number }
const ESCALA = 1.3
type Esquina = 'nw' | 'ne' | 'sw' | 'se'
const ESQUINAS: Esquina[] = ['nw', 'ne', 'sw', 'se']
const POS_ESQUINA: Record<Esquina, string> = { nw: '-left-1.5 -top-1.5 cursor-nwse-resize', ne: '-right-1.5 -top-1.5 cursor-nesw-resize', sw: '-bottom-1.5 -left-1.5 cursor-nesw-resize', se: '-bottom-1.5 -right-1.5 cursor-nwse-resize' }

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
  const [sel, setSel] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lienzo = useRef<HTMLDivElement>(null)
  const arrastrando = useRef(false)

  useEffect(() => () => { void doc?.destroy() }, [doc])
  useEffect(() => () => { items.forEach((i) => i.url && URL.revokeObjectURL(i.url)) }, [])
  useEffect(() => { setSel(null) }, [pagina, doc])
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
  const quitar = (i: number) => {
    const it = items[i]
    if (it.url && it.a.tipo === 'imagen' && !items.some((o, j) => j !== i && o.url === it.url)) URL.revokeObjectURL(it.url)
    setItems(items.filter((_, j) => j !== i)); setSel(null)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (sel === null || pendiente) return
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable]')) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); quitar(sel) }
      else if (e.key === 'Escape') setSel(null)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })
  const cambiar = (i: number, a: Anotacion) => setItems((prev) => prev.map((it, j) => (j === i ? { ...it, a } : it)))
  const iniciar = (e: PointerEvent, i: number, esquina?: Esquina) => {
    e.stopPropagation(); e.preventDefault()
    setSel(i)
    const a0 = items[i].a
    if (!vista || !lienzo.current || (!esquina && a0.tipo === 'texto' && a0.cubrir)) return
    const r = lienzo.current.getBoundingClientRect()
    const kx = vista.width / r.width, ky = vista.height / r.height
    const sx = e.clientX, sy = e.clientY
    const mover = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) * kx, dy = -(ev.clientY - sy) * ky
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 2) arrastrando.current = true
      if (!esquina) {
        const ancho = a0.tipo === 'imagen' ? a0.ancho : 10
        const alto = a0.tipo === 'imagen' ? a0.alto : a0.tamano
        cambiar(i, { ...a0, x: Math.min(Math.max(a0.x + dx, 0), vista.width - Math.min(ancho, vista.width)), y: Math.min(Math.max(a0.y + dy, 0), vista.height - Math.min(alto, vista.height)) } as Anotacion)
      } else if (a0.tipo === 'imagen') {
        const prop = a0.alto / a0.ancho
        const este = esquina.endsWith('e')
        const ancho = Math.min(Math.max(a0.ancho + (este ? dx : -dx), 12), vista.width)
        const alto = ancho * prop
        cambiar(i, { ...a0, ancho, alto, x: este ? a0.x : a0.x + a0.ancho - ancho, y: esquina.startsWith('n') ? a0.y : a0.y + a0.alto - alto })
      }
    }
    const fin = () => {
      removeEventListener('pointermove', mover); removeEventListener('pointerup', fin); removeEventListener('pointercancel', fin)
      setTimeout(() => { arrastrando.current = false }, 0)
    }
    addEventListener('pointermove', mover); addEventListener('pointerup', fin); addEventListener('pointercancel', fin)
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
    if (arrastrando.current) return
    setSel(null)
    const [x, y] = aPdf(e.clientX, e.clientY)
    if (modo === 'texto') setPendiente({ x, y, texto: '', tamano: 12 })
    else if (modo === 'imagen' && imagen) {
      const ancho = Math.min(150, vista.width / 2)
      const alto = ancho * imagen.proporcion
      setItems([...items, { a: { tipo: 'imagen', pagina: pagina - 1, x, y: y - alto, ancho, alto, bytes: imagen.bytes, formato: imagen.formato }, url: imagen.url }]); setSel(items.length)
    }
  }
  const elegirTexto = (t: TextoPdf) => setPendiente({ x: t.x, y: t.y, texto: t.texto, tamano: Math.round(t.alto * 10) / 10 || 12, cubrir: { ancho: t.ancho, alto: t.alto } })
  const aceptar = () => {
    if (!pendiente) return
    const { indice, ...datos } = pendiente
    if (indice !== undefined) {
      if (!datos.texto.trim() && !datos.cubrir) quitar(indice)
      else cambiar(indice, { tipo: 'texto', pagina: pagina - 1, ...datos })
      return setPendiente(null)
    }
    if (!datos.texto.trim() && !datos.cubrir) return setPendiente(null)
    setItems([...items, { a: { tipo: 'texto', pagina: pagina - 1, ...datos } }]); setSel(items.length); setPendiente(null)
  }
  const pos = (x: number, y: number) => { const [px, py] = vista!.convertToViewportPoint(x, y); return { left: `${(px / vista!.width) * 100}%`, top: `${(py / vista!.height) * 100}%` } }
  const pct = (n: number, total: number) => `${(n / total) * 100}%`
  const delPagina = items.map((it, i) => ({ it, i })).filter(({ it }) => it.a.pagina === pagina - 1)

  return <Card><div class="space-y-4 p-4">
    {error && <Alert tone="error">{error}</Alert>}
    <Barra label="Herramientas de edición">
      <BotonArchivo disabled={busy} onFiles={cargar} aria="Cargar un PDF" texto={archivo ? 'Cambiar' : 'Abrir PDF'} />
      {archivo && doc && <>
        <Separador />
        <BtnIcono compacto icon="text-add" label="Agregar texto" pressed={modo === 'texto'} onClick={() => { setModo('texto'); setPendiente(null) }} />
        <BtnIcono compacto icon="text-replace" label="Editar texto existente" pressed={modo === 'editar'} onClick={() => { setModo('editar'); setPendiente(null) }} />
        <BtnIcono compacto icon="image-add" label="Insertar imagen" pressed={modo === 'imagen'} onClick={() => { setModo('imagen'); setPendiente(null) }} />
        {modo === 'imagen' && <BotonArchivo accept="image/*" icon="image-add" texto={imagen ? 'Cambiar imagen' : 'Elegir imagen'} aria="Elegir imagen" disabled={busy}
          onFiles={(f) => void run(async () => setImagen(await prepararImagen(f[0])))} />}
        <BtnIcono compacto variante="peligro" icon="trash" label="Eliminar seleccionado" disabled={sel === null} onClick={() => sel !== null && quitar(sel)} />
        <Separador />
        <BtnIcono solo icon="chevl" label="Página anterior" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} />
        <span class="px-1 text-sm tabular-nums text-slate-600" aria-live="polite">{pagina} / {archivo.paginas}</span>
        <BtnIcono solo icon="chevr" label="Página siguiente" disabled={pagina >= archivo.paginas} onClick={() => setPagina(pagina + 1)} />
        <span class="ml-auto" />
        <BtnIcono compacto variante="primario" icon="download" label={busy ? 'Procesando…' : 'Descargar PDF editado'} disabled={busy || !items.length}
          onClick={() => void run(async () => descargar(await aplicarAnotaciones(archivo.bytes, items.map((i) => i.a)), `${sinExtension(archivo.nombre)}-editado.pdf`, 'application/pdf'))} />
      </>}
    </Barra>
    {archivo && doc && <>
      {modo === 'imagen' && <p class="text-sm text-slate-500">{imagen ? 'Tocá la página para colocar la imagen.' : 'Elegí una imagen y luego tocá la página.'}</p>}
      {modo === 'texto' && <p class="text-sm text-slate-500">Tocá la página donde querés escribir.</p>}
      {modo === 'editar' && <p class="text-sm text-slate-500">Tocá un texto resaltado para reemplazarlo. El nuevo texto usa la fuente Helvetica, en negro, y tapa el original con blanco. El texto original queda oculto pero sigue dentro del archivo: no uses esta opción para eliminar datos sensibles.</p>}
      {items.length > 0 && <p class="text-sm text-slate-500">Seleccioná un elemento para moverlo (arrastrando), redimensionar imágenes (desde las esquinas) o eliminarlo (tecla Supr). Doble clic en un texto para editarlo.</p>}
      {rotada && <Alert tone="warning">Esta página está rotada: no se puede editar. Podés usar las demás herramientas.</Alert>}
      <div class="max-h-[75vh] overflow-auto rounded border border-slate-300 bg-slate-100 p-2">
        <div class="relative mx-auto bg-white shadow" style={{ width: vista ? `${vista.width * ESCALA}px` : undefined, maxWidth: 'none' }}>
          <div ref={lienzo} />
          {vista && !rotada && <div class={`absolute inset-0 ${modo === 'editar' ? '' : 'cursor-crosshair'}`} onClick={modo === 'editar' ? undefined : colocar}>
            {modo === 'editar' && textos.map((t, i) => <button type="button" key={i} aria-label={`Editar «${t.texto}»`} class="absolute border border-sky-400 bg-sky-300/20 hover:bg-sky-300/50"
              style={{ ...pos(t.x, t.y + t.alto), width: pct(t.ancho, vista.width), height: pct(t.alto * 1.2, vista.height) }} onClick={() => elegirTexto(t)} />)}
            {delPagina.map(({ it, i }) => {
              const activo = sel === i
              const marco = activo ? 'outline outline-2 outline-sky-600' : 'outline outline-1 outline-sky-300 hover:outline-sky-500'
              if (it.a.tipo === 'imagen') return <div key={i} class={`absolute touch-none select-none cursor-move ${marco}`} style={{ ...pos(it.a.x, it.a.y + it.a.alto), width: pct(it.a.ancho, vista.width) }}
                onPointerDown={(e) => iniciar(e, i)} onClick={(e) => e.stopPropagation()}>
                <img src={it.url} alt="Imagen insertada" draggable={false} class="block w-full" />
                {activo && ESQUINAS.map((c) => <span key={c} class={`absolute size-3 rounded-sm border border-sky-600 bg-white ${POS_ESQUINA[c]}`} onPointerDown={(e) => iniciar(e, i, c)} />)}
              </div>
              const fijo = !!it.a.cubrir
              return <div key={i} class={`absolute touch-none select-none whitespace-pre font-sans text-black ${fijo ? 'cursor-pointer' : 'cursor-move'} ${marco}`}
                style={{ ...pos(it.a.x, it.a.y + it.a.tamano), fontSize: `${it.a.tamano * ESCALA}px`, lineHeight: 1.2, background: it.a.cubrir ? '#fff' : undefined,
                  minWidth: it.a.cubrir ? pct(it.a.cubrir.ancho, vista.width) : undefined }}
                onPointerDown={(e) => iniciar(e, i)} onClick={(e) => e.stopPropagation()}
                onDblClick={() => { const t = it.a; if (t.tipo === 'texto') setPendiente({ indice: i, x: t.x, y: t.y, texto: t.texto, tamano: t.tamano, cubrir: t.cubrir }) }}>{it.a.texto}</div>
            })}
          </div>}
        </div>
      </div>
      {pendiente && <Modal title={pendiente.cubrir ? 'Editar texto' : 'Agregar texto'} onClose={() => setPendiente(null)}><div class="space-y-3">
        <Lbl label={pendiente.cubrir ? 'Nuevo texto (vacío = borrar el original)' : 'Texto'}><textarea class={FIELD} rows={3} autoFocus value={pendiente.texto} onInput={(e) => setPendiente({ ...pendiente, texto: e.currentTarget.value })} /></Lbl>
        <Lbl label="Tamaño (pt)"><input class={FIELD} type="number" min={4} max={120} step={0.5} value={pendiente.tamano} onInput={(e) => setPendiente({ ...pendiente, tamano: Math.min(120, Math.max(4, Number(e.currentTarget.value) || 12)) })} /></Lbl>
        <Barra label="Confirmar texto" class="w-fit"><BtnIcono variante="primario" icon="check" label="Aplicar" onClick={aceptar} /><BtnIcono icon="x" label="Cancelar" onClick={() => setPendiente(null)} /></Barra>
      </div></Modal>}
      {items.length > 0 && <div class="space-y-2">
        <h3 class="text-sm font-semibold text-slate-700">Cambios ({items.length})</h3>
        <ul class="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm">
          {items.map((it, i) => <li key={i} class="flex items-center gap-2 p-2">
            <span class="min-w-0 flex-1 truncate">Pág. {it.a.pagina + 1}: {it.a.tipo === 'imagen' ? 'imagen' : it.a.cubrir ? `reemplazo por «${it.a.texto}»` : `texto «${it.a.texto}»`}</span>
            <BtnIcono solo variante="peligro" icon="trash" label="Quitar cambio" onClick={() => quitar(i)} />
          </li>)}
        </ul>
      </div>}
    </>}
  </div></Card>
}
