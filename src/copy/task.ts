import type { Item } from './compare.ts'

export type CopyTask = { kind: 'open'; compare: boolean } | { kind: 'mark'; id: string; file: File }
export type CopyReply = { kind: 'ready' } | { kind: 'error' } | { kind: 'mark'; value: Item }
