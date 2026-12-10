import { useState } from 'preact/hooks'
import { normalizarEnlace, qrPng, qrSvg } from '../lib/qr'
import { descargar } from '../lib/download'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, Card, FIELD, Lbl, PageHeader } from '../ui/kit'
import { Icon } from '../ui/Icon'

interface Resultado { enlace: string; png: string; svg: string }

export function GeneradorQr() {
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  const generar = async (e: Event) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const enlace = normalizarEnlace(texto)
      const [png, svg] = await Promise.all([qrPng(enlace), qrSvg(enlace)])
      setResultado({ enlace, png, svg })
    } catch (err) { setResultado(null); setError(err instanceof Error ? err.message : 'No se pudo generar el QR.') }
    finally { setBusy(false) }
  }
  const nombre = () => `qr-${new URL(resultado!.enlace).hostname.replace(/[^a-z0-9]+/gi, '-')}`
  const bajarPng = async () => descargar(new Uint8Array(await (await fetch(resultado!.png)).arrayBuffer()), `${nombre()}.png`, 'image/png')
  const bajarSvg = () => descargar(new TextEncoder().encode(resultado!.svg), `${nombre()}.svg`, 'image/svg+xml')

  return (
    <>
      <PageHeader title="Generador de QR" subtitle="Pegá un enlace y descargá su código QR" />
      <Card>
        <form class="space-y-4 p-4" onSubmit={generar}>
          {error && <Alert tone="error">{error}</Alert>}
          <Lbl label="Enlace"><input class={FIELD} type="text" inputMode="url" placeholder="https://…" value={texto} required disabled={busy}
            onInput={(e) => { setTexto(e.currentTarget.value); setResultado(null) }} /></Lbl>
          <button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Generando…' : 'Generar QR'}</button>
        </form>
        {resultado && <div class="flex flex-col items-center gap-4 border-t border-slate-200 p-4">
          <img src={resultado.png} alt={`Código QR de ${resultado.enlace}`} class="size-64 rounded border border-slate-200 bg-white" />
          <p class="max-w-full break-all text-center text-sm text-slate-600">{resultado.enlace}</p>
          <div class="flex flex-wrap justify-center gap-2">
            <button type="button" class={BTN_PRIMARY} onClick={bajarPng}><Icon name="download" class="size-5" />Descargar PNG</button>
            <button type="button" class={BTN_SECONDARY} onClick={bajarSvg}><Icon name="download" class="size-5" />Descargar SVG</button>
          </div>
        </div>}
      </Card>
    </>
  )
}
