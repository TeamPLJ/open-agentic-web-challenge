import { exact, positive, record, validSite, versioned, key, type Site, type Versioned } from "./common.ts";

export const pageTool = "list_public_posts";
export const pageRejected = { code: -32602, message: "Invalid or expired page" } as const;
export const pageLimit = 10;
const token = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
export const pageSchema = {
  type: "object", required: ["cursor", "limit"], additionalProperties: false,
  properties: {
    cursor: { anyOf: [{ type: "null" }, { type: "string", pattern: token }] },
    limit: { type: "integer", minimum: 1, maximum: pageLimit },
  },
};
export type PageRequest = { cursor: string | null; limit: number };
export type Page = { site: Site; code: "MATCH" | "EMPTY"; posts: Versioned[]; nextCursor: string | null };

export function validCursor(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && new RegExp(token).test(value));
}

export function pageRequest(x: unknown): x is PageRequest {
  return exact(x, ["cursor", "limit"]) && validCursor(x.cursor) && positive(x.limit) && x.limit <= pageLimit;
}

export function validPage(value: unknown, site: Site, request: PageRequest): value is Page {
  if (!exact(value, ["site", "code", "posts", "nextCursor"]) || !validSite(site) || value.site !== site ||
      !validCursor(value.nextCursor) || !Array.isArray(value.posts) || value.posts.length > request.limit) return false;
  if (value.code === "EMPTY") return request.cursor === null && !value.posts.length && value.nextCursor === null;
  if (value.code !== "MATCH" || !value.posts.length) return false;
  const seen = new Set<string>();
  for (const item of value.posts) {
    if (!exact(item, ["service", "postId", "version"]) || !versioned(item, site) || seen.has(key(item))) return false;
    seen.add(key(item));
  }
  return true;
}

/** Object order is immaterial, constraints, required fields and alternatives are not. */
export function pageSchemaMatches(value: unknown, schema: unknown = pageSchema): boolean {
  if (Array.isArray(schema)) return Array.isArray(value) && schema.length === value.length &&
    schema.every((part, i) => pageSchemaMatches(value[i], part));
  if (record(schema)) return exact(value, Object.keys(schema)) &&
    Object.keys(schema).every(k => pageSchemaMatches(value[k], schema[k]));
  return value === schema;
}
