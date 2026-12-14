import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { supabase, check } from '../lib/supabase'
import { qrPng } from '../lib/qr'
import { descargar } from '../lib/download'
import { agruparConceptos, normalizarConcepto, prepararConceptos, ubicarConceptos, type PosicionConcepto } from '../lib/nubeConceptos'
import { Alert, BTN_PRIMARY, Card, FIELD, Lbl, PageHeader, Spinner, TabBar, confirmar, toast, type TabItem } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { Barra, BtnIcono } from './pdf/comun'

type Palabra = { id: number; texto: string }
type Estado = {
  acceso: string; consigna: string; duracion: number | null; tiempo_real: boolean
  multiples: boolean; bloquear_espacios: boolean; abierta: boolean; finaliza: string | null
  vence_en: string | null; palabras: Palabra[]
}
type EstadoPublico = Pick<Estado, 'consigna' | 'multiples' | 'bloquear_espacios' | 'abierta' | 'finaliza'>
const tabs: TabItem[] = [
  { id: 'pizarra', label: 'Pizarra', icon: 'chat', color: 'sky' },
  { id: 'configuracion', label: 'Configuración', icon: 'settings', color: 'violet' },
  { id: 'participaciones', label: 'Participaciones', icon: 'list', color: 'cyan' },
]
const mensaje = (e: unknown) => e instanceof Error ? e.message : 'No se pudo completar la operación.'
const urlParticipar = (id: string) => `${location.origin}${location.pathname}#/participar-nube?id=${encodeURIComponent(id)}`
const urlProyeccion = () => `${location.origin}${location.pathname}#/proyeccion-nube`

async function rpc<T>(nombre: string, args: Record<string, unknown> = {}): Promise<T> {
  return check(await supabase.rpc(nombre, args)) as T
}

function useEstadoAdmin(latido = false) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [error, setError] = useState('')
  const vigente = useRef(true)
  const secuencia = useRef(0)
  const cargar = async () => {
    const solicitud = ++secuencia.current
    try {
      const datos = await rpc<Estado | null>('nube_admin_estado')
      if (vigente.current && solicitud === secuencia.current) {
        setEstado(datos)
        setError(datos ? '' : 'No hay una sesión de pizarra activa. Abrí el módulo Nube de Conceptos para activarla.')
      }
    } catch (e) { if (vigente.current && solicitud === secuencia.current) setError(mensaje(e)) }
  }
  useEffect(() => {
    vigente.current = true
    let consultando = false
    let consulta: ReturnType<typeof setInterval> | undefined
    const consultar = async () => {
      if (consultando) return
      consultando = true
      try { await cargar() } finally { consultando = false }
    }
    // Mientras el módulo está abierto, el latido mantiene vigente el enlace.
    const latir = async () => {
      try { await rpc('nube_sala_latido') } catch (e) { if (vigente.current) setError(mensaje(e)) }
    }
    void (async () => {
      if (latido) await latir()
      if (!vigente.current) return
      void consultar()
      consulta = setInterval(consultar, 500)
    })()
    const pulso = latido ? setInterval(() => void latir(), 20000) : undefined
    return () => {
      vigente.current = false
      clearInterval(consulta); clearInterval(pulso)
      if (latido) void rpc('nube_sala_cerrar').catch(() => undefined)
    }
  }, [])
  return { estado, error, cargar }
}

function useReloj() {
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(id) }, [])
  return ahora
}

function tiempo(finaliza: string | null, ahora: number) {
  if (!finaliza) return 'Sin límite de tiempo'
  const segundos = Math.max(0, Math.ceil((Date.parse(finaliza) - ahora) / 1000))
  const h = Math.floor(segundos / 3600), m = Math.floor(segundos % 3600 / 60), s = segundos % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function useQr(id: string) {
  const [qr, setQr] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let activo = true
    setQr(''); setError('')
    qrPng(urlParticipar(id)).then((v) => { if (activo) setQr(v) }).catch((e) => { if (activo) setError(mensaje(e)) })
    return () => { activo = false }
  }, [id])
  return { qr, error }
}

function NubeBloques({ palabras }: { palabras: ReturnType<typeof agruparConceptos> }) {
  const contenedor = useRef<HTMLDivElement>(null)
  const [ancho, setAncho] = useState(0)
  const [fuentes, setFuentes] = useState(0)
  const [posiciones, setPosiciones] = useState<PosicionConcepto[]>([])
  const firma = JSON.stringify(palabras)
  const conceptos = useMemo(() => prepararConceptos(palabras), [firma])
  useLayoutEffect(() => {
    if (!contenedor.current) return
    const observador = new ResizeObserver(([entrada]) => setAncho(entrada.contentRect.width))
    observador.observe(contenedor.current)
    return () => observador.disconnect()
  }, [])
  useEffect(() => {
    const actualizar = () => setFuentes((n) => n + 1)
    document.fonts.addEventListener('loadingdone', actualizar)
    return () => document.fonts.removeEventListener('loadingdone', actualizar)
  }, [])
  useLayoutEffect(() => {
    if (!contenedor.current || ancho <= 0) return
    const elementos = contenedor.current.querySelectorAll('[data-nube-palabra]')
    const medidas = Array.from(elementos, (elemento) => {
      const rect = elemento.getBoundingClientRect()
      return { ancho: rect.width, alto: rect.height }
    })
    setPosiciones(ubicarConceptos(medidas, ancho))
  }, [ancho, conceptos, fuentes])
  const alto = posiciones.reduce((n, p) => Math.max(n, p.y + p.alto), 0)
  return <div ref={contenedor} aria-label="Nube de palabras" class="relative mt-10 min-h-64" style={{ height: `${alto}px` }}>
    {conceptos.map((p, i) => <span key={p.texto} data-nube-palabra title={`${p.cantidad} participaciones`}
      class="absolute block font-bold leading-tight"
      style={{ color: p.color, fontSize: `${p.tamano}px`, left: `${posiciones[i]?.x ?? 0}px`, top: `${posiciones[i]?.y ?? 0}px`,
        width: 'max-content', maxWidth: '100%', overflowWrap: 'anywhere', visibility: posiciones[i] ? 'visible' : 'hidden' }}>{p.texto}</span>)}
  </div>
}

function PizarraVisual({ estado, referencia }: { estado: Estado; referencia?: (n: HTMLDivElement | null) => void }) {
  const { qr, error } = useQr(estado.acceso)
  const ahora = useReloj()
  const abierta = estado.abierta && (!estado.finaliza || Date.parse(estado.finaliza) > ahora)
  const ocultar = abierta && !estado.tiempo_real
  const palabras = agruparConceptos(estado.palabras)
  return <div ref={referencia} class="min-h-[460px] rounded-2xl border border-sky-100 bg-white p-6 text-center shadow-sm sm:p-10">
    <div class="mx-auto max-w-7xl">
      <p class="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-sky-600">Nube de conceptos</p>
      <h2 class="break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl">{estado.consigna || 'Configurá una consigna para comenzar'}</h2>
      <p class="mt-4 text-sm font-medium text-slate-500">{abierta ? `Recibiendo respuestas · ${tiempo(estado.finaliza, ahora)}` : 'Pizarra finalizada'}</p>
      {error && <div class="mt-4"><Alert tone="error">{error}</Alert></div>}
      {(!palabras.length || ocultar) && estado.consigna
        ? <div class="mt-8 flex flex-col items-center gap-3">
          {qr && <img src={qr} alt="Código QR para participar" class="size-44 rounded-xl border border-slate-200 bg-white p-2" />}
          <p class="text-sm text-slate-600">Escaneá el código para participar</p>
          <p class="max-w-full break-all text-xs text-slate-500">{urlParticipar(estado.acceso)}</p>
        </div>
        : <NubeBloques palabras={palabras} />}
    </div>
  </div>
}

async function exportar(elemento: HTMLElement, tipo: 'png' | 'pdf') {
  const { default: html2canvas } = await import('html2canvas-pro')
  const canvas = await html2canvas(elemento, { backgroundColor: '#ffffff', scale: 2 })
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('No se pudo crear la imagen.')), 'image/png'))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (tipo === 'png') return descargar(bytes, 'nube-de-conceptos.png', 'image/png')
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  const imagen = await pdf.embedPng(bytes)
  const pagina = pdf.addPage([canvas.width / 2, canvas.height / 2])
  pagina.drawImage(imagen, { x: 0, y: 0, width: pagina.getWidth(), height: pagina.getHeight() })
  descargar(await pdf.save(), 'nube-de-conceptos.pdf', 'application/pdf')
}

function Configuracion({ estado, guardar, busy }: { estado: Estado; guardar(c: Pick<Estado, 'consigna' | 'duracion' | 'tiempo_real' | 'multiples' | 'bloquear_espacios'>): Promise<void>; busy: boolean }) {
  const [consigna, setConsigna] = useState(estado.consigna)
  const [duracion, setDuracion] = useState(estado.duracion === null ? '' : String(estado.duracion))
  const [tiempoReal, setTiempoReal] = useState(estado.tiempo_real)
  const [multiples, setMultiples] = useState(estado.multiples)
  const [bloquearEspacios, setBloquearEspacios] = useState(estado.bloquear_espacios)
  return <Card><form class="space-y-5" onSubmit={(e) => {
    e.preventDefault()
    void guardar({ consigna, duracion: duracion ? Number(duracion) : null, tiempo_real: tiempoReal, multiples, bloquear_espacios: bloquearEspacios })
  }}>
    {estado.abierta && <Alert tone="info">Finalizá la pizarra para modificar la configuración.</Alert>}
    <Lbl label="Consigna"><input class={FIELD} value={consigna} maxLength={200} required disabled={busy || estado.abierta} onInput={(e) => setConsigna(e.currentTarget.value)} /></Lbl>
    <Lbl label="Duración en minutos"><input class={FIELD} type="number" min="1" max="1440" step="1" placeholder="Sin límite configurado" value={duracion} disabled={busy || estado.abierta} onInput={(e) => setDuracion(e.currentTarget.value)} /></Lbl>
    <p class="text-sm text-slate-500">Sin duración configurada, la pizarra permanecerá abierta hasta que caduque el enlace. El enlace y todas sus pizarras duran mientras mantengas abierto este módulo, hasta un máximo de 24 horas.</p>
    <label class="flex items-start gap-3 text-sm text-slate-700"><input class="mt-1" type="checkbox" checked={tiempoReal} disabled={busy || estado.abierta} onChange={(e) => setTiempoReal(e.currentTarget.checked)} /><span><b>Mostrar en tiempo real</b><br />Si está desactivado, las palabras se revelan al finalizar.</span></label>
    <label class="flex items-start gap-3 text-sm text-slate-700"><input class="mt-1" type="checkbox" checked={multiples} disabled={busy || estado.abierta} onChange={(e) => setMultiples(e.currentTarget.checked)} /><span><b>Permitir múltiples palabras</b><br />Cada navegador puede enviar varios conceptos diferentes.</span></label>
    <label class="flex items-start gap-3 text-sm text-slate-700"><input class="mt-1" type="checkbox" checked={bloquearEspacios} disabled={busy || estado.abierta} onChange={(e) => setBloquearEspacios(e.currentTarget.checked)} /><span><b>Bloquear espacios</b><br />Cada envío debe contener una sola palabra, sin espacios.</span></label>
    <button class={BTN_PRIMARY} disabled={busy || estado.abierta}><Icon name="check" />Guardar configuración</button>
  </form></Card>
}

export function NubeConceptos() {
  const { estado, error, cargar } = useEstadoAdmin(true)
  const [tab, setTab] = useState('pizarra')
  const [busy, setBusy] = useState(false)
  const [errorAccion, setErrorAccion] = useState('')
  const visual = useRef<HTMLDivElement>(null)
  const ejecutar = async (fn: () => Promise<void>) => {
    setBusy(true); setErrorAccion('')
    try { await fn(); await cargar() } catch (e) { setErrorAccion(mensaje(e)) } finally { setBusy(false) }
  }
  const accion = (nombre: string, id?: number) => ejecutar(async () => { await rpc('nube_accion', { p_accion: nombre, p_id: id ?? null }) })
  return <>
    <PageHeader title="Nube de Conceptos" subtitle="Una pizarra compartida para recibir ideas en vivo" />
    <TabBar label="Nube de conceptos" items={tabs} active={tab} onChange={setTab} />
    {(error || errorAccion) && <div class="mb-4"><Alert tone="error">{errorAccion || `No se pudo actualizar la pizarra: ${error}`}</Alert></div>}
    {!estado ? !error && <Spinner /> : <>
      {tab === 'pizarra' && <div class="space-y-4">
        <Barra label="Acciones de la pizarra">
          <BtnIcono icon="power" label="Iniciar" variante="primario" disabled={busy || !!error || estado.abierta || !estado.consigna} onClick={() => void accion('iniciar')} />
          <BtnIcono icon="ban" label="Finalizar" disabled={busy || !!error || !estado.abierta} onClick={() => void accion('finalizar')} />
          <BtnIcono icon="download" label="Exportar PNG" disabled={busy} onClick={() => visual.current && void ejecutar(() => exportar(visual.current!, 'png'))} />
          <BtnIcono icon="download" label="Exportar PDF" disabled={busy} onClick={() => visual.current && void ejecutar(() => exportar(visual.current!, 'pdf'))} />
          <BtnIcono icon="trash" label="Borrar pizarra" variante="peligro" disabled={busy || !!error || (!estado.consigna && !estado.palabras.length && !estado.abierta)} onClick={() => void (async () => {
            if (await confirmar('Borrar pizarra', { text: 'Se eliminarán las participaciones, la consigna y la configuración. El enlace y el QR se conservan. Esta acción no se puede deshacer.', ok: 'Borrar', danger: true })) await accion('borrar')
          })()} />
          <BtnIcono icon="external" label="Abrir proyección" onClick={() => {
            const ventana = window.open(urlProyeccion(), 'nube-proyeccion', 'popup=yes,width=1100,height=800')
            if (!ventana) setErrorAccion('El navegador bloqueó la ventana de proyección. Permití las ventanas emergentes e intentá nuevamente.')
            else ventana.focus()
          }} />
        </Barra>
        <PizarraVisual estado={estado} referencia={(n) => { visual.current = n }} />
        <p class="break-all text-sm text-slate-500">Enlace para participar: <a class="text-sky-700 underline" href={urlParticipar(estado.acceso)} target="_blank" rel="noreferrer">{urlParticipar(estado.acceso)}</a></p>
        <p class="text-sm text-slate-500">El enlace es público. El límite de participaciones se controla por navegador y puede evadirse cambiándolo o borrando sus datos.</p>
        {estado.vence_en && <p class="text-sm text-slate-500">El enlace y todas sus pizarras caducan al salir de este módulo o, como máximo, el {new Date(estado.vence_en).toLocaleString()}.</p>}
      </div>}
      {tab === 'configuracion' && <Configuracion estado={estado} busy={busy || !!error} guardar={(c) => ejecutar(async () => {
        await rpc('nube_configurar_v2', { p_consigna: c.consigna, p_duracion: c.duracion, p_tiempo_real: c.tiempo_real, p_multiples: c.multiples, p_bloquear_espacios: c.bloquear_espacios })
        toast.ok('Configuración guardada.')
      })} />}
      {tab === 'participaciones' && <Card title={`Participaciones (${estado.palabras.length})`}>
        {!estado.palabras.length ? <p class="text-sm text-slate-500">Todavía no hay participaciones.</p>
          : <ul class="divide-y divide-slate-100">{estado.palabras.map((p) => <li key={p.id} class="flex items-center gap-3 py-2">
            <span class="min-w-0 flex-1 break-words text-sm text-slate-700">{normalizarConcepto(p.texto) || '(Sin caracteres permitidos)'}</span>
            <BtnIcono icon="trash" solo label={`Eliminar ${p.texto}`} variante="peligro" disabled={busy || !!error} onClick={() => void (async () => {
              if (await confirmar('Eliminar participación', { text: `Se eliminará «${p.texto}».`, ok: 'Eliminar', danger: true })) await accion('quitar', p.id)
            })()} />
          </li>)}</ul>}
      </Card>}
    </>}
  </>
}

export function NubeProyeccion() {
  const { estado, error } = useEstadoAdmin()
  return <main class="min-h-screen bg-slate-100 p-3 sm:p-8">
    {error && <div class="mb-4"><Alert tone="error">No se pudo actualizar la pizarra: {error}</Alert></div>}
    {estado ? <PizarraVisual estado={estado} /> : !error && <Spinner />}
  </main>
}

export function NubeParticipar({ acceso }: { acceso: string }) {
  const [estado, setEstado] = useState<EstadoPublico | null>(null)
  const [error, setError] = useState('')
  const [errorEnvio, setErrorEnvio] = useState('')
  const [resultado, setResultado] = useState('')
  const [texto, setTexto] = useState('')
  const [busy, setBusy] = useState(false)
  const ahora = useReloj()
  useEffect(() => {
    let activo = true
    let timer: ReturnType<typeof setTimeout>
    const cargar = async () => {
      try {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(acceso)) throw new Error('El enlace de participación no es válido.')
        const datos = await rpc<EstadoPublico | null>('nube_estado', { p_acceso: acceso })
        if (!datos) {
          localStorage.removeItem(`nube-participante:${acceso}`)
          if (activo) { setResultado(''); setErrorEnvio('') }
          throw new Error('La pizarra ya no está disponible.')
        }
        if (activo) { setEstado(datos); setError('') }
      } catch (e) { if (activo) { setEstado(null); setError(mensaje(e)) } }
      if (activo) timer = setTimeout(cargar, 3000)
    }
    void cargar()
    return () => { activo = false; clearTimeout(timer) }
  }, [acceso])
  const enviar = async (e: Event) => {
    e.preventDefault()
    setBusy(true); setErrorEnvio(''); setResultado('')
    try {
      const concepto = normalizarConcepto(texto)
      if (!concepto) throw new Error('Escribí un concepto con letras o números.')
      if (estado?.bloquear_espacios && concepto.includes(' ')) throw new Error('Escribí una sola palabra, sin espacios.')
      const clave = `nube-participante:${acceso}`
      let participante = localStorage.getItem(clave)
      if (!participante) { participante = crypto.randomUUID(); localStorage.setItem(clave, participante) }
      await rpc('nube_enviar', { p_acceso: acceso, p_participante: participante, p_texto: concepto })
      setTexto(''); setResultado('¡Tu concepto fue enviado!')
    } catch (err) { setErrorEnvio(mensaje(err)) } finally { setBusy(false) }
  }
  const abierta = estado?.abierta && (!estado.finaliza || Date.parse(estado.finaliza) > ahora)
  return <main class="flex min-h-screen items-center justify-center bg-gradient-to-br from-sky-50 via-white to-violet-50 p-4">
    <section class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-9">
      <p class="text-xs font-bold uppercase tracking-[0.2em] text-sky-600">DataEscuela · Nube de conceptos</p>
      <h1 class="mt-4 break-words text-2xl font-bold text-slate-900">{estado?.consigna || 'Participá de la pizarra'}</h1>
      {error && <div class="mt-5"><Alert tone="error">{error}</Alert></div>}
      {errorEnvio && <div class="mt-5"><Alert tone="error">{errorEnvio}</Alert></div>}
      {resultado && <div class="mt-5"><Alert tone="success">{resultado}</Alert></div>}
      {!estado && !error && <Spinner />}
      {estado && (abierta ? <form class="mt-6 space-y-4" onSubmit={enviar}>
        <p class="text-sm text-slate-500">{tiempo(estado.finaliza, ahora)} · {estado.multiples ? 'Podés enviar varios conceptos diferentes.' : 'Podés enviar un concepto.'}</p>
        <Lbl label="Tu concepto"><input class={`${FIELD} uppercase`} value={texto} onInput={(e) => {
          const valor = e.currentTarget.value
          setResultado('')
          if (estado.bloquear_espacios && /\s/u.test(valor) && !/\s/u.test(texto)) {
            e.currentTarget.value = texto
            setErrorEnvio('Escribí una sola palabra, sin espacios.')
            return
          }
          setTexto(valor); setErrorEnvio('')
        }} onBlur={() => {
          const normalizado = normalizarConcepto(texto)
          if (texto.trim() && !normalizado) setErrorEnvio('Escribí un concepto con letras o números.')
          setTexto(normalizado)
        }} maxLength={60} required disabled={busy} placeholder="Escribí tu respuesta" /></Lbl>
        <p class="text-sm text-slate-500">{estado.bloquear_espacios && 'Solo se permite una palabra sin espacios. '}Se guardará en mayúsculas, sin tildes ni símbolos; se conserva la Ñ.</p>
        <button class={`${BTN_PRIMARY} w-full`} disabled={busy || !texto.trim()}><Icon name="send" />{busy ? 'Enviando…' : 'Enviar concepto'}</button>
      </form> : <p class="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">La pizarra no está recibiendo palabras en este momento.</p>)}
    </section>
  </main>
}
