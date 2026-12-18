import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import type { NetworkInterfaceInfo } from 'os'
import type { AppState } from '@shared/types'
import type { RemoteCommands } from './commands'
import { REMOTE_PAGE } from './page'

export const REMOTE_PORT = 47811
const MAX_BODY = 4096
const VIRTUAL = /vethernet|wsl|docker|vmware|virtualbox|hyper-v|tailscale|zerotier|vpn|nord|wireguard|loopback|tun|tap/i

/** This computer's address on the home network, skipping VPN and virtual adapters. */
export function lanAddress(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string | null {
  const rank = (ip: string): number => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : -1)
  const found = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && rank(a.address) >= 0)
    .map((a) => a.address)
  return found.sort((a, b) => rank(a) - rank(b))[0] ?? null
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest()

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new Error('Too large')
    chunks.push(c as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * Serves the phone page on the home network. It listens on the LAN address
 * only, and every API call needs the key from the link, which is new each
 * time the server starts. The key sits after `#`, so it is never in a request
 * line, and travels as a custom header, which other websites cannot send.
 */
export class RemoteServer {
  private server: Server | null = null

  constructor(
    private readonly commands: Pick<RemoteCommands, 'view' | 'run'>,
    private readonly champions: () => AppState['champions']
  ) {}

  async start(host: string, port = REMOTE_PORT): Promise<string> {
    await this.stop()
    const key = randomBytes(12).toString('base64url')
    const expected = digest(key)
    const server = createServer((req, res) => {
      void this.handle(req, res, expected).catch((e) => {
        if (!res.headersSent) json(res, 400, { ok: false, error: (e as Error).message })
        else res.end()
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => {
        server.off('error', reject)
        resolve()
      })
    })
    this.server = server
    const a = server.address()
    return `http://${host}:${a && typeof a === 'object' ? a.port : port}/#${key}`
  }

  async stop(): Promise<void> {
    const s = this.server
    this.server = null
    if (!s) return
    await new Promise<void>((resolve) => {
      s.close(() => resolve())
      s.closeAllConnections()
    })
  }

  private async handle(req: IncomingMessage, res: ServerResponse, expected: Buffer): Promise<void> {
    const route = `${req.method} ${(req.url ?? '').split('?')[0]}`
    if (route === 'GET /') {
      const nonce = randomBytes(12).toString('base64')
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src https://ddragon.leagueoflegends.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
      })
      res.end(REMOTE_PAGE.replaceAll('__NONCE__', nonce))
      return
    }
    if (!timingSafeEqual(digest(String(req.headers['x-key'] ?? '')), expected)) return json(res, 403, { ok: false, error: 'Wrong key' })
    if (route === 'GET /api/champions')
      return json(res, 200, Object.values(this.champions()).map(({ id, key, name }) => ({ id, key, name })))
    if (route === 'GET /api/state') return json(res, 200, await this.commands.view())
    if (route === 'POST /api/do') {
      const body = await readJson(req)
      const result = await this.commands.run(body).then(
        (message) => ({ ok: true, message }),
        (e) => ({ ok: false, error: (e as Error).message })
      )
      return json(res, 200, result)
    }
    json(res, 404, { ok: false, error: 'Not found' })
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(JSON.stringify(body))
}
