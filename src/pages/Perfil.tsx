import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { ROLE_LABELS } from '../modules'
import { Alert, BTN_PRIMARY, Card, FIELD, Lbl, PageHeader, toast } from '../ui/kit'

export function Perfil() {
  const { user, refresh } = useAuth()
  const [f, setF] = useState({ name: user?.name ?? '', email: user?.email ?? '', telefono: user?.telefono ?? '', cargo: user?.cargo ?? '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [clave, setClave] = useState('')
  const [repetirClave, setRepetirClave] = useState('')
  const [errorClave, setErrorClave] = useState<string | null>(null)
  const [guardandoClave, setGuardandoClave] = useState(false)
  const editable = user?.role === 'distrital' && !user.simulador
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })

  const submit = async (e: Event) => {
    e.preventDefault()
    if (!editable) return
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('perfil_actualizar', { p_name: f.name, p_email: f.email, p_telefono: f.telefono, p_cargo: f.cargo })
    setBusy(false)
    if (error) return setErr(error.message)
    await refresh(); toast.ok('Perfil actualizado')
  }

  const cambiarClave = async (e: Event) => {
    e.preventDefault()
    setErrorClave(null)
    if (!user || user.simulador) return setErrorClave('No se puede cambiar la contraseña durante un ingreso simulado.')
    if (clave.length < 8) return setErrorClave('La contraseña debe tener al menos 8 caracteres')
    if (clave === '12345678') return setErrorClave('Elegí una contraseña distinta de la inicial')
    if (clave !== repetirClave) return setErrorClave('Las contraseñas no coinciden')
    setGuardandoClave(true)
    try {
      const { data, error } = await supabase.auth.getUser()
      if (error || !data.user || data.user.id !== user.id) {
        setErrorClave('No se pudo verificar tu cuenta. Volvé a iniciar sesión.')
        return
      }
      const resultado = await supabase.auth.updateUser({ password: clave })
      if (resultado.error) {
        setErrorClave(resultado.error.message)
        return
      }
      setClave(''); setRepetirClave('')
      toast.ok('Contraseña actualizada')
    } catch (error) {
      setErrorClave(error instanceof Error ? error.message : 'No se pudo cambiar la contraseña.')
    } finally {
      setGuardandoClave(false)
    }
  }

  return (
    <>
      <PageHeader title="Mi perfil" subtitle={editable ? 'Tus datos personales. El correo se usa para recuperar el acceso a tu cuenta.' : 'Datos de tu cuenta.'} />
      <Card class="max-w-2xl">
        <form onSubmit={submit} class="space-y-4">
          {err && <Alert tone="error">{err}</Alert>}
          <div class="grid gap-3 sm:grid-cols-2">
            <Lbl label="Apellido y nombre"><input class={FIELD} value={f.name} onInput={set('name')} required maxLength={200} disabled={!editable} /></Lbl>
            <Lbl label="Usuario de acceso"><input class={FIELD} value={user?.login ?? ''} disabled /></Lbl>
            {editable && <>
              <Lbl label="Correo electrónico"><input class={FIELD} type="email" value={f.email} onInput={set('email')} maxLength={254} autocomplete="email" /></Lbl>
              <Lbl label="Teléfono"><input class={FIELD} type="tel" value={f.telefono} onInput={set('telefono')} maxLength={40} /></Lbl>
              <Lbl label="Cargo o función"><input class={FIELD} value={f.cargo} onInput={set('cargo')} maxLength={120} /></Lbl>
            </>}
            <Lbl label="Rol"><input class={FIELD} value={user ? ROLE_LABELS[user.role] : ''} disabled /></Lbl>
          </div>
          {editable && <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></div>}
        </form>
      </Card>
      <Card class="mt-4 max-w-2xl" title="Cambiar contraseña">
        {user?.simulador ? <Alert tone="info">Para cambiar tu contraseña, primero salí del ingreso simulado.</Alert> :
          <form onSubmit={cambiarClave} class="space-y-4">
            {errorClave && <Alert tone="error">{errorClave}</Alert>}
            <Lbl label="Nueva contraseña"><input class={FIELD} type="password" value={clave} onInput={(e) => setClave(e.currentTarget.value)} autocomplete="new-password" minLength={8} required /></Lbl>
            <Lbl label="Repetir contraseña"><input class={FIELD} type="password" value={repetirClave} onInput={(e) => setRepetirClave(e.currentTarget.value)} autocomplete="new-password" minLength={8} required /></Lbl>
            <div class="flex justify-end"><button class={BTN_PRIMARY} disabled={guardandoClave}>{guardandoClave ? 'Guardando…' : 'Cambiar contraseña'}</button></div>
          </form>}
      </Card>
    </>
  )
}
