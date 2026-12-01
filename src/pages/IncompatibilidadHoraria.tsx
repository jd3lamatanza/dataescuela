import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/hooks'
import { cargarIncompatibilidad, descargarIncompatibilidad, eliminarIncompatibilidad } from '../lib/incompatibilidad'
import { Alert, BTN_SECONDARY, Card, EmptyState, Spinner, confirmar, toast } from '../ui/kit'
import { Icon } from '../ui/Icon'

interface DeclaracionMia {
  cuil: string
  nombre: string
  tiene_archivo: boolean
  puede_eliminar: boolean
  bytes: number | null
  cargado_en: string | null
}

const fecha = (s: string | null) => s ? new Date(s).toLocaleDateString('es-AR') : ''
const tamanio = (b: number | null) => b ? `${(b / 1024 / 1024).toFixed(1)} MB` : ''

export function IncompatibilidadHoraria() {
  const [procesando, setProcesando] = useState('')
  const [errorAccion, setErrorAccion] = useState('')
  const lista = useAsync(async () => {
    const r = await supabase.rpc('declaracion_incompatibilidad_mias')
    if (r.error) throw r.error
    return r.data as DeclaracionMia[]
  }, [])

  const subir = async (fila: DeclaracionMia, archivo: File, input: HTMLInputElement) => {
    setProcesando(fila.cuil); setErrorAccion('')
    try {
      await cargarIncompatibilidad(fila.cuil, archivo)
      toast.ok('Declaración jurada cargada')
      lista.reload()
    } catch (e) { setErrorAccion(e instanceof Error ? e.message : 'No se pudo cargar el PDF.') }
    finally { setProcesando(''); input.value = '' }
  }
  const borrar = async (fila: DeclaracionMia) => {
    if (!(await confirmar('Eliminar declaración jurada', { text: `Se eliminará el archivo identificado con el CUIL ${fila.cuil}.`, ok: 'Eliminar', danger: true }))) return
    setProcesando(fila.cuil); setErrorAccion('')
    try { await eliminarIncompatibilidad(fila.cuil); toast.ok('Declaración eliminada'); lista.reload() }
    catch (e) { setErrorAccion(e instanceof Error ? e.message : 'No se pudo eliminar la declaración.') }
    finally { setProcesando('') }
  }

  return <>
    <div class="mb-4">
      <h2 class="text-xl font-semibold text-slate-900">Incompatibilidad horaria</h2>
      <p class="mt-1 text-sm text-slate-600">Cargá el PDF de declaración jurada de cada integrante activo. Se identifica por CUIL y puede verse en todas las escuelas donde esa persona figure en el equipo.</p>
    </div>
    <Alert tone="info">Solo se aceptan archivos PDF de hasta 20 MB. La cuenta que carga una declaración es la única que puede eliminarla o reemplazarla.</Alert>
    {(lista.error || errorAccion) && <div class="mt-3"><Alert tone="error">{errorAccion || lista.error}</Alert></div>}
    <div class="mt-3 space-y-3">
      {lista.loading && !lista.data ? <Spinner /> : !lista.data?.length ? <EmptyState title="Sin integrantes activos" text="No hay integrantes con CUIL válido para cargar una declaración." /> :
        lista.data.map((fila) => {
          const ocupado = procesando === fila.cuil
          return <Card key={fila.cuil}>
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-semibold text-slate-900">{fila.nombre}</p>
                <p class="font-mono text-sm text-slate-600">CUIL {fila.cuil}</p>
                {fila.tiene_archivo
                  ? <p class="mt-1 text-xs text-emerald-700">Declaración cargada{fila.cargado_en ? ` · ${fecha(fila.cargado_en)}` : ''}{fila.bytes ? ` · ${tamanio(fila.bytes)}` : ''}</p>
                  : <p class="mt-1 text-xs text-amber-700">Sin declaración cargada</p>}
              </div>
              <div class="flex flex-wrap gap-2">
                {fila.tiene_archivo && <button type="button" class={BTN_SECONDARY} disabled={ocupado} onClick={async () => {
                  setProcesando(fila.cuil); setErrorAccion('')
                  try { await descargarIncompatibilidad(fila.cuil) } catch (e) { setErrorAccion(e instanceof Error ? e.message : 'No se pudo descargar el PDF.') }
                  finally { setProcesando('') }
                }}><Icon name="download" class="size-4" />Descargar</button>}
                {(!fila.tiene_archivo || fila.puede_eliminar) && <label class={`${BTN_SECONDARY} cursor-pointer ${ocupado ? 'pointer-events-none opacity-50' : ''}`}>
                  <Icon name="attachment" class="size-4" />{fila.tiene_archivo ? 'Reemplazar PDF' : 'Cargar PDF'}
                  <input class="sr-only" type="file" accept="application/pdf,.pdf" disabled={ocupado} aria-label={`${fila.tiene_archivo ? 'Reemplazar' : 'Cargar'} declaración de ${fila.nombre}`}
                    onChange={(e) => { const input = e.currentTarget; const archivo = input.files?.[0]; if (archivo) void subir(fila, archivo, input) }} />
                </label>}
                {fila.tiene_archivo && fila.puede_eliminar && <button type="button" class={`${BTN_SECONDARY} text-rose-700`} disabled={ocupado} onClick={() => void borrar(fila)}>
                  <Icon name="trash" class="size-4" />Eliminar
                </button>}
              </div>
            </div>
          </Card>
        })}
    </div>
  </>
}

interface DeclaracionEscuela {
  cuil: string
  nombre: string
  bytes: number
  cargado_en: string
}

export function DeclaracionesIncompatibilidadEscuela({ escuelaId }: { escuelaId: number }) {
  const [descargando, setDescargando] = useState('')
  const [errorAccion, setErrorAccion] = useState('')
  const lista = useAsync(async () => {
    const r = await supabase.rpc('declaraciones_incompatibilidad_escuela', { p_escuela: escuelaId })
    if (r.error) throw r.error
    return r.data as DeclaracionEscuela[]
  }, [escuelaId])
  return <section>
    <h2 class="text-xl font-semibold text-slate-900">Declaraciones de incompatibilidad</h2>
    <p class="mb-3 mt-1 text-sm text-slate-600">PDFs de los integrantes activos del equipo directivo y de orientación, identificados por CUIL.</p>
    {(lista.error || errorAccion) && <Alert tone="error">{errorAccion || lista.error}</Alert>}
    {lista.loading && !lista.data ? <Spinner /> : !lista.data?.length ? <Card><EmptyState title="Sin declaraciones cargadas" /></Card> :
      <Card><ul class="divide-y divide-slate-100">{lista.data.map((fila) => <li key={fila.cuil} class="flex flex-wrap items-center justify-between gap-3 py-3">
        <div><p class="font-medium">{fila.nombre}</p><p class="font-mono text-sm text-slate-600">CUIL {fila.cuil}</p><p class="text-xs text-slate-500">{fecha(fila.cargado_en)} · {tamanio(fila.bytes)}</p></div>
        <button type="button" class={BTN_SECONDARY} disabled={descargando === fila.cuil} onClick={async () => {
          setDescargando(fila.cuil); setErrorAccion('')
          try { await descargarIncompatibilidad(fila.cuil, escuelaId) }
          catch (e) { setErrorAccion(e instanceof Error ? e.message : 'No se pudo descargar el PDF.') }
          finally { setDescargando('') }
        }}><Icon name="download" class="size-4" />Descargar</button>
      </li>)}</ul></Card>}
  </section>
}
