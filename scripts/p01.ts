import { attachInbox } from '../src/platform/inbox/http.ts'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { socialMcp } from '../src/platform/social-mcp/server.ts'
import { videoMcp } from '../src/platform/video-mcp/server.ts'
import { createSite } from '../src/platform/server/site.ts'

export async function launch(port = 4311) {
  if (!Number.isInteger(port) || port < 1 || port > 65534)
    throw new RangeError('Choose the first of two available ports (1–65534).')
  const desk = 'http://127.0.0.1:4320'
  const apps = [createSite('SOCIAL', port, desk, socialMcp, attachInbox), createSite('VIDEO', port + 1, desk, videoMcp, attachInbox)]
  const stop = () => Promise.all(apps.map(async ({ server, disconnect }) => {
    if (!server.listening) return
    const closed = once(server, 'close')
    server.close()
    disconnect()
    await closed
  }))
  try {
    for (const { server, ctx } of apps) {
      server.listen(Number(new URL(ctx.origin).port || 80), '127.0.0.1')
      await once(server, 'listening')
    }
    return { apps, stop }
  } catch (err) {
    await stop()
    throw err
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { apps, stop } = await launch(Number(process.argv[2] ?? 4311))
  console.log('Weave', apps[0].ctx.origin, '\nFrame', apps[1].ctx.origin)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
