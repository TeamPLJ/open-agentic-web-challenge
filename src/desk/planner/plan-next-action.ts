/** What D06 receives. Optional fields are passed on only when they are present. */
export interface PlanInput {
  site: string;
  active: boolean;
  sites: string[];
  available: string[];
  clue: string;
  purposes: string[];
  remaining: number;
  alias?: string;
  service?: string;
  postId?: string;
}

/** The next action, with only the arguments the input really had. */
export interface Plan {
  site: string;
  action: "lookup_profile" | "get_post_public";
  remaining: number;
  alias?: string;
  service?: string;
  postId?: string;
}

/** Why no action was planned. */
export interface Stop {
  state: "OVER_BUDGET" | "REPLAN";
}

/**
 * Chooses the next virtual tool and its arguments. Pure: it neither calls the tool
 * nor spends `remaining`.
 */
export function planNextAction(input: Readonly<PlanInput>): Plan | Stop {
  const { site, remaining } = input;
  if (remaining <= 0) return { state: "OVER_BUDGET" };
  if (input.active !== true) return { state: "REPLAN" };
  if (!input.sites.includes(site) || !input.available.includes(site)) return { state: "REPLAN" };
  if (input.clue === "URL") {
    return {
      site,
      action: "get_post_public",
      remaining,
      ...(input.service !== undefined && { service: input.service }),
      ...(input.postId !== undefined && { postId: input.postId }),
    };
  }
  return { site, action: "lookup_profile", remaining, ...(input.alias !== undefined && { alias: input.alias }) };
}
