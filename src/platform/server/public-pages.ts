import type { Library } from "../fixtures/catalog.ts";
import { pageRequest, type Page } from "../public-page.ts";

type Cursor = { offset: number; limit: number; revision: number; expires: number; origin: string };
const books = new WeakMap<Library, Map<string, Cursor>>();

/** A cursor belongs to one site's catalog and requesting origin. The tab additionally
 * pins it to its own delegation. A changed catalog requires a new examination. */
export function publicPage(db: Library, origin: string, input: unknown): Page | undefined {
  if (!pageRequest(input)) return;
  const { cursor, limit } = input;
  const now = Date.now();
  const book = books.get(db) ?? new Map<string, Cursor>();
  books.set(db, book);
  for (const [id, page] of book) if (page.revision !== db.revision || now >= page.expires) book.delete(id);
  let offset = 0;
  if (cursor !== null) {
    const page = book.get(cursor);
    if (!page || page.origin !== origin || page.limit !== limit) return;
    book.delete(cursor);
    offset = page.offset;
  }
  const rows = db.rows();
  const posts = rows.slice(offset, offset + limit).map(({ service, postId, version }) => ({ service, postId, version }));
  const more = offset + posts.length < rows.length;
  if (more && book.size >= 512) return;
  const nextCursor = more ? crypto.randomUUID() : null;
  if (nextCursor) book.set(nextCursor, { offset: offset + posts.length, limit, revision: db.revision, expires: now + 60_000, origin });
  return { site: db.site, code: posts.length ? "MATCH" : "EMPTY", posts, nextCursor };
}
