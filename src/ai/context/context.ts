import { store } from '@/editor/store'
import { area, dist, edges } from '@/editor/geometry'

/** Build detached, allowlisted data on every turn and read. Coordinates are always metres. */
export function projectContext() {
  const data = store.data
  return {
    open: !!data,
    projectId: data?.project.id ?? null,
    name: data?.project.name ?? null,
    activeFloorId: data ? store.activeFloorId : null,
    units: store.settings.units,
    geometryUnits: 'm',
    floors: data?.floors.map(({ id, name, level }) => ({ id, name, level })) ?? [],
    rooms: data?.rooms.map(({ id, name, kind, floorId, polygon }) => ({
      id, name, kind, floorId, polygon: polygon.map(p => [...p]),
      areaM2: area(polygon), sidesM: edges(polygon).map(([a, b]) => dist(a, b))
    })) ?? []
  }
}

export function summary(routingOnly = false) {
  // The form resolves targets. A partial inventory can make a model reject an otherwise valid workflow.
  if (routingOnly) return { open: !!store.data }
  const context = projectContext()
  // Large projects stay inspectable through the local, paged readers. Never
  // send a truncated polygon or describe a partial room list as complete.
  if(context.rooms.length>32||context.floors.length>16){
    const {rooms,floors,...metadata}=context
    return {...metadata,roomCount:rooms.length,floorCount:floors.length,detail:'Use project inspection for geometry.'}
  }
  return { ...context, rooms: context.rooms.map(({ id, name, floorId, kind, areaM2 }) => ({ id, name, floorId, kind, areaM2 })) }
}
