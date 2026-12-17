declare module 'local:pdq' {
  export type Library = {
    _malloc: (size: number) => number
    _free: (ptr: number) => void
    HEAPU8: Uint8Array
    HEAP32: Int32Array
    _pdq_hash_from_rgb: (
      input: number,
      width: number,
      height: number,
      output: number,
      quality: number,
    ) => number
  }
  const start: () => Promise<Library>
  export default start
}
