/**
 * Allowed post addresses. A host and a service are only valid together, so a
 * video path on the social host is not in this table. The hosts are virtual
 * (spec: 가상 호스트).
 */
const ALLOWED = [
  { host: "social.example", site: "SOCIAL", services: ["PROFILE", "PHOTO"] },
  { host: "video.example", site: "VIDEO", services: ["VIDEO"] },
] as const;

type Entry = (typeof ALLOWED)[number];

export type AddressClue = {
  clue: "URL";
  site: Entry["site"];
  service: Entry["services"][number];
  postId: string;
};

export type AddressRejection = { state: "INVALID" };

export type AddressResult = AddressClue | AddressRejection;

const invalid = (): AddressRejection => ({ state: "INVALID" });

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
    return invalid();
  }

  const entry = ALLOWED.find((item) => item.host === parsed.hostname);
  if (!entry) return invalid();

  const [leadingEmpty, service, postId, ...extraSegments] = parsed.pathname.split("/");
  if (leadingEmpty !== "" || extraSegments.length > 0) return invalid();
  if (service === undefined || postId === undefined) return invalid();

  const services: readonly string[] = entry.services;
  if (!services.includes(service)) return invalid();
  if (!/^[0-9]+$/.test(postId)) return invalid();

  return { clue: "URL", site: entry.site, service: service as AddressClue["service"], postId };
}
