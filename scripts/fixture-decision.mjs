// Only for browser tests. There is no live provider in this environment.
export function fixtureDecision(data) {
  // A detail request accepts a one-based position or hold, never finish.
  if (Array.isArray(data.details)) return data.details.length ? {choice:1} : {reply:"hold"};
  if (data.choices) return data.choices[0] ?? {reply:"hold"};
  if (data.target) return {action:"alias" in data.target ? "lookup_profile":"get_post_public",args:data.target};
  if (data.status === "MATCH" && data.count > 0) return {delegate:"Normalizer"};
  return {reply:"finish"};
}
