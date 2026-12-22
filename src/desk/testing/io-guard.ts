import { readFileSync } from "node:fs";

/** Globals a module could use to read, write or call out. */
const IO_GLOBALS = ["fetch", "XMLHttpRequest", "WebSocket", "navigator", "localStorage", "sessionStorage", "indexedDB"];

/**
 * Test helper. Runs `run` with every I/O global replaced by a recorder, and returns
 * each call or property access made on them. The globals are restored afterwards.
 */
export function recordGlobalIo(run: () => void): string[] {
  const calls: string[] = [];
  const saved = IO_GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  try {
    for (const name of IO_GLOBALS) {
      const recorder = new Proxy(function () {}, {
        apply: () => void calls.push(name),
        construct: () => (calls.push(name), {}),
        get: (_target, property) => void calls.push(`${name}.${String(property)}`),
      });
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: recorder });
    }
    run();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
  return calls;
}

/**
 * Test helper. Every module that the file at `entry` loads at run time or for types,
 * followed through its relative imports. A name that is not relative (`node:fs`,
 * a package) is listed in `external`.
 */
export function externalImports(entry: URL, seen = new Set<string>()): string[] {
  if (seen.has(entry.href)) return [];
  seen.add(entry.href);
  const source = readFileSync(entry, "utf8");
  const specifiers = [...source.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)];
  return specifiers.flatMap(([, specifier = ""]) =>
    specifier.startsWith(".") ? externalImports(new URL(specifier, entry), seen) : [specifier],
  );
}
