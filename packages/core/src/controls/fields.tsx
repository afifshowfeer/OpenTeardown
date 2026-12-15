/** The settings-drawer fields: camera looks, a choice from a list, and a tick box. */

export function Looks<T extends string>({ looks, value, onChange }: {
  looks: Record<T, { label: string }>
  value: T
  onChange: (look: T) => void
}) {
  return (
    <div className="looks" role="group" aria-label="Look at">
      {(Object.keys(looks) as T[]).map((name) => (
        <button key={name} aria-pressed={value === name} onClick={() => onChange(name)}>
          {looks[name].label}
        </button>
      ))}
    </div>
  )
}

export function Select({ label, value, options, onChange }: {
  label: string
  value: number
  options: [number, string][]
  onChange: (value: number) => void
}) {
  return (
    <label>
      {label}{' '}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map(([v, name]) => (
          <option key={v} value={v}>{name}</option>
        ))}
      </select>
    </label>
  )
}

export function Toggle({ label, checked, onChange }: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  )
}
