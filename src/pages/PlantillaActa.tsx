import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { Alert, BTN_PRIMARY, Card, FIELD, Lbl, Spinner, toast } from '../ui/kit'
import { Firmas } from './Acreditacion'
import { mensaje } from './estadisticaDatos'

type Plantilla = { encabezado: string; cierre: string }

export function PlantillaActa({ usuario }: { usuario: string }) {
  const { data, error, loading, reload } = useAsync(async () => {
    const r = await supabase.from('actas_plantillas').select('encabezado,cierre').eq('usuario_id', usuario).maybeSingle()
    if (r.error) throw r.error
    return { usuario, plantilla: r.data as Plantilla | null }
  }, [usuario])
  const actual = data?.usuario === usuario ? data : null
  return <div class="space-y-4">
    {error && <Alert tone="error">{error}</Alert>}
    {!actual && loading && <Spinner />}
    {actual && !error && <Formulario key={`${usuario}:${JSON.stringify(actual.plantilla)}`} usuario={usuario} inicial={actual.plantilla} onGuardado={reload} />}
    <Firmas key={usuario} areal />
  </div>
}

function Formulario({ usuario, inicial, onGuardado }: { usuario: string; inicial: Plantilla | null; onGuardado(): void }) {
  const [encabezado, setEncabezado] = useState(inicial?.encabezado ?? '')
  const [cierre, setCierre] = useState(inicial?.cierre ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const guardar = async (e: Event) => {
    e.preventDefault()
    setError('')
    if (!encabezado.trim() || !cierre.trim()) { setError('Completá el encabezado y el cierre.'); return }
    setBusy(true)
    try {
      const r = await supabase.from('actas_plantillas').upsert({ usuario_id: usuario, encabezado: encabezado.trim(), cierre: cierre.trim(), updated_at: new Date().toISOString() })
      if (r.error) throw r.error
      toast.ok('Plantilla guardada')
      onGuardado()
    } catch (e) { setError(mensaje(e)) } finally { setBusy(false) }
  }
  return <Card title="Plantilla de actas">
    <p class="mb-4 text-sm text-slate-600">El encabezado, el cierre y tu firma se fijan al crear cada acta. Los cambios posteriores no modifican las actas existentes.</p>
    <form class="space-y-4" onSubmit={guardar}>
      {error && <Alert tone="error">{error}</Alert>}
      <Lbl label="Encabezado"><textarea class={FIELD} rows={5} maxLength={10000} required disabled={busy} value={encabezado} onInput={(e) => setEncabezado(e.currentTarget.value)} /></Lbl>
      <Lbl label="Cierre"><textarea class={FIELD} rows={5} maxLength={10000} required disabled={busy} value={cierre} onInput={(e) => setCierre(e.currentTarget.value)} /></Lbl>
      <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Guardando…' : 'Guardar plantilla'}</button></div>
    </form>
  </Card>
}
