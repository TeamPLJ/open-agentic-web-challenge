import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
export type Req = IncomingMessage
export type Res = ServerResponse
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
  const chunks: Buffer[] = []
  for await (const ch of req) {
    size += ch.length
    if (size > 16384) throw Error('body')
    chunks.push(ch)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}
export function serve(res: Res, url: URL, type: string, req?: Req) {
  const { size } = statSync(url)
  const range = req?.headers.range
  let start = 0,
    end = size - 1
  res.setHeader('Content-Type', type)
  if (req) res.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    const pair = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (pair) {
      if (pair[1]) {
        start = Number(pair[1])
        if (pair[2]) end = Math.min(end, Number(pair[2]))
      } else start = Math.max(0, size - Number(pair[2]))
    }
    if (!pair || start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      res.end()
      return
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.setHeader('Content-Length', end - start + 1)
  res.writeHead(range ? 206 : 200)
  if (req?.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(url, { start, end })
  stream.on('error', () => res.destroy())
  res.once('close', () => stream.destroy())
  stream.pipe(res)
}
export function protect(res: Res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  )
}
