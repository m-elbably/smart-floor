import type { Database } from 'sql.js'
import { all, tx, requireReady } from './repo'

export interface Thread {
  id: string
  projectId: string | null
  title: string
  createdAt: number
  updatedAt: number
  archivedAt: number | null
  excerpt?: string
}
export interface Entry {
  id: string
  conversationId: string
  seq: number
  createdAt: number
  turnId: string
  kind: 'user' | 'assistant' | 'activity' | 'proposal' | 'receipt' | 'error'
  body: string
  provider: string
  model: string
  details: string | null
}
export type Turn = Pick<Entry, 'conversationId' | 'turnId' | 'provider' | 'model'>

export function threads(db: Database, query = '', limit = 100, archived = false) {
  const q = query.trim()
  if (!q) return all(db, 'SELECT * FROM conversations ORDER BY updatedAt DESC, id') as unknown as Thread[]
  const pattern = '%' + q.replace(/[!%_]/g, '!$&') + '%'
  return all(
    db,
    `SELECT c.*, (SELECT substr(body,max(1,instr(lower(body),lower(?))-25),100)
    FROM conversationMessages WHERE conversationId=c.id AND kind IN ('user','assistant')
    AND body LIKE ? ESCAPE '!' ORDER BY seq DESC LIMIT 1) AS excerpt
    FROM conversations c WHERE (archivedAt IS NOT NULL)=? AND (title LIKE ? ESCAPE '!' OR excerpt IS NOT NULL)
    ORDER BY updatedAt DESC,id LIMIT ?`,
    [q, pattern, Number(archived), pattern, limit]
  ) as unknown as Thread[]
}

export function lookup(db: Database, id: string): Thread | undefined {
  return all(db, 'SELECT * FROM conversations WHERE id=?', [id])[0] as unknown as Thread | undefined
}

export function entries(db: Database, id: string, count = 60) {
  return (
    all(db, 'SELECT * FROM conversationMessages WHERE conversationId=? ORDER BY seq DESC LIMIT ?', [
      id,
      count
    ]) as unknown as Entry[]
  ).reverse()
}

// Called inside a synchronous transaction. Details store display metadata and validated task facts, never live approvals.
export function append(db: Database, turn: Turn, kind: Entry['kind'], body: string, details?: object) {
  requireReady(db)
  const { conversationId: id, turnId, provider, model } = turn
  const metadata = details ? JSON.stringify({ v: 1, ...details }) : null
  const encoder = new TextEncoder()
  if (encoder.encode(body).length > 32768 || encoder.encode(metadata ?? '').length > 16384 ||
      encoder.encode(model).length > 256 || provider.length > 32)
    throw new Error('Conversation entry too large. Please shorten the message.')
  const now = Date.now()
  db.run('UPDATE conversations SET updatedAt=? WHERE id=? AND archivedAt IS NULL', [now, id])
  if (db.getRowsModified() !== 1) throw new Error('Conversation unavailable.')
  db.run(
    `INSERT INTO conversationMessages (id,conversationId,turnId,seq,kind,body,createdAt,provider,model,details)
    SELECT ?,?,?,coalesce(max(seq),0)+1,?,?,?,?,?,? FROM conversationMessages WHERE conversationId=?`,
    [crypto.randomUUID(), id, turnId, kind, body, now, provider, model, metadata, id]
  )
}

export function begin(db: Database, turn: Turn, projectId: string | null, text: string, fresh: boolean) {
  tx(db, () => {
    const now = Date.now()
    if (fresh)
      db.run('INSERT INTO conversations VALUES (?,?,?,?,?,NULL)', [
        turn.conversationId,
        projectId,
        text.trim().split('\n')[0].slice(0, 64),
        now,
        now
      ])
    if (lookup(db, turn.conversationId)?.projectId !== projectId) throw new Error('Conversation owner changed.')
    append(db, turn, 'user', text)
  })
}

export function manage(db: Database, id: string, action: 'rename' | 'archive' | 'restore' | 'delete', title = '') {
  requireReady(db)
  if (action === 'delete') db.run('DELETE FROM conversations WHERE id=?', [id])
  else if (action === 'rename') db.run('UPDATE conversations SET title=? WHERE id=?', [title.trim(), id])
  else db.run('UPDATE conversations SET archivedAt=? WHERE id=?', [action === 'archive' ? Date.now() : null, id])
}

// Must run in the same transaction that inserts the project and its ground floor.
export function associate(db: Database, id: string, projectId: string, turn?: Turn) {
  requireReady(db)
  if (turn && entries(db, id, 1)[0]?.turnId !== turn.turnId) throw new Error('Conversation turn changed.')
  db.run('UPDATE conversations SET projectId=? WHERE id=? AND projectId IS NULL AND archivedAt IS NULL', [projectId, id])
  if (db.getRowsModified() !== 1) throw new Error('Conversation can no longer be linked.')
}
