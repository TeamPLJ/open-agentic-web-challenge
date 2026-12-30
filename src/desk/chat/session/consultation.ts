import { checkBudget, type BudgetBlocked, type BudgetInput, type Usage } from "../../../runtime/engine/check-budget.ts";
import { localLimits } from "../../executor/read-ledger.ts";

// The existing turn can ask Intake, follow up on its local tool, then ask Planner.
// Provider attempts never consume the investigation's site-read balance.
const { depth, parallel } = localLimits().limits;
export const turnLimits: Readonly<Usage> = Object.freeze({ depth, parallel, agent: 3, remote: 3, seconds: 60 });
type Step = "model" | "Planner" | "get_desk_options";
type Decision = { turn: number; step: Step; input: BudgetInput; sent: boolean; result: "ALLOWED" | BudgetBlocked["state"]; limit?: keyof Usage };

export function consultationLedger(limits: Usage = turnLimits) {
  const decisions: Decision[] = [];
  const waiting = new Set<() => void>();
  let turns = 0, attempts = 0, active = 0;

  function begin(signal: AbortSignal) {
    const turn = ++turns;
    const started = performance.now();
    const chain = ["Intake"];
    let used = 0, remote = 0;
    let blocked: BudgetBlocked | undefined;

    function check(step: Step, remoteStep = false) {
      if (blocked) return blocked;
      if (signal.aborted) return { state: "INVALID" } as const;
      const model = step === "model";
      const path = step === "Planner" ? [...chain, step] : [...chain];
      const input: BudgetInput = {
        chain: path, restored: false, remoteStep, limits: { ...limits },
        projected: { depth: path.length, agent: used + Number(model || step === "Planner"),
          remote: remote + Number(remoteStep), parallel: active,
          seconds: Math.ceil((performance.now() - started) / 1000) },
      };
      const result = checkBudget(input);
      if ("state" in result) {
        decisions.push({ turn, step, input, sent: false, result: result.state, limit: result.limit });
        blocked = result;
      } else {
        // A delegation projects the next model call. Only fetch spends it.
        if (step === "Planner") chain.push(step);
        if (model) {
          used++;
          attempts++;
          if (remoteStep) remote++;
        }
        decisions.push({ turn, step, input, sent: model, result: "ALLOWED" });
      }
      return result;
    }

    // Wait before admission, then recheck the route and R06 immediately at fetch.
    async function run<T>(task: () => Promise<T>) {
      while (limits.parallel > 0 && active >= limits.parallel && !signal.aborted) {
        await new Promise<void>(resolve => {
          const wake = () => {
            waiting.delete(wake);
            signal.removeEventListener("abort", wake);
            resolve();
          };
          waiting.add(wake);
          signal.addEventListener("abort", wake, { once: true });
        });
      }
      active++;
      try {
        return await task();
      } finally {
        active--;
        for (const wake of waiting) wake();
      }
    }
    return { check, run, blocked: () => blocked, attempted: () => used > 0 };
  }

  return { begin, report: () => ({ attempts, decisions: structuredClone(decisions) }) };
}
export type ConsultationLedger = ReturnType<typeof consultationLedger>;
export type ConsultationTurn = ReturnType<ConsultationLedger["begin"]>;
