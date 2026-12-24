import { publicMcp } from '../server/mcp.ts'
import { socialOptions } from './options.ts'

export const socialMcp = publicMcp({
  ...socialOptions,
  definitionUrl: new URL('../social-agent/social.network.json', import.meta.url),
})
