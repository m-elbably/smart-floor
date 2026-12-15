import { enumField, start, type Route, numberField, choice, here, textField, type DesignTool } from './domain'
import { store, saveSettings, updateProject } from '@/editor/store'
import { history, undo, redo, updateProjectCmd } from '@/editor/commands'
import { FLOOR_TABLES } from '@/db/repo'
import { search } from '@/catalog'

const entries = () =>
  FLOOR_TABLES.flatMap((t) =>
    store.data![t].filter(here).map((e) => ({
      value: e.id,
      label: t + ' · ' + ('name' in e ? e.name : 'kind' in e ? e.kind : '') + ' · ' + e.id
    }))
  )
const defaults = [
  numberField('grid', 'Grid size (m)', 0.01, 5),
  numberField('floorHeight', 'Floor height (m)', 1.8, 10),
  numberField('slab', 'Slab thickness (m)', 0, 1),
  numberField('wallInterior', 'Interior wall (m)', 0.05, 1),
  numberField('wallExterior', 'Exterior wall (m)', 0.05, 1)
].map((field) => ({ ...field, optional: true }))
export const workspace: DesignTool[] = [
  {
    id: 'defaults',
    feature: 'workspace',
    title: 'Design defaults',
    fields: () => defaults,
    prepare(v) {
      if (!Object.keys(v).length) throw Error('Specify at least one default.')
      const before = Object.fromEntries(
        Object.keys(v).map((k) => [k, store.settings[k as keyof typeof store.settings]])
      )
      return {
        label:
          'Update application defaults for all projects. Wall settings affect derived walls and areas. Height and slab defaults apply to new floors.',
        before,
        after: v,
        direct: () => saveSettings(v)
      }
    }
  },
  ...(['undo', 'redo'] as const).map(
    (direction): DesignTool => ({
      id: direction,
      feature: 'history',
      title: direction,
      fields: () => [],
      prepare() {
        const entry = history[direction]
        if (!entry) throw Error('No edit to ' + direction + '.')
        return {
          history: direction,
          label: direction + ' · ' + entry + ' (including manual edits)',
          direct: direction === 'undo' ? undo : redo
        }
      }
    })
  ),
  ...(['name', 'description'] as const).map(
    (key): DesignTool => ({
      id: 'project_' + key,
      title: 'Project ' + key,
      feature: 'projects',
      fields: () => [
        ...(store.data
          ? []
          : [
              choice(
                'target',
                'Project',
                store.projects.map((p) => ({ value: p.id, label: p.name + ' · ' + p.id }))
              )
            ]),
        key === 'description'
          ? { ...textField(key, 'Description (leave blank to clear)'), clearable: true, maxLength: 2000 }
          : textField(key, 'New name')
      ],
      prepare(v) {
        const patch = { [key]: String(v[key]).trim() }
        const project = store.data?.project ?? store.projects.find((p) => p.id === v.target)
        if (!project) throw Error('Choose a current project.')
        if (patch[key] === (project[key] ?? '')) throw Error('The project already has that value.')
        const details = {
          label: 'Project ' + key + ' · ' + project.name + ' · ' + project.id,
          before: { [key]: project[key] ?? '' },
          after: patch
        }
        return store.data
          ? { ...details, command: updateProjectCmd(patch) }
          : { ...details, direct: () => updateProject(project.id, patch) }
      }
    })
  ),
  {
    id: 'select_entity',
    feature: 'selection',
    title: 'Select on this floor',
    fields: () => [
      choice('target', 'Entity', entries()),
      enumField('mode', 'Selection', ['replace', 'extend', 'exclude'])
    ],
    prepare(v) {
      const id = String(v.target)
      const selected =
        v.mode === 'replace'
          ? [id]
          : v.mode === 'extend'
            ? [...new Set([...store.selection, id])]
            : store.selection.filter((k) => k !== id)
      return {
        label: 'Update selection',
        before: { selection: store.selection },
        after: { selected },
        direct() {
          store.selection = selected
        }
      }
    }
  },
  {
    id: 'favorite',
    title: 'Catalog favorites',
    feature: 'catalog',
    fields: (v) => [
      { ...textField('query', 'Search catalog'), optional: true, resets: ['asset'] },
      {
        ...choice(
          'asset',
          'Asset',
          search(String(v.query ?? '')).map((i) => ({ value: i.id, label: i.name }))
        ),
        kind: 'cards'
      },
      enumField('mode', 'Favorite', ['add', 'remove'])
    ],
    prepare(v) {
      const id = String(v.asset),
        old = store.settings.favourites
      const favourites = v.mode === 'add' ? [...new Set([...old, id])] : old.filter((x) => x !== id)
      if (old.length === favourites.length) throw Error('Favorites already match.')
      return {
        label: v.mode + ' favorite · ' + id,
        before: { favourites: old },
        after: { favourites },
        direct: () => saveSettings({ favourites })
      }
    }
  },
  {
    id: 'view',
    feature: 'workspace',
    title: 'Workspace view',
    fields: () => [
      enumField('view', 'View', ['2d', '3d', 'fit', 'summary', 'dimensions', 'labels', 'ghost', 'all', 'active'])
    ],
    prepare(v) {
      const view = v.view
      return {
        label: 'View · ' + view,
        before: {
          view: store.view,
          dimensions: store.showDims,
          labels: store.showLabels,
          visibility: store.floorVisibility,
          summary: store.ui.summary
        },
        after:
          view === 'labels'
            ? { labels: !store.showLabels }
            : view === 'dimensions'
              ? { dimensions: !store.showDims }
              : view === 'summary'
                ? { summary: true }
                : ['all', 'ghost', 'active'].includes(String(view))
                  ? { visibility: view }
                  : { view },
        direct() {
          if (view === '2d' || view === '3d') store.view = view
          if (view === 'fit') store.ui.fit++
          if (view === 'summary') store.ui.summary = true
          if (view === 'dimensions') store.showDims = !store.showDims
          if (view === 'labels') store.showLabels = !store.showLabels
          if (view === 'ghost' || view === 'active' || view === 'all') store.floorVisibility = view
        }
      }
    }
  },
  ...(['theme', 'units'] as const).map(
    (k): DesignTool => ({
      id: k,
      feature: 'workspace',
      title: k,
      fields: () => [enumField(k, k, k === 'theme' ? ['light', 'dark', 'system'] : ['metric', 'imperial'])],
      prepare(v) {
        return {
          label: 'Change ' + k,
          before: { [k]: store.settings[k] },
          after: v,
          direct: () => saveSettings({ [k]: v[k] })
        }
      }
    })
  )
]
function workspaceRequest(text: string) {
  const input = text.toLowerCase().replace(/[.!]$/, '')
  const shortcuts = new Map([
    ['change defaults', 'defaults'],
    ['rename project', 'project_name'],
    ['edit project description', 'project_description'],
    ['select entity', 'select_entity'],
    ['change view', 'view'],
    ['change units', 'units'],
    ['change theme', 'theme'],
    ['edit favorites', 'favorite'],
    ['undo', 'undo'],
    ['redo', 'redo']
  ])
  const id = shortcuts.get(input)
  return workspace.find((tool) => tool.id === id)
}
export function handoff(text: string) {
  const key = text.trim().toLowerCase().replace(/[.!]$/, '')
  const home = [
    'settings',
    'import project',
    'open sample',
    'open project',
    'delete project',
    'duplicate project',
    'new project'
  ]
  const editor = [
    'close project',
    'walk',
    'settings',
    'save project',
    'measure',
    'top view',
    'front view',
    'isometric view',
    'fit selection',
    'export png',
    'export glb',
    'export pdf',
    'export csv',
    'export dxf',
    'export svg',
    'export project'
  ]
  if ((store.data ? editor : home).includes(key) && !store.recovery) return key
}

export const routeWorkspace: Route = (text) => {
  const tool = workspaceRequest(text)
  if (tool) return start(tool, {}, tool.id === 'defaults' ? 'Only supplied defaults will change.' : undefined)
}
