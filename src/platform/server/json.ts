/** Minimal JSON transport shared by the local HTTP server and Fetch routes. */
export type Req = {
  method?: string
  headers: { origin?: string; 'if-match'?: string; 'content-type'?: string; 'mcp-protocol-version'?: string | string[] }
  [Symbol.asyncIterator](): AsyncIterator<Uint8Array>
}
export type Res = {
  writeHead(status: number, headers?: Record<string, string>): Res
  setHeader(name: string, value: string | number): unknown
  getHeader(name: string): unknown
  end(data?: string): unknown
}

export function json(res: Res, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}
export function fail(res: Res, status = 400) {
  json(res, status, {
    error: status === 409 ? 'CHANGED' : status === 403 ? 'DENIED' : status === 404 ? 'NOT_FOUND' : 'INVALID',
  })
}
export async function body(req: Req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw Error('type')
  let size = 0
  const bytes = new Uint8Array(16_384)
  for await (const ch of req) {
    if (size + ch.length > bytes.length) throw Error('body')
    bytes.set(ch, size)
    size += ch.length
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))) as unknown
}
export function protect(res: Pick<Res, 'setHeader'>) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  )
}
