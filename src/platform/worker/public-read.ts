import { mcp, publicTools } from '../server/mcp-rpc.ts'
import { socialOptions } from '../social-mcp/options.ts'
import { videoOptions } from '../video-mcp/options.ts'
import type { Library } from '../fixtures/catalog.ts'
import type { Req } from '../server/json.ts'
import type { PageBook } from '../server/public-pages.ts'
import { asset, type Env, type Reply } from './transport.ts'

// Load only the shared definition outside the object queue. Pick the current
// rows after the caller has revalidated the visitor's grant.
export async function publicRead(env: Env) {
  const options = env.SITE === 'SOCIAL' ? socialOptions : videoOptions
  const network = await asset(env, '/' + env.SITE.toLowerCase() + '.network.json')
  const definition = await network.json()
  const tools = publicTools(options, definition.tools[0].function.parameters.properties)
  return async (req: Req, res: Reply, db: Library, pages?: PageBook) => {
    await mcp(req, res, {
      site: env.SITE, db, origin: env.SITE_ORIGIN, desk: env.DESK_ORIGIN,
    }, options, tools, pages)
    return res.response()
  }
}
