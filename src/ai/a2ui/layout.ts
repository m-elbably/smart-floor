import type { Catalog, Values } from './protocol'
export interface Field {
  key: string
  label: string
  kind: 'select' | 'radio' | 'text' | 'number' | 'checkbox'
  options?: { label: string; value: string }[]
  unit?: string
  placeholder?: string
  min?: number
  optional?: boolean
  validate?: (value: unknown) => string | undefined
}
export interface Group {
  label?: string
  fields: Field[]
  rectangle?: (v: Values) => { width: number; length: number } | undefined
  result?: (v: Values) => string
}
export interface Layout {
  title: string
  caption: string
  icon: string
  catalog: Catalog
  groups: Group[]
  suggest?: (key: string, v: Values) => Values
  submit: (v: Values) => string
}
