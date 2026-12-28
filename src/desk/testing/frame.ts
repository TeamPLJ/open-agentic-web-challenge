import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TestContext } from "node:test";
import { Library } from "../../platform/fixtures/catalog.ts";
import { mcp, publicTools } from "../../platform/server/mcp-rpc.ts";
import { videoOptions } from "../../platform/video-mcp/options.ts";
import { incoming, Reply } from "../../platform/worker/transport.ts";
import { sites } from "../../site-config.ts";
import { loadDeskNetwork } from "../executor/desk-network.ts";
import { caseModel } from "../chat/case-model.ts";
import { createByokChat } from "../chat/byok.ts";
import { publicAgent } from "../chat/run-agent.ts";

// Exercise the platform's actual RPC handler without sockets. The only invented
// replies are the provider's. An unrecognized destination never leaves the test.
export async function frame(t: TestContext) {
  const db = new Library("VIDEO");
  const origin = sites.VIDEO.origin, desk = sites.DESK.origin;
  const provider = "https://model.example/v1";
  const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const file = json("../../platform/video-agent/video.network.json");
  file.tools[0].tools[0].url = origin + "/mcp";
  const tools = publicTools(videoOptions, file.tools[0].function.parameters.properties);
  const reads: unknown[] = [], models: string[] = [], calls: string[] = [], proposals: unknown[] = [];
  const violations: string[] = [];
  let key = "fixture-A";
  t.after(() => assert.deepEqual(violations, []));
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const body = String(init.body ?? "");
    const reply = (response: Response) => Object.defineProperty(response, "url", { value: url });
    if (url === provider + "/chat/completions") {
      if (headers.get("authorization") !== "Bearer " + key || /fixture-[AB]|caseId|requestId|receiptId|NCII|registration/.test(body))
        violations.push("provider boundary");
      models.push(key);
      const data = JSON.parse(JSON.parse(body).messages.at(-1).content);
      proposals.push(data.allowedRead);
      const result = data.choices?.[0] ?? data.allowedRead ?? (data.status === "MATCH" ? { delegate: "Normalizer" } : { reply: "hold" });
      return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
    }
    if (headers.has("authorization") || /fixture-[AB]/.test(body + url)) violations.push("peer boundary");
    const path = new URL(url).pathname;
    if (url === desk + "/agent-manifest.json" || url === desk + "/desk.network.json")
      return reply(Response.json(json("../../runtime/public/site/desk" + path), { headers: { "access-control-allow-origin": "*" } }));
    calls.push(path);
    if (url === origin + "/agent-manifest.json")
      return reply(Response.json({ networks: [{ name: "VIDEO", front_man: file.tools[0].name, hocon: "video.network.json" }] }));
    if (url === origin + "/video.network.json") return reply(Response.json(file));
    if (url !== origin + "/mcp") { violations.push("unknown destination"); throw Error(); }
    const rpc = JSON.parse(body);
    if (rpc.method === "tools/call") reads.push(rpc.params.arguments);
    const res = new Reply();
    headers.set("origin", desk);
    await mcp(incoming(new Request(url, { ...init, headers })), res, { db, site: "VIDEO", origin, desk }, videoOptions, tools);
    return reply(res.response());
  });
  const network = await loadDeskNetwork(desk);
  const chat = createByokChat(publicAgent(network));
  const session = chat.session;
  const save = async (next: string) => {
    key = next;
    await chat.save(chat.review(provider, "fixture", "TYPED"), key);
  };
  await save(key);
  const owner = { caseId: "case", person: "owner" };
  const login = { site: "VIDEO" as const, account: "U1", session: "viewer.1", origin, tab: "T", space: 1, expires: Date.now() + 600000 };
  const model = caseModel(network, session, () => {});
  return { db, origin, network, login, owner, session, model, reads, models, calls, proposals, replace: () => save("fixture-B") };
}
