import { useState } from 'react'
import { pathTo, type Index } from '../data/hierarchy.ts'
import type { Component } from '../data/schema.ts'
import { useStore } from '../store.ts'

/** Systems are listed first. */
const GROUP_ORDER = ['Systems']
const rank = (c: Component) => {
  const at = GROUP_ORDER.indexOf(c.group ?? '')
  return at === -1 ? GROUP_ORDER.length : at
}

export default function ComponentTree({ index }: { index: Index }) {
  const [query, setQuery] = useState('')
  /** Systems (and assemblies within them) whose parts have been dropped down with their arrow. */
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggle = (id: string) =>
    setExpanded((now) => {
      const next = new Set(now)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const { selectedId, focusId, select, hover } = useStore()
  const open = new Set(pathTo(index, focusId).map((c) => c.id))
  const needle = query.trim().toLowerCase()
  const matches = needle
    ? [...index.byId.values()].filter((c) => `${c.name} ${c.category}`.toLowerCase().includes(needle))
    : null

  const item = (component: Component, label = component.name) => (
    <button
      className={component.id === selectedId ? 'current' : undefined}
      aria-current={component.id === selectedId}
      onClick={() => select(index, component.id)}
      onMouseEnter={() => hover(component.id)}
      onMouseLeave={() => hover(null)}
    >
      {label}
    </button>
  )

  /**
   * One level of the list. Under Systems each entry has its own drop-down arrow; elsewhere an
   * assembly lists its parts while it is open.
   */
  const branch = (parentId: string | null, dropDown = false) => (
    <ul>
      {(parentId === null
        ? [...(index.children.get(null) ?? [])].sort((a, b) => rank(a) - rank(b))
        : index.children.get(parentId) ?? []
      ).map((c, i, all) => {
        const byArrow = dropDown || (parentId === null && c.group === 'Systems')
        const hasParts = index.children.has(c.id) || (c.includes?.length ?? 0) > 0
        const showParts = byArrow ? expanded.has(c.id) : open.has(c.id) && index.children.has(c.id)
        return (
          <li key={c.id}>
            {c.group && c.group !== all[i - 1]?.group && <h2 className="group">{c.group}</h2>}
            {byArrow && hasParts ? (
              <div className="tree-row">
                {item(c)}
                <button className="drop" aria-expanded={expanded.has(c.id)}
                  aria-label={`${expanded.has(c.id) ? 'Hide' : 'Show'} the parts of ${c.name}`}
                  onClick={() => toggle(c.id)}>
                  {expanded.has(c.id) ? '▾' : '▸'}
                </button>
              </div>
            ) : item(c)}
            {showParts && branch(c.id, byArrow)}
          </li>
        )
      })}
      {(dropDown ? parentId !== null : parentId === focusId) &&
        // Parts borrowed from other assemblies, listed after the view's own parts.
        (index.byId.get(parentId ?? '')?.includes ?? []).map(({ id }) => (
          <li key={id}>{item(index.byId.get(id)!)}</li>
        ))}
    </ul>
  )

  return (
    <>
      <input type="search" placeholder="Search parts" aria-label="Search parts" value={query} onChange={(e) => setQuery(e.target.value)} />
      {matches ? (
        matches.length ? (
          <ul>
            {matches.map((c) => (
              <li key={c.id}>{item(c, pathTo(index, c.id).map((p) => p.name).join(' › '))}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No matching parts.</p>
        )
      ) : (
        branch(null)
      )}
    </>
  )
}
