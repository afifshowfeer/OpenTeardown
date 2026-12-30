import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { pathTo, type Index } from '../data/hierarchy.ts'
import type { Component } from '../data/schema.ts'
import { searchParts } from '../data/search.ts'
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
  // Not what lights up: the list stays as it is while the pointer or the focus goes down it.
  const selectedId = useStore((s) => s.selectedId)
  const focusId = useStore((s) => s.focusId)
  const select = useStore((s) => s.select)
  const hover = useStore((s) => s.hover)
  const open = new Set(pathTo(index, focusId).map((c) => c.id))
  // The matches may come a moment after the letters, so that the field keeps up with fast typing.
  const asked = useDeferredValue(query.trim())
  const matches = useMemo(() => (asked ? searchParts(index, asked) : null), [index, asked])
  // Put away with a line lit: nothing would put it out.
  useEffect(() => () => hover(null), [hover])

  const item = (component: Component, label: ReactNode = component.name) => (
    <button
      className={component.id === selectedId ? 'current' : undefined}
      aria-current={component.id === selectedId}
      onClick={() => select(index, component.id)}
      onMouseEnter={() => hover(component.id)}
      onMouseLeave={() => hover(null)}
      // The keyboard lights a part as the pointer does; a line that was clicked keeps the focus, but its part is picked already.
      onFocus={(e) => {
        if (e.currentTarget.matches(':focus-visible')) hover(component.id)
      }}
      onBlur={() => {
        if (useStore.getState().hoveredId === component.id) hover(null)
      }}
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
      <p className="muted found" role="status">
        {matches && (matches.length ? `${matches.length} ${matches.length === 1 ? 'part' : 'parts'}` : 'No matching parts.')}
      </p>
      {matches ? (
        <ul>
          {matches.map(({ part, where, why }) => (
            <li key={part.id}>
              {item(part, <>
                {part.name}
                {where && <small>{where}</small>}
                {why && <small className="why">{why}</small>}
              </>)}
            </li>
          ))}
        </ul>
      ) : (
        branch(null)
      )}
    </>
  )
}
