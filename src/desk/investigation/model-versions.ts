/** Content identities of the four approved test inputs. These hashes are not K05 approval. */
export const partSize = 20 * 1024 * 1024;
// The transfer format is independent of the existing, verified OPFS parts.
export const wireSize = 5 * 1024 * 1024;
export const wireVersion = "v2";
export const models = {
  "det": {
    "size": 232589,
    "id": "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    "parts": [
      "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"
    ]
  },
  "auraface": {
    "size": 260694151,
    "id": "a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60",
    "parts": [
      "2deb95c919d3f6e8d3df7d2f34e8fbde14628d6c02b040e6e13450bf39fe0dbc",
      "11b231e551b0f12277c83800ffd5843c46b6f8a21efbcae6c85d7c2b22bc5ca6",
      "eead45c31d30517b169213e9d0c3179b591d24c0a12198f5accd6b7c3a41fd48",
      "bffb8b32ac44550e0836e66d3513ea2e3ccb61118a6e78bcd43b8b50b62cda71",
      "ab9aa2ed55df163ebc228cf836a2288e15d384cac0177c1dc5351e9eaf95faf8",
      "af9331d399ec33042625b926451b063bf25f93b7846dfc2b57175817671a97f7",
      "9428142c88187bdf1e7abe5ee5185a3824501e4debcfc832b957d7e278b0f299",
      "93892cafca1630e0a3adf693eb2bc27331514673b7d5b21edb32677d30ed489a",
      "b8c0a4319a2a2d2f3ab3db1a71bc7cb1e0dfcc85ebaadc591aefc112af9598d7",
      "6f5f246e2716c505690f9e0bfad18cfe5975730e95a5fa4d478fb7efec64e60a",
      "527fac956b9b12eeab1a6412853d55cb502d08893f648d0a543bb949283710d4",
      "5daccb719f125d78a63efd2f5e3b3dc2aca3a54dea9a71c2946153ac57940c88",
      "be64ea7cc2fb969da4d5515a80c69dc5aeb5ade1aaf78201a9ad7f9b2136e8db"
    ]
  },
  "sface": {
    "size": 38696353,
    "id": "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
    "parts": [
      "f729ee9eb0a275a80ef0d12b1890c6bfbb57ad2600e472f52e21130e892e98b9",
      "79aa121904c80659c911c37578c36a3a6fdd8c6c13149560e05c04f100e3f1b2"
    ]
  },
  "sscd": {
    "size": 98152742,
    "id": "c3c0732a3113bf29858902431e3fdbf054687e3c6ad621954775797dfc9d656a",
    "parts": [
      "f78121f703dc99308ef8ec66bae5cf9c3b9be73076714fa17381e0c8b6f201aa",
      "d6ddb84013ceec063eae93e42bca9528710ea3bd67a249486c784b676d762673",
      "be778843624446545c3886c792cf4962bd9553071c644d329d52fb4fbd2c28a5",
      "bc03e9cfc551f428ab9e8930865cbbf132b24bc0884a7232dc7031599639814b",
      "0f229cdf10d4a476137cf8381d3743e40acfadf1c9279d47104b657fd0e6b75e"
    ]
  }
} as const;
export type ModelName = keyof typeof models;

export function publicPart(name: ModelName, index: number) {
  const { id, parts } = models[name];
  if (!Number.isInteger(index) || index < 0 || index >= parts.length) throw Error("Invalid part");
  return "models/" + id + "/" + index + ".bin";
}

export function wirePart(name: ModelName, index: number, packet: number) {
  const { id, size, parts } = models[name];
  if (!Number.isInteger(index) || index < 0 || index >= parts.length ||
      !Number.isInteger(packet) || packet < 0 || packet * wireSize >= partSize ||
      index * partSize + packet * wireSize >= size)
    throw Error("Invalid model transfer");
  return "models/" + id + "/" + wireVersion + "/" + index + "/" + packet + ".bin";
}
