// Run-time checks shared by the two R11 seams. Their input crosses a module boundary, so types are not taken on trust.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}
