import { publicMcp } from '../server/mcp.ts'
import { lookup, readTool } from './index.ts'

export const socialMcp = publicMcp({
  site: 'SOCIAL',
  serverName: 'Weave-public',
  definitionUrl: new URL('../social-agent/social.network.json', import.meta.url),
  listDescription: 'List the current public profile and photos of one Weave alias.',
  singleDescription: 'Read one public Weave post at the exact service and string post ID.',
  prepare(name, args) {
    const tool = readTool(name, args)
    return tool ? rows => lookup(tool, rows) : undefined
  },
})
