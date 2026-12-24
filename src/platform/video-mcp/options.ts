import type { McpOptions } from '../server/mcp-rpc.ts'
import { lookup, readTool } from './index.ts'

export const videoOptions: McpOptions = {
  site: 'VIDEO',
  serverName: 'Frame-public',
  listDescription: 'List the current public videos of one Frame channel.',
  singleDescription: 'Read one public Frame video by its exact string post ID. Return a one-item list on a match.',
  prepare(name, args) {
    const tool = readTool(name, args)
    return tool ? rows => lookup(tool, rows) : undefined
  },
}
