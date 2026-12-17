export const ROLES = ['admin', 'regional', 'distrital', 'areal', 'escolar', 'eav', 'eoe'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrador',
  regional: 'Regional',
  distrital: 'Distrital',
  areal: 'Areal',
  escolar: 'Escolar',
  eav: 'Escuela de Verano',
  eoe: 'Equipo de Orientación',
}

export const BRAND = { name: 'DataEscuela v2', org: 'Jefatura Distrital 3 - La Matanza' } as const

export type IconName = 'home' | 'users' | 'school' | 'map' | 'chart' | 'building' | 'settings' | 'bell' | 'mail' | 'chat' | 'search' | 'check' | 'alert' | 'shield' | 'transfer' | 'login' | 'route' | 'list' | 'clock' | 'book' | 'layers' | 'clipboard' | 'org' | 'bus' | 'calendar' | 'sun'

export interface AppModule {
  id: string
  label: string
  /** Ruta del router (hash): #/path */
  path: string
  icon: IconName
  roles: readonly Role[]
  /** Mostrar en la barra inferior móvil */
  primary?: boolean
  /** Solo se llega desde el menú de usuario (no aparece en el menú lateral ni en Inicio) */
  userMenu?: boolean
}

// Registro único de módulos. Agregar un módulo = una línea aquí + su página en src/pages/registry.ts
export const MODULES: readonly AppModule[] = [
  { id: 'inicio', label: 'Home', path: '/', icon: 'home', roles: ROLES, primary: true },
  { id: 'mensajes', label: 'Mensajes', path: '/mensajes', icon: 'mail', roles: ['admin', 'escolar', 'areal', 'distrital', 'regional', 'eav', 'eoe'] },
  { id: 'articulacion', label: 'Articulación', path: '/articulacion', icon: 'transfer', roles: ['escolar', 'eoe'], primary: true },
  { id: 'pin-validacion', label: 'PIN de Validación', path: '/pin-validacion', icon: 'shield', roles: ['eoe', 'distrital'] },
  { id: 'legajo-digital', label: 'Legajo Digital', path: '/legajo-digital', icon: 'clipboard', roles: ['eoe'], primary: true },
  { id: 'buscar-trayectoria', label: 'Buscar Trayectoria', path: '/buscar-trayectoria', icon: 'search', roles: ['eoe'], primary: true },
  { id: 'areal', label: 'Articulación', path: '/areal', icon: 'transfer', roles: ['areal'], primary: true },
  { id: 'matricula-areal', label: 'Matrícula', path: '/matricula-areal', icon: 'chart', roles: ['areal'], primary: true },
  { id: 'estadistica', label: 'Estadística', path: '/estadistica', icon: 'chart', roles: ['escolar', 'areal', 'distrital'], primary: true },
  { id: 'distrito', label: 'Articulación', path: '/distrito', icon: 'transfer', roles: ['distrital'], primary: true },
  { id: 'region', label: 'Región', path: '/region', icon: 'chart', roles: ['regional'], primary: true },
  { id: 'simulado', label: 'Ingreso simulado', path: '/simulado', icon: 'login', roles: ['distrital'], primary: true },
  { id: 'usuarios-distrito', label: 'Usuarios', path: '/usuarios-distrito', icon: 'users', roles: ['distrital'], primary: true },
  { id: 'feriados', label: 'Feriados', path: '/feriados', icon: 'calendar', roles: ['distrital'] },
  { id: 'mensaje-inicio', label: 'Mensaje de Inicio', path: '/mensaje-inicio', icon: 'bell', roles: ['distrital'] },
  { id: 'generador-qr', label: 'Generador de QR', path: '/generador-qr', icon: 'layers', roles: ['distrital'] },
  { id: 'editor-pdf', label: 'Editor de PDF', path: '/editor-pdf', icon: 'clipboard', roles: ['distrital'] },
  { id: 'nube-conceptos', label: 'Nube de Conceptos', path: '/nube-conceptos', icon: 'chat', roles: ['distrital', 'areal'] },
  { id: 'configuracion', label: 'Configuración', path: '/configuracion', icon: 'settings', roles: ['distrital'] },
  { id: 'acreditacion', label: 'Acreditación', path: '/acreditacion', icon: 'check', roles: ['distrital', 'areal', 'escolar'] },
  { id: 'mapa-escolar', label: 'Recursero', path: '/mapa-escolar', icon: 'map', roles: ROLES },
  { id: 'escuelas', label: 'Escuelas', path: '/escuelas', icon: 'building', roles: ['distrital', 'areal'], primary: true },
  { id: 'nudos', label: 'Nudos', path: '/nudos', icon: 'layers', roles: ['distrital', 'areal'] },
  { id: 'circuitos-electorales', label: 'Circuitos Electorales', path: '/circuitos-electorales', icon: 'layers', roles: ['admin', 'distrital', 'areal'] },
  { id: 'fichas', label: 'Fichas de Datos', path: '/fichas', icon: 'clipboard', roles: ['escolar'], primary: true },
  { id: 'incompatibilidad-horaria', label: 'Incompatibilidad Horaria', path: '/incompatibilidad-horaria', icon: 'shield', roles: ['escolar', 'eoe'] },
  { id: 'planes', label: 'Planes de Estudio', path: '/planes', icon: 'book', roles: ['admin'], primary: true },
  { id: 'turnos', label: 'Turnos', path: '/turnos', icon: 'clock', roles: ['admin'], primary: true },
  { id: 'inspectores', label: 'Inspectores', path: '/inspectores', icon: 'shield', roles: ['distrital'], primary: false },
  { id: 'disposiciones', label: 'Disposiciones', path: '/disposiciones', icon: 'clipboard', roles: ['distrital', 'areal', 'escolar'] },
  { id: 'agrupamientos', label: 'Agrupamiento de Matrículas', path: '/agrupamientos', icon: 'layers', roles: ['admin'], primary: false },
  { id: 'planta', label: 'Mi Planta', path: '/planta', icon: 'org', roles: ['escolar'], primary: true },
  { id: 'matricula', label: 'Matrícula', path: '/matricula', icon: 'chart', roles: ['escolar'], primary: true },
  { id: 'plantas', label: 'Plantas', path: '/plantas', icon: 'org', roles: ['distrital'], primary: true },
  { id: 'matriculas', label: 'Matrícula', path: '/matriculas', icon: 'chart', roles: ['distrital'], primary: true },
  { id: 'matricula-historica', label: 'Matrícula', path: '/matricula-historica', icon: 'chart', roles: ['admin', 'regional', 'eav', 'eoe'] },
  { id: 'usuarios', label: 'Usuarios', path: '/usuarios', icon: 'users', roles: ['admin'], primary: true },
  { id: 'salidas', label: 'Salida Educativa', path: '/salidas', icon: 'bus', roles: ['escolar'], primary: true },
  { id: 'contingencias', label: 'Contingencias', path: '/contingencias', icon: 'alert', roles: ['escolar', 'areal', 'distrital'] },
  { id: 'eventos-escolares', label: 'Eventos Escolares', path: '/eventos-escolares', icon: 'calendar', roles: ['escolar', 'areal', 'distrital'] },
  { id: 'mis-proyectos', label: 'Mis Proyectos', path: '/mis-proyectos', icon: 'book', roles: ['escolar', 'areal'] },
  { id: 'proyectos-escolares', label: 'Proyectos Escolares', path: '/proyectos-escolares', icon: 'book', roles: ['areal', 'distrital', 'eoe'] },
  { id: 'proyectos-areales', label: 'Proyectos Areales', path: '/proyectos-areales', icon: 'book', roles: ['distrital'] },
  { id: 'salidas-distrito', label: 'Salida Educativa', path: '/salidas-distrito', icon: 'bus', roles: ['distrital'], primary: true },
  { id: 'salidas-areal', label: 'Salida Educativa', path: '/salidas-areal', icon: 'bus', roles: ['areal'], primary: true },
  { id: 'agenda-areal', label: 'Agenda Anticipada', path: '/agenda-areal', icon: 'calendar', roles: ['areal'], primary: true },
  { id: 'agenda-distrito', label: 'Agenda Anticipada', path: '/agenda-distrito', icon: 'calendar', roles: ['distrital'], primary: true },
  { id: 'agenda-supervision-distrito', label: 'Supervisión de Agendas', path: '/agenda-supervision-distrito', icon: 'calendar', roles: ['distrital'] },
  { id: 'agenda-directiva', label: 'Agenda Directiva', path: '/agenda-directiva', icon: 'calendar', roles: ['escolar'] },
  { id: 'agenda-eoe', label: 'Agenda EOE', path: '/agenda-eoe', icon: 'calendar', roles: ['eoe'] },
  { id: 'agenda-eoes', label: 'Agenda de EOE', path: '/agenda-eoes', icon: 'calendar', roles: ['areal'] },
  { id: 'agenda-directivos', label: 'Agenda de Directivos', path: '/agenda-directivos', icon: 'calendar', roles: ['areal'] },
  { id: 'labores', label: 'Labores', path: '/labores', icon: 'clipboard', roles: ['areal'], primary: true },
  { id: 'mis-actas', label: 'Mis Actas', path: '/mis-actas', icon: 'clipboard', roles: ['areal'] },
  { id: 'supervision-actas', label: 'Supervisión de Actas', path: '/supervision-actas', icon: 'clipboard', roles: ['distrital'] },
  { id: 'labores-distrito', label: 'Labores', path: '/labores-distrito', icon: 'clipboard', roles: ['distrital'], primary: true },
  { id: 'eav', label: 'Escuela de Verano', path: '/eav', icon: 'sun', roles: ['distrital'], primary: true },
  { id: 'eav-escolar', label: 'Escuela de Verano', path: '/eav-escolar', icon: 'sun', roles: ['escolar'], primary: true },
  { id: 'ayuda-escolar', label: 'Ayuda', path: '/ayuda-escolar', icon: 'book', roles: ['escolar'] },
  { id: 'ayuda-distrital', label: 'Administrar ayuda', path: '/ayuda-distrital', icon: 'book', roles: ['distrital'] },
  { id: 'reportes-error', label: 'Reportes de Error', path: '/reportes-error', icon: 'alert', roles: ['distrital'] },
  { id: 'perfil', label: 'Mi perfil', path: '/perfil', icon: 'users', roles: ROLES, userMenu: true },
]

export const canAccess = (m: AppModule, role: Role) => m.roles.includes(role)
export const modulesFor = (role: Role) => MODULES.filter((m) => canAccess(m, role) && !m.userMenu)

const SISTEMA_DISTRITAL = new Set(['simulado', 'usuarios-distrito', 'configuracion', 'feriados', 'mensaje-inicio', 'ayuda-distrital', 'reportes-error'])
const SOLO_PSICOLOGIA = new Set(['agenda-eoes'])
type UsuarioModulos = { role: Role; permiso_avanzado?: boolean; psicologia?: boolean }
export const canAccessUser = (m: AppModule, user: UsuarioModulos) =>
  canAccess(m, user.role) && (user.role !== 'distrital' || !SISTEMA_DISTRITAL.has(m.id) || user.permiso_avanzado === true)
  && (!SOLO_PSICOLOGIA.has(m.id) || user.psicologia === true)
export const modulesForUser = (user: UsuarioModulos) =>
  MODULES.filter((m) => !m.userMenu && canAccessUser(m, user))
