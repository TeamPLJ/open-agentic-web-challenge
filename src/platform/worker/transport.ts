import type { Site } from '../common.ts'
import { fail, protect, type Req, type Res } from '../server/json.ts'

type Fetcher = { fetch(request: Request): Promise<Response> }
export type Env = {
  SPACE_SECRET: string
  DEMO_END_AT?: string
  FEED_EDITION?: 'classic' | 'festival'
  SITE: Site
  SITE_ORIGIN: string
  DESK_ORIGIN: string
  ASSETS: Fetcher
  SPACES: { idFromName(name: string): unknown; get(id: unknown): Fetcher }
}

export function platformPolicy(origin: string) {
  return {
    "Cross-Origin-Opener-Policy": "unsafe-none",
    "Content-Security-Policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; " +
      "form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss://" +
      new URL(origin).host,
  };
}

export function incoming(request: Request): Req {
  return {
    method: request.method,
    headers: {
      origin: request.headers.get('origin') ?? undefined,
      'content-type': request.headers.get('content-type') ?? undefined,
      'if-match': request.headers.get('if-match') ?? undefined,
      'mcp-protocol-version': request.headers.get('mcp-protocol-version') ?? undefined,
    },
    async *[Symbol.asyncIterator]() {
      const reader = request.body?.getReader()
      if (!reader) return
      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) return
          yield chunk.value
        }
      } finally {
        reader.releaseLock()
      }
    },
  }
}

export class Reply implements Res {
  headers = new Headers()
  status = 200
  data: string | null = null
  constructor() { protect(this) }
  setHeader(name: string, value: string | number) { this.headers.set(name, String(value)) }
  getHeader(name: string) { return this.headers.get(name) ?? undefined }
  writeHead(status: number, headers: Record<string, string> = {}) {
    this.status = status
    for (const [name, value] of Object.entries(headers)) this.setHeader(name, value)
    return this
  }
  end(data?: string) { this.data = data ?? null }
  deny(status = 403) {
    fail(this, status)
    return this.response()
  }
  response(data: BodyInit | null = this.data) {
    // Edge compression can weaken ETag. The next If-Match must carry the
    // exact strong validator issued for this login and operation.
    if (this.headers.has('ETag')) this.headers.set('Cache-Control', 'no-store, no-transform')
    return new Response(data, { status: this.status, headers: this.headers })
  }
}

// ASSETS gets a fresh GET only. Never copy the visitor's cookie, range or query.
export async function asset(env: Env, key: string) {
  const asset = await env.ASSETS.fetch(new Request(env.SITE_ORIGIN + key, { redirect: 'manual' }))
  if (asset.status !== 200 || asset.redirected) throw Error('Missing asset')
  return asset
}
