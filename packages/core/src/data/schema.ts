export const STATUSES = ['verified', 'secondary', 'estimated', 'illustrative', 'unavailable'] as const
export type Status = (typeof STATUSES)[number]

export interface Spec {
  label: string
  /** null means the value is unknown and is shown as "Not publicly verified". */
  value: string | number | null
  unit?: string
  sourceId?: string
  reference?: string
  status: Status
  checkedOn?: string
}

export interface Component {
  id: string
  parentId: string | null
  name: string
  category: string
  /** Node name inside the GLB. */
  meshName?: string
  description: string
  /**
   * Offset in GLB axes (Y up), in metres. With `whenOpen` the part moves as soon as its
   * assembly is opened, even when not exploded (a cover such as a hood).
   */
  explode?: { direction: [number, number, number]; distance: number; whenOpen?: boolean }
  /**
   * Assemblies only: parts owned by another assembly that this view also shows, so a
   * system such as braking can span the car. An offset applies while this view is exploded.
   */
  includes?: { id: string; explode?: { direction: [number, number, number]; distance: number } }[]
  /** Offset used when the whole car is pulled apart (nothing opened). */
  carExplode?: { direction: [number, number, number]; distance: number }
  /** Heading for top-level components in the list. */
  group?: string
  /** Assemblies only: hide the rest of the car instead of ghosting it. */
  isolate?: boolean
  /** Assemblies only: set false to open in place and wait for the Explode button. */
  explodeOnOpen?: boolean
  /** Assemblies only: camera direction from the assembly towards the viewer. */
  viewDirection?: [number, number, number]
  specs: Spec[]
  related?: string[]
  documents?: { label: string; url: string; page?: string }[]
}

/** What kind of thing a model is; the explorer groups models by it. */
export type ModelKind = 'vehicle' | 'bike' | 'electronics' | 'machine' | 'other'

export interface ModelFile {
  schemaVersion: 1
  model: {
    id: string
    name: string
    kind: ModelKind
    /** Who makes it; for a made-up model, the made-up maker. */
    maker: string
    year?: number
    fictional: boolean
    /** A line shown in the header, such as a warning that figures are illustrative. */
    notice?: string
  }
  sources: Record<string, { title: string; url?: string; type: string }>
  components: Component[]
}

/** Returns a list of problems. An empty list means the file is usable. */
export function validateModel(data: ModelFile): string[] {
  const errors: string[] = []
  if (data?.schemaVersion !== 1) return ['schemaVersion must be 1']
  if (!data.model?.id || !data.model.name) errors.push('model.id and model.name are needed')
  if (!Array.isArray(data.components)) return [...errors, 'components must be an array']

  const byId = new Map<string, Component>()
  const meshNames = new Set<string>()
  for (const c of data.components) {
    if (byId.has(c.id)) errors.push(`duplicate id: ${c.id}`)
    byId.set(c.id, c)
    if (c.meshName) {
      if (meshNames.has(c.meshName)) errors.push(`duplicate meshName: ${c.meshName}`)
      meshNames.add(c.meshName)
    }
  }

  for (const c of data.components) {
    if (c.parentId !== null && !byId.has(c.parentId)) errors.push(`${c.id}: unknown parent ${c.parentId}`)

    const seen = new Set<string>()
    let node: Component | undefined = c
    while (node) {
      if (seen.has(node.id)) {
        errors.push(`${c.id}: parent cycle`)
        break
      }
      seen.add(node.id)
      node = node.parentId ? byId.get(node.parentId) : undefined
    }

    for (const id of c.related ?? []) {
      if (!byId.has(id)) errors.push(`${c.id}: unknown related component ${id}`)
    }

    for (const { id } of c.includes ?? []) {
      if (!byId.has(id)) errors.push(`${c.id}: unknown included component ${id}`)
    }

    for (const s of c.specs) {
      const where = `${c.id} / ${s.label}`
      if (!STATUSES.includes(s.status)) errors.push(`${where}: unknown status ${s.status}`)
      if (s.sourceId && !data.sources[s.sourceId]) errors.push(`${where}: unknown source ${s.sourceId}`)
      if (s.status === 'verified' && !s.sourceId) errors.push(`${where}: verified value needs a source`)
      if ((s.value === null) !== (s.status === 'unavailable')) {
        errors.push(`${where}: a null value and status "unavailable" must go together`)
      }
    }
  }
  return errors
}
