import { createServer } from 'node:http'
const address = '127.0.0.1'

const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ')

export async function serve(port, routes, ready, prepare) {
  const files = routes
  const server = createServer({ maxHeaderSize: 8192 }, async (req, res) => {
    res.setHeader('Content-Security-Policy', policy)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    const fail = (code) => {
      res.writeHead(code)
      res.end()
    }
    const host = address + ':' + server.address().port
    const origin = req.headers.origin
    if (req.headers.host !== host || (origin && origin !== 'http://' + host)) return fail(403)
    const json = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.method === 'GET' && req.url === '/ready') return json(200, ready)
    // 브라우저에서 지정할 수 있는 것은 준비할 종류뿐이다. 파일 업로드는 받지 않는다.
    if (req.method === 'POST' && ['/prepare/models', '/prepare/samples'].includes(req.url)) {
      if (origin !== 'http://' + host || req.headers['x-demo'] !== 'prepare') return fail(403)
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0)
        return fail(400)
      try {
        await prepare(req.url.split('/').pop())
        return json(200, ready)
      } catch (error) {
        return json(500, { error: error.message })
      }
    }
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405)
    const item = files.get(req.url)
    if (!item) return fail(404)
    res.writeHead(200, { 'Content-Type': item.type, 'Content-Length': item.data.byteLength })
    res.end(req.method === 'HEAD' ? undefined : item.data)
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(port, address, resolve),
  )
  return {
    url: 'http://' + address + ':' + server.address().port,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
        server.closeAllConnections()
      }),
  }
}
