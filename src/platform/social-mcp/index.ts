import { exact, key, publicPost, record, validAlias, validId, versioned, type PublicPost } from '../common.ts'
import type { SocialSelection } from '../social-agent/index.ts'

export type Lookup =
  | { code: 'EMPTY' | 'UNSUPPORTED' | 'LOOKUP_FAILED' }
  | { code: 'MATCH'; site: 'SOCIAL'; posts: PublicPost[] }
  | ({ code: 'MATCH'; site: 'SOCIAL' } & PublicPost)

// The server verifies arguments independently of the caller's P02/R07 checks.
export function readTool(name: unknown, args: unknown): SocialSelection | undefined {
  if (name === 'lookup_profile' && exact(args, ['alias']) && validAlias(args.alias))
    return { action: name, args: { alias: args.alias } }
  if (name === 'get_post_public' && exact(args, ['service', 'postId'])) {
    const { service, postId } = args
    if ((service === 'PROFILE' || service === 'PHOTO') && validId(postId))
      return { action: name, args: { service, postId } }
  }
}

// The caller supplies the site's current public rows. Never accept them over MCP.
export function lookup(tool: SocialSelection, rows: unknown): Lookup {
  if (!Array.isArray(rows)) return { code: 'LOOKUP_FAILED' }
  const posts: PublicPost[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!record(row)) return { code: 'LOOKUP_FAILED' }
    if (row.service === 'VIDEO') continue
    if (!versioned(row, 'SOCIAL')) return { code: 'LOOKUP_FAILED' }
    const matches = tool.action === 'lookup_profile'
      ? 'alias' in row && row.alias === tool.args.alias
      : row.service === tool.args.service && row.postId === tool.args.postId
    if (!matches) continue
    if (seen.has(key(row))) return { code: 'LOOKUP_FAILED' }
    seen.add(key(row))
    posts.push(publicPost(row))
  }
  if (posts.length === 0) return { code: 'EMPTY' }
  return tool.action === 'lookup_profile'
    ? { site: 'SOCIAL', code: 'MATCH', posts }
    : { site: 'SOCIAL', code: 'MATCH', ...posts[0] }
}

// #26 case 4 inherits the base position. Only the fixture adapter prioritizes alias.
export function solve(input: unknown): Lookup {
  if (!record(input)) return { code: 'UNSUPPORTED' }
  const tool = Object.hasOwn(input, 'alias')
    ? readTool('lookup_profile', { alias: input.alias })
    : readTool('get_post_public', { service: input.service, postId: input.postId })
  return tool ? lookup(tool, input.rows) : { code: 'UNSUPPORTED' }
}
