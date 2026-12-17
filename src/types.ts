export const messages = {
  format: '이미지를 읽을 수 없음',
  size: '이미지 크기 제한 초과',
  none: '얼굴 미검출',
  multiple: '여러 얼굴 · 선택 보류',
  conflict: '반전 후 얼굴 수가 달라 비교 보류',
  align: '정렬 실패',
  vector: '특징 추출 실패',
  inference: '모델 실행 실패',
} as const

export type ErrorCode = keyof typeof messages
export type Photo = {
  id: string
  digest: string
  view?: string
  detail?: number[]
  count: number | null
  confidence: number | null
  vector: number[] | null
  reason: ErrorCode | null
  elapsed: number
}
export type VisionSettings = {
  threshold: number
  overlap: number
  smooth?: boolean
  reflect?: boolean
}
export const baseline: VisionSettings = { threshold: 0.6, overlap: 0.3 }
export type Task =
  { kind: 'start'; settings: VisionSettings } | { kind: 'photo'; file: File; id: string }
export type Reply =
  | { kind: 'loaded'; ms: number; threads: number }
  | { kind: 'error' }
  | { kind: 'result'; photo: Photo }
