import type { McpOptions } from '../server/mcp-rpc.ts'
import { lookup, readTool } from './index.ts'

export const socialOptions: McpOptions = {
  site: 'SOCIAL',
  serverName: 'Weave-public',
  listDescription: 'List the current public profile and photos of one Weave alias.',
  singleDescription: 'Read one public Weave post at the exact service and string post ID.',
  prepare(name, args) {
    const tool = readTool(name, args)
    return tool ? rows => lookup(tool, rows) : undefined
  },
}
