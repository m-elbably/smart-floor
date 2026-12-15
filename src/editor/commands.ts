// Undoable edits. Every change to floor entities goes through execute(); do/undo write to the
// in-memory project data (the reactive store) and to SQLite, then notify (autosave).
import { reactive } from 'vue'
import type { Database } from 'sql.js'
import * as repo from '../db/repo'
import type { ProjectData } from '../db/repo'
import type { Tables } from '../types'

export type EntityTable = 'rooms' | 'walls' | 'openings' | 'stairs' | 'zones' | 'items'
export type Entity<T extends EntityTable = EntityTable> = Tables[T]

export interface Command {
  label: string
  // Detached patches for reviewing an editor transform without running it.
  patches?: {table:EntityTable;id:string;patch:object}[]
  do(): void
  undo(): void
}

interface Ctx {
  db: Database
  data: ProjectData
  revise?(project: ProjectData['project']): void
  reconcileSelection?(): void
  activateFloor?(id:string):void
  unavailable?(): void
  changed(): void
}

export class WorkspaceRestoreError extends Error {}

const LIMIT = 200
let ctx: Ctx | null = null
let undoStack: Command[] = []
let redoStack: Command[] = []
/** Reactive mirror for the UI (enable/disable undo & redo, tooltips). */
export const history = reactive({ undo: '', redo: '' })

function sync() {
  history.undo = undoStack.at(-1)?.label ?? ''
  history.redo = redoStack.at(-1)?.label ?? ''
}

/** Point commands at a project (or null on close). Clears history. */
export function bind(c: Ctx | null) {
  if (c) repo.requireReady(c.db)
  ctx = c
  undoStack = []
  redoStack = []
  sync()
}

const need = () => {
  if (!ctx) throw new Error('No project bound')
  return ctx
}

// Nested batches call their children directly. Only the outer history operation
// owns a transaction. Stage list edits privately and replace patched rows so no
// reactive observer sees a partially completed batch.
let stagedFloor:string|undefined
let draft: Partial<ProjectData> | undefined

function apply(cmd: Command, direction: 'do' | 'undo') {
  const c = need()
  if (draft) throw new Error('Use batch for nested edits.')
  const changes = { project: { ...c.data.project } }
  stagedFloor=undefined
  draft = changes
  try {
    repo.tx(c.db, () => {
      cmd[direction]()
      c.revise?.(changes.project)
    })
  } catch (error) {
    draft = undefined
    if (error instanceof repo.RollbackError) {
      // This connection could still see an uncommitted prefix of the batch.
      c.unavailable?.()
      bind(null)
      throw new repo.RollbackError('Rollback uncertain. History cleared. Recover the database before editing.', { cause: error })
    }
    // A drag may have previewed values before execute. Restore committed rows
    // in editor order (SQLite insertion order can change after undo).
    try {
      const saved = repo.loadProject(c.db, c.data.project.id)
      if (!saved) throw new Error('Project unavailable')
      for (const t of repo.FLOOR_TABLES) {
        const order = new Map(c.data[t].map((row, i) => [row.id, i]))
        saved[t].sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
      }
      Object.assign(c.data, saved)
      c.reconcileSelection?.()
    } catch (recovery) {
      c.unavailable?.()
      bind(null)
      throw new WorkspaceRestoreError('Could not restore the project. History cleared. Reopen the project.', { cause: recovery })
    }
    throw error
  } finally {
    draft = undefined
  }
  Object.assign(c.data, changes)
  if(stagedFloor)c.activateFloor?.(stagedFloor)
  c.reconcileSelection?.()
  return c
}

export function execute(cmd: Command) {
  const c = apply(cmd, 'do')
  undoStack.push(cmd)
  if (undoStack.length > LIMIT) undoStack.shift()
  redoStack = []
  sync()
  c.changed()
}

export function undo() {
  const cmd = undoStack.at(-1)
  if (!cmd) return
  apply(cmd, 'undo')
  undoStack.pop()
  redoStack.push(cmd)
  sync()
  need().changed()
}

export function redo() {
  const cmd = redoStack.at(-1)
  if (!cmd) return
  apply(cmd, 'do')
  redoStack.pop()
  undoStack.push(cmd)
  sync()
  need().changed()
}

// ---------- primitives (store + repo) ----------

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
function list<T extends EntityTable>(t: T): Entity<T>[] {
  const rows = need().data[t]
  if (!draft) return rows as Entity<T>[]
  if (!draft[t]) Object.assign(draft, { [t]: rows.slice() })
  return draft[t] as Entity<T>[]
}

function checkWrite() {
  if (draft && need().db.getRowsModified() !== 1) throw new Error('Expected one edited row.')
}

export function find<T extends EntityTable>(t: T, id: string): Entity<T> | undefined {
  return list(t).find(e => e.id === id)
}

function put<T extends EntityTable>(t: T, e: Entity<T>, index = list(t).length, position?: string) {
  // An aborted INSERT must leave the visible list and command history unchanged.
  const copy = clone(e)
  repo.insert(need().db, t, e, position)
  checkWrite()
  list(t).splice(index, 0, copy)
}

function drop(t: EntityTable, id: string) {
  const l = list(t)
  const index = l.findIndex(e => e.id === id)
  if (index < 0) return null
  const position = repo.entityPosition(need().db, t, id)
  repo.remove(need().db, t, id)
  checkWrite()
  const [entity] = l.splice(index, 1)
  return { t, entity: clone(entity), index, position }
}

function patchEntity<T extends EntityTable>(t: T, id: string, patch: Partial<Entity<T>>) {
  const rows = list(t)
  const index = rows.findIndex(e => e.id === id)
  if (index < 0) throw new Error('Missing entity for update.')
  repo.update(need().db, t, id, patch)
  checkWrite()
  rows[index] = { ...rows[index], ...clone(patch) }
}

/** Store-only change for live previews (drags). Commit with updateEntity(…, prev) on release. */
export function preview<T extends EntityTable>(t: T, id: string, patch: Partial<Entity<T>>) {
  const e = find(t, id)
  if (e) Object.assign(e, patch)
}

// ---------- commands ----------

export function addEntity<T extends EntityTable>(t: T, entity: Entity<T>, label = `Add ${t.slice(0, -1)}`): Command {
  const e = clone(entity)
  return { label, do: () => put(t, e), undo: () => void drop(t, e.id) }
}

/** Entities that must go with `id`: openings hosted by a room or free wall. */
function dependants(id: string) {
  return list('openings').filter(o => ('roomId' in o.host ? o.host.roomId : o.host.wallId) === id)
}

export function removeEntity(t: EntityTable, id: string, label = `Delete ${t.slice(0, -1)}`): Command {
  let removed: NonNullable<ReturnType<typeof drop>>[] = []
  return {
    label,
    do() {
      const deps = t === 'rooms' || t === 'walls' ? dependants(id).map(o => o.id) : []
      removed = [...deps.map(d => drop('openings', d)), drop(t, id)].filter(r => r !== null)
    },
    undo() {
      for (const r of [...removed].reverse()) put(r.t, r.entity as never, r.index, r.position)
    }
  }
}

/** `prev` defaults to the current values of the patched fields; pass it when the store was already previewed. */
export function updateEntity<T extends EntityTable>(
  t: T,
  id: string,
  patch: Partial<Entity<T>>,
  prev?: Partial<Entity<T>>,
  label = `Edit ${t.slice(0, -1)}`
): Command {
  const cur = find(t, id) as Record<string, unknown> | undefined
  const before = clone(prev ?? (Object.fromEntries(Object.keys(patch).map(k => [k, cur?.[k]])) as Partial<Entity<T>>))
  const after = clone(patch)
  return { label, patches:[{table:t,id,patch:clone(after)}], do: () => patchEntity(t, id, after), undo: () => patchEntity(t, id, before) }
}

export function batch(label: string, cmds: Command[]): Command {
  return {
    label,
    patches:cmds.every(c=>c.patches)?cmds.flatMap(c=>c.patches!):undefined,
    do: () => cmds.forEach(c => c.do()),
    undo: () => [...cmds].reverse().forEach(c => c.undo())
  }
}

/** Undoable change to the open project's own row (e.g. the site boundary). */
export function updateProjectCmd(patch: Partial<ProjectData['project']>, label = 'Edit project'): Command {
  const p = () => draft?.project ?? need().data.project
  const before = clone(Object.fromEntries(Object.keys(patch).map(k => [k, (p() as unknown as Record<string, unknown>)[k]])))
  const apply = (v: Record<string, unknown>) => {
    repo.update(need().db, 'projects', p().id, v as never)
    checkWrite()
    Object.assign(p(), clone(v))
  }
  return { label, do: () => apply(patch as Record<string, unknown>), undo: () => apply(before) }
}

/** Find which table an id lives in. */
export function locate(id: string): { t: EntityTable; e: Entity } | null {
  if (!ctx) return null
  for (const t of repo.FLOOR_TABLES as readonly EntityTable[]) {
    const e = find(t, id)
    if (e) return { t, e }
  }
  return null
}

// Floor history retains only the affected stack and the one added or removed
// floor's children. SQL and reactive publication use the same staging as edits.
export function stackCommand(label:string,next:Tables['floors'][],previousActive:string,nextActive:string,
  copied?:Partial<Pick<ProjectData,EntityTable>>):Command {
  const before=clone(need().data.floors)
  const after=clone(next)
  const removed=before.find(f=>!after.some(n=>n.id===f.id))
  const added=after.find(f=>!before.some(n=>n.id===f.id))
  const affected=added??removed
  const saved=repo.FLOOR_TABLES.map(t=>({
    table:t,rows:affected?(removed?need().data[t]:copied?.[t]??[]).flatMap((row,index)=>
      row.floorId===affected.id?[{
        row: clone(row), index: removed ? index : need().data[t].length + index,
        position: removed ? repo.entityPosition(need().db, t, row.id) : undefined
      }]:[]):[]
  }))
  function change(floors:Tables['floors'][],active:string,insert:boolean){
    if(!draft)throw Error('No active transaction.')
    const {db}=need()
    if(affected){
      if(insert){
        repo.insert(db,'floors',affected)
        checkWrite()
        for(const {table,rows} of saved)for(const {index,row,position} of rows)put(table,row,index,position)
      }else{
        repo.remove(db,'floors',affected.id)
        checkWrite()
        for(const table of repo.FLOOR_TABLES)Object.assign(draft,{[table]:list(table).filter(e=>e.floorId!==affected.id)})
      }
    }
    for(const f of floors){
      const {id,name,height,slab,elevation,level}=f
      repo.update(db,'floors',id,{name,height,slab,elevation,level})
      checkWrite()
    }
    draft.floors=clone(floors)
    stagedFloor=active
  }
  return {label,do:()=>change(after,nextActive,!!added),undo:()=>change(before,previousActive,!!removed)}
}
