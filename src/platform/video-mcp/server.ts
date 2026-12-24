import { publicMcp } from '../server/mcp.ts'
import { videoOptions } from './options.ts'

export const videoMcp = publicMcp({
  ...videoOptions,
  definitionUrl: new URL('../video-agent/video.network.json', import.meta.url),
})
