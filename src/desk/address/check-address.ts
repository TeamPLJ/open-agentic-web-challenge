/**
 * Allowed post addresses. A host and a service are only valid together, so a
 * video path on the social host is not in this table. The hosts are virtual
 * (spec: 가상 호스트).
 */
const ALLOWED = [
  { host: "social.example", site: "SOCIAL", services: ["PROFILE", "PHOTO"] },
  { host: "video.example", site: "VIDEO", services: ["VIDEO"] },
] as const;

export type AddressClue = {
  clue: "URL";
  site: string;
  service: string;
  postId: string;
};

export type AddressRejection = { state: "INVALID" };

export type AddressResult = AddressClue | AddressRejection;

const INVALID: AddressRejection = { state: "INVALID" };

/**
 * The D04 test boundary. `url` is untrusted: a non-string throws a TypeError,
 * while any address outside the allow list gets { state: "INVALID" }. Query and
 * fragment are dropped. It reads and writes nothing external.
 */
export function checkAddress(url: unknown): AddressResult {
  if (typeof url !== "string") throw new TypeError("Invalid input: url must be a string.");

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return INVALID;
  }

  const entry = ALLOWED.find((item) => item.host === parsed.hostname);
  if (!entry) return INVALID;

  const [empty, service, postId, ...rest] = parsed.pathname.split("/");
  if (empty !== "" || rest.length > 0 || service === undefined || postId === undefined) {
    return INVALID;
  }
  if (!(entry.services as readonly string[]).includes(service)) return INVALID;
  if (!/^[0-9]+$/.test(postId)) return INVALID;

  return { clue: "URL", site: entry.site, service, postId };
}
