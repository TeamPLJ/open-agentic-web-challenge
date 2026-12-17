// 브라우저용 공개 API. 사진 번호는 호출 안에서만 쓰며 파일 이름이 중복돼도 구별한다.
import { analyzeBatch, erase } from './client.ts'
import { baseline } from './types.ts'
import { clearMarks, copyBatch } from './copy/client.ts'
import { compare } from './copy/compare.ts'
import { labels } from './copy/directions.ts'
import { inputLimits } from './input.ts'
import { search } from './search.mjs'
export { band } from './search.mjs'
export { evaluateWiki } from './wiki.mjs'

const noop = () => {}
function photos(refs, pool) {
  const a = Array.from(refs),
    b = Array.from(pool)
  if (a.length < 1 || a.length > 3) throw Error('기준 사진은 1~3장입니다.')
  if (!b.length || b.length > inputLimits.candidates) throw Error('비교 사진은 1~120장입니다.')
  const item = (file, i, ref) => {
    if (!(file instanceof File) || file.size > inputLimits.bytes)
      throw Error('사진 파일과 용량을 확인하세요.')
    return { id: (ref ? 'r' : 'q') + i, file, role: ref ? ['front', 'left', 'right'][i] : 'candidate' }
  }
  return { refs: a.map((f, i) => item(f, i, true)), pool: b.map((f, i) => item(f, i, false)) }
}

// 원시 특징을 명시적으로 요청할 때만 반환한다. 저장·전송하지 않는다.
export async function extractPhoto(file, { face = false, signal = new AbortController().signal } = {}) {
  const queue = [{ id: 'photo', file }]
  const marks = await copyBatch(queue, noop, signal)
  let batch
  try {
    const [item] = marks
    if (item.reason) throw Error('이미지 지문 추출 실패 · ' + item.reason)
    if (face) batch = await analyzeBatch(queue, noop, signal, { ...baseline, reflect: true })
    const p = batch?.photos[0]
    return {
      sha256: item.digest,
      pdq: item.mark.key,
      quality: item.mark.quality,
      face: p
        ? { vector: p.vector?.slice() ?? null, detail: p.detail, count: p.count, reason: p.reason }
        : null,
    }
  } finally {
    clearMarks(marks)
    if (batch) erase(batch.photos)
  }
}

// 한 기준마다 회전·반전 지문과 ORB 대응점을 별도로 만든다.
export async function findCopies(
  refs,
  pool,
  { signal = new AbortController().signal, progress = noop } = {},
) {
  const input = photos(refs, pool)
  const rows = []
  for (const [i, ref] of input.refs.entries()) {
    const marks = await copyBatch(
      [ref, ...input.pool].map(({ id, file }) => ({ id, file })),
      (n, total) =>
        progress('사본 검색 · 기준 ' + (i + 1) + '/' + input.refs.length + ' · ' + n + '/' + total),
      signal,
    )
    try {
      for (const [j, candidate] of input.pool.entries()) {
        const mark = marks[j + 1]
        const result = compare(marks[0], mark)
        const part = typeof mark.part === 'object' ? mark.part : null
        rows.push({
          id: candidate.id,
          name: candidate.file.name,
          reference: ref.file.name,
          referenceIndex: i,
          ...result,
          direction: mark.turn ? labels[mark.turn.direction] : null,
          partial: part && {
            pairs: part.pairs,
            support: part.support,
            bits: part.bits,
            mirrored: !!part.mirrored,
          },
        })
      }
    } finally {
      clearMarks(marks)
    }
  }
  return rows
}

export async function findFaces(
  refs,
  pool,
  { signal = new AbortController().signal, progress = noop } = {},
) {
  const input = photos(refs, pool)
  return search(
    { groups: [{ person: '등록 사진', refs: input.refs }], pool: input.pool },
    signal,
    progress,
  )
}
