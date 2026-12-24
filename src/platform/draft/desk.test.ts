import assert from 'node:assert/strict'
import test from 'node:test'
import { approveDraft } from '../../desk/approval/approve-draft.ts'
import { checkEligibility } from '../../desk/eligibility/check-eligibility.ts'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { shareAnswers, type ShareResult } from '../../desk/questions/share-answers.ts'
import { selectDraftTarget } from '../../desk/selection/select-draft-target.ts'
import { recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { key, type PublicPost } from '../common.ts'
import { Library } from '../fixtures/catalog.ts'
import { selectForm, type Category } from '../forms/index.ts'
import { solve as readSocial } from '../social-mcp/index.ts'
import { solve as readVideo } from '../video-mcp/index.ts'
import { checkDeskDraft, draftFromDesk } from './desk.ts'

function scene(post: PublicPost, type: Category, answers: Record<string, string | boolean>) {
  const { service, postId, version } = post
  const site = service === 'VIDEO' ? 'VIDEO' : 'SOCIAL'
  const eligible = checkEligibility({ caseId: 'C6', subject: 'SELF_ADULT', region: 'US', intimate: true, type, types: [type] })
  assert.ok('subject' in eligible)
  // The evidence and preview reference are fixtures. D10 and P06 decide the target and plan.
  const target = selectDraftTarget({
    key: ['C6', site, service, postId], type, version, candidate: 'A1', reasons: [type],
    previewRef: '/preview/' + key(post) + '/' + version, person: 'U1', qualified: true,
    facts: 'E1', evidenceVersion: 1, basisVersion: version, basisFor: 'A1',
  })
  assert.ok('qualified' in target)
  const plan = selectForm(eligible, target)
  assert.ok('formId' in plan)
  const input = { ...target, ...plan, target: key(post), answers }
  const shared = shareAnswers({ targets: [input] })
  assert.ok('targets' in shared)
  return { eligible, target, input, shared }
}

const video = { service: 'VIDEO', postId: '53', version: 1, duration: 36 } as const
const answers = { capacity: 'SELF', description: '가상 답변', position: 'VIDEO', medium: 'IMAGE' }

test('P05 to D12: only a valid start on the current 36-second clip yields a four-field body', () => {
  const db = new Library('VIDEO')
  assert.ok(db.publish({ identity: 'AUTHOR', epoch: 1 }, video))
  const lookup = () => {
    const list = readVideo({ action: 'lookup_profile', alias: 'demo', rows: db.rows() })
    assert.ok('posts' in list)
    return list.posts
  }
  const posts = lookup()
  const row = posts.find(p => p.postId === '53')!
  assert.equal(row.duration, 36)
  let draws = 0
  const issue = () => 'QV' + ++draws
  const { eligible, target, input, shared } = scene(row, 'NCII', answers)
  const check = (s: ShareResult) => draftFromDesk(eligible, target, s, false, posts, issue)
  const amend = (timeRange: string) => shareAnswers({ targets: [{ ...input, answers: { ...answers, timeRange } }] })
  const correction = { target: 'VIDEO/53', missing: ['timeRange'], write: false }
  assert.deepEqual(check(shared), { ...correction, state: 'NEED_INPUT' })
  for (const stamp of ['00:36', '00:75', '01:15'])
    assert.deepEqual(check(amend(stamp)), { ...correction, state: 'INVALID' })
  assert.equal(draws, 0)
  const filled = amend('00:35')
  assert.ok('targets' in filled)
  assert.deepEqual(checkDeskDraft(eligible, target, filled, false, posts),
    { postId: '53', formId: 'Y1', category: 'NCII' })
  const body = check(filled)
  assert.deepEqual(body, { postId: '53', formId: 'Y1', category: 'NCII', requestId: 'QV1' })
  const grantRecord = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G1', purposes: ['PUBLIC', 'REPORT'],
    consents: { lookup: true, report: true } })
  const binding = { reason: target.type, caseId: target.caseId, site: target.site, account: 'U1',
    origin: 'video.example', session: 'S1', grant: 'G1', purpose: 'REPORT', action: 'report',
    target: key(row), version: row.version, answerVersion: filled.targets[0].answerVersion }
  const gate = { body, grantRecord, binding, postVersion: 1, restored: false, active: true, sent: false }
  assert.deepEqual(approveDraft({ ...gate, approved: false }), { state: 'STOP', calls: 0 })
  assert.deepEqual(approveDraft({ ...gate, approved: true }), { once: true, binding, body })
  assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 }, video, 'REVISE'))
  const current = lookup()
  assert.deepEqual(draftFromDesk(eligible, target, filled, false, current, issue), { state: 'INVALID', write: false })
  assert.deepEqual(approveDraft({ ...gate, approved: true, postVersion: 2 }), { state: 'STOP', calls: 0 })
  assert.equal(draws, 1)
})

test('one case and reason, two videos: never borrow a time, answer row or evidence from a different target', () => {
  const { eligible, target, input } = scene(video, 'NCII', answers)
  const other = scene({ ...video, postId: '51', duration: 60 }, 'NCII', { ...answers, timeRange: '00:12' })
  const shared = shareAnswers({ targets: [other.input, input] })
  assert.ok('targets' in shared)
  let draws = 0
  const check = (s: ShareResult) => draftFromDesk(eligible, target, s, false, [video], () => 'Q' + ++draws)
  assert.deepEqual(check(shared), { state: 'NEED_INPUT', write: false, target: 'VIDEO/53', missing: ['timeRange'] })
  const row = shared.targets[1]
  const broken: ShareResult[] = [
    { state: 'HOLD' }, { state: 'CONFLICT', field: 'target' }, { ...shared, blocked: [row.target] },
    { ...shared, targets: [{ ...row, evidence: ['E2', 1, 1] }] },
    { ...shared, targets: [{ ...row, evidence: ['E1', 1, 2] }] },
    other.shared, { ...shared, targets: [row, row] }, { ...shared, targets: [{ ...row, type: 'SYNTHETIC' }] },
    { ...shared, targets: [{ ...row, evidence: ['E1', 2, 1] }] }, { ...shared, targets: [{ ...row, evidence: undefined }] },
  ]
  for (const s of broken) assert.deepEqual(check(s), { state: 'INVALID', write: false })
  assert.equal(draws, 0)
})

test('F1 desk checks return the same stops without issuing a number or copying answers', () => {
  const post = { service: 'PROFILE', postId: '17', version: 1 } as const
  const base = { capacity: 'SELF', kind: 'NCII' }
  const adult = { ...base, ageAtCreation: 'ADULT' }
  const correction = { target: 'PROFILE/17', write: false }
  let draws = 0
  const issue = () => 'Q' + ++draws
  const check = (answers: Record<string, string | boolean>, expected: object) => {
    const { eligible, target, shared } = scene(post, 'NCII', answers)
    assert.deepEqual(checkDeskDraft(eligible, target, shared, false, [post]), expected)
    assert.deepEqual(draftFromDesk(eligible, target, shared, false, [post], issue), expected)
  }
  check(base, { ...correction, state: 'NEED_INPUT', missing: ['ageAtCreation'] })
  check({ ...base, ageAtCreation: 'MINOR' }, { state: 'GUIDANCE', write: false })
  check(adult, { ...correction, state: 'NEED_INPUT', missing: ['consent'] })
  check({ ...adult, consent: true }, { state: 'GUIDANCE', write: false })
  assert.equal(draws, 0)

  const { eligible, target, shared } = scene(post, 'NCII', { ...adult, consent: false })
  const ready = { postId: '17', formId: 'F1', category: 'NCII' }
  assert.deepEqual(checkDeskDraft(eligible, target, shared, false, [post]), ready)
  const unsupported = { ...eligible, intimate: false }
  assert.deepEqual(checkDeskDraft(unsupported, target, shared, false, [post]), { state: 'GUIDANCE', write: false })
  for (const applicant of [eligible, unsupported])
    assert.deepEqual(checkDeskDraft(applicant, target, shared, false, [{ ...post, version: 2 }]),
      { state: 'INVALID', write: false })
  assert.deepEqual(draftFromDesk(eligible, target, shared, false, [post], issue), { ...ready, requestId: 'Q1' })
  assert.equal(draws, 1)
})

test('Weave keeps confirmed false, distinct services and user-only steps in the tab', () => {
  const rows = new Library('SOCIAL').rows()
  for (const [service, type, formId, values] of [
    ['PROFILE', 'NCII', 'F1', { capacity: 'SELF', kind: 'NCII', consent: false, ageAtCreation: 'ADULT' }],
    ['PROFILE', 'IMPERSONATION', 'F2', { capacity: 'SELF', profile: '17', displayName: 'Gaon Workshop' }],
    ['PHOTO', 'NCII', 'I1', { subject: 'SELF', relationship: 'SELF', position: 'PHOTO' }],
    ['PHOTO', 'IMPERSONATION', 'I2', { capacity: 'SELF', profile: '17', userName: 'tide' }],
  ] as const) {
    const post = readSocial({ service, postId: '17', rows })
    assert.ok('service' in post)
    const posts = [post]
    const { eligible, target, shared } = scene(post, type, values)
    let draws = 0
    const issue = () => 'Q' + ++draws
    assert.deepEqual(recordGlobalIo(() => {
      assert.deepEqual(draftFromDesk(eligible, target, shared, true, posts, issue), { state: 'GUIDANCE', write: false })
      assert.deepEqual(draftFromDesk(eligible, target, shared, false, posts, issue),
        { postId: '17', formId, category: type, requestId: 'Q1' })
    }), [])
    assert.equal(draws, 1)
  }
})

test('P04: impersonation names belong to the current public post, even for the same number', () => {
  const rows = new Library('SOCIAL').rows()
  let draws = 0
  const never = () => 'Q' + ++draws
  for (const [service, field] of [['PROFILE', 'displayName'], ['PHOTO', 'userName']] as const) {
    const post = readSocial({ service, postId: '17', rows })
    assert.ok('service' in post)
    const { eligible, target, shared } = scene(post, 'IMPERSONATION',
      { capacity: 'SELF', profile: '17', [field]: 'demo' })
    assert.deepEqual(draftFromDesk(eligible, target, shared, false, [post], never),
      { state: 'INVALID', write: false, target: service + '/17', missing: [field] })
    const noName = { ...post, alias: undefined, displayName: undefined }
    assert.deepEqual(draftFromDesk(eligible, target, shared, false, [noName], never), { state: 'INVALID', write: false })
    assert.deepEqual(draftFromDesk({ ...eligible, caseId: 'C7' }, target, shared, false, [post], never),
      { state: 'INVALID', write: false })
  }
  assert.equal(draws, 0)
})
