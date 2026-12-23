// R02 스키마 검증: 정의 JSON의 지시문·허용 규칙·입출력 스키마 모양을 검사합니다.
//
// 명세 process의 "tools의 고유 이름·지시·허용 참조·입출력 스키마"와 브라우저 실행 계약 4
// "첫 연결의 합격 조건"의 "스키마를 검증"을 맡습니다. 명세 입력 7칸으로는 표현할 수 없어
// 판정 함수(judge.mjs)와 따로 두고, checkPublicNetworks에서 판정 앞에 붙입니다.
// 명세 입출력과 판정 함수는 바꾸지 않습니다.
//
// 기준은 대회 검사 프로그램(conformance)의 network 검사입니다.
//   FAIL  검사기가 FAIL로 보는 것, 또는 런타임이 실행할 수 없는 것 → 이 네트워크는 정의 거절
//   WARN  검사기가 WARN으로만 보는 것 → 기록만 하고 거절하지 않음
// 검사기를 통과하는 상대 정의(R03)를 R02가 더 엄격하게 거절하지 않도록 이 구분을 지킵니다.
//
// 반환 { valid, problems: [{ level, rule, path }] }
// problems에는 위치와 규칙만 남기고 정의 속 값은 남기지 않습니다 (키가 섞여 있어도 기록에 남지 않게).
// import가 없고 네트워크 호출·저장·로그 출력이 없는 순수 함수입니다.

export const MAX_SCHEMA_DEPTH = 64;
const JSON_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
const SLY_DATA_DIRECTIONS = ["to_downstream", "to_upstream", "from_downstream"];

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const isFilledString = (value) => typeof value === "string" && value.trim() !== "";

// 검사기와 같은 분류: class나 toolbox가 있으면 도구, 나머지 객체는 에이전트입니다.
export const isToolEntry = (entry) => hasOwn(entry, "class") || hasOwn(entry, "toolbox");

// JSON Schema 하나의 모양을 검사합니다. 알 수 없는 키워드는 허용합니다.
function checkJsonSchema(schema, path, report, depth) {
  if (depth > MAX_SCHEMA_DEPTH) {
    report("FAIL", "schema.too_deep", path);
    return;
  }
  if (typeof schema === "boolean") return;
  if (!isPlainObject(schema)) {
    report("FAIL", "schema.not_object", path);
    return;
  }
  if (hasOwn(schema, "type")) {
    const { type } = schema;
    const types = Array.isArray(type) ? type : [type];
    const ok =
      types.length > 0 &&
      types.every((item) => typeof item === "string" && JSON_TYPES.has(item)) &&
      new Set(types).size === types.length;
    if (!ok) report("FAIL", "schema.type", `${path}.type`);
  }
  if (hasOwn(schema, "properties")) {
    if (!isPlainObject(schema.properties)) {
      report("FAIL", "schema.properties", `${path}.properties`);
    } else {
      // 속성 이름은 정의 속 값이므로 위치에는 순번만 남깁니다.
      Object.values(schema.properties).forEach((child, index) =>
        checkJsonSchema(child, `${path}.properties[${index}]`, report, depth + 1),
      );
    }
  }
  if (hasOwn(schema, "required")) {
    const { required } = schema;
    if (
      !Array.isArray(required) ||
      !required.every((name) => typeof name === "string") ||
      new Set(required).size !== required.length
    ) {
      report("FAIL", "schema.required", `${path}.required`);
    } else if (isPlainObject(schema.properties)) {
      // JSON Schema로는 맞지만 인자 설명이 빠진 것이라 경고만 합니다.
      if (required.some((name) => !hasOwn(schema.properties, name))) {
        report("WARN", "schema.required_unknown", `${path}.required`);
      }
    }
  }
  if (hasOwn(schema, "items")) {
    const items = Array.isArray(schema.items) ? schema.items : [schema.items];
    items.forEach((child, index) =>
      checkJsonSchema(child, Array.isArray(schema.items) ? `${path}.items[${index}]` : `${path}.items`, report, depth + 1),
    );
  }
  if (hasOwn(schema, "additionalProperties") && typeof schema.additionalProperties !== "boolean") {
    checkJsonSchema(schema.additionalProperties, `${path}.additionalProperties`, report, depth + 1);
  }
  for (const keyword of ["anyOf", "oneOf", "allOf"]) {
    if (!hasOwn(schema, keyword)) continue;
    const branches = schema[keyword];
    if (!Array.isArray(branches) || branches.length === 0) {
      report("FAIL", "schema.combinator", `${path}.${keyword}`);
      continue;
    }
    branches.forEach((child, index) => checkJsonSchema(child, `${path}.${keyword}[${index}]`, report, depth + 1));
  }
  if (hasOwn(schema, "enum") && (!Array.isArray(schema.enum) || schema.enum.length === 0)) {
    report("FAIL", "schema.enum", `${path}.enum`);
  }
}

// function: { description, parameters } — 호출 가능한 에이전트와 도구의 입력 스키마 (규격 §2.1)
function checkFunction(entry, path, report) {
  const hasTopDescription = isFilledString(entry.description);
  if (!hasOwn(entry, "function")) {
    // neuro-san은 function이 없으면 최상위 description을 씁니다. 툴박스 도구는 툴박스에서 받습니다.
    if (!hasTopDescription && !hasOwn(entry, "toolbox")) report("WARN", "function.description", `${path}.function`);
    return;
  }
  const fn = entry.function;
  if (!isPlainObject(fn)) {
    report("FAIL", "function.not_object", `${path}.function`);
    return;
  }
  if (hasOwn(fn, "description")) {
    if (typeof fn.description !== "string") report("FAIL", "function.description_type", `${path}.function.description`);
    else if (fn.description.trim() === "" && !hasTopDescription) report("WARN", "function.description", `${path}.function.description`);
  } else if (!hasTopDescription && !hasOwn(entry, "toolbox")) {
    report("WARN", "function.description", `${path}.function.description`);
  }
  if (hasOwn(fn, "parameters")) {
    const params = fn.parameters;
    const where = `${path}.function.parameters`;
    if (!isPlainObject(params)) {
      report("FAIL", "parameters.not_object", where);
      return;
    }
    // 도구 인자는 객체 하나로 넘어갑니다. type을 적었다면 "object"여야 합니다.
    if (hasOwn(params, "type") && params.type !== "object") {
      report("FAIL", "parameters.type", `${where}.type`);
      return;
    }
    if (!hasOwn(params, "type")) report("WARN", "parameters.type_missing", `${where}.type`);
    checkJsonSchema(params, where, report, 0);
  }
}

// 비공개 문맥 규칙 (검사기 network.private_context): sly_data 규칙은 넘길 필드를 이름으로 적어야 합니다.
function checkSlyDataRule(rule, path, report) {
  if (rule === false) return;
  if (Array.isArray(rule)) {
    for (const item of rule) {
      if (item === null) continue;
      if (typeof item !== "string" || item === "*") {
        report("FAIL", "allow.sly_data", path);
        return;
      }
    }
    return;
  }
  if (isPlainObject(rule)) {
    for (const [field, value] of Object.entries(rule)) {
      if (field === "*" || !(value === true || value === false || typeof value === "string")) {
        report("FAIL", "allow.sly_data", path);
        return;
      }
    }
    return;
  }
  // true는 모든 필드를 넘기고, 문자열·숫자 등은 필드를 정하지 않습니다.
  report("FAIL", "allow.sly_data", path);
}

function checkAllow(entry, path, report) {
  if (!hasOwn(entry, "allow")) return;
  const { allow } = entry;
  const where = `${path}.allow`;
  if (!isPlainObject(allow)) {
    report("FAIL", "allow.not_object", where);
    return;
  }
  for (const direction of SLY_DATA_DIRECTIONS) {
    if (!hasOwn(allow, direction) || allow[direction] === null) continue;
    if (!isPlainObject(allow[direction])) {
      report("FAIL", "allow.not_object", `${where}.${direction}`);
      continue;
    }
    if (hasOwn(allow[direction], "sly_data") && allow[direction].sly_data !== null) {
      checkSlyDataRule(allow[direction].sly_data, `${where}.${direction}.sly_data`, report);
    }
  }
  // allow.sly_data는 to_downstream에 자기 sly_data 키가 없을 때 to_downstream으로 읽힙니다.
  const downstreamHasOwn = isPlainObject(allow.to_downstream) && hasOwn(allow.to_downstream, "sly_data");
  if (hasOwn(allow, "sly_data") && !downstreamHasOwn && allow.sly_data !== null) {
    checkSlyDataRule(allow.sly_data, `${where}.sly_data`, report);
  }
}

const isMcpPath = (url) => url.startsWith("/") || url.startsWith("./") || url.startsWith("../");

// tools 목록 안의 객체는 neuro-san이 모두 MCP 서술자로 읽습니다 (검사기 network.references).
function checkToolList(entry, path, report) {
  if (!hasOwn(entry, "tools") || !Array.isArray(entry.tools)) return; // 배열 아님은 변환·판정이 거절
  if (isToolEntry(entry) && hasOwn(entry, "toolbox") && entry.tools.length > 0) {
    report("WARN", "toolbox.tools", `${path}.tools`);
  }
  entry.tools.forEach((item, index) => {
    if (!isPlainObject(item)) return;
    const where = `${path}.tools[${index}]`;
    const { url } = item;
    let usable = false;
    if (isFilledString(url)) {
      if (isMcpPath(url)) usable = true;
      else {
        try {
          const parsed = new URL(url);
          usable = parsed.protocol === "https:" || parsed.protocol === "http:";
        } catch {
          usable = false;
        }
      }
    }
    if (!usable) report("FAIL", "mcp.url", `${where}.url`);
    if (hasOwn(item, "tools") && !(Array.isArray(item.tools) && item.tools.every((name) => typeof name === "string"))) {
      report("FAIL", "mcp.tools", `${where}.tools`);
    }
  });
}

// definition: R01이 읽은 정의 JSON, options.front: 공개 목록의 front_man
export function checkDefinitionSchema(definition, { front } = {}) {
  const problems = [];
  const report = (level, rule, path) => problems.push({ level, rule, path });

  if (!isPlainObject(definition) || !Array.isArray(definition.tools)) {
    report("FAIL", "definition.shape", isPlainObject(definition) ? "tools" : "");
    return { valid: false, problems };
  }

  let agentsWithInstructions = 0;
  let frontEntry;
  definition.tools.forEach((entry, index) => {
    const path = `tools[${index}]`;
    if (!isPlainObject(entry)) return; // 객체 아님은 변환·판정이 거절
    const agent = !isToolEntry(entry);

    if (hasOwn(entry, "instructions")) {
      if (typeof entry.instructions !== "string") {
        report("FAIL", "instructions.type", `${path}.instructions`);
      } else if (agent && entry.instructions.trim() !== "") {
        agentsWithInstructions += 1;
      }
    }
    if (agent && !isFilledString(entry.instructions)) report("WARN", "instructions.missing", `${path}.instructions`);
    if (agent && typeof front === "string" && entry.name === front && frontEntry === undefined) frontEntry = entry;

    checkFunction(entry, path, report);
    checkAllow(entry, path, report);
    checkToolList(entry, path, report);
  });

  // 검사기 N7(network 지시문 검사): 지시문이 있는 에이전트가 하나는 있어야 합니다.
  if (agentsWithInstructions === 0) report("FAIL", "agents.instructions", "tools");
  // 런타임은 진입 에이전트를 모델로 실행하므로 진입 에이전트에는 지시문이 있어야 합니다.
  if (frontEntry !== undefined && !isFilledString(frontEntry.instructions)) {
    report("FAIL", "front.instructions", `tools[${definition.tools.indexOf(frontEntry)}].instructions`);
  }

  return { valid: problems.every((problem) => problem.level !== "FAIL"), problems };
}
