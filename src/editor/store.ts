// The single reactive app store and its actions. UI reads it; actions persist via repo + scheduleSave.
// Floor actions and entity edits go through editor/commands.ts.
import {validName,validDescription,nameError} from './names'
import { assertOpeningFits, type OpeningReview } from './model'
import { reactive, computed } from 'vue'
import type { Floor, Project, Vec2 } from '@/types'
import type { View, FloorVisibility } from '@/scene/viewport'
import { useDb, onDatabaseUnavailable, recoverConnection, scheduleSave, type SaveState } from '@/db/sqlite'
import * as repo from '@/db/repo'
import type { ProjectData } from '@/db/repo'
import * as floorOps from './floors'
import type { Units } from './units'
import * as commands from './commands'
import type { SnapKind } from './snapping'
import type { RoomTemplate } from './presets'

export interface Settings {
  units: Units
  theme: 'system' | 'light' | 'dark'
  grid: number
  floorHeight: number
  slab: number
  wallInterior: number
  wallExterior: number
  /** Catalog: last placed item ids (newest first, max 8) and starred ones. */
  recent: string[]
  favourites: string[]
  /** First-run tips were shown. */
  tipsSeen: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  units: 'metric',
  theme: 'system',
  grid: 0.1,
  floorHeight: 2.8,
  slab: 0.2,
  wallInterior: 0.15,
  wallExterior: 0.25,
  recent: [],
  favourites: [],
  tipsSeen: false
}

export type ToolId = 'select' | 'rect' | 'polygon' | 'template' | 'wall' | 'door' | 'window' | 'stair' | 'zone' | 'site' | 'item' | 'measure'

export const store = reactive({
  projects: [] as Project[],
  recovery: null as { projectId: string | null } | null,
  data: null as ProjectData | null,
  activeFloorId: '',
  settings: { ...DEFAULT_SETTINGS } as Settings,
  saveState: 'saved' as SaveState,
  view: '2d' as View,
  floorVisibility: 'ghost' as FloorVisibility,
  cursor: null as Vec2 | null,
  dark: false,
  selection: [] as string[],
  hover: null as string | null,
  tool: 'select' as ToolId,
  toolOptions: { template: 'rect', door: 'single', window: 'standard', stair: 'straight', zone: 'grass', wall: 'wall', item: '' },
  customTemplates: [] as RoomTemplate[],
  catalogOpen: false,
  walkLocked: false,
  showDims: false,
  showLabels: true,
  snapKind: null as SnapKind | null,
  /** Short status-bar hint from the active tool. */
  hint: '',
  /** Transient message for a toast (n bumps so repeats still fire). */
  notice: { text: '', n: 0 },
  ui: {
    palette: false,
    help: false,
    summary: false,
    templates: false,
    saveTemplate: false,
    /** Bumped to frame the active floor in the viewport. */
    fit: 0,
    review: null as null | { polygon: Vec2[]; name: string; floorId: string; opening?: OpeningReview; lines?: Vec2[][]; color?: string },
    highlight: '',
    focus: null as null | Vec2[],
    export: null as null | 'png' | 'glb' | 'pdf',
    confirm: null as null | { title: string; text: string; yes: string; no: string; onYes: () => void; onNo: () => void }
  }
})

export function notify(text: string) {
  store.notice = { text, n: store.notice.n + 1 }
}

export const activeFloor = computed(() => store.data?.floors.find(f => f.id === store.activeFloorId) ?? null)

const uid = () => crypto.randomUUID()

// ---------- settings ----------

export function loadSettings() {
  store.settings = { ...DEFAULT_SETTINGS, ...repo.getSetting(useDb(), 'settings', {}) }
  try {
    store.customTemplates = repo.getSetting(useDb(), 'customTemplates', [])
  } catch {
    store.customTemplates = []
  }
}

export function saveSettings(patch: Partial<Settings>) {
  repo.setSetting(useDb(), 'settings', {...store.settings,...patch})
  Object.assign(store.settings, patch)
  scheduleSave()
}

export function saveCustomTemplate(template: RoomTemplate): string {
  const id = template.id || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const t: RoomTemplate = { ...template, id, custom: true, createdAt: template.createdAt ?? Date.now() }
  const next=store.customTemplates.slice()
  const existing=next.findIndex(x=>x.id===id)
  if(existing>=0)next[existing]=t
  else next.push(t)
  persistTemplates(next)
  return id
}

function persistTemplates(next:RoomTemplate[]){
  repo.setSetting(useDb(),'customTemplates',next)
  store.customTemplates=next
  scheduleSave()
}

export function deleteCustomTemplate(id:string){
  persistTemplates(store.customTemplates.filter(t=>t.id!==id))
  if (store.toolOptions.template === id) {
    store.toolOptions.template = 'rect'
  }
}

// ---------- projects ----------

export function refreshProjects() {
  store.projects = repo.listProjects(useDb())
}

export type CreationHook = (project: Project, floor: Floor) => void
export function createProject(name: string, description = '', onInsert?: CreationHook): Project {
  const db = useDb()
  const now = Date.now()
  if(!validName(name) || !validDescription(description)) throw Error('Invalid project name or description.')
  const project: Project = { id: uid(), name, description, thumbnail: null, site: null, createdAt: now, updatedAt: now }
  const floor: Floor = {
    id: uid(),
    projectId: project.id,
    name: floorOps.defaultFloorName(0),
    level: 0,
    elevation: 0,
    height: store.settings.floorHeight,
    slab: store.settings.slab
  }
  repo.tx(db, () => {
    repo.insert(db, 'projects', project)
    repo.insert(db, 'floors', floor)
    onInsert?.(project, floor)
  })
  scheduleSave()
  refreshProjects()
  return project
}

export function updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'description'>>) {
  if ((patch.name !== undefined && !validName(patch.name)) || (patch.description !== undefined && !validDescription(patch.description))) throw Error('Invalid project name or description.')
  const project = store.data?.project.id === id ? store.data.project : store.projects.find(p => p.id === id)
  const updatedAt = Math.max(Date.now(), (project?.updatedAt ?? 0) + 1)
  repo.update(useDb(), 'projects', id, { ...patch, updatedAt })
  if (store.data?.project.id === id) Object.assign(store.data.project, patch, { updatedAt })
  scheduleSave()
  refreshProjects()
}

export function duplicateProject(id: string) {
  const src = store.projects.find(p => p.id === id)
  repo.duplicateProject(useDb(), id, `${src?.name ?? 'Project'} (copy)`)
  scheduleSave()
  refreshProjects()
}

export function deleteProject(id: string) {
  if (store.data?.project.id === id) closeProject()
  repo.remove(useDb(), 'projects', id) // cascades to floors and everything on them
  scheduleSave()
  refreshProjects()
}

function pauseWorkspace() {
  if (store.recovery) return
  // A null target means Home. It still needs the same connection recovery.
  store.recovery = { projectId: store.data?.project.id ?? null }
  store.selection = []
  store.ui.review = null
  store.ui.highlight = ''
  store.ui.focus = null
  store.ui.confirm = null
  store.hover = null
  store.tool = 'select'
  store.view = '2d'
  store.activeFloorId = ''
  store.data = null
  commands.bind(null)
}

onDatabaseUnavailable(pauseWorkspace)

export function recoverWorkspace() {
  const target = store.recovery
  if (!target) return
  recoverConnection()
  refreshProjects()
  if (target.projectId) {
    try {
      loadProject(target.projectId)
    } catch {
      // A verified connection is usable even when this project is gone or unreadable.
      useDb()
      store.data = null
      store.activeFloorId = ''
      commands.bind(null)
      notify('Database recovered. The previous project could not be opened. Returned to Home.')
    }
  }
  // A pending save of earlier successful work may have been blocked.
  scheduleSave()
  store.recovery = null
}

export function openProject(id: string) {
  if (store.recovery?.projectId === id) return recoverWorkspace()
  if (store.recovery) throw new repo.RollbackError('Database unavailable until transaction recovery.')
  loadProject(id)
}

function loadProject(id: string) {
  const data = repo.loadProject(useDb(), id)
  if (!data?.floors.length) throw new Error('Project unavailable or missing floors.')
  store.data = data
  store.activeFloorId = (data.floors.find(f => f.level === 0) ?? data.floors[0]).id
  store.selection = []
  bindCommands()
}

/** Commands edit store.data (reactive) + SQLite; every edit bumps updatedAt and schedules a save. */
function bindCommands() {
  commands.bind(store.data ? {
    db: useDb(), data: store.data, revise,
    changed() {
      const project = store.data!.project
      store.projects = [{ ...project }, ...store.projects.filter(p => p.id !== project.id)]
      scheduleSave()
    },
    activateFloor(id){
      if(store.activeFloorId!==id)store.selection=[]
      store.activeFloorId=id
    },
    reconcileSelection() {
      store.selection = store.selection.filter(id => commands.locate(id))
    },
    unavailable: pauseWorkspace
  } : null)
}

// ---------- thumbnails [FR-04] ----------

let thumbnailer: (() => Uint8Array | null) | null = null
let thumbAt = 0
/** The viewport registers how to take a thumbnail of the open project. */
export function setThumbnailer(fn: (() => Uint8Array | null) | null) {
  thumbnailer = fn
}
/** Refresh the open project's thumbnail (not an edit: no undo entry, no "edited" time bump). */
export function captureThumbnail() {
  const bytes = store.data && thumbnailer?.()
  if (!bytes || !store.data) return
  store.data.project.thumbnail = bytes
  repo.update(useDb(), 'projects', store.data.project.id, { thumbnail: bytes })
  thumbAt = Date.now()
  scheduleSave()
}
/** While editing: at most once a minute, and only if something changed since the last one. */
export function maybeCaptureThumbnail() {
  if (store.data && store.data.project.updatedAt > thumbAt && Date.now() - thumbAt > 60_000) captureThumbnail()
}

export function closeProject() {
  captureThumbnail()
  store.ui.highlight = ''
  store.ui.focus = null
  store.ui.review = null
  store.data = null
  bindCommands()
  store.selection = []
  store.activeFloorId = ''
  refreshProjects()
}

function revise(project: repo.ProjectData['project']) {
  const db = useDb()
  const updatedAt = Math.max(Date.now(), project.updatedAt + 1)
  repo.update(db, 'projects', project.id, { updatedAt })
  if (db.getRowsModified() !== 1) throw new Error('Could not update project revision.')
  project.updatedAt = updatedAt
}

/** Mark the open project modified (bumps updatedAt, schedules autosave). */
export function touch() {
  if (!store.data) return
  revise(store.data.project)
  scheduleSave()
}

// ---------- floors ----------

export type StackEdit = {op:'above'|'below';patch?:Partial<Pick<Floor,'name'|'height'|'slab'>>} | {op:'duplicate'|'remove'|'up'|'down';id:string} |
  {op:'edit';id:string;patch:Partial<Pick<Floor,'name'|'height'|'slab'>>}

export function prepareStack(edit:StackEdit){
  const data=store.data!
  if ('patch' in edit && edit.patch) {
    const {name,height,slab}=edit.patch
    if(name!==undefined && !validName(name))throw Error(nameError)
    if(height!==undefined && !(height>=1.8&&height<=10) || slab!==undefined && !(slab>=0&&slab<=1))throw Error('Check the floor height and slab thickness.')
  }
  let floors=floorOps.sortByLevel(data.floors.map(f=>({...f})))
  const original=store.activeFloorId
  let active=original
  const target='id' in edit?floors.find(f=>f.id===edit.id):undefined
  if('id' in edit&&!target)throw Error('Floor no longer available.')
  let copied:Partial<Pick<ProjectData,'rooms'|'walls'|'openings'>>|undefined
  if(edit.op==='above'||edit.op==='below'||edit.op==='duplicate'){
    const floor:Floor={id:uid(),projectId:data.project.id,name:'',level:0,elevation:0,
      height:target?.height??store.settings.floorHeight,slab:store.settings.slab}
    if ('patch' in edit) Object.assign(floor, edit.patch)
    floors=floorOps.addFloor(floors,floor,edit.op==='below'?'below':'above')
    floor.name=floor.name.trim() || floorOps.defaultFloorName(floor.level)
    active=floor.id
    if(target){
      const from=(e:{floorId:string})=>e.floorId===target.id
      const res=repo.remapIds({floors:[target],rooms:data.rooms.filter(from),walls:data.walls.filter(from),
        openings:data.openings.filter(from),items:[],stairs:[],zones:[]})
      const setFloor=<T extends {floorId:string}>(e:T)=>({...e,floorId:floor.id})
      copied={rooms:res.data.rooms.map(setFloor),walls:res.data.walls.map(setFloor),openings:res.data.openings.map(setFloor)}
    }
  }else if(edit.op==='remove'){
    if(floors.length<2)throw Error('Keep at least one floor.')
    floors=floorOps.removeFloor(floors,edit.id)
    if(active===edit.id)active=(floors.find(f=>f.level===0)??floors[0]).id
  }else if(edit.op==='edit'){
    Object.assign(target!,edit.patch)
    floorOps.restack(floors,floorOps.groundIndexOf(floors))
  }else if(edit.op==='up'||edit.op==='down'){
    floors=floorOps.moveFloor(floors,edit.id,edit.op==='up'?1:-1)
  }
  if(edit.op==='edit' && edit.patch.height!==undefined)
    for(const opening of data.openings.filter(o=>o.floorId===edit.id)) assertOpeningFits({...data,floors},opening,store.settings)
  const command=commands.stackCommand('Floor · '+edit.op,floors,original,active,copied)
  return {command,floors,active}
}

export function addFloor(where:'above'|'below'){
  if(store.data)commands.execute(prepareStack({op:where}).command)
}
export function updateFloor(id:string,patch:Partial<Pick<Floor,'name'|'height'|'slab'>>){
  const floor=store.data?.floors.find(f=>f.id===id)
  if(!floor || Object.entries(patch).every(([k,v])=>floor[k as keyof Floor]===v))return
  let edit
  try { edit=prepareStack({op:'edit',id,patch}) } catch (error) {
    notify(error instanceof Error ? error.message : 'Check the floor details.')
    return
  }
  commands.execute(edit.command)
}
export function moveFloor(id:string,dir:1|-1){
  if(store.data)commands.execute(prepareStack({op:dir===1?'up':'down',id}).command)
}
export function duplicateFloorAbove(id:string){
  if(store.data?.floors.some(f=>f.id===id))commands.execute(prepareStack({op:'duplicate',id}).command)
}
export function removeFloor(id:string){
  if(store.data&&store.data.floors.length>1)commands.execute(prepareStack({op:'remove',id}).command)
}
