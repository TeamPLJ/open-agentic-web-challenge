/** YuNet, AuraFace, SFace, SSCD in that order. Raw inputs stay outside the repository. */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync, gunzipSync } from "node:zlib";
import { models, packetDigests, partSize, wireSize, wireVersion, type ModelName } from "../src/desk/investigation/model-versions.ts";

type Versions = Record<string, {size: number; id: string; parts: readonly string[]}>;
type Packet = {bytes: number; sha256: string};
type Packed = Record<string, Versions[string] & {wire: Packet[][]}>;
const project = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const isHash = (id: string) => /^[0-9a-f]{64}$/.test(id);
const directory = (path: string) => {
  if (!lstatSync(path, {throwIfNoEntry:false})?.isDirectory() || realpathSync(path) !== path)
    throw Error("MODEL_DIRECTORY_REQUIRED");
};

function validate(versions: Versions) {
  const seen = new Set<string>();
  for (const {size, id, parts} of Object.values(versions)) {
    if (!Number.isSafeInteger(size) || size < 1 || !isHash(id) || seen.has(id) ||
        parts.length !== Math.ceil(size / partSize) || !parts.every(isHash)) throw Error("INVALID_MODEL_VERSION");
    seen.add(id);
  }
  if (!seen.size) throw Error("EMPTY_MODEL_LIST");
}

function exactFiles(path: string, expected: string[]) {
  directory(path);
  const actual = readdirSync(path);
  if (actual.some(file => !expected.includes(file))) throw Error("UNEXPECTED_MODEL_FILE");
  if (actual.length !== expected.length) throw Error("MISSING_MODEL_FILE");
}

// v2 is an opaque .bin, not HTTP Content-Encoding. Group byte positions
// within each independent packet, including any final partial word.
export function shufflePacket(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > wireSize) throw Error("INVALID_PACKET_SIZE");
  const shuffled = Buffer.alloc(bytes.length);
  let next = 0;
  for (let j = 0; j < 4; j++)
    for (let t = j; t < bytes.length; t += 4) shuffled[next++] = bytes[t];
  return shuffled;
}
// Shuffled weights benefit from the byte distribution within each lane.
export const packetOptions = { level: 1, strategy: constants.Z_HUFFMAN_ONLY, maxOutputLength: wireSize } as const;

// Reopen each emitted packet. The transport digest is bound at assembly,
// then the reconstructed bytes must also match both original manifest levels.
export function verifyWireParts(versions: Packed, read: (path: string, packet: Packet) => Buffer) {
  validate(versions);
  for (const { id, parts, size, wire } of Object.values(versions)) {
    if (wire?.length !== parts.length) throw Error("INCOMPLETE_MODEL_INVENTORY");
    const combined = createHash("sha256");
    for (const [i, digest] of parts.entries()) {
      const part = createHash("sha256");
      const length = Math.min(partSize, size - i * partSize);
      if (wire[i]?.length !== Math.ceil(length / wireSize)) throw Error("INCOMPLETE_MODEL_INVENTORY");
      for (const [index, packet] of wire[i].entries()) {
        const expected = Math.min(wireSize, length - index * wireSize);
        if (!Number.isSafeInteger(packet?.bytes) || packet.bytes <= 0 || packet.bytes > wireSize ||
            !isHash(packet.sha256)) throw Error("INVALID_PACKET");
        const packed = read(id + "/" + wireVersion + "/" + i + "/" + index + ".bin", packet);
        if (packed.length !== packet.bytes || hash(packed) !== packet.sha256) throw Error("MODEL_PACKET_MISMATCH");
        const shuffled = gunzipSync(packed, {maxOutputLength:expected});
        if (shuffled.length !== expected) throw Error("MODEL_PACKET_SIZE");
        const bytes = Buffer.alloc(expected);
        let next = 0;
        for (let j = 0; j < 4; j++)
          for (let t = j; t < expected; t += 4) bytes[t] = shuffled[next++];
        part.update(bytes);
        combined.update(bytes);
      }
      if (part.digest("hex") !== digest) throw Error("MODEL_PART_MISMATCH");
    }
    if (combined.digest("hex") !== id) throw Error("MODEL_MISMATCH");
  }
}

// Both the rehearsal and release use the same splitter and assembler. The
// release entry points below never take a manifest or input directory override.
export function splitModels(versions: Versions, inputs: string[], root: string) {
  validate(versions);
  if (inputs.length !== Object.keys(versions).length) throw Error("WRONG_MODEL_COUNT");
  mkdirSync(root);
  for (const [index, [name, expected]] of Object.entries(versions).entries()) {
    const info = lstatSync(inputs[index]);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) throw Error("MODEL_INPUT_LINK " + name);
    if (!info.isFile() || info.size !== expected.size) throw Error("WRONG_MODEL_SIZE " + name);
    const bytes = readFileSync(inputs[index]);
    if (hash(bytes) !== expected.id) throw Error("WRONG_MODEL_VERSION " + name);
    const dir = join(root, expected.id);
    mkdirSync(dir);
    for (const [i, digest] of expected.parts.entries()) {
      const slice = bytes.subarray(i * partSize, (i + 1) * partSize);
      if (hash(slice) !== digest) throw Error("MODEL_PART_MISMATCH " + name);
      writeFileSync(join(dir, i + ".bin"), slice, {flag:"wx"});
    }
  }
}

export function assembleParts(versions: Versions, source: string, target?: string) {
  validate(versions);
  exactFiles(source, Object.values(versions).map(model => model.id));
  const packed: Packed = {};
  if (target) mkdirSync(target);
  for (const [name, model] of Object.entries(versions)) {
    const packetsExpected = packetDigests[name as ModelName];
    const approved = models[name as ModelName]?.id === model.id && model.size > wireSize;
    if (approved && packetsExpected?.length !== Math.ceil(model.size / wireSize))
      throw Error("INCOMPLETE_PACKET_DIGESTS");
    const dir = join(source, model.id);
    exactFiles(dir, model.parts.map((_, i) => i + ".bin"));
    const wire: Packet[][] = [];
    if (target) mkdirSync(join(target, model.id, wireVersion), {recursive:true});
    const combined = createHash("sha256");
    let total = 0;
    for (const [i, digest] of model.parts.entries()) {
      const file = i + ".bin";
      const path = join(dir, file);
      const info = lstatSync(path);
      const expected = Math.min(partSize, model.size - total);
      if (!info.isFile() || info.nlink !== 1 || info.size !== expected) throw Error("MODEL_PART_SIZE " + name);
      const bytes = readFileSync(path);
      if (bytes.length !== expected || hash(bytes) !== digest) throw Error("MODEL_PART_MISMATCH " + name);
      if (approved) for (let offset=0;offset<bytes.length;offset+=wireSize) {
        if (hash(bytes.subarray(offset,offset+wireSize)) !== packetsExpected?.[(total+offset)/wireSize])
          throw Error("MODEL_PACKET_DIGEST_MISMATCH " + name);
      }
      combined.update(bytes);
      total += bytes.length;
      if (target) {
        // Tabs opened before v2 can still request a missing original part.
        writeFileSync(join(target,model.id,file), bytes, {flag:"wx"});
        const folder = join(target,model.id,wireVersion,String(i));
        mkdirSync(folder);
        const packets: Packet[] = [];
        for (let offset = 0; offset < bytes.length; offset += wireSize) {
          const blob = gzipSync(shufflePacket(bytes.subarray(offset, offset + wireSize)), packetOptions);
          writeFileSync(join(folder, packets.length + ".bin"), blob, {flag:"wx"});
          packets.push({bytes:blob.length, sha256:hash(blob)});
        }
        wire.push(packets);
      }
    }
    if (total !== model.size || combined.digest("hex") !== model.id) throw Error("MODEL_MISMATCH " + name);
    if (target) packed[name] = { ...model, wire };
  }
  return packed;
}

const desk = join(project, "dist/desk");
const source = join(desk, "models");
export function assembleReleaseModels(folder: string) {
  return assembleParts(models, source, join(folder, "models"));
}

function build(inputs: string[]) {
  if (inputs.length !== 4) throw Error("Expected four local model paths");
  for (const input of inputs) {
    if (!relative(project, realpathSync(input)).startsWith(".." + sep)) throw Error("EXTERNAL_MODEL_REQUIRED");
  }
  for (const path of [dirname(desk), desk]) {
    mkdirSync(path, {recursive:true});
    directory(path);
  }
  const scratch = mkdtempSync(join(desk, ".split-"));
  try {
    const stage = join(scratch, "models");
    splitModels(models, inputs, stage);
    assembleParts(models, stage);
    // Never merge with stale versions or replace a pre-existing user directory.
    if (lstatSync(source, {throwIfNoEntry:false})) assembleParts(models, source);
    else renameSync(stage, source);
    console.log("Verified", Object.keys(models).length, "models");
  } finally { rmSync(scratch, {recursive:true, force:true}); }
}

if (import.meta.main) build(process.argv.slice(2));
