import photos from '../scripts/photos.json' with { type: 'json' }
import { search } from './search.mjs'
import { sha256 } from './input.ts'

// 위키 4쪽. 한 사람의 앞 세 장만 등록하고 나머지는 모두 검색 대상으로 둔다.
async function benchmark(files, signal) {
  const byName = new Map(files.map((f) => [f.name, f]))
  const groups = [],
    pool = [],
    people = new Map()
  for (const [i, row] of photos.entries()) {
    signal.throwIfAborted()
    if (!/^\d{3}_/.test(row.name)) continue
    const id = String(i + 1).padStart(3, '0')
    const file = byName.get(row.name)
    if (!file || file.size > 16 * 1024 ** 2 || (await sha256(await file.arrayBuffer())) !== row.sha256)
      throw Error('공통 사진 ' + row.name + ' 확인 실패. 위키 원본 사진을 선택하세요.')
    const key = row.name.split('_')[0]
    if (!people.has(key)) {
      const group = { person: 'F' + (people.size + 1), refs: [] }
      people.set(key, group)
      groups.push(group)
    }
    const group = people.get(key)
    const role = ['front', 'left', 'right'][group.refs.length] ?? 'candidate'
    const item = { id, file, person: group.person, role, side: row.name.includes('profile-') }
    if (role === 'candidate') pool.push(item)
    else group.refs.push(item)
  }
  if (groups.length !== 8 || pool.length !== 26 || pool.filter((p) => p.side).length !== 16)
    throw Error('공통 사진 구성 오류')
  return { groups, pool }
}

// 위키 6쪽의 화질 조건. 등록 사진은 두 경우 모두 원본을 사용한다.
async function compressed(pool, signal) {
  const result = []
  for (const item of pool) {
    signal.throwIfAborted()
    const image = await createImageBitmap(item.file, { imageOrientation: 'from-image' })
    try {
      const ratio = Math.min(1, 120 / Math.max(image.width, image.height))
      const canvas = new OffscreenCanvas(
        Math.round(image.width * ratio),
        Math.round(image.height * ratio),
      )
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.42 })
      result.push({ ...item, file: new File([blob], item.file.name, { type: blob.type }) })
    } finally {
      image.close()
    }
  }
  return result
}

function metrics(rows) {
  const own = rows.filter((r) => r.person === r.target)
  const other = rows.filter((r) => r.person !== r.target)
  const hits = own.filter((r) => r.status === 'keep')
  return {
    '본인 발견': hits.length + '/' + own.length,
    '옆얼굴 발견': hits.filter((r) => r.side).length + '/' + own.filter((r) => r.side).length,
    '타인 오탐': other.filter((r) => r.status === 'keep').length + '/' + other.length,
    '본인 보류': own.filter((r) => r.status === 'hold').length,
    '타인 보류': other.filter((r) => r.status === 'hold').length,
    재검사: rows.filter((r) => r.second).length,
  }
}

// 화면과 분리한 발표 4·6쪽의 고정 표본 평가. 원본과 압축본을 따로 호출한다.
export async function evaluateWiki(
  files,
  { compress = false, signal = new AbortController().signal, progress = () => {} } = {},
) {
  const { groups, pool } = await benchmark(Array.from(files), signal)
  const rows = await search(
    { groups, pool: compress ? await compressed(pool, signal) : pool },
    signal,
    progress,
  )
  return { metrics: metrics(rows), rows }
}
