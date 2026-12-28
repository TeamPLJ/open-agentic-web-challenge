/** 얼굴 특징값 보관소. 시연 js/vault.js 에서 얼굴에 필요한 부분만 옮겼습니다.
 * 특징값은 사건마다 다른, 꺼낼 수 없는 키로 암호화해 이 탭의 메모리에만 둡니다. */
type Sealed = { iv: Uint8Array<ArrayBuffer>; data: Uint8Array<ArrayBuffer> };
type Template = Sealed & { from: number };
type Case = { key: CryptoKey; expires: number; records: Sealed[]; template?: Template };
export type Features = { auraface: Float32Array; sface: Float32Array };

const split = 512;
const total = split + 128;
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

function unit(values: Float64Array) {
  let sum = 0;
  for (const x of values) sum += x * x;
  const size = Math.sqrt(sum) || 1;
  return Float32Array.from(values, x => x / size);
}

export class FaceVault {
  #cases = new Map<string, Case>();
  #ttl: number;
  constructor(ttlSeconds: number) { this.#ttl = ttlSeconds * 1000; }

  async create() {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const cid = hex(crypto.getRandomValues(new Uint8Array(8)));
    this.#cases.set(cid, { key, expires: Date.now() + this.#ttl, records: [] });
    return cid;
  }

  /** 없거나 만료된 사건이면 예외. 만료된 사건은 그 자리에서 지웁니다. */
  #get(cid: string) {
    const found = this.#cases.get(cid);
    if (found && found.expires <= Date.now()) this.destroy(cid);
    if (!found || !this.#cases.has(cid)) throw Error("Reference unavailable");
    return found;
  }
  /** 기다리는 동안 파기됐으면 결과를 쓰지 않습니다. */
  #still(cid: string, found: Case) {
    if (this.#get(cid) !== found) throw Error("Reference unavailable");
  }

  async #seal(cid: string, { key }: Case, values: Float32Array<ArrayBuffer>): Promise<Sealed> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    try {
      return { iv, data: new Uint8Array(await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(cid) }, key, values)) };
    } finally { values.fill(0); }
  }
  async #open(cid: string, { key }: Case, { iv, data }: Sealed) {
    return new Float32Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(cid) }, key, data));
  }

  /** 통과한 사진 한 장의 특징값을 넣고 번호를 돌려줍니다. */
  async add(cid: string, { auraface, sface }: Features) {
    const found = this.#get(cid);
    if (auraface.length !== split || sface.length !== total - split) throw Error("Unexpected features");
    const values = new Float32Array(total);
    values.set(auraface);
    values.set(sface, split);
    const record = await this.#seal(cid, found, values);
    this.#still(cid, found);
    return found.records.push(record);
  }

  /** 등록한 사진들의 평균을 냅니다. */
  async build(cid: string) {
    const found = this.#get(cid);
    const from = found.records.length;
    if (from < 2) throw Error("At least two photos required");
    const sum = new Float64Array(total);
    const values = new Float32Array(total);
    try {
      for (const record of found.records.slice(0, from)) {
        const plain = await this.#open(cid, found, record);
        try {
          this.#still(cid, found);
          for (let i = 0; i < total; i++) sum[i] += plain[i];
        } finally { plain.fill(0); }
      }
      values.set(unit(sum.subarray(0, split)));
      values.set(unit(sum.subarray(split)), split);
      const sealed = await this.#seal(cid, found, values);
      this.#still(cid, found);
      found.template = { ...sealed, from };
    } finally {
      sum.fill(0);
      values.fill(0);
    }
  }

  /** 대조할 때만 풉니다. 받은 쪽이 다 쓰면 지워야 합니다. */
  async template(cid: string): Promise<Features> {
    const found = this.#get(cid);
    if (!found.template) throw Error("Reference unavailable");
    const values = await this.#open(cid, found, found.template);
    try { this.#still(cid, found); }
    catch (error) { values.fill(0); throw error; }
    return { auraface: values.subarray(0, split), sface: values.subarray(split) };
  }

  status(cid: string) {
    try {
      const { expires, template } = this.#get(cid);
      const left = Math.floor((expires - Date.now()) / 1000);
      if (!template || left <= 0) return;
      return { case_id: cid, from_records: template.from, expires_in: left, expiresAt: expires };
    } catch { return; }
  }

  destroy(cid: string) {
    const found = this.#cases.get(cid);
    if (!found) return;
    this.#cases.delete(cid);
    for (const { data } of found.records) data.fill(0);
    found.template?.data.fill(0);
    found.records = [];
    found.template = undefined;
  }
}
