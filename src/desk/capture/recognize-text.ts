import type { ImageLike } from "tesseract.js";

/** Where the engine's own files are. All required, so none falls back to a CDN. */
export type OcrPaths = { workerPath: string; corePath: string; langPath: string };

/** The files the build puts under one folder, addressed from the page that runs the desk. */
export function builtPaths(folder: URL): OcrPaths {
  return {
    workerPath: new URL("worker.min.js", folder).href,
    corePath: folder.href,
    langPath: folder.href,
  };
}

/**
 * Reads the English text in an image on this device. One worker per image, ended
 * right after, so the engine's copy of the image and of the text goes with it.
 * Aborting the signal ends the worker without waiting for the read.
 */
export async function recognizeText(image: ImageLike, paths: OcrPaths, signal?: AbortSignal): Promise<string> {
  const { default: { createWorker, OEM } } = await import("tesseract.js");
  signal?.throwIfAborted();
  // The language is loaded in a second step: if createWorker fails to load it, it never
  // settles, while reinitialize rejects and the worker can still be ended.
  const worker = await createWorker([], OEM.LSTM_ONLY, {
    ...paths,
    // Never cache: nothing of this read goes to IndexedDB or the disk.
    cacheMethod: "none",
    // Load the worker from its own URL, so its relative paths resolve.
    workerBlobURL: false,
    // Without a handler a failed job is also thrown where nothing can catch it.
    errorHandler: () => {},
  });
  const read = async () => {
    await worker.reinitialize("eng", OEM.LSTM_ONLY);
    return (await worker.recognize(image)).data.text;
  };
  try {
    // A cancel while the worker was starting has already happened.
    signal?.throwIfAborted();
    // An ended worker never answers, so the abort itself has to settle the wait.
    const aborted = new Promise<never>((_, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return await Promise.race([read(), aborted]);
  } finally {
    await worker.terminate();
  }
}
