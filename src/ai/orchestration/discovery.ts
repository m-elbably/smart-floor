import type { Call, ToolDefinition } from '../providers/provider'
import type { Proposal } from './orchestrator'

export interface Operation {
  definition: ToolDefinition
  feature: string
  scope: 'project' | 'home' | 'workspace'
  effect: 'read' | 'mutation'
  result: string
  eligible(): boolean
  prepare(call: Call): Proposal | { result: object; inspection: string }
}

// Eligibility is evaluated again on every dispatch, including after approval.
// Only definitions leave this boundary. Never trust a provider's copy of the offered list.
export function discover(groups: Operation[][], relevant: (op: Operation) => boolean) {
  const registry = new Map<string, Operation>()
  const offered = new Set<string>()
  for (const op of groups.flat()) {
    const name = op.definition.function.name
    if (registry.has(name)) throw new Error('Duplicate tool registration.')
    registry.set(name, op)
    if (op.eligible() && relevant(op)) offered.add(name)
  }
  return {
    readOnly: [...offered].every((name) => registry.get(name)!.effect === 'read'),
    tools: [...offered].map((name) => structuredClone(registry.get(name)!.definition)),
    prepare(call: Call) {
      const op = registry.get(call.name)
      if (!op || !offered.has(call.name) || !op.eligible()) throw new Error('Unsupported tool for this request.')
      const action = op.prepare(call)
      if ('apply' in action !== (op.effect === 'mutation')) throw new Error('Invalid tool result.')
      return action
    }
  }
}
