import type { AppModule } from '../modules'
import type { IconKey } from './Icon'

type Apariencia = { icon: IconKey; claro: string; oscuro: string }
const estilo = (icon: IconKey, claro: string, oscuro: string): Apariencia => ({ icon, claro, oscuro })

const inicio = estilo('home', '#0369a1', '#7dd3fc')
const mensajes = estilo('mail', '#0f766e', '#5eead4')
const articulacion = estilo('transfer', '#6d28d9', '#c4b5fd')
const matricula = estilo('id-card', '#1e3a8a', '#b4c8fa')
const salidas = estilo('bus', '#b45309', '#fbbf24')
const agenda = estilo('calendar-clock', '#6b5b00', '#fef08a')
const labores = estilo('clipboard-check', '#a21c50', '#fbcfe8')
const verano = estilo('sun', '#92400e', '#fde68a')

export const ESTILOS_MODULOS: Record<string, Apariencia> = {
  inicio, mensajes, articulacion, areal: articulacion, distrito: articulacion,
  'matricula-areal': matricula, matricula, matriculas: matricula,
  estadistica: estilo('chart-bars', '#be185d', '#f9a8d4'),
  region: estilo('route', '#4d7c0f', '#bef264'),
  simulado: estilo('login', '#9a3412', '#fed7aa'),
  'usuarios-distrito': estilo('user-settings', '#4338ca', '#a5b4fc'),
  configuracion: estilo('sliders', '#475569', '#cbd5e1'),
  acreditacion: estilo('check', '#047857', '#6ee7b7'),
  'mapa-escolar': estilo('map', '#0e7490', '#67e8f9'),
  escuelas: estilo('school', '#7c3aed', '#ddd6fe'),
  nudos: estilo('network', '#a21caf', '#f0abfc'),
  'circuitos-electorales': estilo('flag', '#b91c1c', '#fca5a5'),
  fichas: estilo('list', '#a16207', '#fde047'),
  planes: estilo('book', '#155e75', '#a5f3fc'),
  turnos: estilo('clock', '#b45309', '#fbbf24'),
  inspectores: estilo('users', '#4d7c0f', '#bef264'),
  disposiciones: estilo('document-seal', '#7e22ce', '#d8b4fe'),
  agrupamientos: estilo('layers', '#9d174d', '#f9a8d4'),
  planta: estilo('org', '#15803d', '#86efac'),
  plantas: estilo('org', '#15803d', '#86efac'),
  usuarios: estilo('users', '#4338ca', '#a5b4fc'),
  salidas, 'salidas-areal': salidas, 'salidas-distrito': salidas,
  contingencias: estilo('alert', '#c2410c', '#fdba74'),
  'eventos-escolares': estilo('calendar', '#7c5e10', '#fef9c3'),
  'mis-proyectos': estilo('book', '#9f1239', '#fda4af'),
  'proyectos-escolares': estilo('books', '#115e59', '#99f6e4'),
  'proyectos-areales': estilo('folder-star', '#78350f', '#fcd34d'),
  'agenda-areal': agenda, 'agenda-distrito': agenda,
  'agenda-supervision-distrito': estilo('search', '#0c4a6e', '#a8e0f5'),
  labores, 'labores-distrito': labores,
  'mis-actas': estilo('document-search', '#155e75', '#a5f3fc'),
  'supervision-actas': estilo('document-search', '#185277', '#a8dafa'),
  eav: verano, 'eav-escolar': verano,
  'ayuda-escolar': estilo('help', '#075985', '#bae6fd'),
  'ayuda-distrital': estilo('help', '#075985', '#bae6fd'),
  'pin-validacion': estilo('lock', '#854d0e', '#fdc7a0'),
  'editor-pdf': estilo('edit', '#86198f', '#f5c2fa'),
  'nube-conceptos': estilo('chat', '#7b1e63', '#f9b9e4'),
  'generador-qr': estilo('external', '#164e63', '#8fe9f2'),
  feriados: estilo('star', '#a16207', '#fcd5a5'),
  'mensaje-inicio': estilo('bell', '#0f5132', '#a3e0c0'),
  'agenda-directivos': estilo('eye', '#1f6f5c', '#86efd0'),
  'agenda-directiva': estilo('clipboard', '#1e40af', '#bfdbfe'),
  'agenda-eoe': estilo('clipboard', '#1e40af', '#bfdbfe'),
  'incompatibilidad-horaria': estilo('ban', '#9a3412', '#fbb6a0'),
  'legajo-digital': estilo('note', '#5b21b6', '#e0d4fe'),
  'buscar-trayectoria': estilo('search', '#be185d', '#fbcfe8'),
  'reportes-error': estilo('bug', '#8b2332', '#fda4b2'),
}

export const ESTILOS_CATEGORIAS: Record<string, Apariencia> = {
  escuelas: estilo('building', '#9d174d', '#fbc2da'),
  inspectores: estilo('shield', '#3f6212', '#d9f99d'),
  estadistica: estilo('chart', '#be123c', '#fecdd3'),
  utilidades: estilo('grid', '#0f4c81', '#bfdbfe'),
  sistema: estilo('settings', '#57534e', '#d6d3d1'),
}
export const ESTILO_TEMA = estilo('theme', '#6b21a8', '#e9d5ff')

export const estiloModulo = (modulo: AppModule): Apariencia =>
  ESTILOS_MODULOS[modulo.id] ?? estilo(modulo.icon, '#475569', '#cbd5e1')
