import type { FaceCore } from "../../desk/investigation/face-adapter.ts";
import type { ImageResult } from "../../desk/investigation/photographs.ts";
import { comparisonRetry } from "../engine/quality.js";
import { installed, release } from "./release.ts";
import { isTurned, needsRecheck, verdictOf, type FaceVerdict, type Pose } from "./rule.ts";
import { FaceVault, type Features } from "./vault.ts";

type Picture = { w: number; h: number; data: Uint8Array };
type Found = Features & { bbox: number[]; det_score: number; pose: Pose };
/** 이미지와 모델 계산. 화면에서는 browser-engine.ts 가, 시험에서는 가짜가 들어옵니다. */
export type Engine = {
  load(name: "det" | "auraface" | "sface", bytes: ArrayBuffer, signal: AbortSignal): Promise<void>;
  decode(photo: Blob): Promise<Picture>;
  extract(picture: Picture, signal: AbortSignal): Promise<Found[]>;
  remeasure(picture: Picture, face: Found, signal: AbortSignal): Promise<Features>;
  passed(picture: Picture, faces: Found[]): boolean;
};

const lifetime = 3600;
const order: FaceVerdict[] = ["candidate", "human_review", "no_match"];

function dot(a: Float32Array, b: Float32Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
function wipe(...features: (Features | undefined)[]) {
  for (const f of features) {
    f?.auraface.fill(0);
    f?.sface.fill(0);
  }
}

/** 데스크의 FaceCore 를 시연과 같은 계산으로 채웁니다. 점수·얼굴 위치·사진·특징값은 돌려주지 않습니다. */
export function faceCore(engine: Engine, approval = release, ttl = lifetime): FaceCore {
  const vault = new FaceVault(ttl);
  return {
    approved: () => ({ ready: true, faceValidation: approval.validated, modelVersion: approval.modelVersion, installed }),
    loadModel: (name, bytes, signal) => engine.load(name, bytes, signal),

    async createCase({ consent }, signal) {
      if (consent !== true) throw Error("Consent required");
      signal.throwIfAborted();
      return { case_id: await vault.create(), ttl_sec: ttl };
    },

    async intake(cid, photo, _name, mode, signal) {
      if (mode !== "face") throw Error("Face photos only");
      let picture: Picture | undefined;
      let faces: Found[] = [];
      const result = { accepted: false, faces: 0, original_destroyed: false, record_id: "" };
      try {
        signal.throwIfAborted();
        picture = await engine.decode(photo);
        signal.throwIfAborted();
        faces = await engine.extract(picture, signal);
        signal.throwIfAborted();
        result.faces = faces.length;
        if (engine.passed(picture, faces)) {
          result.record_id = String(await vault.add(cid, faces[0]));
          signal.throwIfAborted();
          result.accepted = true;
        }
      } finally {
        picture?.data.fill(0);
        wipe(...faces);
      }
      // 디코드한 픽셀을 지운 뒤에만 참. 받은 파일 바이트는 데스크가 지웁니다.
      result.original_destroyed = true;
      return result;
    },

    async makeRecord(cid, signal) {
      signal.throwIfAborted();
      await vault.build(cid);
      signal.throwIfAborted();
    },
    faceStatus: cid => vault.status(cid),

    async compareFaces(bytes, receipt, signal, onRecheck) {
      const cid = receipt.reference.case_id;
      if (receipt.scope.kind !== "FACE_PAST" || !cid) throw Error("Face reference required");
      signal.throwIfAborted();
      const own = await vault.template(cid);
      let picture: Picture | undefined;
      let faces: Found[] = [];
      try {
        signal.throwIfAborted();
        try { picture = await engine.decode(new Blob([new Uint8Array(bytes)])); }
        catch { return { verdict: "ERROR", performed: ["face"] }; }
        signal.throwIfAborted();
        faces = await engine.extract(picture, signal);
        const seen: { verdict: FaceVerdict; recheck: boolean }[] = [];
        for (const face of faces) {
          signal.throwIfAborted();
          const sface = dot(own.sface, face.sface);
          let verdict = verdictOf(dot(own.auraface, face.auraface), sface, isTurned(face.pose));
          let recheck = needsRecheck(verdict, face.pose, sface);
          if (recheck) {
            onRecheck?.();
            signal.throwIfAborted();
            const again = await engine.remeasure(picture, face, signal);
            // 다시 잰 얼굴은 후보로 올리지 않습니다.
            if (verdictOf(dot(own.auraface, again.auraface), dot(own.sface, again.sface), true) !== "no_match") {
              verdict = "human_review";
              recheck = false;
            }
            wipe(again);
          }
          seen.push({ verdict, recheck });
        }
        signal.throwIfAborted();
        const result = decision(seen);
        if (result.verdict !== "MATCH" || seen.some(face => face.recheck)) {
          const retry = comparisonRetry(picture, faces);
          if (retry) result.retry = retry;
        }
        return result;
      } finally {
        picture?.data.fill(0);
        wipe(own, ...faces);
      }
    },
    destroy: cid => vault.destroy(cid),
  };
}

/** K04-2: 얼굴별 판정을 데스크의 답 하나로 바꿉니다. */
export function decision(seen: { verdict: FaceVerdict; recheck: boolean }[]): ImageResult {
  if (!seen.length) return { verdict: "NO_FACE", performed: ["face"] };
  const faces = seen.map(({ recheck }) => ({ recheck }));
  const best = order.find(v => seen.some(face => face.verdict === v));
  if (best === "candidate") return { verdict: "MATCH", performed: ["face"], basis: "face", crossChecked: true, faces };
  if (best === "human_review") return { verdict: "HOLD", performed: ["face"], human_review: true, faces };
  return { verdict: "NO_MATCH", performed: ["face"], faces };
}
