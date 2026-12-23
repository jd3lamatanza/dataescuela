import { useState } from 'preact/hooks'
import { Alert, BTN_PRIMARY, BTN_SECONDARY, Modal } from './kit'
import { PinJefatura } from './PinJefatura'

export function ValidarPinJefatura({ onClose, onSubmit }: { onClose(): void; onSubmit(pin: string): Promise<void> }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [intento, setIntento] = useState(0)
  const validar = async (e: Event) => {
    e.preventDefault()
    if (!/^[0-9]{6}$/.test(pin)) return setError('Ingresá los 6 números del PIN.')
    setError(''); setBusy(true)
    try { await onSubmit(pin) }
    catch (err) {
      setPin('')
      setIntento((n) => n + 1)
      setError(err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err))
    } finally { setBusy(false) }
  }
  return <Modal title="Validar con PIN de Jefatura" onClose={busy ? () => {} : onClose}>
    <form class="space-y-4" onSubmit={validar} autocomplete="off">
      {error && <Alert tone="error">{error}</Alert>}
      <p class="text-sm text-slate-700">Ingresá el PIN para confirmar la acción.</p>
      <PinJefatura key={intento} value={pin} onChange={setPin} autoFocus />
      <div class="flex justify-end gap-2">
        <button type="button" class={BTN_SECONDARY} disabled={busy} onClick={onClose}>Volver</button>
        <button type="submit" class={BTN_PRIMARY} disabled={busy}>{busy ? 'Validando…' : 'Validar y continuar'}</button>
      </div>
    </form>
  </Modal>
}
