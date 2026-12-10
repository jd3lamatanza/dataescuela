import { useState } from 'preact/hooks'
import { zipSync } from 'fflate'
import { dividir, desdeImagenes, optimizar, unir } from '../lib/pdfEditor'
import { abrirPdf, comprimirPdf } from '../lib/pdfRender'
import { descargar } from '../lib/download'
import { Alert, Card, FIELD, Lbl, Modal, PageHeader, TabBar, type TabItem } from '../ui/kit'
import { Barra, BtnIcono, formatoBytes, leerArchivos, SelectorPdf, sinExtension, type ArchivoPdf } from './pdf/comun'
import { EditorPdf } from './pdf/EditorPdf'

const TABS: TabItem[] = [
  { id: 'editar', label: 'Editar', icon: 'clipboard', color: 'sky' },
  { id: 'unir', label: 'Unir', icon: 'layers', color: 'violet' },
  { id: 'dividir', label: 'Dividir', icon: 'list', color: 'cyan' },
  { id: 'comprimir', label: 'Comprimir', icon: 'settings', color: 'amber' },
]
const PDF = 'application/pdf'

/** Ejecuta una acción mostrando errores en pantalla. */
function useAccion() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const correr = async (fn: () => Promise<void>) => {
    setError(''); setBusy(true)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar la operación.') } finally { setBusy(false) }
  }
  return { error, setError, busy, correr }
}

export function PdfHerramientas() {
  const [tab, setTab] = useState('editar')
  return (
    <>
      <PageHeader title="Editor de PDF" subtitle="Los archivos se procesan en tu navegador: no se suben ni se almacenan en línea" />
      <TabBar label="Herramientas de PDF" items={TABS} active={tab} onChange={setTab} />
      {tab === 'editar' && <EditorPdf />}
      {tab === 'unir' && <Unir />}
      {tab === 'dividir' && <Dividir />}
      {tab === 'comprimir' && <Comprimir />}
    </>
  )
}

function Unir() {
  const [lista, setLista] = useState<ArchivoPdf[]>([])
  const { error, setError, busy, correr } = useAccion()
  const mover = (i: number, d: number) => { const n = [...lista]; [n[i], n[i + d]] = [n[i + d], n[i]]; setLista(n) }
  return <Card><div class="space-y-4 p-4">
    {error && <Alert tone="error">{error}</Alert>}
    <SelectorPdf multiple disabled={busy} onFiles={(f) => correr(async () => setLista([...lista, ...await leerArchivos(f)]))} />
    {lista.length > 0 && <ol class="divide-y divide-slate-200 rounded-lg border border-slate-200">
      {lista.map((a, i) => <li key={i} class="flex flex-wrap items-center gap-2 p-2 text-sm">
        <span class="min-w-0 flex-1 break-all">{i + 1}. {a.nombre} <span class="text-slate-500">({a.paginas} pág., {formatoBytes(a.bytes.length)})</span></span>
        <Barra label="Acciones del archivo" class="!p-1">
          <BtnIcono solo icon="arrow-up" label="Subir" disabled={i === 0} onClick={() => mover(i, -1)} />
          <BtnIcono solo icon="arrow-down" label="Bajar" disabled={i === lista.length - 1} onClick={() => mover(i, 1)} />
          <BtnIcono solo variante="peligro" icon="trash" label="Quitar" onClick={() => setLista(lista.filter((_, j) => j !== i))} />
        </Barra>
      </li>)}
    </ol>}
    <Barra label="Acciones" class="justify-end"><BtnIcono variante="primario" icon="merge" label={busy ? 'Uniendo…' : 'Unir y descargar'} disabled={busy || lista.length < 2}
      onClick={() => void correr(async () => { descargar(await unir(lista.map((a) => a.bytes)), 'pdf-unido.pdf', PDF) })} /></Barra>
  </div></Card>
}

function Dividir() {
  const [archivo, setArchivo] = useState<ArchivoPdf | null>(null)
  const [rangos, setRangos] = useState('')
  const [abierto, setAbierto] = useState(false)
  const { error, setError, busy, correr } = useAccion()
  return <Card><div class="space-y-4 p-4">
    {error && <Alert tone="error">{error}</Alert>}
    <SelectorPdf disabled={busy} nombre={archivo?.nombre} onFiles={(f) => correr(async () => { setArchivo((await leerArchivos(f))[0]); setRangos('') })} />
    {archivo && <>
      <p class="text-sm text-slate-600">{archivo.nombre}: {archivo.paginas} páginas.</p>
      <Barra label="Acciones" class="justify-end"><BtnIcono variante="primario" icon="split" label="Dividir…" disabled={busy} onClick={() => setAbierto(true)} /></Barra>
      {abierto && <Modal title="Dividir PDF" onClose={() => setAbierto(false)}><div class="space-y-3">
        <Lbl label="Páginas a conservar"><input class={FIELD} value={rangos} placeholder="Ej.: 1-3, 5" autoFocus onInput={(e) => setRangos(e.currentTarget.value)} /></Lbl>
        <p class="text-sm text-slate-500">Separá páginas o rangos con comas; el orden indicado se respeta (por ejemplo «3,1,2» reordena). Usá «;» para generar varios archivos (por ejemplo «1-2; 3-5» da dos PDF, descargados en un ZIP). Si lo dejás vacío, se genera un PDF por página.</p>
        <Barra label="Confirmar" class="w-fit"><BtnIcono variante="primario" icon="split" label="Dividir y descargar" onClick={() => { setAbierto(false); void correr(async () => {
          const partes = await dividir(archivo.bytes, rangos, archivo.paginas)
          const base = sinExtension(archivo.nombre)
          if (partes.length === 1) return descargar(partes[0].bytes, `${base}-${partes[0].nombre}.pdf`, PDF)
          const zip = zipSync(Object.fromEntries(partes.map((p, i) => [`${base}-${i + 1}-p${p.nombre.replace(/[^0-9,-]/g, '_')}.pdf`, p.bytes])), { level: 0 })
          descargar(zip, `${base}-dividido.zip`, 'application/zip')
        }) }} /><BtnIcono icon="x" label="Cancelar" onClick={() => setAbierto(false)} /></Barra>
      </div></Modal>}
    </>}
  </div></Card>
}

const NIVELES = {
  sin_perdida: { label: 'Optimizar sin perder calidad (el texto sigue siendo seleccionable)' },
  alta: { label: 'Compresión alta calidad (convierte las páginas en imágenes)', escala: 1.5, calidad: 0.75 },
  media: { label: 'Compresión media (convierte las páginas en imágenes)', escala: 1.2, calidad: 0.6 },
  maxima: { label: 'Compresión máxima (convierte las páginas en imágenes)', escala: 1, calidad: 0.45 },
} as const

function Comprimir() {
  const [archivo, setArchivo] = useState<ArchivoPdf | null>(null)
  const [nivel, setNivel] = useState<keyof typeof NIVELES>('media')
  const [avance, setAvance] = useState(0)
  const [abierto, setAbierto] = useState(false)
  const [resultado, setResultado] = useState<Uint8Array | null>(null)
  const { error, busy, correr } = useAccion()
  const n = NIVELES[nivel]
  return <Card><div class="space-y-4 p-4">
    {error && <Alert tone="error">{error}</Alert>}
    <SelectorPdf disabled={busy} nombre={archivo?.nombre} onFiles={(f) => correr(async () => { setArchivo((await leerArchivos(f))[0]); setResultado(null) })} />
    {archivo && <>
      <p class="text-sm text-slate-600">{archivo.nombre}: {archivo.paginas} páginas, {formatoBytes(archivo.bytes.length)}.</p>
      <Barra label="Acciones" class="justify-end"><BtnIcono variante="primario" icon="compress" disabled={busy} onClick={() => setAbierto(true)}
        label={busy ? ('escala' in n ? `Comprimiendo… ${avance}/${archivo.paginas}` : 'Optimizando…') : 'Comprimir…'} /></Barra>
      {abierto && <Modal title="Comprimir PDF" onClose={() => setAbierto(false)}><div class="space-y-3">
        <Lbl label="Nivel de compresión"><select class={FIELD} value={nivel} onChange={(e) => { setNivel(e.currentTarget.value as keyof typeof NIVELES); setResultado(null) }}>
          {Object.entries(NIVELES).map(([id, v]) => <option key={id} value={id}>{v.label}</option>)}
        </select></Lbl>
        <Barra label="Confirmar" class="w-fit"><BtnIcono variante="primario" icon="compress" label="Comprimir" onClick={() => { setAbierto(false); void correr(async () => {
          setResultado(null); setAvance(0)
          if (!('escala' in n)) return setResultado(await optimizar(archivo.bytes))
          const doc = await abrirPdf(archivo.bytes)
          try { setResultado(await desdeImagenes(await comprimirPdf(doc, n.escala, n.calidad, setAvance))) } finally { void doc.destroy() }
        }) }} /><BtnIcono icon="x" label="Cancelar" onClick={() => setAbierto(false)} /></Barra>
      </div></Modal>}
      {resultado && <div class="space-y-3">
        {resultado.length >= archivo.bytes.length
          ? <Alert tone="warning">El resultado ({formatoBytes(resultado.length)}) no es más liviano que el original. Los PDF con mucho texto y pocas imágenes ya son livianos; probá con otro nivel o conservá el original.</Alert>
          : <Alert tone="success">De {formatoBytes(archivo.bytes.length)} a {formatoBytes(resultado.length)} ({Math.round((1 - resultado.length / archivo.bytes.length) * 100)}% menos).</Alert>}
        <Barra label="Resultado" class="justify-end"><BtnIcono variante="primario" icon="download" label="Descargar PDF" onClick={() => descargar(resultado, `${sinExtension(archivo.nombre)}-comprimido.pdf`, PDF)} /></Barra>
      </div>}
    </>}
  </div></Card>
}
