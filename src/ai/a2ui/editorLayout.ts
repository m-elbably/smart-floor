import type { Values, Surface } from './protocol'

export type Choice = { value: string; label: string; color?: string }
export type Field = {
  key: string
  label: string
  kind: 'number' | 'text' | 'color' | 'choice' | 'cards'
  options?: Choice[]
  advanced?: boolean
  range?: { min: number; max: number }
  pick?: string
  optional?: boolean
  clearable?: boolean
  maxLength?: number
  // A changed controlling choice invalidates only these dependent facts.
  resets?: string[]
  min?: number
  max?: number
}
export type Card = { id: string; name: string; category: string; details: string; image: () => string }
export type Cards = {
  key: string
  searchKey?: string
  query: string
  selected: string
  categories: readonly { id: string; label: string }[]
  items: Card[]
  version: number
}
export interface EditorLayout {
  surface: Surface
  title: string
  label: string
  confirm: string
  cancel: string
  initial?: Values
  guide?(values: Values, picking: boolean, select: (key: string, value: string) => void): () => void
  update(previous: Values, patch: Values): Values
  present(values: Values): { fields: Field[]; cards?: Cards; summary?: string; problem?: string }
}
