import { baseline, type Task, type Reply, type Photo } from './types.ts'

import { openChannel } from './channel.ts'

export type Progress = (current: number, total: number, photo: Photo) => void
export type QueueItem = { id: string; file: File }

export function erase(photos: Photo[]) {
  for (const p of photos) {
    if (p.vector) p.vector.fill(0)
    p.vector = null

    p.digest = ''
  }
  photos.length = 0
}

export async function analyzeBatch(
  queue: QueueItem[],
  progress: Progress,
  signal: AbortSignal,
  settings = baseline,
) {
  signal.throwIfAborted()

  const { request, close } = openChannel<Task, Reply>('/worker.js', 'module', signal)
  const photos: Photo[] = []
  try {
    const init = await request({ kind: 'start', settings })
    if (init.kind !== 'loaded' || ![1, 2, 4].includes(init.threads)) throw new Error('init')
    for (const item of queue) {
      const msg = await request({ kind: 'photo', ...item })
      if (msg.kind !== 'result' || msg.photo.id !== item.id) throw new Error('sequence')
      photos.push(msg.photo)
      progress(photos.length, queue.length, msg.photo)
    }
    signal.throwIfAborted()
    return { photos, loadMs: init.ms, threads: init.threads }
  } catch (err) {
    erase(photos)
    throw err
  } finally {
    close()
  }
}
