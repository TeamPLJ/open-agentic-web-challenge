import { photoDevice } from "../desk/chat/ui/photo-panel.ts";
import { browserEngine as faceEngine } from "./face/browser-engine.ts";
import { faceCore } from "./face/face-core.ts";
import * as face from "./face/release.ts";
import { browserEngine as copyEngine } from "./hash/browser-engine.ts";
import { copyCore } from "./hash/copy-core.ts";
import * as copy from "./hash/release.ts";

/** 데스크에 꽂을 사진 대조. 승인하지 않은 판본은 꽂지 않아 화면에 "module unavailable"로 나옵니다. */
export function approvedDevice(faces = face.release, copies = copy.release) {
  return photoDevice({
    face: faces.validated && faces.modelVersion === face.installed ? faceCore(faceEngine, faces) : undefined,
    copy: copies.validated && copies.modelVersion === copy.installed ? copyCore(copyEngine, copies) : undefined,
  });
}
