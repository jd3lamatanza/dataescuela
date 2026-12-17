import type { ComponentType } from 'preact'
import { Alert, EmptyState, PageHeader } from '../ui/kit'
import { Inicio } from './Inicio'
import { Usuarios } from './Usuarios'
import { Simulado } from './Simulado'
import { Turnos } from './Turnos'
import { Feriados } from './Feriados'
import { GeneradorQr } from './GeneradorQr'
import { PdfHerramientas } from './PdfHerramientas'
import { NubeConceptos } from './NubeConceptos'
import { MensajeInicioConfig } from './MensajeInicio'
import { AgendaSupervisionDistrital } from './AgendaSupervisionDistrital'
import { Inspectores } from './Inspectores'
import { Perfil } from './Perfil'
import { Agenda } from './Agenda'
import { AgendaEquipo } from './AgendaEquipo'
import { AgendaSupervision } from './AgendaSupervision'
import { Salidas } from './Salidas'
import { Contingencias } from './Contingencias'
import { EventosEscolares } from './EventosEscolares'
import { MisProyectos } from './MisProyectos'
import { ProyectosAreales } from './ProyectosAreales'
import { useAuth } from '../lib/auth'
import { Labores } from './Labores'
import { EscuelaVerano } from './EscuelaVerano'
import { EscuelaVeranoEscolar } from './EscuelaVeranoEscolar'
import { Planes } from './Planes'
import { Agrupamientos } from './Agrupamientos'
import { Escuelas } from './Escuelas'
import { Fichas } from './Fichas'
import { Planta, Plantas } from './Planta'
import { Matricula } from './matricula/Escolar'
import { Matriculas } from './matricula/Distrital'
import { ArticulacionEscolar } from './articulacion/Escolar'
import { ArticulacionSupervision } from './articulacion/Supervision'
import { MatriculasAreal } from './matricula/Areal'
import { MatriculaHistorica } from './matricula/DataEscuela1'
import { Estadistica } from './Estadistica'
import { Configuracion } from './Configuracion'
import { Mensajes } from './Mensajes'
import { Acreditacion } from './Acreditacion'
import { Recursero } from './Recursero'
import { CircuitosElectorales, Nudos } from './Nudos'
import { Disposiciones } from './Disposiciones'
import { AyudaEscolar } from './AyudaEscolar'
import { AyudaDistrital } from './AyudaDistrital'
import { ReportesError } from './ReportesError'
import { PinValidacion } from './PinValidacion'
import { LegajoDigital } from './LegajoDigital'
import { BuscarTrayectoria } from './BuscarTrayectoria'
import { IncompatibilidadHoraria } from './IncompatibilidadHoraria'
import { MisActas } from './MisActas'
import { SupervisionActas } from './SupervisionActas'

const Pendiente = (titulo: string) => () => (
  <>
    <PageHeader title={titulo} />
    <EmptyState title="Módulo en construcción" text="Se migra en la próxima etapa." />
  </>
)

const MisProyectosPropios = () => {
  const { user } = useAuth()
  return user?.role === 'areal' ? <ProyectosAreales /> : <MisProyectos />
}

const AccesoEoeProtegido = ({ title, Page }: { title: string; Page: ComponentType }) => {
  const { user } = useAuth()
  if (user?.role === 'eoe' && user.simulador) return <>
    <PageHeader title={title} />
    <Alert tone="warning">Por confidencialidad, este módulo solo está disponible al ingresar directamente con la cuenta EOE.</Alert>
  </>
  return <Page />
}

const IncompatibilidadProtegida = () => {
  const { user } = useAuth()
  if (user?.simulador) return <>
    <PageHeader title="Incompatibilidad Horaria" />
    <Alert tone="warning">Por confidencialidad, este módulo solo está disponible al ingresar directamente con la cuenta de tu escuela.</Alert>
  </>
  return <IncompatibilidadHoraria />
}

/** id de módulo (src/modules.ts) → página. Los módulos sin página muestran "en construcción". */
export const PAGES: Record<string, ComponentType> = {
  inicio: Inicio,
  'pin-validacion': () => <AccesoEoeProtegido title="PIN de Validación" Page={PinValidacion} />,
  'legajo-digital': () => <AccesoEoeProtegido title="Legajo Digital" Page={LegajoDigital} />,
  'buscar-trayectoria': () => <AccesoEoeProtegido title="Buscar Trayectoria" Page={BuscarTrayectoria} />,
  usuarios: Usuarios,
  'usuarios-distrito': Usuarios,
  simulado: Simulado,
  turnos: Turnos,
  feriados: Feriados,
  'generador-qr': GeneradorQr,
  'editor-pdf': PdfHerramientas,
  'nube-conceptos': NubeConceptos,
  'mensaje-inicio': MensajeInicioConfig,
  inspectores: Inspectores,
  disposiciones: Disposiciones,
  'ayuda-escolar': AyudaEscolar,
  'ayuda-distrital': AyudaDistrital,
  'reportes-error': ReportesError,
  perfil: Perfil,
  'agenda-areal': Agenda,
  'agenda-directiva': () => <AgendaEquipo ambito="directivo" />,
  'agenda-directivos': () => <AgendaSupervision ambito="directivo" />,
  'agenda-eoe': () => <AgendaEquipo ambito="eoe" />,
  'agenda-eoes': () => <AgendaSupervision ambito="eoe" />,
  'agenda-distrito': Agenda,
  'agenda-supervision-distrito': AgendaSupervisionDistrital,
  labores: Labores,
  'mis-actas': MisActas,
  'supervision-actas': SupervisionActas,
  eav: EscuelaVerano,
  'eav-escolar': EscuelaVeranoEscolar,
  'labores-distrito': Labores,
  salidas: Salidas,
  contingencias: Contingencias,
  'eventos-escolares': EventosEscolares,
  'mis-proyectos': MisProyectosPropios,
  'proyectos-escolares': MisProyectos,
  'proyectos-areales': ProyectosAreales,
  'salidas-distrito': Salidas,
  'salidas-areal': Salidas,
  planes: Planes,
  agrupamientos: Agrupamientos,
  escuelas: Escuelas,
  nudos: Nudos,
  'circuitos-electorales': CircuitosElectorales,
  fichas: Fichas,
  'incompatibilidad-horaria': IncompatibilidadProtegida,
  planta: Planta,
  plantas: Plantas,
  matricula: Matricula,
  matriculas: Matriculas,
  'matricula-areal': MatriculasAreal,
  'matricula-historica': MatriculaHistorica,
  estadistica: Estadistica,
  configuracion: Configuracion,
  mensajes: Mensajes,
  acreditacion: Acreditacion,
  'mapa-escolar': Recursero,
  articulacion: ArticulacionEscolar,
  areal: ArticulacionSupervision,
  distrito: ArticulacionSupervision,
  region: ArticulacionSupervision,
}

export const pageFor = (id: string, label: string): ComponentType => PAGES[id] ?? Pendiente(label)
