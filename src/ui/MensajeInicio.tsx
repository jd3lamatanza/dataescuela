import { useAsync } from '../lib/hooks'
import { mensajeVigente } from '../lib/mensajeInicio'
import { Icon } from './Icon'

export const CLASE_MENSAJE = 'space-y-2 text-sm leading-6 text-slate-700 [&_a]:text-sky-700 [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5'

/** Card del Home: aparece solo si el distrito configuró un mensaje vigente para el rol. */
export function MensajeInicio() {
  const { data } = useAsync(mensajeVigente)
  if (!data) return null
  return (
    <section aria-label="Mensaje de inicio" class="mb-4 rounded-lg border border-sky-200 bg-sky-50 p-4 shadow-sm">
      <h2 class="mb-2 flex items-center gap-2 font-semibold text-sky-900"><Icon name="bell" class="size-5" />{data.titulo}</h2>
      <div class={CLASE_MENSAJE} dangerouslySetInnerHTML={{ __html: data.cuerpo }} />
    </section>
  )
}
