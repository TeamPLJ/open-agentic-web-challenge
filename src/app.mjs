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
        clearOutput()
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
    clearOutput()
    refresh()
    const files = [...input.files]
    if (!small) return
    small.textContent =
      files.length > 4
        ? files.length +
          '장 선택 · ' +
          files
            .slice(0, 3)
            .map((f) => f.name)
            .join(', ') +
          ' 외 ' +
          (files.length - 3) +
          '장'
        : files.map((f) => f.name).join(' · ') || initial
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
  clearOutput()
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
function renderFaces(rows) {
  const section = node('details', '')
  section.className = 'guide'
  section.append(node('summary', '얼굴 검색 상세 · ' + rows.length + '장'))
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
  section.append(
    node(
      'p',
      '1차 코사인 유사도 ' +
        band.low.toFixed(4) +
        ' ~ ' +
        band.high.toFixed(4) +
        ' 부근은 재검사합니다. 유사도는 확률이 아닙니다.',
    ),
  )
  section.append(
    table(
      ['기준', '비교 사진', '1차 유사도', '판정', '근거'],
      rows.map((r) => [r.target, r.name, r.score?.toFixed(4) ?? '—', labels[r.status], r.reason]),
    ),
  )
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
  const section = node('details', '')
  section.className = 'guide'
  const hits = rows.filter((r) => ['identical', 'possible', 'partial'].includes(r.kind))
  section.append(
    node('summary', '사본 검색 상세 · ' + rows.length + '쌍'),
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

// 결과는 파일명이 아닌 비교 사진 ID로 묶는다. 한 장이 여러 기준에 대응할 수 있다.
const imageURLs = new Map()
function clearOutput() {
  if ($('viewer').open) $('viewer').close()
  $('large').removeAttribute('src')
  $('caption').textContent = ''
  $('output').replaceChildren()
  for (const url of imageURLs.values()) URL.revokeObjectURL(url)
  imageURLs.clear()
}
$('close').onclick = () => $('viewer').close()
$('viewer').onclick = (e) => {
  if (e.target === $('viewer')) $('viewer').close()
}

function thumbnail(file, label) {
  const button = node('button', '')
  button.className = 'thumb'
  button.type = 'button'
  button.setAttribute('aria-label', label + ' ' + file.name + ' 크게 보기')
  if (!imageURLs.has(file)) imageURLs.set(file, URL.createObjectURL(file))
  const image = new Image()
  image.alt = ''
  image.loading = 'lazy'
  image.src = imageURLs.get(file)
  button.append(image, node('span', file.name))
  button.onclick = () => {
    $('large').src = image.src
    $('caption').textContent = label + ' · ' + file.name
    $('viewer').showModal()
  }
  return button
}
function renderSummary(refs, pool, copies, faces, includeFaces) {
  const report = node('section', '')
  report.className = 'report'
  report.append(node('h2', '검색 결과 · 비교 사진 ' + pool.length + '장'))
  const caption = node('p', '기준 ' + refs.length + '장 · 사진을 누르면 크게 볼 수 있습니다.')
  report.append(caption)
  const byID = new Map(pool.map((file, i) => ['q' + i, file]))
  const names = (items) =>
    items
      .slice(0, 4)
      .map((r) => r.name)
      .join(', ') + (items.length > 4 ? ' 외 ' + (items.length - 4) + '장' : '')
  const block = (title, count) => {
    const group = node('div', '')
    group.className = 'group'
    const heading = node('h3', title)
    if (count !== null) heading.append(node('span', count + '장'))
    group.append(heading)
    report.append(group)
    return group
  }
  if (copies) {
    for (const [type, title] of [
      ['identical', '동일 파일'],
      ['edited', '편집·부분 사본 후보'],
    ]) {
      const hits = copies.filter((r) =>
        type === 'identical' ? r.kind === 'identical' : ['possible', 'partial'].includes(r.kind),
      )
      if (!hits.length) continue
      const group = block(title, new Set(hits.map((r) => r.id)).size)
      const pairs = node('div', '')
      pairs.className = 'pairs'
      group.append(pairs)
      refs.forEach((ref, i) => {
        const matches = hits.filter((r) => r.referenceIndex === i)
        if (!matches.length) return
        const pair = node('div', '')
        pair.append(
          node(
            'p',
            type === 'identical'
              ? '기준 ' + (i + 1) + '번과 동일한 파일은 ' + names(matches) + '입니다.'
              : '기준 ' + (i + 1) + '번의 사본 후보는 ' + names(matches) + '입니다.',
          ),
        )
        const line = node('div', '')
        line.className = 'match'
        if (matches.length === 1) line.classList.add('single')
        else pair.className = 'multiple'
        const reference = node('div', '')
        reference.className = 'origin'
        reference.append(node('small', '기준 ' + (i + 1)), thumbnail(ref, '기준 ' + (i + 1)))
        const arrow = node('span', '→')
        arrow.className = 'arrow'
        const results = node('div', '')
        results.className = 'gallery'
        for (const hit of matches) {
          const item = node('div', '')
          const text =
            hit.kind === 'identical'
              ? '동일 파일'
              : hit.kind === 'partial'
                ? '부분 사본 후보'
                : (hit.direction ?? '전체 사본 후보')
          item.append(node('small', text), thumbnail(byID.get(hit.id), '비교 사진'))
          results.append(item)
        }
        line.append(reference, arrow, results)
        pair.append(line)
        pairs.append(pair)
      })
    }
    const uncertain = new Set(
      copies.filter((r) => ['error', 'incomplete', 'uncertain'].includes(r.kind)).map((r) => r.id),
    )
    if (!report.querySelector('.group'))
      block('사본 검색', null).append(node('p', '동일 파일이나 사본 후보를 찾지 못했습니다.'))
    if (uncertain.size)
      report.append(
        node('p', uncertain.size + '장은 일부 사본 비교를 마치지 못했습니다. 상세에서 확인하세요.'),
      )
  } else report.append(node('p', '사본 검색을 완료하지 못했습니다.'))
  if (faces) {
    const rank = refs.length < 3
    const rows = rank
      ? faces.filter((r) => r.status === 'rank').slice(0, 3)
      : faces.filter((r) => r.status === 'keep').sort((a, b) => b.score - a.score)
    const group = block(rank ? '얼굴 유사도 상위 사진' : '같은 사람으로 보이는 후보', rows.length)
    const sentence = rank
      ? '유사도가 높은 순서로 최대 3장만 먼저 보여줍니다. 기준이 1~2장이어서 동일 인물 판정은 하지 않았습니다.'
      : rows.length
        ? '기준 사진 세 장과 비교한 결과, ' +
          names(rows) +
          '에서 닮은 얼굴을 찾았습니다. 직접 확인해 주세요.'
        : '기준 사진 세 장과 비교해 후보로 분류된 사진이 없습니다.'
    group.append(node('p', sentence))
    const strip = node('div', '')
    strip.className = 'faces'
    for (const r of rows) {
      const item = node('div', '')
      item.append(
        thumbnail(byID.get(r.id), '비교 사진'),
        node('small', (r.second ? '재검사 · 1차 ' : '유사도 ') + r.score.toFixed(4)),
      )
      strip.append(item)
    }
    if (rows.length) group.append(strip)
    const held = faces.filter((r) => r.status === 'hold' && r.reason !== '등록 사진과 동일한 파일')
    const duplicate = faces.filter((r) => r.status === 'hold' && r.reason === '등록 사진과 동일한 파일')
    const counts = []
    if (!rank) counts.push('제외 ' + faces.filter((r) => r.status === 'out').length + '장')
    if (duplicate.length) counts.push('동일 파일로 비교 생략 ' + duplicate.length + '장')
    if (held.length) counts.push('판단 보류 ' + held.length + '장 (' + names(held) + ')')
    if (counts.length) group.append(node('p', counts.join(' · ')))
  } else
    report.append(
      node(
        'p',
        includeFaces
          ? '얼굴 검색을 완료하지 못했습니다.'
          : '사본만 검색했습니다. 얼굴 유사도는 비교하지 않았습니다.',
      ),
    )
  $('output').append(report)
  if (copies) renderCopies(copies)
  if (faces) renderFaces(faces)
  report.scrollIntoView({ block: 'start' })
}

async function run(includeFaces) {
  controller = new AbortController()
  const { signal } = controller
  clearOutput()
  busy = true
  refresh()
  const refs = Array.from($('refs').files)
  const pool = Array.from($('pool').files)
  const failures = []
  let copies, faces
  try {
    try {
      copies = await findCopies(refs, pool, { signal, progress: show })
    } catch (e) {
      signal.throwIfAborted()
      failures.push('사본 검색 실패 · ' + e.message)
    }
    if (includeFaces) {
      const ordered = refs.slice()
      ordered.unshift(...ordered.splice(front, 1))
      try {
        faces = await findFaces(ordered, pool, { signal, progress: show })
      } catch (e) {
        signal.throwIfAborted()
        failures.push('얼굴 검색 실패 · ' + e.message)
      }
    }
    signal.throwIfAborted()
    renderSummary(refs, pool, copies, faces, includeFaces)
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
