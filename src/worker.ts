import { prepareVision } from './engine.ts'
import type { Task, Reply } from './types.ts'

const reply = (message: Reply) => self.postMessage(message)
let analyze: Awaited<ReturnType<typeof prepareVision>>['analyze'] | undefined
let active = false

self.onmessage = async (event: MessageEvent<Task>) => {
  const task = event.data
  if (active) {
    reply({ kind: 'error' })
    return
  }
  active = true
  try {
    if (task.kind === 'start' && !analyze) {
      const before = performance.now()
      const pipeline = await prepareVision(task.settings)
      analyze = pipeline.analyze
      reply({ kind: 'loaded', ms: performance.now() - before, threads: pipeline.threads })
    } else if (task.kind === 'photo' && analyze) {
      const photo = await analyze(task.id, task.file)
      reply({ kind: 'result', photo })
      if (photo.vector) photo.vector.fill(0)
    } else reply({ kind: 'error' })
  } catch (error) {
    if (task.kind === 'start' && error instanceof Error)
      console.error('모델 준비 실패', error.message.slice(0, 280))
    reply({ kind: 'error' })
  } finally {
    active = false
  }
}
