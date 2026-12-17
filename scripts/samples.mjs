// 위키와 같은 순서로 원출처에서 67장을 받는다.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import photos from './photos.json' with { type: 'json' }

const folder = 'samples'
await mkdir(folder, { recursive: true })
async function get(i) {
  const row = photos[i]
  const file = folder + '/' + row.name
  let data = await readFile(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  const exists = !!data
  if (!exists) {
    const response = await fetch(row.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) throw Error(file + ' HTTP ' + response.status)
    data = Buffer.from(await response.arrayBuffer())
  }
  if (createHash('sha256').update(data).digest('hex') !== row.sha256)
    throw Error(file + ' SHA-256 불일치')
  if (!exists) await writeFile(file, data, { flag: 'wx' })
}
for (let i = 0; i < photos.length; i += 4) {
  await Promise.all(photos.slice(i, i + 4).map((_, k) => get(i + k)))
  console.log('사진 확인', Math.min(i + 4, photos.length), '/', photos.length)
}
console.log('samples 폴더에 위키 사진 67장 준비 완료')
