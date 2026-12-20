import type { Stock } from '../bench/stock'
import type { RunSetupControls } from '../flex/display/runSetupPage'
import type { FilePlayback } from '../flex/playback/player.ts'
import type { Assembly, Change, Part, Preset } from '../flex/runtime/assembly'
import type { RunRequirements } from '../flex/runtime/runSetup'
import type { Environment } from '../world/studio'
import type { BenchControls, Tray } from './benchTypes'
import type { InstallOverlay } from './installOverlay'
import type { InstrumentOverlay } from './instrumentOverlay'

export type Menu = {
  stereo: boolean
  phoneVR: import('./phoneVR.ts').PhoneVR
  playback?: FilePlayback
  director?: import('../world/replayDirector.ts').ReplayDirector
  installation?: InstallOverlay | InstrumentOverlay
  settingsPage: 'general' | 'compare' | 'workbench' | 'camera' | 'graphics' | 'replay' | 'about' | null
  captured: boolean
  cursor?: { x: number; y: number }
  wizard: boolean
  environment: Environment
  group?: string
  page: number
  canUndo: boolean
  canRedo: boolean
  switching: boolean
  index: number
  state: Assembly
  stock: Stock
  tray: Tray | null
  selected: string | null
  moving: boolean
  pending: Part | null | undefined
  message: string
  hidden: boolean
  zones: boolean
  busy: boolean
  open: boolean
}
export type Command = BenchControls & {
  readonly deviceBusy: boolean
  readonly protocolActive: boolean
  readonly comparison: RunSetupControls
  canUndoSetup(): boolean
  undoSetup(): Promise<boolean>
  setRunTarget: (target: RunRequirements) => void
  commitInstallation: (command: Change) => Promise<boolean>
  announce: (message: string) => void
  stereo: () => void
  phone: () => void
  capture: () => void
  immersive: () => void
  settings: (page?: 'general' | 'graphics' | 'workbench' | 'camera') => void
  environment: (id: Environment, focusScreen?: boolean) => void
  camera: (i: number) => void
  zones: () => void
  config: (slot: string | null) => void
  preset: (s: Preset) => void
  history: (op: 'undo' | 'redo') => void
  file: (op: 'save' | 'load' | 'import' | 'export') => void
  browse: (group: string, page: number) => void
  stage: (p: Part | null) => void
  move: () => void
  accept: () => void
  cancel: () => void
  hide: () => void
  inspect: () => void
  door: () => void
}

export type SettingsPaint = {
  ctx: CanvasRenderingContext2D
  box: (x: number, y: number, w: number, h: number, r: number, color: string, stroke?: string) => void
  text: (
    s: string,
    x: number,
    y: number,
    size?: number,
    color?: string,
    weight?: number,
    align?: CanvasTextAlign,
    maxWidth?: number,
  ) => void
  icon: (i: number, x: number, y: number, size: number, color: string) => void
  add: (s: string, x: number, y: number, w: number, h: number, act: () => void) => boolean
  surfaceBox: (x: number, y: number, w: number, h: number, r: number, dark?: boolean) => void
}

export type SettingsTheme = {
  dark: boolean
  fg: string
  muted: string
  accent: string
  ink: string
  fill: string
  line: string
  bright: string
  hotFill: string
  disabled: string
}

type Chip = (
  title: string,
  caption: string,
  x: number,
  y: number,
  w: number,
  h: number,
  on: boolean,
  fn: () => void,
  enable?: boolean,
) => void
export type SettingsControls = SettingsPaint &
  SettingsTheme & {
    left: number
    right: number
    w: number
    chip: Chip
    run: (action: () => unknown) => void
  }

export type PlaybackTools = {
  box(x:number,y:number,w:number,h:number,r:number,fill:string,stroke?:string):void
  surfaceBox(x:number,y:number,w:number,h:number,r:number,dark?:boolean):void
  text(value:string,x:number,y:number,size?:number,color?:string,weight?:number,align?:CanvasTextAlign,width?:number):void
  add(label:string,x:number,y:number,w:number,h:number,action:()=>void):boolean
}
