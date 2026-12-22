import { exact, positive, publicPost, record, validAlias, validId, versioned, type PublicPost } from '../common.ts'
import type { VideoSelection } from '../video-agent/index.ts'

export type Lookup =
  | { code: 'EMPTY' | 'UNSUPPORTED' | 'LOOKUP_FAILED' }
  | { site: 'VIDEO'; code: 'MATCH'; posts: PublicPost[] }

export function readTool(name: unknown, args: unknown): VideoSelection | undefined {
  if (name === 'lookup_profile' && exact(args, ['alias']) && validAlias(args.alias))
    return { action: name, args: { alias: args.alias } }
  if (name === 'get_post_public' && exact(args, ['service', 'postId']) &&
      args.service === 'VIDEO' && validId(args.postId))
    return { action: name, args: { service: 'VIDEO', postId: args.postId } }
}

// The site supplies its current public rows. A duration is never a scene timestamp.
export function lookup(tool: VideoSelection, rows: unknown): Lookup {
  if (!Array.isArray(rows)) return { code: 'LOOKUP_FAILED' }
  const posts: PublicPost[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!record(row)) return { code: 'LOOKUP_FAILED' }
    if (row.service === 'PROFILE' || row.service === 'PHOTO') continue
    if (!versioned(row, 'VIDEO')) return { code: 'LOOKUP_FAILED' }
    const matches = tool.action === 'lookup_profile'
      ? 'alias' in row && row.alias === tool.args.alias
      : row.postId === tool.args.postId
    if (!matches) continue
    if (seen.has(row.postId) || ('duration' in row && !positive(row.duration)))
      return { code: 'LOOKUP_FAILED' }
    seen.add(row.postId)
    posts.push(publicPost(row))
  }
  // #27 uses a list even for a single video. Missing duration stays absent.
  return posts.length ? { site: 'VIDEO', code: 'MATCH', posts } : { code: 'EMPTY' }
}

// #27 fixture adapter. Actual MCP clients cannot provide rows.
export function solve(input: unknown): Lookup {
  if (!record(input)) return { code: 'UNSUPPORTED' }
  const { action, rows, ...args } = input
  const tool = readTool(action, args)
  return tool ? lookup(tool, rows) : { code: 'UNSUPPORTED' }
}
