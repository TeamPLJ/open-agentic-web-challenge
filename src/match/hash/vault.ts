/** 사본 지문 보관소. 지문은 등록마다 다른, 꺼낼 수 없는 키로 암호화해 이 탭의 메모리에만 둡니다. */
export type Prints = { pdq: string; tiles?: Float32Array<ArrayBuffer> };

export async function sealPrints({ pdq, tiles }: Prints, name: string) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params = { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(name) };
  const hash = new TextEncoder().encode(pdq);
  const plain = new Uint8Array(hash.length + (tiles?.byteLength ?? 0));
  plain.set(hash);
  if (tiles) plain.set(new Uint8Array(tiles.buffer, tiles.byteOffset, tiles.byteLength), hash.length);
  let data: Uint8Array<ArrayBuffer>;
  try { data = new Uint8Array(await crypto.subtle.encrypt(params, key, plain)); }
  finally { plain.fill(0); }
  let open = true;
  return {
    /** 대조할 때만 풉니다. 받은 쪽이 tiles 를 다 쓰면 지워야 합니다. */
    async read(): Promise<Prints> {
      if (!open) throw Error("Reference unavailable");
      const raw = new Uint8Array(await crypto.subtle.decrypt(params, key, data));
      try {
        return { pdq: new TextDecoder().decode(raw.subarray(0, hash.length)),
          tiles: raw.length > hash.length ? new Float32Array(raw.slice(hash.length).buffer) : undefined };
      } finally { raw.fill(0); }
    },
    destroy() {
      open = false;
      data.fill(0);
    },
  };
}
export type Sealed = Awaited<ReturnType<typeof sealPrints>>;
