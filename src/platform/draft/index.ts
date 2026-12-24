import {
  record,
  validId,
  positive,
  text,
  versioned,
  same,
  exact,
  type PublicPost,
  type Versioned,
} from '../common.ts'
import { formId, services, supports, required, type Form, type Category } from '../forms/index.ts'
export type Report = { postId: string; formId: Form; category: Category; requestId: string }
export type NotReady = {
  state: 'NEED_INPUT' | 'INVALID' | 'GUIDANCE'
  write: false
  missing?: string[]
  target?: string
}
export type Draft = Report | NotReady
export type DraftCheck = Omit<Report, 'requestId'> | NotReady
export function identifier(v: unknown): v is string {
  return text(v, 100) && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v)
}
// Local issued identifiers are opaque tokens. Do not accept sentences or URLs as request numbers.
export function requestNumber(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(v)
}
export function report(x: unknown): x is Report {
  return (
    exact(x, ['formId', 'category', 'requestId', 'postId']) &&
    validId(x.postId) &&
    requestNumber(x.requestId) &&
    formId(x.formId) &&
    supports(x.formId, x.category)
  )
}
export function rejected(): NotReady {
  return { state: 'INVALID', write: false }
}
const guide = (): NotReady => ({ state: 'GUIDANCE', write: false })
function missing(v: unknown) {
  return v === null || v === undefined || (typeof v === 'string' && !v.trim())
}
export function stampSeconds(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{2,}:[0-5]\d$/.test(v)) return null
  const [m, s] = v.split(':')
  const seconds = Number(m) * 60 + Number(s)
  return Number.isSafeInteger(seconds) ? seconds : null
}
// D09 markers plus common standalone replies. This is not a free-text classifier.
const unknownChanges = new Set(['모름', '미확인', '모르겠어요', '잘 모르겠어요', 'unknown', 'not sure', "i don't know"])

function checkAnswers(x: unknown, post?: PublicPost): DraftCheck {
  if (!record(x)) return rejected()
  if (
    typeof x.directOnly !== 'boolean' ||
    x.verified !== true ||
    !formId(x.formId) ||
    !supports(x.formId, x.type) ||
    x.service !== services[x.formId] ||
    !validId(x.postId) ||
    !record(x.answers) ||
    !Array.isArray(x.fields)
  )
    return rejected()
  const { formId: id, postId, service, type, answers, fields } = x
  const expected = required(id, type)
  if (
    expected.length !== fields.length ||
    expected.some((f, i) => f !== fields[i]) ||
    Object.keys(answers).some((k) => !expected.includes(k))
  )
    return rejected()
  const target = service + '/' + postId
  for (const [field, value] of Object.entries({ capacity: 'SELF', kind: type, profile: postId })) {
    if (Object.hasOwn(answers, field) && !missing(answers[field]) && answers[field] !== value) return rejected()
  }
  if (x.directOnly) return guide()
  if (id === 'F1') {
    // Only an adult at creation can be asked about publication.
    const age = Object.hasOwn(answers, 'ageAtCreation') ? answers.ageAtCreation : undefined
    if (age === 'MINOR') return guide()
    if (age !== 'ADULT') return {
      state: missing(age) ? 'NEED_INPUT' : 'INVALID', write: false, target, missing: ['ageAtCreation'],
    }
    const consent = Object.hasOwn(answers, 'consent') ? answers.consent : undefined
    if (consent === true) return guide()
    if (!missing(consent) && typeof consent !== 'boolean')
      return { state: 'INVALID', write: false, target, missing: ['consent'] }
  }
  const errors: string[] = []
  // Only the live path has P04 metadata. Missing public data requires another lookup.
  if (post && (id === 'F2' || id === 'I2')) {
    const field = id === 'F2' ? 'displayName' : 'userName'
    const current = id === 'F2' ? post.displayName : post.alias
    if (!text(current)) return rejected()
    if (!missing(answers[field]) && answers[field] !== current) errors.push(field)
  }
  if (id === 'Y1') {
    const { position, medium, change, timeRange } = answers
    if (!missing(position) && position !== 'VIDEO') errors.push('position')
    if (!missing(medium) && medium !== 'IMAGE' && medium !== 'VOICE') errors.push('medium')
    if (type === 'SYNTHETIC' && !missing(change)) {
      if (typeof change !== 'string' ||
          unknownChanges.has(change.trim().toLowerCase().replaceAll('’', "'").replace(/[.!?。…]+$/u, '').trim()))
        errors.push('change')
    }
    if (!missing(timeRange)) {
      const seconds = stampSeconds(timeRange)
      if (seconds === null || (Object.hasOwn(x, 'duration') && (!positive(x.duration) || seconds >= x.duration)))
        errors.push('timeRange')
    }
  }
  if (errors.length) return { state: 'INVALID', write: false, missing: errors, target }
  const absent = expected.filter((k) => !Object.hasOwn(answers, k) || missing(answers[k]))
  if (absent.length) return { state: 'NEED_INPUT', write: false, target, missing: absent }
  for (const [field, value] of Object.entries(answers))
    if (field !== 'consent' && typeof value !== 'string') return rejected()
  if (
    id === 'I1' &&
    (answers.subject !== 'SELF' || answers.relationship !== 'SELF' || answers.position !== 'PHOTO')
  )
    return rejected()
  return { postId, formId: id, category: type }
}

export function issueDraft(checked: DraftCheck, issue: () => unknown): Draft {
  if ('state' in checked) return checked
  let requestId: unknown
  try {
    requestId = issue()
  } catch {
    return rejected()
  }
  if (!requestNumber(requestId)) return rejected()
  const { postId, formId, category } = checked
  return { postId, formId, category, requestId }
}
// Standalone examples supply a deterministic issued identifier and may omit duration.
export function solve(x: unknown) {
  return issueDraft(checkAnswers(x), () => (record(x) ? x.issued : null))
}

// Live path: only current, unique metadata can supply duration.
export function currentPost(basis: Versioned, posts: PublicPost[]): PublicPost | undefined {
  if (!versioned(basis) || !Array.isArray(posts) || !Array.from(posts).every(row => versioned(row))) return
  const hits = posts.filter((row) => same(row, basis))
  if (hits.length !== 1 || hits[0].version !== basis.version) return
  if (basis.service === 'VIDEO' && !positive(hits[0].duration)) return
  return hits[0]
}

export function checkDraft(x: unknown, post: PublicPost): DraftCheck {
  if (!record(x) || x.service !== post.service || x.postId !== post.postId ||
      ('version' in x && x.version !== post.version)) return rejected()
  return checkAnswers({ ...x, duration: post.duration }, post)
}

export function prepareDraft(x: unknown, basis: Versioned, posts: PublicPost[], issue: () => string): Draft {
  const post = currentPost(basis, posts)
  return post ? issueDraft(checkDraft(x, post), issue) : rejected()
}
