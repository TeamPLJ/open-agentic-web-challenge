import { openChannel } from '../channel.ts'
import type { QueueItem } from '../client.ts'
import type { Item } from './compare.ts'
import type { CopyTask, CopyReply } from './task.ts'

export function clearMarks(items: Item[]) {
  for (const value of items) {
    value.mark = null
    value.digest = ''
    value.part = undefined
    value.turn = undefined
  }
  items.length = 0
}

export async function copyBatch(
  queue: QueueItem[],
  progress: (n: number, total: number) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const url = '/copies.js'
  const channel = openChannel<CopyTask, CopyReply>(url, 'classic', signal)
  const marks: Item[] = []
  try {
    const start = await channel.request({ kind: 'open', compare: queue.length > 1 })
    if (start.kind !== 'ready') throw Error('init')
    for (const entry of queue) {
      const msg = await channel.request({ kind: 'mark', ...entry })
      if (msg.kind !== 'mark' || msg.value.id !== entry.id) throw Error('sequence')
      marks.push(msg.value)
      progress(marks.length, queue.length)
    }
    signal.throwIfAborted()
    return marks
  } catch (error) {
    clearMarks(marks)
    throw error
  } finally {
    channel.close()
  }
}
