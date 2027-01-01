import type { Library } from "../fixtures/catalog.ts";
import { pageRequest, type Page } from "../public-page.ts";

type Cursor = { offset: number; limit: number; revision: number; expires: number; origin: string };
const books = new WeakMap<Library, Map<string, Cursor>>();
type Rejection = "invalid" | "unavailable" | "expired" | "revised" | "limit" | "capacity";
export type PageBook = {
  entries?: [string, Cursor][];
  key: (token: string) => string;
  restored: WeakSet<Cursor>;
  outcome?: Rejection | "first" | "continued" | "restored";
};

/** A cursor belongs to one site's catalog and requesting origin. The tab additionally
 * pins it to its own delegation. A changed catalog requires a new examination. */
export function publicPage(db: Library, origin: string, input: unknown, saved?: PageBook): Page | undefined {
  const reject = (reason: Rejection) => {
    if (saved) saved.outcome = reason;
    return undefined;
  };
  if (!pageRequest(input)) return reject("invalid");
  const { cursor, limit } = input;
  const now = Date.now();
  const book = saved ? new Map(saved.entries) : books.get(db) ?? new Map<string, Cursor>();
  if (!saved) books.set(db, book);
  const id = cursor === null ? null : saved ? saved.key(cursor) : cursor;
  const requested = id === null ? undefined : book.get(id);
  const stale = (page: Cursor) => page.revision !== db.revision ? "revised" : now >= page.expires ? "expired" : undefined;
  for (const [key, page] of book) if (stale(page)) book.delete(key);
  if (id !== null) {
    // An unknown token, another grant and a consumed page look identical.
    if (!requested || requested.origin !== origin) return reject("unavailable");
    const reason = stale(requested);
    if (reason) return reject(reason);
    if (requested.limit !== limit) return reject("limit");
    book.delete(id);
  }
  const offset = requested?.offset ?? 0;
  const rows = db.rows();
  const posts = rows.slice(offset, offset + limit).map(({ service, postId, version }) => ({ service, postId, version }));
  const more = offset + posts.length < rows.length;
  if (more && book.size >= 512) return reject("capacity");
  const nextCursor = more ? crypto.randomUUID() : null;
  if (nextCursor) book.set(saved ? saved.key(nextCursor) : nextCursor, {
    offset: offset + posts.length, limit, revision: db.revision, expires: now + 60_000, origin,
  });
  // Stage issuance and consumption together, including the final page.
  if (saved) {
    if (cursor || nextCursor) saved.entries = [...book];
    saved.outcome = !requested ? "first" : saved.restored.has(requested) ? "restored" : "continued";
  }
  return { site: db.site, code: posts.length ? "MATCH" : "EMPTY", posts, nextCursor };
}
