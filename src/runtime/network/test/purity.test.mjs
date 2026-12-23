// 판정·변환 함수에 네트워크 호출, 모델 호출, 저장, 로그 출력이 없는지 확인합니다.
// 1) 코드 검사: 주석을 지운 소스에 금지된 이름이 없고, 같은 폴더 파일만 가져오는지
// 2) 실행 검사: 금지된 전역을 감시 함수로 바꾼 채 모든 시험 자료를 돌려 호출 0회인지
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkNetworkDefinition, checkPublicNetworks, toDefinitionInput, checkDefinitionSchema } from "../index.mjs";
import { judgeCounterexamples, converterCases, schemaCases, schemaCaseDefinition, virtualDeskDefinition, DESK_ENTRY } from "./cases.mjs";

const spec = JSON.parse(readFileSync(new URL("./fixtures/R02.json", import.meta.url), "utf8"));
const PURE_FILES = ["objects.mjs", "judge.mjs", "from-public-list.mjs", "schema.mjs", "index.mjs"];

const FORBIDDEN = [
  /\bfetch\b/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\bimport\s*\(/,
  /localStorage/, /sessionStorage/, /indexedDB/, /\bcaches\b/, /document\.cookie/,
  /\bconsole\./, /\bprocess\./, /\brequire\s*\(/, /\beval\s*\(/, /new\s+Function/, /\bWorker\b/,
  /node:/, /\bllm\b/i, /\bmodel\b/i, /api[_-]?key/i, /\bglobalThis\b/, /\bwindow\b/,
];

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

describe("코드 검사", () => {
  for (const file of PURE_FILES) {
    test(`${file}에 금지된 호출이 없다`, () => {
      const code = stripComments(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
      for (const pattern of FORBIDDEN) assert.doesNotMatch(code, pattern, `${file}: ${pattern}`);
    });

    test(`${file}은 같은 폴더 파일만 가져온다`, () => {
      const code = stripComments(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
      const sources = [...code.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]);
      for (const source of sources) assert.match(source, /^\.\/[\w-]+\.mjs$/, `${file}: ${source}`);
    });
  }
});

describe("실행 검사: 모든 시험 자료를 돌리는 동안 금지된 전역 호출 0회", () => {
  const WATCHED = [
    "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "localStorage", "sessionStorage",
    "indexedDB", "caches", "Worker",
  ];
  const saved = new Map();
  const touched = [];
  const savedConsole = {};

  before(() => {
    for (const name of WATCHED) {
      saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          touched.push(name);
          return () => {
            throw new Error(`금지된 호출: ${name}`);
          };
        },
      });
    }
    for (const method of ["log", "info", "warn", "error", "debug"]) {
      savedConsole[method] = console[method];
      console[method] = () => touched.push(`console.${method}`);
    }
  });

  after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    Object.assign(console, savedConsole);
  });

  test("명세 시험·반례·변환 반례·스키마 반례·R01 결과 처리", () => {
    for (const { input } of spec.tests) checkNetworkDefinition(structuredClone(input));
    for (const { input } of judgeCounterexamples(spec.tests[0].input)) checkNetworkDefinition(input);
    for (const { network, definitions } of converterCases()) {
      checkNetworkDefinition(toDefinitionInput(network, definitions).input);
    }
    checkPublicNetworks({ networks: [{ ...DESK_ENTRY }] }, { "desk.network.json": virtualDeskDefinition() });
    checkPublicNetworks({ state: "INVALID" }, {});
    for (const schemaCase of schemaCases()) checkDefinitionSchema(schemaCaseDefinition(schemaCase), { front: "Intake" });
    assert.deepEqual(touched, []);
  });
});
