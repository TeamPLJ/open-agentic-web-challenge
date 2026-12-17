import { bundle } from './build.mjs'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import models from '../models.json' with { type: 'json' }
import { serve } from './server.mjs'

const files = [models.detector, models.encoder]
const path = (row) => '.local/models/' + row.file
import photos from './photos.json' with { type: 'json' }

const routes = new Map()
const ready = { models: false, samples: false }
async function load(kind) {
  const entries =
    kind === 'models'
      ? files.map((row) => [path(row), '/models/' + row.file, row.sha256, 'application/octet-stream'])
      : photos.map((row) => ['samples/' + row.name, null, row.sha256, null])
  if (!entries.every(([file]) => existsSync(file))) return
  const checked = new Map()
  for (const [file, url, sha, type] of entries) {
    const data = await readFile(file)
    if (createHash('sha256').update(data).digest('hex') !== sha)
      throw Error(file + ' 무결성 오류. 이 파일을 폴더 밖으로 옮기고 다시 받으세요.')
    if (url) checked.set(url, { data, type })
  }
  for (const [url, item] of checked) routes.set(url, item)
  ready[kind] = true
}

const jobs = new Map()
async function prepare(kind) {
  if (ready[kind]) return
  if (jobs.has(kind)) return jobs.get(kind)
  const [cmd, ...args] =
    kind === 'models'
      ? ['uv', 'run', '--python', '3.13', 'scripts/models.py']
      : [process.execPath, 'scripts/samples.mjs']
  const job = new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit' })
    child.once('error', () =>
      reject(Error('uv를 설치한 다음 터미널을 다시 열고 npm start를 실행하세요.')),
    )
    child.once('exit', (code) =>
      code === 0
        ? resolve()
        : reject(Error('준비 실패. 터미널에서 네트워크와 파일 검증 메시지를 확인하세요.')),
    )
  })
    .then(() => load(kind))
    .finally(() => jobs.delete(kind))
  jobs.set(kind, job)
  return job
}
for (const kind of Object.keys(ready)) {
  try {
    await load(kind)
  } catch (error) {
    console.error(error.message)
  }
}
for (const [name, data] of await bundle()) {
  const type = name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
  routes.set('/' + name, { data, type })
}
routes.set('/app.js', { data: await readFile('src/app.mjs'), type: 'text/javascript' })
for (const [url, file, type] of [
  ['/', 'index.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'],
])
  routes.set(url, { data: await readFile(file), type: type + '; charset=utf-8' })
const server = await serve(Number(process.env.PORT || 0), routes, ready, prepare)
console.log('Chrome에서 열기  ' + server.url + '   ·   종료 Ctrl+C')
