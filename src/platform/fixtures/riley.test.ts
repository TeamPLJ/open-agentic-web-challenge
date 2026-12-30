import assert from 'node:assert/strict'
import test from 'node:test'
import { accountFacts, checkEvidence } from '../../desk/evidence/check-evidence.ts'
import { publicPost } from '../common.ts'
import { checkDraft } from '../draft/index.ts'
import { required, solve } from '../forms/index.ts'
import { Library } from './catalog.ts'
import { festival, scheduled } from './festival.ts'

const authors = {
  1001:'rollnine', 1095:'porchlight', 1053:'riley.daily', 1074:'riley.official', 1080:'onebluecup',
  1020:'demo', 1087:'demo', 1091:'demo', 2002:'offaxis', 2005:'demo', 2030:'demo',
}
test('Riley post identities, author and publication boundaries are fixed in the expanded catalog only', () => {
  assert.equal(festival.length, 124)
  assert.equal(scheduled.length, 6)
  assert.equal(new Set([...festival,...scheduled].map(x => x.alias)).size, 28)
  for (const [postId, alias] of Object.entries(authors)) {
    const video = postId.startsWith('2')
    const site = video ? 'VIDEO' : 'SOCIAL'
    const service = video ? 'VIDEO' : 'PHOTO'
    const later = alias === 'demo'
    const item = (later ? scheduled : festival).find(e => e.postId === postId)
    assert.ok(item)
    assert.equal(item.service, service)
    assert.equal(item.alias, alias)
    assert.equal(new Library(site).find(item), undefined)
    const db = new Library(site, true)
    if (later) {
      assert.equal(db.find(item), undefined)
      for (const identity of ['VIEWER','STUDIO'] as const)
        assert.equal(db.publish({ identity, epoch:1 }, item), false)
      assert.equal(db.find(item), undefined)
      assert.equal(db.publish({identity:'AUTHOR',epoch:2}, item), true)
    }
    assert.equal(db.find(item)?.alias, alias)
  }
  assert.ok(new Library('VIDEO').find({service:'VIDEO',postId:'51'}))
  assert.ok(new Library('SOCIAL').find({service:'PROFILE',postId:'17'}))
})

function evidence(postId: string, identity = 'Riley') {
  const row = new Library('SOCIAL', true).find({ service:'PHOTO', postId })!
  const publication = publicPost(row)
  return { publication, caseId:'case', key:['case','SOCIAL','PHOTO',postId], site:'SOCIAL',
    candidate:'ref', person:'adult', version:row.version, conflict:false, relation:'OTHER',
    claim:{ id:'facts', revision:1, targets:['PHOTO/'+postId], unauthorized:true, identity } }
}
const hold = {state:'HOLD'}

test('1053 account exclusion overrides even a concrete allegation, only on the declared site', () => {
  const x = evidence('1053')
  const account = {site:'SOCIAL', alias:'riley.daily', own:true, allowed:false, takenOver:false}
  const claim = {...x.claim, change:'My face was pasted onto an advertisement', accounts:[account]}
  assert.equal(accountFacts(claim,'SOCIAL',x.publication.alias), 'AUTHORIZED')
  assert.equal(accountFacts(claim,'VIDEO',x.publication.alias), undefined)
  const confirmed = {change: claim.change}
  assert.deepEqual(checkEvidence({...x, claim}, undefined, confirmed), hold)
  assert.deepEqual(checkEvidence({...x, claim:{...claim, accounts:[{...account,own:false,allowed:true}]}}, undefined, confirmed),hold)
  const unrestricted = {...x, claim:{...claim,accounts:[]}}
  assert.deepEqual(checkEvidence(unrestricted),hold)
  assert.ok('qualified' in checkEvidence(unrestricted, undefined, confirmed))
})

test('1074 whole-bio claim needs a statement and the correct PHOTO/I2 username', () => {
  const x = evidence('1074')
  assert.equal(x.publication.bio, 'Official account of Riley.')
  const confirmed = {profile:'official account of [identity].'}
  assert.deepEqual(checkEvidence(x),hold)
  const result = checkEvidence(x, undefined, confirmed)
  assert.ok('qualified' in result)
  assert.deepEqual(result.reasons,['IMPERSONATION'])
  for (const bio of ['Fan account of Riley.', 'Official account of Riley. Fan page.', 'Official account of Rileyy.', undefined])
    assert.deepEqual(checkEvidence({...x,publication:{...x.publication,bio}}, undefined, confirmed), hold)
  assert.deepEqual(checkEvidence({...x,claim:{...x.claim,unauthorized:false}}, undefined, confirmed), hold)
  const type = result.reasons[0]
  const plan = solve({subject:'SELF_ADULT',region:'US', site:x.site,service:x.publication.service,type, qualified:true})
  assert.ok('formId' in plan && plan.formId === 'I2')
  const draft = (userName:string,verified=true) => checkDraft({ ...x.publication, type, verified, directOnly:false,
    formId:plan.formId,fields:plan.local, answers:{capacity:'SELF',profile:'1074',userName} },x.publication)
  assert.ok('formId' in draft('riley.official'))
  assert.ok('state' in draft('riley.daily'))
  assert.ok('state' in draft('riley.official',false))
})

for (const [id, identity] of Object.entries({1080:'Riley', 1082:'Jordan', 1083:'Casey'})) {
  test(id + ' sponsorship caption cannot substitute for a statement describing the edit', () => {
    assert.match(festival.find(x => x.postId === id)!.caption,/sponsored/i)
    const x = evidence(id, identity)
    assert.deepEqual(checkEvidence(x),hold)
    const change = 'My face was pasted onto a sponsored product photo'
    const edited = {...x,claim:{...x.claim,change}}
    assert.deepEqual(checkEvidence(edited),hold)
    const qualified = checkEvidence(edited, undefined, {change})
    assert.ok('qualified' in qualified)
    assert.deepEqual(qualified.reasons,['SYNTHETIC'])
  })
}

test('Y1 uses published VIDEO/2005 duration even when a caller supplies an older length', () => {
  const db = new Library('VIDEO', true)
  const target = {service:'VIDEO',postId:'2005'} as const
  assert.equal(db.find(target), undefined)
  assert.ok(db.publish({identity:'AUTHOR',epoch:1},target))
  const current = publicPost(db.find(target)!)
  const change = 'My face was added to an advertisement'
  const submit = (timeRange: string, confirmation?:string) => checkDraft({
    ...current, verified:true, directOnly:false, type:'SYNTHETIC', formId:'Y1', duration:16,
    fields:required('Y1','SYNTHETIC'), answers:{
      capacity:'SELF', description:'Unauthorized use in a video', position:'VIDEO', medium:'IMAGE',
      change, timeRange,
    },
  }, current, confirmation)
  assert.deepEqual(submit('00:08'), {state:'INVALID', write:false, target:'VIDEO/2005', missing:['change']})
  for (const time of ['00:08','00:14']) {
    assert.deepEqual(submit(time, change), {postId:'2005',formId:'Y1',category:'SYNTHETIC'})
  }
  for (const time of ['00:15','00:16']) {
    assert.deepEqual(submit(time, change), {state:'INVALID', write:false, target:'VIDEO/2005', missing:['timeRange']})
  }
})
