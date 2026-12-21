// The OCR worker entry for the test: the engine's own worker, with the network cut first,
// so any attempt to connect or fetch from the engine fails.
const net = require("node:net");
const refuse = () => {
  throw new Error("network blocked in test");
};
net.Socket.prototype.connect = refuse;
globalThis.fetch = refuse;

require("tesseract.js/src/worker-script/node/index.js");
