import { photoDevice } from "../desk/chat/ui/photo-panel.ts";
import { browserEngine } from "./face/browser-engine.ts";
import { faceCore } from "./face/face-core.ts";
import { installed, release } from "./face/release.ts";

/** 데스크에 꽂을 사진 대조. 승인하지 않은 판본은 꽂지 않아 화면에 "module unavailable"로 나옵니다. */
export function approvedDevice(approval = release) {
  const face = approval.validated && approval.modelVersion === installed;
  return photoDevice(face ? { face: faceCore(browserEngine, approval) } : {});
}
