import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {digest} from '../src/platform/compare/manifest.ts'
import {checkRiley,inventory,validate,validatePeople} from './riley-media.mjs'

const record = name => JSON.parse(readFileSync(new URL(name+'-release.json',import.meta.url)))
const configured = Boolean(process.env.PLJ_MEDIA_DIR && (process.env.PLJ_SAMPLES_DIR || process.env.PLJ_LOCAL_RILEY))
// CI without the private media still tests the complete signed-off hash inventory.
// A configured rehearsal must read all actual bytes, even when one is missing.
const actual = configured ? inventory() : {...record('riley'),people:record('people')}
const pendingSlots = () => configured ? checkRiley(true) : validate(record('riley'),actual,true)
const known = JSON.parse(readFileSync(new URL('riley-placeholders.json',import.meta.url)))
test('current media and kit hashes agree, including A4, and pending builds are local only',()=>{
  validatePeople(record('people'),actual.people,true)
  if (!configured) return assert.throws(()=>checkRiley(),/Missing regular fictional input/)
  if (checkRiley(true).length) assert.throws(()=>checkRiley(),/(RILEY|PEOPLE)_PLACEHOLDERS/)
  else assert.deepEqual(checkRiley(),[])
})
test('each missing input blocks release even when the other five have been replaced',()=>{
  const clean = JSON.parse(JSON.stringify(actual),(_,v)=>known.includes(v)?digest('test-'+v):v)
  assert.deepEqual(validate({...clean,pending:[]},clean),[])
  for (const [id,index] of Object.entries({A2:0,A3:1,1080:2,2002:3,2005:5,2030:7})) {
    const fixture = structuredClone(clean)
    if (id.startsWith('A')) fixture.kit[index+1] = known[index]
    else fixture.assets[id][id==='1080'?0:1] = known[index]
    assert.throws(()=>validate({...fixture,pending:[id]},fixture),/RILEY_PLACEHOLDERS/)
    assert.throws(()=>validate({...fixture,pending:[]},fixture),/RILEY_PENDING_MISMATCH/)
  }
})
test('wrong slot, tampered edition and broken exact copy fail before release',()=>{
  const record={...structuredClone(actual),pending:pendingSlots()}
  const changed = structuredClone(record)
  ;[changed.assets['1053'],changed.assets['1074']] = [record.assets['1074'],record.assets['1053']]
  for(const item of [changed,{...record,edition:'old'}, {...record,kit:record.kit.toReversed()}])
    assert.throws(()=>validate(item,actual,true),/RILEY_ASSET_MISMATCH/)
  assert.throws(()=>inventory(()=>Buffer.from('changed')),/MEDIA_EDITION_MISMATCH/)
})

test('public entry points cannot sidestep the local-only inputs',async()=>{
  const scripts=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).scripts
  assert.ok(scripts.build.startsWith('node scripts/riley-media.mjs --build && '))
  const {spawnSync}=await import('node:child_process')
  const env={PATH:process.env.PATH, PLJ_FEED_EDITION:'festival',PLJ_MEDIA_DIR:'dist/nonexistent-test-input'}
  const result=spawnSync(process.execPath,['scripts/riley-media.mjs','--build'],{encoding:'utf8',env})
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/Missing regular fictional input/)
})

test('all 26 assigned posts and each five-image kit are checked, including B4 and C4', () => {
  const source = actual.people
  assert.ok(source, 'missing three-person inventory')
  assert.equal(Object.keys(source.assets).length,26)
  for (const [name,id] of Object.entries({Riley:'1001',Jordan:'1023',Casey:'1038'})) {
    assert.equal(source.kits[name].length,5)
    assert.equal(source.kits[name][3],source.assets[id][0])
    const wrong = structuredClone(source)
    wrong.kits[name][3] = digest('wrong original')
    assert.throws(()=>validatePeople(wrong,wrong),/PEOPLE_ORIGINAL_MISMATCH/)
    const swapped = structuredClone(source)
    swapped.kits[name].reverse()
    assert.throws(()=>validatePeople(swapped,source),/PEOPLE_ASSET_MISMATCH/)
  }
  const changed = structuredClone(source)
  ;[changed.assets['1082'],changed.assets['1083']] = [source.assets['1083'],source.assets['1082']]
  assert.throws(()=>validatePeople(changed,source),/PEOPLE_ASSET_MISMATCH/)
  delete changed.assets['1076']
  assert.throws(()=>validatePeople(changed,changed),/PEOPLE_ASSET_MISMATCH/)
  const duplicate = structuredClone(source)
  duplicate.kits.Jordan[1] = duplicate.kits.Casey[1]
  assert.throws(()=>validatePeople(duplicate,duplicate),/PEOPLE_DUPLICATE_OR_INVALID_ASSET/)
})

test('an old poster, clip or photo blocks publication even if the new manifest matches it', () => {
  assert.ok(actual.people, 'missing three-person inventory')
  for (const [id,hashes] of Object.entries(actual.people.assets)) {
    for (const i of hashes.keys()) {
      const changed = structuredClone(actual.people)
      changed.assets[id][i] = known.at(-1)
      if (['1001','1023','1038'].includes(id)) {
        const kit = Object.values(changed.kits).find(k=>k[3]===hashes[i])
        kit[3] = changed.assets[id][i]
      }
      assert.throws(()=>validatePeople(changed,changed),/PEOPLE_PLACEHOLDERS/)
      assert.deepEqual(validatePeople(changed,changed,true),[id])
    }
  }
})
