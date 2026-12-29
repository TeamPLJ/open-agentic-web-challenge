// Build inputs only. Never bundle the answer key, kit or pending flags into a site.
import { readFileSync, lstatSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { digest } from '../src/platform/compare/manifest.ts'
import { festival, scheduled, festivalEdition } from '../src/platform/fixtures/festival.ts'

const read = file => readFileSync(new URL('../'+file,import.meta.url))
export function samplesRoot() {
  return process.env.PLJ_SAMPLES_DIR || (process.env.PLJ_LOCAL_RILEY && dirname(process.env.PLJ_LOCAL_RILEY)) || 'samples'
}
function external(file) {
  const path = file.startsWith('samples/') ? join(samplesRoot(), file.slice(8)) :
    join(process.env.PLJ_MEDIA_DIR || 'src/platform/media', file.slice('src/platform/media/'.length))
  if (!lstatSync(path, {throwIfNoEntry:false})?.isFile()) throw Error('Missing regular fictional input: '+file)
  return readFileSync(path)
}
const known = new Set(JSON.parse(read('scripts/riley-placeholders.json')))
const ids = ['1001','1020','1053','1074','1080','1087','1091','1095','2002','2005','2030']
const originals = { Riley:'1001', Jordan:'1023', Casey:'1038' }
const peopleIds = [...ids,'1008','1011','1015','1023','1038','1068','1076','1078',
  '1082','1083','1089','1100','2027','2028','2029'].sort()
const kit = ['face-1','face-2','face-3','original','scene']

export function inventory(load=external) {
  const rows = [...festival,...scheduled].sort((a,b)=>Number(a.postId)-Number(b.postId))
  const assets = {}, assigned = {}
  const hashes = rows.map(({postId,media,service}) => {
    const exts = service === 'VIDEO' ? ['jpg','mp4'] : ['jpg']
    const list = exts.map(ext=>digest(load('src/platform/media/'+media+'.'+ext)))
    if (peopleIds.includes(postId)) assigned[postId] = list
    if (ids.includes(postId)) assets[postId] = list
    return list
  })
  const edition = 'festival-20261228-'+digest(JSON.stringify([festival,scheduled,hashes])).slice(0,16)
  if (edition !== festivalEdition) throw Error('MEDIA_EDITION_MISMATCH')
  const kits = Object.fromEntries(Object.keys(originals).map(person => [
    person, kit.map(name=>digest(load('samples/'+person+'/'+name+'.jpg')))
  ]))
  return {edition, assets, kit:kits.Riley, people:{edition,kits,assets:assigned}}
}

export function validate(record, actual, local=false) {
  const {edition,assets,kit} = actual
  if (record?.edition !== edition || !isDeepStrictEqual(record.assets,assets) ||
      !isDeepStrictEqual(record.kit,kit) || !isDeepStrictEqual(Object.keys(assets),ids) ||
      kit.length !== 5 || kit[3] !== assets['1001'][0]) throw Error('RILEY_ASSET_MISMATCH')
  const slots = {A2:[kit[1]],A3:[kit[2]], ...assets}
  const hashes = [kit[0],kit[4],...Object.values(slots).flat()]
  if (new Set(hashes).size !== hashes.length || !hashes.every(h=>/^[a-f0-9]{64}$/.test(h)))
    throw Error('RILEY_DUPLICATE_OR_INVALID_ASSET')
  const pending = Object.keys(slots).filter(k=>slots[k].some(hash=>known.has(hash)))
  if (!Array.isArray(record.pending) || !isDeepStrictEqual([...record.pending].sort(),pending.sort()))
    throw Error('RILEY_PENDING_MISMATCH')
  if (!local && pending.length) throw Error('RILEY_PLACEHOLDERS: '+pending.join(', '))
  return pending
}

// This broader manifest is independent of the Riley release metadata. Reusing
// a JPEG as an exact original is intentional only in the three named slots.
export function validatePeople(record, actual, local=false) {
  const {kits,assets} = actual
  if (!isDeepStrictEqual(record,actual) || !isDeepStrictEqual(Object.keys(assets),peopleIds) ||
      !isDeepStrictEqual(Object.keys(kits).sort(), Object.keys(originals).sort()))
    throw Error('PEOPLE_ASSET_MISMATCH')
  const slots = {...assets}
  for (const id of peopleIds) {
    if (!Array.isArray(assets[id]) || assets[id].length !== (id.startsWith('2') ? 2 : 1))
      throw Error('PEOPLE_ASSET_MISMATCH')
  }
  for (const [name,id] of Object.entries(originals)) {
    const references = kits[name]
    if (!Array.isArray(references) || references.length !== kit.length || references[3] !== assets[id][0])
      throw Error('PEOPLE_ORIGINAL_MISMATCH')
    slots[name] = references.filter((_,i)=>i!==3)
  }
  const hashes = Object.values(slots).flat()
  if (new Set(hashes).size !== hashes.length || !hashes.every(h=>typeof h==='string' && /^[a-f0-9]{64}$/.test(h)))
    throw Error('PEOPLE_DUPLICATE_OR_INVALID_ASSET')
  const pending = Object.keys(slots).filter(id=>slots[id].some(hash=>known.has(hash)))
  if (!local && pending.length) throw Error('PEOPLE_PLACEHOLDERS: '+pending.join(', '))
  return pending
}

export function checkRiley(local=false) {
  const record = JSON.parse(read('scripts/riley-release.json'))
  const actual = inventory()
  const pending = validate(record,actual,local)
  const people = JSON.parse(read('scripts/people-release.json'))
  return [...new Set([...pending,...validatePeople(people,actual.people,local)])]
}
if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length > 1 || args.length && !['--local','--build'].includes(args[0])) throw Error('Invalid media check mode')
  if (args[0] === '--build' && process.env.PLJ_FEED_EDITION !== 'festival' ||
      args[0] === '--local' && !(process.env.PLJ_MEDIA_DIR && process.env.PLJ_SAMPLES_DIR)) {
    console.log('Building without the full festival inventory.')
  } else {
    const pending = checkRiley(args[0]==='--local')
    console.log(pending.length ? 'Festival media local only: '+pending.join(', ') : 'Riley, Jordan and Casey media verified')
  }
}
