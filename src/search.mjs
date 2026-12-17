import { analyzeBatch, erase } from './client.ts'
import { baseline, messages } from './types.ts'
import { plan, guarded, widen } from './core/guard.mjs'
import { firstPass } from './core/selective.mjs'
import { route } from './core/rule.mjs'

// 발표에서 고정한 값. 새로 넣은 사진으로 기준을 다시 학습하지 않는다.
export const band = widen({ low: 0.12576003576309244, high: 0.37728010728927724 })
import { similarity } from './core/features.mjs'
export async function search({ groups, pool }, signal, progress) {
  const input = [...groups.flatMap((g) => g.refs), ...pool]
  const roles = new Map(input.map((p) => [p.id, p.role]))
  const run = async (queue, smooth) => {
    const stage = smooth ? '재검사' : '특징 추출'
    const update = (i) => progress(stage + '  ' + i + ' / ' + queue.length)
    update(0)
    const { photos } = await analyzeBatch(
      queue.map(({ file, id }) => ({ file, id })),
      update,
      signal,
      { ...baseline, reflect: true, smooth },
    )
    return new Map(photos.map((p) => [p.id, Object.assign(p, { role: roles.get(p.id) })]))
  }
  let first, second
  try {
    first = await run(input, false)
    const registrations = groups.map((group) => group.refs.map((p) => first.get(p.id)))
    for (const refs of registrations) {
      for (const p of refs)
        if (p.reason)
          throw Error(
            input.find((t) => t.id === p.id).file.name +
              ' 등록 실패 · ' +
              messages[p.reason] +
              '. 사진을 바꿔 주세요.',
          )
      if (new Set(refs.map((p) => p.digest)).size !== refs.length)
        throw Error('등록 사진은 서로 달라야 합니다.')
    }
    if (registrations[0].length < 3) {
      const refs = registrations[0]
      return pool
        .map((item) => {
          const q = first.get(item.id)
          const score = similarity(refs, q)
          const reason =
            messages[q.reason] ??
            (refs.some((r) => r.digest === q.digest) ? '등록 사진과 동일한 파일' : '비교 조건 미충족')
          return {
            id: item.id,
            name: item.file.name,
            score,
            status: score === null ? 'hold' : 'rank',
            reason: score === null ? reason : '유사도순',
          }
        })
        .sort((a, b) => (b.score ?? -2) - (a.score ?? -2))
    }
    const want = plan(
      registrations,
      pool.map((p) => first.get(p.id)),
      band,
    )
    if (want.size) {
      try {
        second = await run(
          input.filter((p) => want.has(p.id)),
          true,
        )
      } catch {
        signal.throwIfAborted()
      } // 재검사 실패 시 해당 비교만 보류한다.
    }
    return groups.flatMap(({ person }, i) =>
      pool.map((item) => {
        const refs = registrations[i],
          q = first.get(item.id)
        const { x } = firstPass(refs, q, band)
        const result = guarded(refs, q, band, (p) => second?.get(p.id))
        const reason =
          messages[q.reason] ??
          (refs.some((r) => r.digest === q.digest)
            ? '등록 사진과 동일한 파일'
            : route(x, band) === 'hold'
              ? '비교 조건 미충족'
              : result.second
                ? result.status === 'hold'
                  ? '재검사 근거 부족 또는 경계 점수'
                  : '재검사로 판정'
                : result.status === 'keep'
                  ? '1차 상한 초과'
                  : '1차 하한 미만')
        return {
          target: person,
          person: item.person,
          side: item.side,
          id: item.id,
          name: item.file.name,
          score: x?.[0],
          reason,
          ...result,
        }
      }),
    )
  } finally {
    for (const map of [first, second]) if (map) erase([...map.values()])
  }
}
