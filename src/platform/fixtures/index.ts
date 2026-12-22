import {
  exact,
  record,
  same,
  key,
  validAlias,
  validSite,
  versioned,
  text,
  positive,
  type Row,
} from '../common.ts'

type Result = { rows: Row[]; state?: 'HOLD'; previewRef?: string | null }
// This is a local contract boundary. Never expose rows, role, session, or allowedFixtures as HTTP inputs.
export function solve(x: unknown): Result {
  if (!record(x)) return { state: 'HOLD', rows: [] }
  const held: Result = Object.hasOwn(x, 'preview')
    ? { state: 'HOLD', rows: [], previewRef: null }
    : { state: 'HOLD', rows: [] }
  if (
    x.allowed !== true ||
    x.synthetic !== true ||
    !Array.isArray(x.rows) ||
    !x.rows.every((r) => versioned(r))
  )
    return held
  const rows: Row[] = x.rows
  if (Object.hasOwn(x, 'attachment')) {
    const m = x.attachment,
      a = x.authorSession
    if (
      'preview' in x ||
      !validSite(x.site) ||
      x.role !== 'AUTHOR' ||
      !record(a) ||
      !text(a.account) ||
      a.site !== x.site ||
      !validAlias(a.alias) ||
      !versioned(m, x.site) ||
      !exact(m, ['fixture', 'service', 'postId', 'version']) ||
      m.version !== 1 ||
      !('fixture' in m) ||
      !text(m.fixture) ||
      !Array.isArray(x.allowedFixtures) ||
      !x.allowedFixtures.includes(m.fixture) ||
      rows.some((r) => same(r, m))
    )
      return held
    const row: Row = {
      service: m.service,
      postId: m.postId,
      version: 1,
      fixture: m.fixture,
      alias: a.alias,
      author: a.account,
    }
    if (text(x.displayName, 64)) row.displayName = x.displayName
    if (text(x.bio, 300)) row.bio = x.bio
    if (row.service === 'VIDEO' && positive(x.duration)) row.duration = x.duration
    return { rows: [...rows, row] }
  }
  if (Object.hasOwn(x, 'preview')) {
    const p = x.preview
    if (!versioned(p)) return { rows: [], previewRef: null }
    const hits = rows.filter((r) => same(r, p))
    return hits.length === 1 && hits[0].version === p.version
      ? { rows: [{ ...hits[0] }], previewRef: '/preview/' + key(p) + '/' + p.version }
      : { rows: [], previewRef: null }
  }
  return { rows: [...rows] }
}
