import { useState } from 'preact/hooks'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAsync, useDebounced } from '../lib/hooks'
import { ROLE_LABELS, ROLES, type Role } from '../modules'
import { Alert, Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, FIELD, Lbl, Modal, PAGE_SIZE, PageHeader, Pager, RowMenu, Spinner, Toggle, confirmar, toast } from '../ui/kit'

interface Row { id: string; login: string; name: string; role: Role; active: boolean; must_change: boolean; email: string | null; permiso_avanzado: boolean; total: number }

/** Un único módulo para admin (todos los roles) y distrital (solo cuentas distritales). */
export function Usuarios() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const roles = admin ? ROLES : (['distrital'] as const)
  const [q, setQ] = useState('')
  const [rol, setRol] = useState('')
  const [estado, setEstado] = useState('')
  const [page, setPage] = useState(1)
  const [edit, setEdit] = useState<Row | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const dq = useDebounced(q)

  const { data, loading, error, reload } = useAsync(async () => {
    const { data, error } = await supabase.rpc('usuarios_listar', { q: dq, rol, estado, lim: PAGE_SIZE, off: (page - 1) * PAGE_SIZE })
    if (error) throw error
    return data as Row[]
  }, [dq, rol, estado, page])

  const rows = data ?? []
  const total = rows[0]?.total ?? 0
  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const { error } = await fn()
    if (error) toast.error(error.message)
    else { toast.ok(ok); reload() }
  }
  const reset = async (u: Row) => {
    if (await confirmar('Restablecer contraseña', { text: `Se restablecerá la contraseña de ${u.name}. No se enviará correo automáticamente. Para definir su contraseña, el destinatario necesita un correo registrado y debe solicitar su enlace individual mediante «¿Olvidaste tu contraseña?» en la pantalla de ingreso.`, ok: 'Restablecer' }))
      act(() => supabase.rpc('usuario_reset', { p_id: u.id }), 'Contraseña restablecida')
  }
  const activo = async (u: Row) => {
    if (u.active && !(await confirmar('Bloquear usuario', { text: `${u.name} no podrá ingresar.`, ok: 'Bloquear', danger: true }))) return
    act(() => supabase.rpc('usuario_activo', { p_id: u.id, p_activo: !u.active }), u.active ? 'Usuario bloqueado' : 'Usuario desbloqueado')
  }
  const eliminar = async (u: Row) => {
    if (await confirmar('Eliminar usuario', { text: `Se elimina la cuenta de ${u.name}. Esta acción no se puede deshacer.`, ok: 'Eliminar', danger: true }))
      act(() => supabase.rpc('usuario_eliminar', { p_id: u.id }), 'Usuario eliminado')
  }
  const menu = (u: Row) => [
    { label: 'Editar', onClick: () => setEdit(u) },
    { label: 'Restablecer contraseña', onClick: () => reset(u) },
    { label: u.active ? 'Bloquear' : 'Desbloquear', onClick: () => activo(u), danger: u.active, hidden: u.id === user?.id },
    { label: 'Eliminar', onClick: () => eliminar(u), danger: true, hidden: u.id === user?.id },
  ]
  const estadoBadges = (u: Row) => (
    <span class="inline-flex flex-wrap gap-1">
      <Badge tone={u.active ? 'green' : 'red'}>{u.active ? 'Activo' : 'Bloqueado'}</Badge>
      {u.must_change && <Badge tone="amber">Clave pendiente</Badge>}
      {u.role === 'distrital' && u.permiso_avanzado && <Badge tone="blue">Permiso avanzado</Badge>}
    </span>
  )
  const setF = (f: () => void) => { f(); setPage(1) }

  return (
    <>
      <PageHeader title="Usuarios" subtitle={admin ? 'Todas las cuentas de la aplicación' : 'Cuentas del rol distrital'}
        actions={<button class={BTN_PRIMARY} onClick={() => setNuevo(true)}>Nuevo usuario</button>} />
      <div class={`grid gap-2 ${roles.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <input type="search" class={FIELD} placeholder="Nombre, CUE o CUIL" value={q} onInput={(e) => setF(() => setQ(e.currentTarget.value))} aria-label="Buscar" />
        {roles.length > 1 && (
          <select class={FIELD} value={rol} onChange={(e) => setF(() => setRol(e.currentTarget.value))} aria-label="Rol">
            <option value="">Todos los roles</option>
            {roles.map((r) => <option value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        )}
        <select class={FIELD} value={estado} onChange={(e) => setF(() => setEstado(e.currentTarget.value))} aria-label="Estado">
          <option value="">Estado: todos</option><option value="act">Activos</option><option value="blk">Bloqueados</option>
        </select>
      </div>
      <Card class="mt-3">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data ? <Spinner /> : rows.length === 0 ? <EmptyState title="Sin resultados" text="Probá con otros filtros." /> : (
          <>
            <div class="-m-4 hidden overflow-x-auto md:block">
              <table class="w-full text-left text-sm">
                <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500"><tr><th class="px-3 py-2">Nombre</th><th class="px-3 py-2">Usuario</th><th class="px-3 py-2">Rol</th><th class="px-3 py-2">Estado</th><th class="w-12 px-3 py-2" /></tr></thead>
                <tbody class="divide-y divide-slate-100">
                  {rows.map((u) => (
                    <tr key={u.id} class="hover:bg-slate-50">
                      <td class="px-3 py-2.5 font-medium text-slate-900">{u.name}</td>
                      <td class="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{u.login}</td>
                      <td class="px-3 py-2.5 text-xs">{ROLE_LABELS[u.role]}</td>
                      <td class="px-3 py-2.5">{estadoBadges(u)}</td>
                      <td class="px-3 py-2.5"><RowMenu items={menu(u)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul class="-my-4 divide-y divide-slate-200 md:hidden">
              {rows.map((u) => (
                <li key={u.id} class="space-y-1.5 py-3">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0"><p class="font-semibold">{u.name}</p><p class="font-mono text-xs text-slate-500">{u.login} · {ROLE_LABELS[u.role]}</p></div>
                    <RowMenu items={menu(u)} />
                  </div>
                  {estadoBadges(u)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <Pager page={page} total={Number(total)} onPage={setPage} />
      {edit && <EditarUsuario u={edit} propio={edit.id === user?.id} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
      {nuevo && <NuevoUsuario roles={roles.filter((r) => r !== 'eav' && r !== 'eoe')} onClose={() => setNuevo(false)} onDone={() => { setNuevo(false); reload() }} />}
    </>
  )
}

function EditarUsuario({ u, propio, onClose, onDone }: { u: Row; propio: boolean; onClose(): void; onDone(): void }) {
  const [name, setName] = useState(u.name)
  const [login, setLogin] = useState(u.login)
  const [email, setEmail] = useState(u.email ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [permiso, setPermiso] = useState(u.permiso_avanzado)
  const [busy, setBusy] = useState(false)
  const submit = async (e: Event) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('usuario_editar', { p_id: u.id, p_name: name, p_login: login, p_email: email })
    if (error) { setBusy(false); setErr(error.message); return }
    if (u.role === 'distrital' && !propio && permiso !== u.permiso_avanzado) {
      const resultado = await supabase.rpc('usuario_permiso_avanzado', { p_id: u.id, p_valor: permiso })
      if (resultado.error) { setBusy(false); setErr(`Datos actualizados, pero no se pudo modificar el permiso: ${resultado.error.message}`); return }
    }
    setBusy(false); toast.ok('Usuario actualizado'); onDone()
  }
  return (
    <Modal title="Editar usuario" onClose={onClose}>
      <form onSubmit={submit} class="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <Lbl label="Nombre"><input class={FIELD} value={name} onInput={(e) => setName(e.currentTarget.value)} required maxLength={200} /></Lbl>
        <Lbl label="Usuario (CUE, CUIL o correo)"><input class={FIELD} value={login} onInput={(e) => setLogin(e.currentTarget.value)} required maxLength={120} /></Lbl>
        <Lbl label="Correo de recuperación"><input class={FIELD} type="email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} maxLength={254} autocomplete="email" /></Lbl>
        {u.role === 'distrital' && <div><Toggle label="Permiso avanzado" checked={permiso} disabled={propio || busy} onChange={setPermiso} />{propio && <p class="mt-1 text-xs text-slate-500">No podés modificar tu propio permiso.</p>}</div>}
        <p class="text-xs text-slate-500">Para escuelas e inspectores se prioriza el correo de su ficha; este correo sirve como alternativa y es el principal para los demás roles.</p>
        <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} disabled={busy} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
      </form>
    </Modal>
  )
}

function NuevoUsuario({ roles, onClose, onDone }: { roles: readonly Role[]; onClose(): void; onDone(): void }) {
  const [f, setF] = useState({ name: '', login: '', role: roles.length === 1 ? roles[0] : 'escolar', email: '' })
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: Event) => {
    e.preventDefault()
    const { error } = await supabase.rpc('usuario_crear', { p_name: f.name, p_login: f.login, p_role: f.role, p_pass: null, p_email: f.email })
    if (error) setErr(error.message)
    else { toast.ok('Usuario creado'); onDone() }
  }
  const set = (k: string) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value })
  return (
    <Modal title="Nuevo usuario" onClose={onClose}>
      <form onSubmit={submit} class="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <Lbl label="Nombre"><input class={FIELD} value={f.name} onInput={set('name')} required /></Lbl>
        <Lbl label="Usuario (CUE, CUIL o correo)"><input class={FIELD} value={f.login} onInput={set('login')} required /></Lbl>
        <Lbl label="Rol"><select class={FIELD} value={f.role} onChange={set('role')}>{roles.map((r) => <option value={r}>{ROLE_LABELS[r]}</option>)}</select></Lbl>
        <Lbl label="Correo de recuperación"><input class={FIELD} type="email" value={f.email} onInput={set('email')} required maxLength={254} autocomplete="email" /></Lbl>
        <p class="text-xs text-slate-500">Se asignará una contraseña aleatoria desconocida y no se enviará correo automáticamente. Para definir su contraseña, el destinatario debe solicitar su enlace individual mediante «¿Olvidaste tu contraseña?» en la pantalla de ingreso, usando el correo registrado para recibirlo.</p>
        <div class="flex justify-end gap-2"><button type="button" class={BTN_SECONDARY} onClick={onClose}>Cancelar</button><button class={BTN_PRIMARY}>Crear</button></div>
      </form>
    </Modal>
  )
}
