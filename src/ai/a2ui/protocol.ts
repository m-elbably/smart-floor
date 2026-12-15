// Closed A2UI 1.0 profile. One trusted macro per surface, no streamed patches or executable expressions.
export type Values = Record<string, string | number | boolean>
export interface Catalog {
  catalogId: string
  path: string
  templates: readonly string[]
  submit: string
  cancel: string
  limits?: Readonly<Record<string, number>>
  valid: (values: Values) => boolean
}
export function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
}
function exact(v: unknown, keys: string): v is Record<string, unknown> {
  return object(v) && Object.keys(v).sort().join(' ') === keys && Object.keys(v).length === keys.split(' ').length
}
function token(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s)
}
function values(v: unknown, c: Catalog): v is Values {
  return (
    object(v) &&
    Object.keys(v).length <= 16 &&
    Object.entries(v).every(
      ([k, x]) =>
        token(k) &&
        !['__proto__', 'constructor', 'prototype'].includes(k) &&
        (typeof x === 'string'
          ? x.length <= Math.min(2048, Object.hasOwn(c.limits ?? {}, k) ? c.limits![k] : 160)
          : typeof x === 'boolean' || Number.isFinite(x))
    ) &&
    c.valid(v as Values)
  )
}
function bounded(raw: string) {
  if (raw.length > 16384 || new TextEncoder().encode(raw).length > 16384) return
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return
  }
}
export function create(c: Catalog, component: string, initial: Values, surfaceId = String(crypto.randomUUID())) {
  return {
    version: '1.0',
    createSurface: {
      surfaceId,
      catalogId: c.catalogId,
      sendDataModel: false,
      dataModel: { [c.path]: initial },
      components: [{ id: 'root', component, value: { '@path': '/' + c.path } }]
    }
  }
}
export function readSurface(c: Catalog, raw: string) {
  const m = bounded(raw)
  if (!exact(m, 'createSurface version') || m.version !== '1.0') return
  const s = m.createSurface
  if (
    !exact(s, 'catalogId components dataModel sendDataModel surfaceId') ||
    s.catalogId !== c.catalogId ||
    s.sendDataModel !== false ||
    !token(s.surfaceId)
  )
    return
  if (!Array.isArray(s.components) || s.components.length !== 1 || !exact(s.dataModel, c.path)) return
  const root: unknown = s.components[0],
    initial = s.dataModel[c.path]
  if (
    !exact(root, 'component id value') ||
    root.id !== 'root' ||
    !token(root.component) ||
    !c.templates.includes(root.component) ||
    !exact(root.value, '@path') ||
    root.value['@path'] !== '/' + c.path ||
    !values(initial, c)
  )
    return
  return { id: s.surfaceId, component: root.component, initial }
}
export type Surface = NonNullable<ReturnType<typeof readSurface>>
export function action(surface: Surface, name: string, context: Values) {
  return {
    version: '1.0',
    action: { name, surfaceId: surface.id, sourceComponentId: 'root', timestamp: new Date().toISOString(), context }
  }
}
export function channel(c: Catalog, surface: Surface) {
  let active = true
  return {
    close() {
      active = false
      return { version: '1.0', deleteSurface: { surfaceId: surface.id } }
    },
    read(raw: string) {
      const m = bounded(raw)
      if (!active || !exact(m, 'action version') || m.version !== '1.0') return
      const a = m.action
      if (
        !exact(a, 'context name sourceComponentId surfaceId timestamp') ||
        a.surfaceId !== surface.id ||
        a.sourceComponentId !== 'root' ||
        typeof a.timestamp !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(a.timestamp) ||
        !Number.isFinite(Date.parse(a.timestamp)) ||
        new Date(a.timestamp).toISOString() !==
          (a.timestamp.length === 20 ? a.timestamp.slice(0, -1) + '.000Z' : a.timestamp)
      )
        return
      if (a.name !== c.submit && a.name !== c.cancel) return
      if (!values(a.context, c) || (a.name === c.cancel && Object.keys(a.context).length)) return
      return { cancel: a.name === c.cancel, context: a.context }
    }
  }
}
