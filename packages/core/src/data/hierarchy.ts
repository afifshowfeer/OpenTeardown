import type { Component, ModelFile } from './schema.ts'

export interface Index {
  byId: Map<string, Component>
  byMesh: Map<string, Component>
  children: Map<string | null, Component[]>
}

export function buildIndex(data: ModelFile): Index {
  const byId = new Map<string, Component>()
  const byMesh = new Map<string, Component>()
  const children = new Map<string | null, Component[]>()
  for (const c of data.components) {
    byId.set(c.id, c)
    if (c.meshName) byMesh.set(c.meshName, c)
    children.set(c.parentId, [...(children.get(c.parentId) ?? []), c])
  }
  return { byId, byMesh, children }
}

/** Path from the top-level component down to `id`. */
export function pathTo(index: Index, id: string | null): Component[] {
  const path: Component[] = []
  let node = id ? index.byId.get(id) : undefined
  while (node) {
    path.unshift(node)
    node = node.parentId ? index.byId.get(node.parentId) : undefined
  }
  return path
}

export const hasChildren = (index: Index, id: string) => (index.children.get(id)?.length ?? 0) > 0

const includedIds = (index: Index, focusId: string | null) =>
  (focusId ? index.byId.get(focusId)?.includes ?? [] : []).map((entry) => entry.id)

/**
 * The path to show for `id` while `focusId` is open: a part borrowed from another
 * assembly is listed under the view it was opened from.
 */
export function viewPath(index: Index, focusId: string | null, id: string | null): Component[] {
  if (id && includedIds(index, focusId).includes(id)) return [...pathTo(index, focusId), index.byId.get(id)!]
  return pathTo(index, id)
}

/**
 * What is open or picked, in words, for those who do not see it light up: "Engine, in Engine bay: 24 parts". The whole model has
 * no words of its own (`null`).
 */
export function sayOpen(index: Index, focusId: string | null, selectedId: string | null): string | null {
  const path = viewPath(index, focusId, selectedId ?? focusId)
  const part = path.at(-1)
  if (!part) return null
  const parts = (index.children.get(part.id)?.length ?? 0) + includedIds(index, part.id).length
  const within = path.length > 1 ? `, in ${path.at(-2)!.name}` : ''
  return `${part.name}${within}${parts ? `: ${parts} ${parts === 1 ? 'part' : 'parts'}` : ''}`
}

/** Whether `id` stays solid (rather than dimmed) while `focusId` is open. */
export function isInView(index: Index, focusId: string | null, id: string): boolean {
  if (focusId === null) return true
  const included = includedIds(index, focusId)
  return pathTo(index, id).some((c) => c.id === focusId || included.includes(c.id))
}

/**
 * Which component a pointer hit refers to at the current level.
 * With nothing focused a tyre resolves to its wheel; with that wheel focused it
 * resolves to the tyre. Hits outside the focused assembly resolve to null.
 */
export function resolvePick(index: Index, focusId: string | null, hitId: string): string | null {
  const path = pathTo(index, hitId)
  if (focusId === null) return path[0]?.id ?? null
  const at = path.findIndex((c) => c.id === focusId)
  if (at !== -1) return path[at + 1]?.id ?? focusId
  const included = includedIds(index, focusId)
  return path.find((c) => included.includes(c.id))?.id ?? null
}

/** The assembly that should be focused when `id` is selected. */
export function focusFor(index: Index, id: string, current: string | null = null): string | null {
  if (includedIds(index, current).includes(id)) return current
  // A system made only of parts borrowed from elsewhere (engine cooling) opens like an assembly.
  if (hasChildren(index, id) || includedIds(index, id).length > 0) return id
  return index.byId.get(id)?.parentId ?? null
}

/** Whether anything can be pulled apart with nothing opened. */
export const canExplodeCar = (index: Index) => [...index.byId.values()].some((c) => c.carExplode)

export interface Offset {
  direction: [number, number, number]
  distance: number
}

/** Where a part should sit, relative to its assembled position; null means in place. */
export function offsetFor(index: Index, focusId: string | null, id: string, exploded: boolean): Offset | null {
  const component = index.byId.get(id)
  if (!component) return null
  if (!focusId) return (exploded && component.carExplode) || null
  if (component.parentId === focusId) {
    return component.explode && (exploded || component.explode.whenOpen) ? component.explode : null
  }
  const entry = index.byId.get(focusId)?.includes?.find((e) => e.id === id)
  return (exploded && entry?.explode) || null
}

/**
 * Where a part sits while it is selected: it jumps out so it can be seen on its own. A part already
 * pulled out goes a little further; one in place moves along its own explode direction (half way, for
 * a panel coming off the whole car). Null means it has no direction of its own, so the viewer works
 * one out from where it sits in its assembly.
 */
export function selectedOffset(index: Index, focusId: string | null, id: string, exploded: boolean): Offset | null {
  const current = offsetFor(index, focusId, id, exploded)
  if (current) return { direction: current.direction, distance: current.distance * 1.3 }
  const component = index.byId.get(id)
  if (!component) return null
  if (!focusId) return component.carExplode ? { ...component.carExplode, distance: component.carExplode.distance * 0.5 } : null
  if (component.parentId === focusId) return component.explode ?? null
  return index.byId.get(focusId)?.includes?.find((e) => e.id === id)?.explode ?? null
}
