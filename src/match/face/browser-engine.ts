import { extract, remeasure } from "../engine/face.js";
import { decodeImage } from "../engine/imgops.js";
import { loadModel } from "../engine/models.js";
import { qualityCheck } from "../engine/quality.js";
import type { Engine } from "./face-core.ts";

export const browserEngine: Engine = {
  load: loadModel,
  decode: decodeImage,
  extract,
  remeasure,
  passed: (picture, faces) => qualityCheck(picture, faces).passed,
};
