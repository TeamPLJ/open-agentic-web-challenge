// Only a caller with a current, explicit confirmation may pass the confirmed
// text separately. Never infer a personal fact from the wording of a note.
export function confirmedChange(value: unknown, confirmed?: string): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value && value === confirmed;
}

// Link the exact statement from D09 to the qualified D10 object. A copied
// object, a different answer or a bare Y1 request cannot carry this grant.
const statements = new WeakMap<object,string>();
export function attestTarget(target:object,value:string) {
  statements.set(target,value);
}
export function targetChange(target:object) {
  return statements.get(target);
}
