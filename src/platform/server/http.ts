import { comparisonAction } from '../compare/contracts.ts'
import { byteRange } from './range.ts'
import { fail } from './json.ts'
import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
export type Req = IncomingMessage
export type Res = ServerResponse
export { json, body, protect } from './json.ts'
export { fail }

// A closed popup cannot relay session loss. Let only the configured Desk
// distinguish a refused grant from a transport failure, as the worker does.
export function denyGrant(req: Pick<Req, 'method' | 'headers' | 'url'>, res: Parameters<typeof fail>[0], desk: string) {
  const { headers, url } = req
  if (desk && headers.origin === desk && req.method === 'POST' &&
      (url === '/mcp' || comparisonAction(url)) &&
      headers.cookie === undefined && headers.authorization === undefined) {
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Origin', desk)
  }
  return fail(res, 403)
}

export function serve(res: Res, url: URL, type: string, req?: Req) {
  const { size } = statSync(url)
  const range = req?.headers.range
  let start = 0,
    end = size - 1
  res.setHeader('Content-Type', type)
  if (req) res.setHeader('Accept-Ranges', 'bytes')
  if (range !== undefined) {
    const interval = byteRange(range, size)
    if (!interval) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      res.end()
      return
    }
    start = interval.start
    end = interval.end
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
