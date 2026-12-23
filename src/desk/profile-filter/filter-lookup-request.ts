/**
 * R07 outbound filter, ticket 01: input shape, checks for steps 2–6 of the
 * 검사 순서, result shape, injected send port, rule-name-only block log, and
 * the lookup_profile tool definition, plus step 1 (freeText) and step 7
 * (privateMarkers).
 *
 * Spec: issue #50 R07, 구현 결정 and 검사 순서. The definition table below is the
 * only reference for allowed tool arguments.
 */

/** A per-field rule. Every rule applies to the whole string (anchored). */
type FieldRule = { pattern: RegExp };

type ToolDefinition = {
  /** Networks this tool applies to. */
  networks: readonly string[];
  /** Every field here is required: `fields` must name all of them. */
  fields: Readonly<Record<string, FieldRule>>;
};

/**
 * Allowed tool definitions. R07-02 adds `get_post_public` here. Until then, a
 * request for it is stopped with the `action-unknown` rule.
 */
export const TOOL_DEFINITIONS: Readonly<Record<string, ToolDefinition>> = {
  lookup_profile: {
    networks: ["SOCIAL", "VIDEO"],
    fields: {
      alias: { pattern: /^[A-Za-z0-9._]{1,30}$/ },
    },
  },
};

/** The send port. R07 never calls it; R08 does, after this filter passes. */
export type SendPort = {
  send(action: string, args: Record<string, string>): void;
};

export type FilterDeps = {
  port: SendPort;
  /** Receives the rule name only, for each block. Optional. */
  log?: (rule: string) => void;
};

export type BlockResult = { state: "STOP"; calls: 0 };

export type FilterResult = Record<string, string> | BlockResult;

/**
 * Filter one lookup request. Returns only the allowed args on pass, or
 * { state: "STOP", calls: 0 } on any failed check. Never calls `deps.port`:
 * the caller reads the port's call count, which stays 0.
 */
export function filterLookupRequest(input: unknown, deps: FilterDeps): FilterResult {
  const block = (rule: string): BlockResult => {
    deps.log?.(rule);
    return { state: "STOP", calls: 0 };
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
  if (definition === undefined) return block("action-unknown");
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
    if (typeof value !== "string" || rule === undefined || !rule.pattern.test(value)) {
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
