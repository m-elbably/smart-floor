// .smartfloor project files: a standalone SQLite database holding one project (FR-113).
import { readProjects } from './validateProject'
import * as repo from '@/db/repo'
import { newDatabase, useDb, scheduleSave } from '@/db/sqlite'

/** Bytes of a new database containing just this project. */
export async function exportProject(projectId: string): Promise<Uint8Array> {
  const data = repo.loadProject(useDb(), projectId)
  if (!data) throw new Error('Project not found')
  const db = await newDatabase()
  try {
    repo.migrate(db)
    repo.tx(db, () => repo.insertProjectData(db, data))
    return repo.exportDb(db)
  } finally {
    db.close()
  }
}

/** Import every project in a .smartfloor file with fresh ids. Returns the new project ids. */
export async function importProject(bytes: Uint8Array): Promise<string[]> {
  if (!bytes.length || bytes.length > 64 * 1024 * 1024) throw Error('Invalid project file size.')
  const src = await newDatabase(bytes)
  const ids: string[] = []
  try {
    const copies = readProjects(src).map(({ project, ...rest }) => {
      const { data } = repo.remapIds(rest)
      const now = Date.now()
      const copy = { ...project, id: crypto.randomUUID(), createdAt: now, updatedAt: now }
      for (const f of data.floors) f.projectId = copy.id
      ids.push(copy.id)
      return { project: copy, ...data }
    })
    const main = useDb()
    repo.tx(main, () => {
      for (const copy of copies) repo.insertProjectData(main, copy)
    })
  } finally {
    src.close()
  }
  scheduleSave()
  return ids
}
