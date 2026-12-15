import type { Entry } from '@/db/conversations'
import type { Focus, Family } from './references'
import { activeFloor, store } from '@/editor/store'
import type { Change } from '@/ai/orchestration/local'
import { validDescription } from '@/editor/names'
import { validName } from '../floor-planning/names'
import { measurements } from '../floor-planning/measurements'
import type { Values } from '@/ai/a2ui/protocol'

import type { Choice, Field } from '../../a2ui/editorLayout'
export type { Choice, Field } from '../../a2ui/editorLayout'
export type Draft = {
  selection?: string[]
  operation: string
  project: string
  floor: string
  revision: number
  values: Values
}
export interface DesignTool {
  id: string
  feature: string
  title: string
  family?: Family
  inspect?(v: Values): string
  submitLabel?: string
  prefill?(target: string): Values
  reconcile?(next: Values, previous: Values, patch: Values): void
  fields(v: Values): Field[]
  prepare(v: Values): Change
}
export const here = (e: { floorId: string }) => e.floorId === store.activeFloorId
export const numberField = (key: string, label: string, min = -1e5, max = 1e5): Field => ({
  key,
  label,
  kind: 'number',
  min,
  max
})
export const point = [numberField('x', 'X (m)'), numberField('y', 'Y (m)')]
export const size = [numberField('width', 'Width (m)', 0.3), numberField('length', 'Length (m)', 0.3)]
export const choice = (key: string, label: string, options: Choice[]): Field => ({
  key,
  label,
  options,
  kind: 'choice'
})
export const textField = (key: string, label: string): Field => ({ key, label, kind: 'text' })
export const options = (entries: Record<string, { label: string; color?: string }>) =>
  Object.entries(entries).map(([value, { label, color }]) => ({ value, label, color }))
export function roomNameMatches(name: string, target: string) {
  const label = name.toLowerCase()
  return label === target.toLowerCase() || (/^(?:ال)?ريسبشن$/.test(target) && label === 'reception')
}

export function requireTarget<T extends { id: string; floorId: string }>(rows: T[], id: unknown) {
  const target = rows.find((r) => here(r) && r.id === id)
  if (!target) throw Error('Choose an existing target on this floor.')
  return target
}
export const homeTools = new Set(['defaults', 'theme', 'units', 'project_name', 'project_description'])
export function current(d: Draft) {
  if (!store.data)
    return !store.recovery && homeTools.has(d.operation) && d.project === '' && d.floor === '' && d.revision === 0
  return (
    (!d.selection || JSON.stringify(d.selection) === JSON.stringify(store.selection)) &&
    !!activeFloor.value &&
    !store.recovery &&
    d.project === store.data?.project.id &&
    d.floor === store.activeFloorId &&
    d.revision === store.data?.project.updatedAt
  )
}
export function validate(tool: DesignTool, d: Draft) {
  if (!current(d) || d.operation !== tool.id) throw Error('The project or floor changed. Start a fresh request.')
  const fields = tool.fields(d.values)
  for (const [key, value] of Object.entries(d.values)) {
    const field = fields.find((f) => f.key === key)
    if (!field) throw Error('Unexpected detail. Check the selected options.')
    if (field.kind === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min! || value > field.max!)
        throw Error('Check ' + field.label + ' (' + field.min + ' to ' + field.max + ').')
    } else if (
      !(field.clearable && value === '') &&
      (!(field.key === 'description'
        ? validDescription(value)
        : field.key === 'points'
          ? typeof value === 'string' &&
            !!value.trim() &&
            value.length <= field.maxLength! &&
            /^[\d.,;\s+−-]+$/.test(value)
          : validName(value)) ||
        (field.options && !field.options.some((o) => o.value === value)))
    )
      throw Error('Check ' + field.label + '. Choose a current value.')
  }
  return fields.filter((f) => !f.optional && !Object.hasOwn(d.values, f.key))
}
// Discard obsolete *stored* fields only. New unknown or hidden keys must still fail validation.
export function mergeFields(tool: DesignTool, previous: Values, patch: Values): Values {
  const changing = typeof patch.target === 'string' && previous.target !== patch.target
  const base = changing && previous.target !== undefined ? {} : previous
  const initial = changing && tool.prefill ? { target: patch.target, ...tool.prefill(String(patch.target)) } : base
  const next = { ...initial, ...patch }
  for (const f of tool.fields(initial)) {
    if (!Object.hasOwn(patch, f.key) || initial[f.key] === patch[f.key]) continue
    for (const key of f.resets ?? []) if (!Object.hasOwn(patch, key)) delete next[key]
  }
  tool.reconcile?.(next, previous, patch)
  const fields = tool.fields(next)
  const visible = new Set(fields.map((f) => f.key))
  for (const field of fields) {
    if (field.optional && !field.clearable && patch[field.key] === '') delete next[field.key]
  }
  for (const key of Object.keys(previous)) if (!visible.has(key) && !Object.hasOwn(patch, key)) delete next[key]
  return next
}
export const newRequest =
  /^(?:please )?(?:add|create|draw|place|list|inspect|show|remove|change|edit|move|replace|rename|delete|rotate|set|cancel|stop|forget|undo|redo|copy|paste|resize|recolor|make|use|put|open|switch|start|save|export|clear|duplicate|cut|reorder|find|browse|select|increase|decrease)\b/i
export function matchingChoices(fields: Field[], text: string): Values[] {
  const selection = text
    .trim()
    .replace(/^(?:actually,? |instead,? |change to )/i, '')
    .replace(/[.!?]$/, '')
    .toLowerCase()
  return fields
    .filter((f) => f.options)
    .flatMap((f) =>
      f
        .options!.filter((o) =>
          [o.label, o.value].some(
            (label) => label.toLowerCase() === selection || label.split(' · ')[0].toLowerCase() === selection
          )
        )
        .map((o) => ({ [f.key]: o.value }))
    )
}
export function parseFields(fields: Field[], v: Values, text: string): Values | undefined {
  const t = text.trim().replaceAll('−', '-')
  const field = fields.find((f) => !f.optional && !Object.hasOwn(v, f.key))
  const match =
    /^([a-z]+(?:2(?=\s|=|:))?)\s*(?:=|:|to |is )?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(°|degrees?|m|metres?|meters?)?$/i.exec(
      t
    )
  if (match) {
    const f = fields.find((f) => f.kind === 'number' && f.key.toLowerCase() === match[1].toLowerCase())
    if (f && (!match[3] || (/^m/i.test(match[3]) ? f.label.includes('(m)') : f.key === 'rotation')))
      return { [f.key]: Number(match[2]) }
  }
  if (field?.kind === 'color') return /^#[\da-f]{6}$/i.test(t) ? { [field.key]: t } : undefined
  if (field?.kind === 'text') {
    const explicit = /^"([^"]+)"$/.exec(t)?.[1]
    if (
      !explicit &&
      (newRequest.test(t) ||
        /\b(?:instead|never ?mind|cancel|actually|forget|then|please|could (?:you|we)|can (?:you|we)|would you|i want|i need|start over|how about|let['’]s|switch to|make it|change it|do not|don['’]t)\b|[?!]/i.test(
          t
        ))
    )
      return
    if (validName(explicit ?? t)) return { [field.key]: explicit ?? t }
  }
  const patch = measurements(t)
  if (!patch) return
  if (patch.single !== undefined)
    return field?.kind === 'number' && (!/[a-z]/i.test(t) || field.label.includes('(m)'))
      ? { [field.key]: patch.single }
      : undefined
  if (Object.keys(patch).length && Object.keys(patch).every((k) => fields.some((f) => f.key === k))) return patch
}

// A match either opens a tool, updates the active draft or explains why neither is safe.
export type Intent =
  | { kind: 'start'; tool: DesignTool; patch?: Values; prompt?: string }
  | { kind: 'reply'; patch: Values }
  | { kind: 'message'; answer: string; keep?: boolean }
export type Route = (text: string, context: { task?: Draft; row?: Entry; focus?: Focus }) => Intent | undefined
export const start = (tool: DesignTool, patch?: Values, prompt?: string): Intent => ({
  kind: 'start',
  tool,
  patch,
  prompt
})

export const enumField = (key: string, label: string, values: readonly string[]) =>
  choice(
    key,
    label,
    values.map((value) => ({ value, label: value }))
  )
