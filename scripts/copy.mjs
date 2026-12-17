import { build } from 'esbuild'
import { featureRuntime } from './feature-runtime.mjs'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const assets = {
  'pdq.js': '90af8bedbecf10ade0b0e350f73be824df291a896316fe5ecc54794f4aecd693',
  'pdq.wasm': '614f2b8bc606615ad6dc1dde1c8bd9855818a5d95a9391654e035c0e00137113',
}
export async function copyBuild() {
  const base = 'node_modules/pdq-wasm/wasm/'
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/copy/worker.ts'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    define: { 'process.versions.node': 'undefined' },
    external: ['fs', 'crypto'],
    plugins: [
      {
        name: 'bundled-pdq',
        setup(plugin) {
          plugin.onResolve({ filter: /^local:pdq$/ }, () => ({ path: 'pdq', namespace: 'isolated' }))
          plugin.onLoad({ filter: /.*/, namespace: 'isolated' }, () => ({
            contents:
              "import load from './" +
              base +
              "pdq.js';import binary from './" +
              base +
              "pdq.wasm';export default ()=>load({wasmBinary:binary})",
            resolveDir: root,
          }))
          plugin.onLoad({ filter: /pdq-wasm\/wasm\/pdq\.(wasm|js)$/ }, async ({ path }) => {
            const filename = Object.keys(assets).find((f) => join(root, base + f) === path)
            if (!filename) throw Error('Unexpected PDQ distribution')
            const contents = await readFile(path)
            if (createHash('sha256').update(contents).digest('hex') !== assets[filename])
              throw Error('PDQ integrity')
            return { contents, loader: filename.endsWith('.wasm') ? 'binary' : 'js' }
          })
        },
      },
    ],
  })
  const script = Buffer.from(result.outputFiles[0].contents)
  if (/https?:\/\/|unpkg\.com|jsdelivr\.net/.test(script.toString())) throw Error('Remote dependency')
  return Buffer.concat([await featureRuntime(), script])
}
