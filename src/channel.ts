export function openChannel<T, R extends { kind: string }>(
  url: string,
  type: WorkerType,
  signal: AbortSignal,
) {
  const release = () => {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
  let worker: Worker
  try {
    signal.throwIfAborted()
    worker = new Worker(url, { type })
  } catch (error) {
    release()
    throw error
  }
  let busy = false
  const request = (task: T, transfer: Transferable[] = []) =>
    new Promise<R>((resolve, reject) => {
      if (busy) throw Error('sequence')
      signal.throwIfAborted()
      busy = true
      const stop = (error: Error = new Error('worker')) => {
        clean()
        reject(error)
      }
      const aborted = () => stop(new DOMException('중지', 'AbortError'))
      const timer = setTimeout(() => stop(), 90000)
      const clean = () => {
        busy = false
        clearTimeout(timer)
        signal.removeEventListener('abort', aborted)
        worker.onerror = null
        worker.onmessageerror = null
        worker.onmessage = null
      }
      worker.onmessage = (event: MessageEvent<R>) => {
        const data = event.data
        if (!data || data.kind === 'error') stop()
        else {
          clean()
          resolve(data)
        }
      }
      worker.onerror = () => stop()
      worker.onmessageerror = () => stop()
      signal.addEventListener('abort', aborted, { once: true })
      try {
        worker.postMessage(task, transfer)
      } catch {
        stop()
      }
    })
  return {
    request,
    close: () => {
      worker.terminate()
      release()
    },
  }
}
