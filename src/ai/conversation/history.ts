import type { Entry } from '@/db/conversations'
import type { Message } from '@/ai/providers/provider'

export function history(rows: Entry[]): Message[] {
  const result: Message[] = []
  const completed = new Set<string>()
  let remaining = 6000
  for (const row of [...rows].reverse()) {
    if (row.kind !== 'assistant' || completed.has(row.turnId)) continue
    if (row.details) {
      try {
        if (JSON.parse(row.details)?.code === 'roomReady') continue
      } catch {
        continue
      }
    }
    completed.add(row.turnId)
    const user = rows.find((e) => e.turnId === row.turnId && e.kind === 'user')
    if (!user || (remaining -= user.body.length + row.body.length) < 0) break
    result.unshift({ role: 'user', content: user.body }, { role: 'assistant', content: row.body })
    if (result.length === 6) break
  }
  return result
}
