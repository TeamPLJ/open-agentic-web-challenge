// 03 식별 레코드 — 사건별 AES-256-GCM 암호화 보관 + 위·변조 방지 기록(SHA-256 해시 체인 + 서명)
// 브라우저 내장 WebCrypto 만 사용. 키는 꺼낼 수 없는(non-extractable) 키로 만들어 이 탭 메모리에만 있음.
// 탭을 닫거나 새로고침하면 키와 암호문이 함께 사라짐 → 다시 풀 방법이 없음 (파기)

const enc = new TextEncoder();
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
const unhex = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
export const sha256hex = async data => hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data));
export const nowStr = () => new Date().toTimeString().slice(0, 8);

/** 키 정렬·공백 없는 JSON (파이썬 json.dumps(sort_keys=True, separators=(",",":"), ensure_ascii=False) 와 같음) */
export function canonical(x) {
  if (Array.isArray(x)) return "[" + x.map(canonical).join(",") + "]";
  if (x && typeof x === "object") return "{" + Object.keys(x).sort().map(k => JSON.stringify(k) + ":" + canonical(x[k])).join(",") + "}";
  return JSON.stringify(x);
}

export class AuditLog {
  static GENESIS = "0".repeat(64);
  constructor() { this.logs = new Map(); this.ready = this._init(); }

  async _init() {
    try {
      this.alg = { name: "Ed25519" };
      this.keys = await crypto.subtle.generateKey(this.alg, false, ["sign", "verify"]);
      this.algName = "Ed25519";
    } catch (_) {   // Ed25519 를 지원하지 않는 브라우저는 ECDSA P-256 으로 대신
      this.alg = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
      this.keys = await crypto.subtle.generateKey(this.alg, false, ["sign", "verify"]);
      this.algName = "ECDSA P-256";
    }
    this.publicHex = hex(await crypto.subtle.exportKey("raw", this.keys.publicKey));
  }
  async _digest(prev, body) { return sha256hex(prev + canonical(body)); }

  async append(cid, event, detail) {
    await this.ready;
    const log = this.logs.get(cid) || []; this.logs.set(cid, log);
    // 비동기 서명 중 순서가 섞이지 않도록 기록을 하나씩 이어 붙임
    const prevP = log._tail || Promise.resolve();
    const p = prevP.then(async () => {
      const prev = log.length ? log[log.length - 1].hash : AuditLog.GENESIS;
      const body = { seq: log.length + 1, time: nowStr(), event, detail };
      const h = await this._digest(prev, body);
      const sig = hex(await crypto.subtle.sign(this.alg, this.keys.privateKey, unhex(h)));
      log.push({ ...body, prev, hash: h, sig });
    });
    log._tail = p.catch(() => {});
    return p;
  }
  get(cid) {
    const l = this.logs.get(cid);
    if (!l) throw new Error("기록이 없습니다");
    return l.map(e => ({ ...e }));
  }
  async verify(cid) {
    await this.ready;
    const entries = this.logs.get(cid);
    if (!entries) throw new Error("기록이 없습니다");
    await entries._tail;
    let prev = AuditLog.GENESIS, broken = null;
    const results = [];
    for (const e of entries) {
      const body = { seq: e.seq, time: e.time, event: e.event, detail: e.detail };
      const link = e.prev === prev, hashOk = (await this._digest(e.prev, body)) === e.hash;
      let sigOk = false;
      try { sigOk = await crypto.subtle.verify(this.alg, this.keys.publicKey, unhex(e.sig), unhex(e.hash)); } catch (_) {}
      const ok = link && hashOk && sigOk;
      if (!ok && broken === null) broken = e.seq;
      results.push({ seq: e.seq, link, hash: hashOk, sig: sigOk, ok });
      prev = e.hash;
    }
    return { ok: broken === null, broken_at: broken, results };
  }
}

export class CaseVault {
  constructor(ttlSec, onExpire) { this.cases = new Map(); this.ttl = ttlSec; this.onExpire = onExpire; }

  async create() {
    const id = hex(crypto.getRandomValues(new Uint8Array(8)));   // 무작위 16자리 이름표 (암호문 아님)
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    this.cases.set(id, { key, records: [], template: null, expires: Date.now() + this.ttl * 1000 });
    return id;
  }
  get(cid) {
    this.purgeExpired();
    const c = this.cases.get(cid);
    if (!c) throw new Error("접수 내용이 없거나 이미 지워졌습니다");
    return c;
  }
  async _enc(c, cid, plain) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(cid) }, c.key, plain));
    return { iv, ct };
  }
  async _dec(c, cid, iv, ct) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(cid) }, c.key, ct));
  }

  /** 임베딩 2종(차원이 서로 다름: AuraFace 512 · SFace 128) + SSCD 조각 지문(512 × 조각 수, 없으면 0) + PDQ 지문 → 사건 키로 암호화한 레코드
   *  평문 배치: [AuraFace | SFace | SSCD] float32 + PDQ 32바이트 */
  async addRecord(cid, a, b, pdqHex, sscd = null) {
    const c = this.get(cid);
    if (c.records.length && (c.records[0].dimA !== a.length || c.records[0].dimB !== b.length)) throw new Error("임베딩 차원이 앞의 레코드와 다릅니다");
    const dimC = sscd ? sscd.length : 0;
    const f = new Float32Array(a.length + b.length + dimC); f.set(a); f.set(b, a.length); if (sscd) f.set(sscd, a.length + b.length);
    const plain = new Uint8Array(f.byteLength + 32); plain.set(new Uint8Array(f.buffer)); plain.set(unhex(pdqHex), f.byteLength);
    const { iv, ct } = await this._enc(c, cid, plain);
    plain.fill(0); f.fill(0);
    const rec = { id: c.records.length + 1, iv, ct, dimA: a.length, dimB: b.length, dimC };
    c.records.push(rec);
    return rec;
  }

  /** 레코드의 SSCD 지문을 바꿔 새로 암호화 (뒤에서 만든 조각 지문을 넣을 때). 그사이 파기됐으면 false */
  async setSscd(cid, id, sscd) {
    const c = this.cases.get(cid), rec = c && c.records.find(r => r.id === id);
    if (!rec) return false;
    const raw = await this._dec(c, cid, rec.iv, rec.ct), head = (rec.dimA + rec.dimB) * 4;
    const plain = new Uint8Array(head + sscd.byteLength + 32);
    plain.set(raw.subarray(0, head)); plain.set(new Uint8Array(sscd.buffer, sscd.byteOffset, sscd.byteLength), head);
    plain.set(raw.subarray(raw.byteLength - 32), head + sscd.byteLength);
    raw.fill(0);
    if (this.cases.get(cid) !== c) { plain.fill(0); return false; }
    const { iv, ct } = await this._enc(c, cid, plain);
    plain.fill(0);
    if (this.cases.get(cid) !== c) { ct.fill(0); return false; }
    const old = rec.ct;
    Object.assign(rec, { iv, ct, dimC: sscd.length });
    old.fill(0);
    return true;
  }

  async buildTemplate(cid) {
    const c = this.get(cid);
    if (c.records.length < 2) throw new Error("품질 확인을 통과한 사진이 2장 이상 필요합니다");
    const { dimA, dimB } = c.records[0], sa = new Float64Array(dimA), sb = new Float64Array(dimB);
    for (const r of c.records) {
      const raw = await this._dec(c, cid, r.iv, r.ct);
      const v = new Float32Array(raw.buffer.slice(0, raw.byteLength - 32));
      for (let i = 0; i < dimA; i++) sa[i] += v[i];
      for (let i = 0; i < dimB; i++) sb[i] += v[dimA + i];
      raw.fill(0); v.fill(0);
    }
    const unit = a => { let s = 0; for (const x of a) s += x * x; const n = Math.sqrt(s) || 1; return Float32Array.from(a, x => x / n); };
    const t = new Float32Array(dimA + dimB); t.set(unit(sa)); t.set(unit(sb), dimA);
    sa.fill(0); sb.fill(0);
    const { iv, ct } = await this._enc(c, cid, new Uint8Array(t.buffer));
    t.fill(0);
    c.template = { iv, ct, dimA, dimB, n: c.records.length };
    return c.template;
  }

  /** 대조할 때만 템플릿·지문을 풀어 씀 (화면·도구 결과로 내보내지 않음) */
  async matcher(cid) {
    const c = this.get(cid);
    if (!c.template) throw new Error("먼저 03에서 '식별 레코드 만들기'를 하세요 (템플릿이 없습니다)");
    const t = c.template, v = new Float32Array((await this._dec(c, cid, t.iv, t.ct)).buffer);
    const pdqs = [], sscds = [];   // 사본 지문은 평균 내지 않고 사진마다 따로 씀 (sscds 는 사진마다 조각 지문을 이은 배열)
    for (const r of c.records) {
      const raw = await this._dec(c, cid, r.iv, r.ct);
      pdqs.push(hex(raw.subarray(raw.byteLength - 32)));
      if (r.dimC) sscds.push(new Float32Array(raw.buffer.slice((r.dimA + r.dimB) * 4, (r.dimA + r.dimB + r.dimC) * 4)));
      raw.fill(0);
    }
    return { a: v.subarray(0, t.dimA), b: v.subarray(t.dimA, t.dimA + t.dimB), pdqs, sscds };
  }

  info(cid) {
    const c = this.get(cid);
    return {
      case_id: cid, algorithm: "AES-256-GCM (이번 접수에만 쓰는 키 · 꺼낼 수 없는 키)", where: "이 브라우저 탭의 메모리",
      expires_in: Math.max(0, Math.round((c.expires - Date.now()) / 1000)),
      records: c.records.map(r => ({ id: r.id, cipher_bytes: r.ct.byteLength, cipher_preview_hex: hex(r.ct.subarray(0, 16)), sscd: r.dimC > 0, tiles: r.dimC / 512 })),
      template: c.template ? { from_records: c.template.n, dims: [c.template.dimA, c.template.dimB], cipher_bytes: c.template.ct.byteLength,
                               cipher_preview_hex: hex(c.template.ct.subarray(0, 24)) } : null,
    };
  }

  destroy(cid) {
    const c = this.cases.get(cid);
    if (!c) return null;
    const n = c.records.length + (c.template ? 1 : 0);
    for (const r of c.records) r.ct.fill(0);
    if (c.template) c.template.ct.fill(0);
    c.key = null; c.records = []; c.template = null;
    this.cases.delete(cid);
    return n;
  }

  purgeExpired() {
    const now = Date.now();
    for (const [cid, c] of [...this.cases]) if (c.expires < now) { this.destroy(cid); this.onExpire && this.onExpire(cid); }
  }
}
