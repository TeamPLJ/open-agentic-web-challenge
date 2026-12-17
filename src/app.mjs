import { search, band } from './search.mjs'
import { header } from './input.ts'

const $ = (id) => document.getElementById(id)
const roles = ['front', 'left', 'right']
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
  $('models').textContent = ready.models ? '모델 준비 완료' : '모델 받기'
  if (ready.models) $('modelInfo').textContent = '모델 파일 검증 완료 · 개인 비상업용'
  $('samples').disabled = busy || ready.samples
  $('samples').textContent = ready.samples ? '위키 사진 67장 준비 완료' : '위키 사진 67장 받기'
  if (ready.samples)
    $('sampleInfo').textContent =
      '프로젝트의 samples 폴더에서 001_1_front, 001_2_left, 001_3_right를 기준으로 선택해 보세요.'
  const n = $('refs').files.length
  const complete = n >= 1 && n <= 3 && $('pool').files.length
  $('run').disabled = busy || !ready.models || !complete
  if (!busy)
    show(
      n > 3
        ? '기준 사진은 3장까지 선택하세요.'
        : !ready.models
          ? '먼저 모델을 받아 주세요.'
          : !complete
            ? '기준 사진과 비교 사진을 각각 한 장 이상 선택하세요.'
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

async function inputs() {
  const files = [...$('refs').files]
  if (!files.length || files.length > 3) throw Error('기준 사진 1~3장을 선택하세요.')
  files.unshift(...files.splice(front, 1))
  const refs = files.map((file, i) => ({ id: roles[i], role: roles[i], file }))
  const pool = [...$('pool').files].map((file, i) => ({ id: 'q' + i, role: 'candidate', file }))
  if (pool.length > 120) throw Error('비교 사진을 120장 이하로 선택하세요.')
  for (const { file } of [...refs, ...pool]) {
    try {
      if (file.size > 16 * 1024 ** 2) throw Error('size')
      header(await file.arrayBuffer())
    } catch {
      throw Error(
        file.name + ' · JPG 또는 PNG, 16 MB · 2천만 화소 · 긴 변 8192px 이하인지 확인하세요.',
      )
    }
  }
  return { groups: [{ person: '등록 사진', refs }], pool }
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
$('run').onclick = async () => {
  controller = new AbortController()
  const { signal } = controller
  $('output').replaceChildren()
  busy = true
  refresh()
  show('사진 확인 중')
  let result = '분석 완료 · 아래 결과를 확인하세요.'
  let error = false
  try {
    const data = await inputs()
    const rows = await search(data, signal, (text) => show(text))
    signal.throwIfAborted()
    render('분석 결과', rows)
  } catch (e) {
    error = !signal.aborted
    result = signal.aborted
      ? '분석을 중지했습니다.'
      : e.message === 'worker'
        ? '모델 실행 실패. Chrome을 다시 열고 메모리를 확인하세요.'
        : e.message
  } finally {
    controller = null
    busy = false
    refresh()
    show(result, error)
  }
}
try {
  ready = await (await fetch('/ready')).json()
  refresh()
} catch {
  show('로컬 서버를 다시 실행해 주세요.', true)
}
