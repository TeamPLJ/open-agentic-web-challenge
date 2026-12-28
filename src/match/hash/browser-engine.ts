import { decodeImage } from "../engine/imgops.js";
import { loadModel } from "../engine/models.js";
import { sscdDescriptor, sscdTiles } from "../engine/sscd.js";
import type { Engine } from "./copy-core.ts";

export const browserEngine: Engine = {
  load: (bytes, signal) => loadModel("sscd", bytes, signal),
  decode: decodeImage,
  descriptor: sscdDescriptor,
  tiles: sscdTiles,
};
