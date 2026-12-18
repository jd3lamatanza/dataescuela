import { useState } from 'preact/hooks'
import { useAsync } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import type { ArchivoDisposicion, Disposicion } from '../lib/disposiciones'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, FIELD, Lbl, Spinner, confirmar, toast } from '../ui/kit'

interface Destino { id: string; sad: number; nombre: string; email: string }
interface Envio {
  id: string; sad: number; nombre_destinatario: string; destinatario: string; usuario_nombre: string; asunto: string; mensaje: string
  estado: string; creado_at: string; adjuntos: { nombre: string }[]
}

async function cargarDestinos(): Promise<Destino[]> {
  const destinos: Destino[] = []
  for (let offset = 0; ; offset += 500) {
    const resultado = await supabase.from('correos_sad').select('id,sad,nombre,email')
      .order('sad').order('nombre').order('id').range(offset, offset + 499)
    if (resultado.error) throw resultado.error
    destinos.push(...resultado.data as Destino[])
    if (resultado.data.length < 500) return destinos
  }
}

async function cargarArchivos(id: number): Promise<ArchivoDisposicion[]> {
  const archivos: ArchivoDisposicion[] = []
  for (let offset = 0; ; offset += 500) {
    const resultado = await supabase.from('disposicion_archivos').select('id,disposicion_id,nombre,mime,bytes,drive_file_id,tipo')
      .eq('disposicion_id', id).order('id').range(offset, offset + 499)
    if (resultado.error) throw resultado.error
    archivos.push(...resultado.data as ArchivoDisposicion[])
    if (resultado.data.length < 500) return archivos
  }
}

async function cargarHistorial(id: number): Promise<Envio[]> {
  const envios: Envio[] = []
  for (let offset = 0; ; offset += 500) {
    const resultado = await supabase.from('disposicion_envios_sad').select('id,sad,nombre_destinatario,destinatario,usuario_nombre,asunto,mensaje,estado,creado_at,adjuntos')
      .eq('disposicion_id', id).order('creado_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 499)
    if (resultado.error) throw resultado.error
    envios.push(...resultado.data as Envio[])
    if (resultado.data.length < 500) return envios
  }
}

export function DisposicionSAD({ registro, onEnviado }: { registro: Disposicion; onEnviado(): void }) {
  const [destino, setDestino] = useState('')
  const asunto = `Jefatura Distrital 3 - ${registro.tipo} de ${registro.docente_nombre}. ${registro.cargo_cubrir} de ${registro.escuela_cubrir_nombre}`.replace(/[\x00-\x1f\x7f]/g, ' ')
  const [mensaje, setMensaje] = useState('Buenos días:\n\nRemitimos los datos de la disposición para su intervención.\n\nSaludos cordiales.')
  const [seleccion, setSeleccion] = useState<number[]>([])
  const [pdfFinal, setPdfFinal] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, error, loading, reload } = useAsync(async () => {
    const [destinos, archivos, final, historial] = await Promise.all([
      cargarDestinos(),
      cargarArchivos(registro.id),
      supabase.from('disposicion_final').select('nombre,bytes').eq('disposicion_id', registro.id).maybeSingle(),
      cargarHistorial(registro.id),
    ])
    if (final.error) throw final.error
    return { destinos, archivos, final: final.data, historial }
  }, [registro.id])
  const enviar = async () => {
    if (!data) return
    const seleccionado = data.destinos.find((d) => d.id === destino)
    if (!seleccionado) return
    const incierto = data.historial.some((h) => h.estado === 'incierto')
    if (!await confirmar('Enviar a SAD', {
      text: `${incierto ? 'Hay envíos no confirmados: revisá la casilla antes de reenviar para evitar duplicados. ' : ''}Se enviará el correo a SAD ${seleccionado.sad} · ${seleccionado.nombre} (${seleccionado.email}) con ${seleccion.length + Number(pdfFinal)} archivo(s). Solo se envían archivos ya guardados.`,
      ok: 'Enviar correo',
    })) return
    setBusy(true)
    try {
      const { data: sesion, error: sesionError } = await supabase.auth.getSession()
      if (sesionError) throw sesionError
      if (!sesion.session) throw new Error('Tu sesión venció. Volvé a ingresar.')
      let respuesta: Response
      try {
        respuesta = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/disposiciones-sad`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${sesion.session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ disposicion_id: registro.id, destino, mensaje, archivos: seleccion, pdf_final: pdfFinal }),
        })
      } catch {
        throw new Error('Se perdió la conexión. Revisá el historial y la casilla antes de reintentar: el correo podría haberse enviado.')
      }
      const resultado = await respuesta.json().catch(() => null)
      if (!respuesta.ok || !resultado?.ok) throw new Error(resultado?.error ?? 'No se pudo confirmar el envío. Revisá el historial y la casilla antes de reintentar.')
      toast.ok('Correo enviado a SAD')
      setSeleccion([]); setPdfFinal(false); onEnviado()
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false); reload() }
  }
  const activos = data?.historial.filter((h) => h.estado === 'preparando' || h.estado === 'enviando') ?? []
  const bytes = data?.archivos.filter((a) => seleccion.includes(a.id)).reduce((n, a) => n + a.bytes, 0) ?? 0
  const totalBytes = bytes + (pdfFinal ? Number(data?.final?.bytes ?? 0) : 0)
  return <section class="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
    <h2 class="font-semibold text-sky-900">Envío a SAD</h2>
    <p class="text-sm text-slate-600">El correo incluye automáticamente todos los datos guardados de la disposición. Seleccioná los archivos que deseás adjuntar (máximo 15 MB).</p>
    {error && <Alert tone="error">{error}</Alert>}
    {loading && !data ? <Spinner /> : data && <>
      {registro.estado === 'Finalizada' ? <Alert tone="info">No se puede enviar una disposición aprobada.</Alert> : <>
        {!data.destinos.length && <Alert tone="warning">No hay destinatarios SAD configurados.</Alert>}
        <Lbl label="Destinatario SAD"><select class={FIELD} value={destino} disabled={busy} onChange={(e) => setDestino(e.currentTarget.value)}>
          <option value="">Seleccioná un destinatario…</option>
          {data.destinos.map((d) => <option key={d.id} value={d.id}>SAD {d.sad} · {d.nombre} · {d.email}</option>)}
        </select></Lbl>
        <Lbl label="Asunto"><input class={FIELD} value={asunto} readOnly /></Lbl>
        <Lbl label="Mensaje adicional (opcional)"><textarea class={FIELD} rows={5} maxLength={10000} value={mensaje} disabled={busy} onInput={(e) => setMensaje(e.currentTarget.value)} /></Lbl>
        <fieldset class="space-y-2"><legend class="text-sm font-medium text-slate-700">Archivos para adjuntar</legend>
          {!data.archivos.length && !data.final && <p class="text-sm text-slate-500">No hay archivos guardados.</p>}
          {data.archivos.map((a) => <label key={a.id} class="flex items-center gap-2 text-sm"><input type="checkbox" checked={seleccion.includes(a.id)} disabled={busy}
            onChange={(e) => { const checked = e.currentTarget.checked; setSeleccion((prev) => checked ? [...prev, a.id] : prev.filter((id) => id !== a.id)) }} />{a.nombre} <span class="text-slate-500">({a.tipo === 'seguimiento' ? 'seguimiento' : 'probanza'})</span></label>)}
          {data.final && <label class="flex items-center gap-2 text-sm"><input type="checkbox" checked={pdfFinal} disabled={busy} onChange={(e) => setPdfFinal(e.currentTarget.checked)} />{data.final.nombre} (PDF final)</label>}
        </fieldset>
        {totalBytes > 15728640 && <Alert tone="error">Los archivos seleccionados superan los 15 MB.</Alert>}
        {!!activos.length && <Alert tone="warning">Hay un envío en curso. Revisá el historial antes de intentar nuevamente.</Alert>}
        {data.historial.some((h) => h.estado === 'incierto') && <Alert tone="warning">Hay un envío no confirmado. Verificá la casilla antes de reenviar para evitar duplicados.</Alert>}
        <button type="button" class={BTN_PRIMARY} disabled={busy || loading || !!error || !destino || totalBytes > 15728640 || !!activos.length} onClick={() => void enviar()}>{busy ? 'Enviando…' : 'Enviar a SAD'}</button>
      </>}
      <div class="border-t border-sky-200 pt-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-semibold text-slate-900">Historial de envíos a SAD</h3>
          <button type="button" class={BTN_SECONDARY} disabled={loading || busy} onClick={reload}>Actualizar historial</button>
        </div>
        {!data.historial.length ? <p class="mt-2 text-sm text-slate-500">Todavía no hay envíos registrados.</p> : <ol class="mt-2 space-y-2">
          {data.historial.map((h) => <li key={h.id} class="rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <p class="font-medium">SAD {h.sad} · {h.nombre_destinatario} · {h.destinatario}</p>
            <p class="text-slate-600">{new Date(h.creado_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} · {h.usuario_nombre} · {h.estado === 'enviado' ? 'Enviado' : h.estado === 'incierto' ? 'Envío no confirmado' : h.estado === 'fallido' ? 'No enviado' : 'En curso'}</p>
            <p>Asunto: {h.asunto}</p><p>Adjuntos: {h.adjuntos.map((a) => a.nombre).join(', ') || 'ninguno'}</p>
            <details><summary class="cursor-pointer text-sky-700">Ver mensaje</summary><p class="whitespace-pre-wrap">{h.mensaje}</p></details>
            {(h.estado === 'preparando' || h.estado === 'enviando') && Date.now() - new Date(h.creado_at).getTime() >= 15 * 60 * 1000 && <button type="button" class={`${BTN_SECONDARY} mt-2`} disabled={busy} onClick={async () => {
              if (!await confirmar('Desbloquear envío', { text: 'El resultado es incierto. Antes de reintentar, verificá la casilla: el correo podría haber sido enviado.', ok: 'Desbloquear' })) return
              setBusy(true)
              try {
                const resultado = await supabase.rpc('disposicion_envio_sad_desbloquear', { p_id: h.id })
                if (resultado.error) throw resultado.error
                toast.ok('Envío marcado como no confirmado'); reload()
              } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
              finally { setBusy(false) }
            }}>Marcar como no confirmado</button>}
          </li>)}
        </ol>}
      </div>
    </>}
  </section>
}
