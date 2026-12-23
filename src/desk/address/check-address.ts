/**
 * Allowed post addresses. A host and a service are only valid together, so a
 * video path on the social host is not in this table. The hosts are virtual
 * (spec: 가상 호스트) until the sites are deployed. They must match the published
 * network definition (site-hosts.test.ts). D04, D12 and R09 all compare against this table.
 */
export const ALLOWED = [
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

const MAX_INPUT_LENGTH = 2048;
/** `0`, or up to 18 ASCII digits without a leading zero. */
export const POST_ID_PATTERN = /^(0|[1-9][0-9]{0,17})$/;

/**
 * The D04 test boundary. `url` is untrusted: a non-string throws a TypeError,
 * while any address outside the allow list gets { state: "INVALID" }. Query and
 * fragment are dropped. It reads and writes nothing external.
 */
export function checkAddress(url: unknown): AddressResult {
  if (typeof url !== "string") throw new TypeError("Invalid input: url must be a string.");
  if (url.length > MAX_INPUT_LENGTH) return invalid();

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return invalid();
  }

  if (parsed.protocol !== "https:") return invalid();
  if (parsed.username !== "" || parsed.password !== "") return invalid();
  // The parser already drops the default :443, so any remaining port is another server.
  if (parsed.port !== "") return invalid();

  const entry = ALLOWED.find((item) => item.host === parsed.hostname);
  if (!entry) return invalid();

  const [leadingEmpty, service, postId, ...extraSegments] = parsed.pathname.split("/");
  if (leadingEmpty !== "" || extraSegments.length > 0) return invalid();
  if (service === undefined || postId === undefined) return invalid();

  const services: readonly string[] = entry.services;
  if (!services.includes(service)) return invalid();
  if (!POST_ID_PATTERN.test(postId)) return invalid();

  return { clue: "URL", site: entry.site, service: service as AddressClue["service"], postId };
}
