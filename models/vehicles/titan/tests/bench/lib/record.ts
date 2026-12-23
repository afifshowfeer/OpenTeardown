/** A table of columns filled row by row on the bench, written out as CSV. */
export class Recorder {
  readonly columns: string[]
  readonly data: number[][]

  constructor(columns: string[]) {
    this.columns = columns
    this.data = columns.map(() => [])
  }

  push(...values: number[]) {
    if (values.length !== this.columns.length) throw new Error(`${values.length} values for ${this.columns.length} columns`)
    for (let i = 0; i < values.length; i++) this.data[i].push(values[i])
  }

  get length() {
    return this.data[0]?.length ?? 0
  }

  column(name: string): number[] {
    const i = this.columns.indexOf(name)
    if (i < 0) throw new Error(`No column "${name}"`)
    return this.data[i]
  }

  last(name: string) {
    const c = this.column(name)
    return c[c.length - 1]
  }

  toCsv(digits = 6): string {
    const lines = [this.columns.join(',')]
    for (let r = 0; r < this.length; r++) lines.push(this.data.map((c) => +c[r].toPrecision(digits)).join(','))
    return lines.join('\n') + '\n'
  }
}
