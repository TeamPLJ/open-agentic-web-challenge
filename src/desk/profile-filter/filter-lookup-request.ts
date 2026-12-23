/**
 * R07 outbound filter, tickets 01–03: input shape, all seven checks of the
 * 검사 순서 (steps 1–7), result shape, injected send port, rule-name-only block
 * log, and the lookup_profile and get_post_public tool definitions.
 *
 * Spec: issue #50 R07, 구현 결정 and 검사 순서. The definition table below is the
 * only reference for allowed tool arguments.
 */

/**
 * A per-field rule. Every pattern applies to the whole string (anchored).
 * `byNetwork`, when present, replaces `pattern` for that network (for example,
 * `service` allows PROFILE/PHOTO on SOCIAL but only VIDEO on VIDEO).
 */
import { pageRequest, pageTool, type PageRequest } from "../../platform/public-page.ts";
import { validSite } from "../../platform/common.ts";

type FieldRule = {
  pattern: RegExp;
  byNetwork?: Readonly<Record<string, RegExp>>;
};

type ToolDefinition = {
  executorOnly?: typeof pageRequest;
  /** Networks this tool applies to. */
  networks: readonly string[];
  /** Every field here is required: `fields` must name all of them. */
  fields: Readonly<Record<string, FieldRule>>;
};

/**
 * Allowed tool definitions. This table is the only reference for allowed tool
 * arguments. Tools not listed here are stopped with the `action-unknown` rule.
 */
export const TOOL_DEFINITIONS: Readonly<Record<string, ToolDefinition>> = {
  [pageTool]: { networks: ["SOCIAL", "VIDEO"], fields: {}, executorOnly: pageRequest },
  lookup_profile: {
    networks: ["SOCIAL", "VIDEO"],
    fields: {
      alias: { pattern: /^[A-Za-z0-9._]{1,30}$/ },
    },
  },
  get_post_public: {
    networks: ["SOCIAL", "VIDEO"],
    fields: {
      service: {
        pattern: /^(PROFILE|PHOTO|VIDEO)$/,
        byNetwork: {
          SOCIAL: /^(PROFILE|PHOTO)$/,
          VIDEO: /^VIDEO$/,
        },
      },
      // String only. Never converted to a number: 18 digits can exceed Number precision.
      postId: { pattern: /^(0|[1-9][0-9]{0,17})$/ },
    },
  },
};

/** The send port. R07 never calls it; R08 does, after this filter passes. */
export type SendPort = {
  send(action: string, args: Record<string, string>): void;
};

/** Every rule name the filter can log. Rule names only: never values or markers. */
export type FilterRule =
  | "input-shape"
  | "free-text"
  | "network-mismatch"
  | "action-unknown"
  | "network-not-applicable"
  | "field-unknown"
  | "required-missing"
  | "args-key-mismatch"
  | "value-rule"
  | "private-marker";

export type FilterDeps = {
  port: SendPort;
  /** Receives the rule name only, for each block. Optional. */
  log?: (rule: FilterRule) => void;
};

export type BlockResult = { state: "STOP"; calls: 0 };

/** The one place a STOP result is built. The executor uses it too. */
export function stopResult(): BlockResult {
  return { state: "STOP", calls: 0 };
}

export type FilterResult = Record<string, string> | BlockResult;

/**
 * Filter one lookup request. Returns only the allowed args on pass, or
 * { state: "STOP", calls: 0 } on any failed check. Never calls `deps.port`:
 * the caller reads the port's call count, which stays 0.
 */
export function filterLookupRequest(input: unknown, deps: FilterDeps): FilterResult {
  const block = (rule: FilterRule): BlockResult => {
    deps.log?.(rule);
    return stopResult();
  };

  const shape = readShape(input);
  if (shape === undefined) return block("input-shape");

  // Step 1: a free text flagged by the upstream check stops the whole request.
  if (shape.freeText) return block("free-text");

  // Step 2: network and permitted must be the same name.
  if (shape.network !== shape.permitted) return block("network-mismatch");

  // Step 3: action must be a known tool, and the network must be one it applies to.
  const definition = Object.hasOwn(TOOL_DEFINITIONS, shape.action)
    ? TOOL_DEFINITIONS[shape.action]
    : undefined;
  if (definition === undefined || definition.executorOnly) return block("action-unknown");
  if (!definition.networks.includes(shape.network)) return block("network-not-applicable");

  // Step 4: every requested field must exist in the definition.
  const definedNames = Object.keys(definition.fields);
  for (const name of shape.fields) {
    if (!definedNames.includes(name)) return block("field-unknown");
  }

  // Step 5: every defined field is required, and args keys must equal fields.
  for (const name of definedNames) {
    if (!shape.fields.includes(name)) return block("required-missing");
  }
  const fieldSet = new Set(shape.fields);
  for (const key of Object.keys(shape.args)) {
    if (!fieldSet.has(key)) return block("args-key-mismatch");
  }
  for (const name of fieldSet) {
    if (!Object.hasOwn(shape.args, name)) return block("args-key-mismatch");
  }

  // Step 6: each value must match its rule over the whole string. No trimming,
  // case change or numeric conversion.
  const passed: Record<string, string> = {};
  for (const name of fieldSet) {
    const value = shape.args[name];
    const rule = definition.fields[name];
    const pattern = rule?.byNetwork?.[shape.network] ?? rule?.pattern;
    if (typeof value !== "string" || pattern === undefined || !pattern.test(value)) {
      return block("value-rule");
    }
    passed[name] = value;
  }

  // Step 7: a private marker found as a case-sensitive substring of any arg value stops the request.
  for (const marker of shape.privateMarkers) {
    for (const value of Object.values(passed)) {
      if (value.includes(marker)) return block("private-marker");
    }
  }

  return passed;
}

/** Only the executor can provide the original page bound by D06. No coercion of nulls or counts. */
export function filterPage(site: string, permitted: string, original: Readonly<PageRequest>, args: unknown,
  markers: readonly string[]): PageRequest | undefined {
  const rule = TOOL_DEFINITIONS[pageTool];
  if (site !== permitted || !validSite(site) || !rule.networks.includes(site) || !rule.executorOnly?.(args) ||
      !pageRequest(original) || original.cursor !== args.cursor || original.limit !== args.limit ||
      markers.some(marker => !marker || args.cursor?.includes(marker))) return;
  return { limit: original.limit, cursor: original.cursor };
}

type Shape = {
  network: string;
  permitted: string;
  action: string;
  args: Record<string, unknown>;
  fields: string[];
  freeText: boolean;
  privateMarkers: string[];
};

/** Reads the input as the spec's field table. Returns undefined when any type is wrong. */
function readShape(input: unknown): Shape | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const record = input as Record<string, unknown>;

  const { network, permitted, action, args, fields, freeText, privateMarkers } = record;
  if (typeof network !== "string" || typeof permitted !== "string") return undefined;
  if (typeof action !== "string") return undefined;
  if (typeof args !== "object" || args === null || Array.isArray(args)) return undefined;
  if (!Array.isArray(fields) || !fields.every((f) => typeof f === "string")) return undefined;
  if (typeof freeText !== "boolean") return undefined;
  if (privateMarkers !== undefined) {
    if (!Array.isArray(privateMarkers) || !privateMarkers.every((m) => typeof m === "string")) {
      return undefined;
    }
    // An empty marker is a substring of every value, so it is refused as input shape.
    if (privateMarkers.some((m) => m === "")) return undefined;
  }

  return {
    network,
    permitted,
    action,
    args: args as Record<string, unknown>,
    fields: fields as string[],
    freeText,
    // Omitted means no markers, the same as an empty array.
    privateMarkers: (privateMarkers as string[] | undefined) ?? [],
  };
}
