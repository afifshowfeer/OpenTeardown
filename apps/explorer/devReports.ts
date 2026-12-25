import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/**
 * Lets a page on this laptop's network send figures back to the laptop (task 10, phase 0): a phone that has run the
 * scripted lap posts its report, and the test drive's bug recorder posts a recording. The dev server and `vite preview`
 * write them into the model pack's docs, so nobody has to read numbers off a phone's screen. Nothing goes to any outside
 * service: only addresses on the local network are answered, and a built site (GitHub Pages) has no such endpoint, so
 * there the page shows the figures instead.
 *
 *   POST /__report/phone  → <docs>/performance/phone/<date>-<device>.json
 *   POST /__report/bug    → <docs>/bugs/<date>-<kind>.json
 *
 * A report that names its vehicle (`vehicle: 'titan'`, the truck's lap) goes to that vehicle's docs in `byVehicle`, so the
 * truck's reports stay out of the car's pack (task 12 phase 12, *provisional*, shared at the join).
 */
export function devReports(docs: string, byVehicle: Record<string, string> = {}): Plugin {
  const handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = (req.url ?? '').split('?')[0]
    const at = url.indexOf('/__report/')
    if (at < 0) return next()
    const kind = url.slice(at + '/__report/'.length)
    if (req.method === 'OPTIONS') return reply(res, 204, '')
    if (req.method !== 'POST' || (kind !== 'phone' && kind !== 'bug')) return reply(res, 404, 'not found')
    if (!local(req.socket.remoteAddress ?? '')) return reply(res, 403, 'local network only')
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      // A bug recording is 20 s of the drive: a few megabytes at most.
      if (size > 16 * 1024 * 1024) req.destroy()
      else chunks.push(c)
    })
    req.on('end', () => {
      let body: Record<string, unknown>
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        return reply(res, 400, 'not JSON')
      }
      const stamp = new Date().toISOString().replace(/[:]/g, '-').replace(/\..+/, '')
      const label = kind === 'phone' ? String((body.device as { name?: string } | undefined)?.name ?? 'device') : String(body.kind ?? 'bug')
      const vehicle = typeof body.vehicle === 'string' ? body.vehicle : ''
      const base = byVehicle[vehicle] ?? docs
      const folder = join(base, kind === 'phone' ? 'performance/phone' : 'bugs')
      const file = join(folder, `${stamp}-${safe(label)}.json`)
      mkdirSync(folder, { recursive: true })
      writeFileSync(file, JSON.stringify(body, null, kind === 'phone' ? 2 : 0))
      console.log(`[reports] ${kind} saved: ${file}`)
      reply(res, 200, JSON.stringify({ saved: file.slice(base.length + 1).replace(/\\/g, '/') }))
    })
  }
  return {
    name: 'openteardown-dev-reports',
    configureServer: (server) => { server.middlewares.use(handler) },
    configurePreviewServer: (server) => { server.middlewares.use(handler) },
  }
}

function reply(res: ServerResponse, status: number, body: string) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(body)
}

/** Loopback and the private ranges (10/8, 172.16/12, 192.168/16, IPv6 link-local and unique local). */
export function local(address: string) {
  const a = address.replace(/^::ffff:/, '')
  if (a === '::1' || a.startsWith('127.')) return true
  if (a.startsWith('10.') || a.startsWith('192.168.')) return true
  const m = /^172\.(\d+)\./.exec(a)
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true
  return /^f[cde][0-9a-f]{2}:/i.test(a)
}

/** A file name from a device's name: letters, digits and dashes. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'device'
