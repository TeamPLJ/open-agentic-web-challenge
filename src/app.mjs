import { findCopies, findFaces, band } from '/core.js'

const $ = (id) => document.getElementById(id)
const labels = { keep: '후보', hold: '보류', out: '제외' }
let front = 0
let ready = { models: false, samples: false },
  busy = false,
  controller
const show = (text, error = false) => {
  $('status').textContent = text
  $('status').className = error ? 'error' : ''
}
const node = (tag, text) => {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function refresh() {
  for (const el of document.querySelectorAll('button,input')) el.disabled = busy
  $('reset').disabled = busy && !controller
  $('reset').textContent = controller ? '분석 중지' : '초기화'
  $('models').disabled = busy || ready.models
  $('models').textContent = ready.models ? '모델 준비 완료' : '얼굴 모델 받기'
  if (ready.models) $('modelInfo').textContent = '모델 파일 검증 완료 · 개인 비상업용'
  $('samples').disabled = busy || ready.samples
  $('samples').textContent = ready.samples ? '위키 사진 67장 준비 완료' : '위키 사진 67장 받기'
  if (ready.samples)
    $('sampleInfo').textContent =
      '프로젝트의 samples 폴더에서 001_1_front, 001_2_left, 001_3_right를 기준으로 선택해 보세요.'
  const n = $('refs').files.length
  const complete = n >= 1 && n <= 3 && $('pool').files.length
  $('run').disabled = busy || !complete
  $('run').textContent = ready.models ? '사본과 얼굴 검색' : '사본 검색'
  $('copyOnly').hidden = !ready.models
  $('copyOnly').disabled = busy || !complete
  if (!busy)
    show(
      n > 3
        ? '기준 사진은 3장까지 선택하세요.'
        : !complete
          ? '기준 사진과 비교 사진을 각각 한 장 이상 선택하세요.'
          : !ready.models
            ? '얼굴 모델 없이 사본만 검색합니다.'
            : n === 3
              ? '정면 사진을 확인하고 분석하세요.'
              : '유사도가 높은 순으로 검색합니다.',
    )
}

async function prepare(kind) {
  busy = true
  refresh()
  show(
    kind === 'models'
      ? '모델 다운로드 및 변환 중입니다. 첫 실행에는 몇 분 걸릴 수 있습니다.'
      : '공통 사진 다운로드 및 검증 중입니다.',
  )
  try {
    const res = await fetch('/prepare/' + kind, {
      method: 'POST',
      headers: { 'X-Demo': 'prepare' },
    })
    const reply = await res.json()
    if (!res.ok) throw Error(reply.error)
    ready = reply
    busy = false
    refresh()
  } catch (e) {
    busy = false
    refresh()
    show(e.message, true)
  }
}
function previews() {
  for (const img of $('preview').querySelectorAll('img')) URL.revokeObjectURL(img.src)
  $('preview').replaceChildren()
  const files = [...$('refs').files]
  if (files.length > 3) return
  files.forEach((file, i) => {
    const el = node(files.length === 3 ? 'button' : 'div', '')
    if (file.size <= 16 * 1024 ** 2) {
      const img = new Image()
      img.alt = ''
      img.src = URL.createObjectURL(file)
      el.append(img)
    }
    if (files.length === 3) {
      el.setAttribute('aria-pressed', String(front === i))
      el.append(node('span', front === i ? '✓ 정면' : '정면으로 지정'))
      el.onclick = () => {
        front = i
        $('output').replaceChildren()
        previews()
        refresh()
      }
    }
    el.append(node('small', file.name))
    $('preview').append(el)
  })
}
for (const input of document.querySelectorAll('input')) {
  const small = input.parentElement.querySelector('small')
  const initial = small?.textContent
  input.onchange = () => {
    if (input.id === 'refs') {
      front = 0
      previews()
    }
    $('output').replaceChildren()
    refresh()
    const files = [...input.files]
    if (!small) return
    small.textContent = files.map((f) => f.name).join(' · ') || initial
  }
}
$('models').onclick = () => prepare('models')
$('samples').onclick = () => prepare('samples')
$('reset').onclick = () => {
  controller?.abort()
  for (const input of document.querySelectorAll('input')) {
    input.value = ''
    input.onchange()
  }
  $('output').replaceChildren()
  refresh()
}

function table(head, rows) {
  const wrap = node('div', '')
  wrap.className = 'scroll'
  const t = node('table', '')
  const tr = t.createTHead().insertRow()
  for (const label of head) tr.append(node('th', label))
  const body = t.createTBody()
  for (const values of rows) {
    const row = body.insertRow()
    for (const v of values) {
      const cell = row.insertCell()
      cell.textContent = v
      const key = Object.keys(labels).find((k) => labels[k] === v)
      if (key) cell.className = key
    }
  }
  wrap.append(t)
  return wrap
}
function render(title, rows) {
  const section = node('section', '')
  section.append(node('h2', title + ' · ' + rows.length + '쌍'))
  if ($('refs').files.length < 3) {
    section.append(
      node(
        'p',
        '유사도순으로 정렬했습니다. 기준이 1~2장일 때는 판정 기준을 적용하지 않습니다. 유사도는 확률이 아닙니다.',
      ),
    )
    let rank = 0
    section.append(
      table(
        ['순위', '비교 사진', '코사인 유사도', '결과'],
        rows.map((r) => [
          r.score === null ? '—' : ++rank,
          r.name,
          r.score?.toFixed(4) ?? '—',
          r.score === null ? '보류 · ' + r.reason : '직접 확인',
        ]),
      ),
    )
    $('output').append(section)
    return
  }
  section.append(
    node(
      'b',
      Object.entries(labels)
        .map(([k, v]) => v + ' ' + rows.filter((r) => r.status === k).length + '장')
        .join('  ·  '),
    ),
  )
  const detail = node('details', '')
  detail.open = true
  detail.append(
    node('summary', '사진별 판정 근거'),
    node(
      'p',
      '1차 코사인 유사도 ' +
        band.low.toFixed(4) +
        ' ~ ' +
        band.high.toFixed(4) +
        ' 부근은 재검사합니다. 유사도는 확률이 아닙니다.',
    ),
  )
  detail.append(
    table(
      ['기준', '비교 사진', '1차 유사도', '판정', '근거'],
      rows.map((r) => [r.target, r.name, r.score?.toFixed(4) ?? '—', labels[r.status], r.reason]),
    ),
  )
  section.append(detail)
  $('output').append(section)
}
const copyLabels = {
  identical: '동일 파일',
  possible: '전체 사본 후보',
  partial: '부분 사본 후보',
  uncertain: '지문 품질 부족',
  apart: '일치 근거 없음',
  incomplete: '부분 검사 미완료',
  error: '사진 처리 실패',
}
function renderCopies(rows) {
  const section = node('section', '')
  const hits = rows.filter((r) => ['identical', 'possible', 'partial'].includes(r.kind))
  section.append(
    node('h2', '사본 검색 · ' + rows.length + '쌍'),
    node('b', '동일 파일 또는 사본 후보 ' + new Set(hits.map((r) => r.id)).size + '장'),
    node(
      'p',
      'PDQ 차이는 256비트 중 다른 비트 수입니다. 전체와 부분을 구분해 표시합니다. 사본 여부와 얼굴 유사도는 별도입니다.',
    ),
  )
  const evidence = (r) => {
    if (r.kind === 'identical') return 'SHA-256 일치'
    if (r.partial)
      return (
        (r.partial.mirrored ? '반전 · ' : '') +
        'ORB 일치점 ' +
        r.partial.support +
        '개 · 부분 PDQ 차이 ' +
        r.partial.bits
      )
    if (r.kind === 'error') return '이미지 형식·크기 확인'
    if (r.kind === 'uncertain') return 'PDQ 품질 50 미만'
    if (r.kind === 'incomplete') return 'ORB 검사를 마치지 못함'
    if (r.kind === 'apart') return '전체·부분 일치 미확인'
    return r.direction ?? '전체 모양 일치'
  }
  section.append(
    table(
      ['기준', '비교 사진', '사본 판정', '전체 PDQ 차이', '근거'],
      rows.map((r) => [r.reference, r.name, copyLabels[r.kind], r.bits ?? '—', evidence(r)]),
    ),
  )
  $('output').append(section)
}

async function run(includeFaces) {
  controller = new AbortController()
  const { signal } = controller
  $('output').replaceChildren()
  busy = true
  refresh()
  const refs = Array.from($('refs').files)
  const pool = Array.from($('pool').files)
  const failures = []
  try {
    try {
      renderCopies(await findCopies(refs, pool, { signal, progress: show }))
    } catch (e) {
      signal.throwIfAborted()
      failures.push('사본 검색 실패 · ' + e.message)
    }
    if (includeFaces) {
      refs.unshift(...refs.splice(front, 1))
      try {
        const rows = await findFaces(refs, pool, { signal, progress: show })
        signal.throwIfAborted()
        render('얼굴 검색', rows)
      } catch (e) {
        signal.throwIfAborted()
        failures.push('얼굴 검색 실패 · ' + e.message)
      }
    }
    signal.throwIfAborted()
  } finally {
    controller = null
    busy = false
    refresh()
    if (signal.aborted) show('분석을 중지했습니다.')
    else if (failures.length) show(failures.join(' / '), true)
    else
      show(includeFaces ? '사본과 얼굴 분석 완료' : '사본 분석 완료 · 얼굴 검색은 실행하지 않았습니다.')
  }
}
const start = (face) =>
  run(face).catch((e) => {
    if (e.name !== 'AbortError') show(e.message, true)
  })
$('run').onclick = () => start(ready.models)
$('copyOnly').onclick = () => start(false)
try {
  ready = await (await fetch('/ready')).json()
  refresh()
} catch {
  show('로컬 서버를 다시 실행해 주세요.', true)
}
