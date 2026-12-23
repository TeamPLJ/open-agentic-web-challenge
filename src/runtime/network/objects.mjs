// R02 파일들이 함께 쓰는 객체 검사입니다.

export const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
