// workerd's hibernation API. Sockets belong to the state, never to a
// particular instance of PlatformSpace. No cookie goes into an attachment.
export type Socket = {
  send(data: string): void
  close(code: number): void
  serializeAttachment(data: Binding): void
  deserializeAttachment(): Binding | null
}
declare const WebSocketPair: new () => { 0: WebSocket; 1: Socket }
export type Sockets = {
  acceptWebSocket(socket: Socket): void
  getWebSockets(): Socket[]
}
type Binding = { generation: number; login: string; epoch: number; revision: number }

export function closeSocket(socket: Socket, code = 4001) {
  try { socket.close(code) } catch { /* already detached */ }
}

function version({ epoch, revision }: Binding) {
  return JSON.stringify({ epoch, revision })
}

export function connect(state: Sockets, current: Binding) {
  const pair = new WebSocketPair()
  const server = pair[1]
  state.acceptWebSocket(server)
  server.serializeAttachment(current)
  server.send(version(current))
  const init = { status: 101, webSocket: pair[0] }
  return new Response(null, init)
}

export function synchronize(state: Sockets | undefined, current?: Binding, registrations = false) {
  for (const socket of state?.getWebSockets() ?? []) {
    try {
      const previous = socket.deserializeAttachment()
      if (!current || !previous || previous.generation !== current.generation ||
          previous.login !== current.login) {
        closeSocket(socket)
        continue
      }
      if (previous.epoch !== current.epoch) {
        closeSocket(socket, 4001)
        continue
      }
      if (previous.revision !== current.revision) {
        socket.send(version(current))
        socket.serializeAttachment(current)
      }
      if (registrations) socket.send(JSON.stringify({ type: 'registrations-changed' }))
    } catch { closeSocket(socket) }
  }
}
