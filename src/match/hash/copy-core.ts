import type { CopyCore } from "../../desk/investigation/copy-adapter.ts";
import type { LocalScope, Receipt } from "../../desk/investigation/device.ts";
import { trimBorder } from "../engine/imgops.js";
import { pdqHash, pdqMatch, pdqVariants } from "../engine/pdq.js";
import { SSCD_TILES, tilesSimilarity } from "../engine/sscd.js";
import { installed, release } from "./release.ts";
import { threshold } from "./rule.ts";
import { sealPrints, type Sealed } from "./vault.ts";

const lifetime = 3600;

type Picture = { w: number; h: number; data: Uint8Array };
type Descriptor = Float32Array<ArrayBuffer>;
/** 이미지와 모델 계산. 화면에서는 browser-engine.ts 가, 시험에서는 가짜가 들어옵니다. */
export type Engine = {
  load(bytes: ArrayBuffer, signal: AbortSignal): Promise<void>;
  decode(photo: Blob): Promise<Picture>;
  descriptor(picture: Picture): Promise<Descriptor | null>;
  tiles(picture: Picture, options: { whole: Descriptor; before: (done: number) => boolean }): Promise<Descriptor | null>;
};
type Entry = { scope: LocalScope; stop: AbortController; picture?: Picture; prints?: Sealed; ref?: string };

const same = (a: LocalScope, b: LocalScope) =>
  a.grant === b.grant && a.caseId === b.caseId && a.material === b.material && a.kind === b.kind;

/** 데스크의 CopyCore 를 시연과 같은 계산으로 채웁니다. 얼굴 모델은 부르지 않고, 지문과 점수는 돌려주지 않습니다. */
export function copyCore(engine: Engine, approval = release, ttl = lifetime): CopyCore {
  const entries = new Map<string, Entry>();
  let revision = 0;

  function lookup(scope: LocalScope) {
    const entry = entries.get(scope.grant);
    return entry && same(entry.scope, scope) ? entry : undefined;
  }
  function wipe(entry: Entry) {
    entry.picture?.data.fill(0);
    entry.picture = undefined;
  }

  /** 조각 14개의 지문을 이어서 만들어 전체 지문과 함께 보관합니다. 철회하면 조각 사이에서 멈춥니다. */
  async function addTiles(entry: Entry, picture: Picture, pdq: string, whole: Descriptor,
    progress?: (value: { done: number; total: number }) => void) {
    const { signal } = entry.stop;
    const total = SSCD_TILES.length;
    let tiles: Descriptor | null = null;
    try {
      tiles = await engine.tiles(picture, { whole, before: done => {
        if (signal.aborted) return false;
        progress?.({ done, total });
        return true;
      } });
      if (!tiles || signal.aborted) return false;
      const prints = await sealPrints({ pdq, tiles }, entry.scope.grant);
      if (signal.aborted) {
        prints.destroy();
        return false;
      }
      entry.prints = prints;
      progress?.({ done: total, total });
      return true;
    } catch { return false; }
    finally {
      whole.fill(0);
      tiles?.fill(0);
      wipe(entry);
    }
  }

  /** 등록 중에 철회돼 이미 목록에서 빠졌어도, 그 뒤에 만들어진 픽셀과 지문까지 지웁니다. */
  function drop(entry: Entry) {
    if (entries.get(entry.scope.grant) === entry) entries.delete(entry.scope.grant);
    entry.stop.abort();
    entry.prints?.destroy();
    wipe(entry);
  }
  function dispose(scope: LocalScope) {
    const entry = lookup(scope);
    if (entry) drop(entry);
  }

  return {
    approved: () => ({ ready: true, copyValidation: approval.validated, modelVersion: approval.modelVersion, installed,
      requiresSSCD: true }),
    loadSSCD: (bytes, signal) => engine.load(bytes, signal),

    async prepareCopy(bytes, scope, signal, sscdLoaded, onTileProgress) {
      signal.throwIfAborted();
      if (scope.kind !== "COPY" || entries.has(scope.grant)) throw Error("Copy reference unavailable");
      const entry: Entry = { scope: { ...scope }, stop: new AbortController() };
      entries.set(scope.grant, entry);
      signal.addEventListener("abort", () => entry.stop.abort(), { once: true });
      const { modelVersion } = approval;
      try {
        // 얼굴이 없는 사진도 등록합니다. 얼굴 모델과 얼굴 품질 검사는 쓰지 않습니다.
        const picture = entry.picture = await engine.decode(new Blob([new Uint8Array(bytes)]));
        signal.throwIfAborted();
        const pdq = pdqHash(picture).hex;
        const whole = sscdLoaded ? await engine.descriptor(picture) : null;
        if (signal.aborted || sscdLoaded && !whole) {
          whole?.fill(0);
          throw Error("Copy reference unavailable");
        }
        entry.ref = crypto.randomUUID();
        const receipt: Receipt = {
          scope: { ...scope }, revision: ++revision, expiresAt: Date.now() + ttl * 1000, requiresSSCD: true,
          evaluation: { module: "HASH", modelVersion, ready: true },
          reference: { ref: entry.ref, module: "HASH", modelVersion, installed, source: "COPY", purpose: "HASH",
            allowed: true, consented: true, released: true, ready: true },
        };
        if (whole) return { receipt, accepted: true, tiles_pending: addTiles(entry, picture, pdq, whole, onTileProgress) };
        entry.prints = await sealPrints({ pdq }, scope.grant);
        signal.throwIfAborted();
        return { receipt, accepted: true };
      } catch (error) {
        drop(entry);
        throw error;
      }
    },

    /** 디코드한 픽셀을 지웠을 때만 참. 받은 파일 바이트는 데스크가 지웁니다. */
    async freeOriginal(scope) {
      const entry = lookup(scope);
      if (entry) wipe(entry);
      return { original_destroyed: true };
    },

    async compareCopy(bytes, receipt, signal) {
      signal.throwIfAborted();
      const entry = lookup(receipt.scope);
      if (!entry?.prints || entry.ref !== receipt.reference.ref) throw Error("Reference unavailable");
      const life = AbortSignal.any([signal, entry.stop.signal]);
      const own = await entry.prints.read();
      const pictures: Picture[] = [];
      try {
        life.throwIfAborted();
        try { pictures.push(await engine.decode(new Blob([new Uint8Array(bytes)]))); }
        catch { return { verdict: "ERROR", performed: [] }; }
        life.throwIfAborted();
        // 사진 그대로와 둘레 테두리를 뗀 사진을 모두 봅니다.
        const trimmed = trimBorder(pictures[0]);
        if (trimmed) pictures.push(trimmed);
        const distances = pictures.map(p => Number(pdqMatch(pdqVariants(p), [own.pdq])[0]));
        if (Math.min(...distances) <= threshold.pdq) {
          return { verdict: "MATCH", performed: ["pdq"], basis: "pdq" };
        }
        // SSCD 를 못 쓰면 PDQ 만 했다고 알립니다. 데스크가 불일치 대신 보류로 둡니다.
        if (!own.tiles) return { verdict: "NO_MATCH", performed: ["pdq"] };
        for (const picture of pictures) {
          const print = await engine.descriptor(picture);
          try {
            life.throwIfAborted();
            if (!print) return { verdict: "NO_MATCH", performed: ["pdq"] };
            if (tilesSimilarity(own.tiles, print) >= threshold.sscd)
              return { verdict: "MATCH", performed: ["pdq", "sscd"], basis: "sscd" };
          } finally { print?.fill(0); }
        }
        return { verdict: "NO_MATCH", performed: ["pdq", "sscd"] };
      } finally {
        for (const picture of pictures) picture.data.fill(0);
        own.tiles?.fill(0);
      }
    },
    dispose,
  };
}
