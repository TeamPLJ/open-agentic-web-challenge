import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyBuild } from './copy.mjs'

// 코어와 시연 서버가 동일한 브라우저 모듈과 작업 스레드를 사용한다.
export async function bundle() {
  const files = new Map()
  const result = await build({
    entryPoints: { core: 'src/index.mjs', worker: 'src/worker.ts' },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    conditions: ['onnxruntime-web-use-extern-wasm'],
    outdir: 'dist',
    write: false,
    legalComments: 'inline',
  })
  for (const file of result.outputFiles) files.set(basename(file.path), file.contents)
  files.set('copies.js', await copyBuild())
  for (const ext of ['mjs', 'wasm']) {
    const file = 'ort-wasm-simd-threaded.' + ext
    files.set('ort/' + file, await readFile('node_modules/onnxruntime-web/dist/' + file))
  }
  return files
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, bytes] of await bundle()) {
    const path = 'dist/' + name
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bytes)
  }
}
