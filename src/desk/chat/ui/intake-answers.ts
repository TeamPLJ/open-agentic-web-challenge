import { chatLink } from "../suggestions.ts";

export function linksIn(raw: string) {
  return raw.split(/\s+/u).filter(token => "clue" in chatLink(token));
}
