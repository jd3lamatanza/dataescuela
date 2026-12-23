import { useEffect, useRef } from 'preact/hooks'

export function PinJefatura({ label = 'PIN de Jefatura', value, onChange, autoFocus = false }: { label?: string; value: string; onChange(value: string): void; autoFocus?: boolean }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => { if (autoFocus) inputs.current[0]?.focus() }, [autoFocus])
  const enfocar = (index: number) => inputs.current[Math.max(0, Math.min(5, index))]?.focus()
  const escribir = (index: number, texto: string) => {
    const digitos = texto.replace(/[^0-9]/g, '')
    if (!digitos) return
    const inicio = Math.min(index, value.length)
    const nuevo = (value.slice(0, inicio) + digitos + value.slice(inicio + digitos.length)).slice(0, 6)
    onChange(nuevo)
    enfocar(Math.min(inicio + digitos.length, 5))
  }
  const borrar = (index: number) => {
    if (index >= value.length) index = value.length - 1
    if (index < 0) return
    onChange(value.slice(0, index) + value.slice(index + 1))
    enfocar(index)
  }
  return <fieldset>
    <legend class="mb-1 text-sm font-medium text-slate-700">{label}</legend>
    <p class="mb-2 text-xs text-slate-500">Ingresá los 6 números.</p>
    <div class="flex max-w-sm gap-1 sm:gap-2">
      {Array.from({ length: 6 }, (_, index) => <input
        key={index}
        ref={(el) => { inputs.current[index] = el }}
        type="text"
        inputMode="numeric"
        autocomplete="off"
        spellcheck={false}
        data-lpignore="true"
        data-1p-ignore
        aria-label={`${label}, dígito ${index + 1} de 6`}
        class="min-h-11 w-0 min-w-0 flex-1 rounded-md border border-slate-300 bg-white text-center text-lg text-slate-900 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        maxLength={1}
        required
        value={index < value.length ? '•' : ''}
        onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => {
          const texto = e.currentTarget.value
          e.currentTarget.value = index < value.length ? '•' : ''
          escribir(index, texto)
        }}
        onPaste={(e) => { if (e.clipboardData) { e.preventDefault(); escribir(index, e.clipboardData.getData('text')) } }}
        onKeyDown={(e) => {
          if (e.key === 'Backspace') { e.preventDefault(); borrar(index) }
          else if (e.key === 'Delete') { e.preventDefault(); if (index < value.length) borrar(index) }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); enfocar(index - 1) }
          else if (e.key === 'ArrowRight') { e.preventDefault(); enfocar(index + 1) }
        }}
      />)}
    </div>
  </fieldset>
}
