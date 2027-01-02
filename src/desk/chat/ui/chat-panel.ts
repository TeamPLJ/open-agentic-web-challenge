import { explainInChat } from "./error-panel.ts";
import { connectPlanner, type GuidedTurn } from "./guided-replies.ts";
import { retries, outgoing } from "./public-range.ts";
import type { HarmType } from "../../eligibility/check-eligibility.ts";
import { element, type Panel } from "./panel.ts";

import type { IntakeQuestion } from "../procedure.ts";
import type { Search } from "../turn.ts";
export type Suggest = (message: string, types: HarmType[], search?: Search, questions?: IntakeQuestion[], prompt?: unknown, proposedName?: string) => void;

export function consultation(suggest?: Suggest, question?: (event: Event) => GuidedTurn | undefined): Panel {
  return (session, redraw, network) => {
    const form = element<HTMLFormElement>("#chat-form");
    const input = element<HTMLTextAreaElement>('[data-testid="chat-input"]');
    const button = element<HTMLButtonElement>('[data-testid="chat-run"]');
    const log = element('[data-testid="chat-reply"]');
    element("#start-intake").addEventListener("click", () => input.focus());

    if (network && !network.preview) connectPlanner(form, session, network);
    let connection = 0;
    let rendered = 0;
    let pending: HTMLElement | undefined;

    let stage = "";
    let still = false;
    let longWait: ReturnType<typeof setTimeout> | undefined;

    function waitForReply(answer: HTMLElement) {
      stage = "";
      pending = answer;
      const label = document.createElement("span");
      label.className = "reply-wait";
      label.textContent = "Waiting for your model’s reply…";
      const motion = document.createElement("button");
      motion.type = "button";
      motion.dataset.motion = "";
      const reflect = () => {
        label.classList.toggle("still", still);
        motion.setAttribute("aria-label", still ? "Play waiting animation" : "Stop waiting animation");
        motion.title = motion.getAttribute("aria-label")!;
        motion.dataset.still = String(still);
      };
      motion.onclick = () => {
        if (pending !== answer) return;
        still = !still;
        reflect();
      };
      reflect();
      answer.append(label, motion);
      longWait = setTimeout(() => {
        if (pending !== answer || !answer.isConnected) return;
        const note = document.createElement("span");
        note.dataset.delay = "";
        note.textContent = "This is taking a little longer. We’re still waiting for your model’s reply.";
        answer.append(note);
      }, 8000);
    }

    function endWait() {
      clearTimeout(longWait);
      longWait = undefined;
      pending = undefined;
    }

    const outcomes = {
      connection: "The connection changed.",
      question: "The question has since changed.",
      keep: "You kept the current order. No new review was started.",
      retry: "You tried again below.",
      another: "You sent a new message instead.",
    };
    type EndReason = keyof typeof outcomes;
    let recovery: { current: () => boolean; close: (reason: EndReason) => void } | undefined;

    // Saving retires the previous route before the new one is ready. The
    // settings action remains available if the replacement cannot be saved.
    let reconnect: { controls: HTMLElement; finish: () => void } | undefined;

    function retire() {
      recovery?.close("connection");
      connection++;
      if (pending) pending.textContent = "This request ended when your connection changed.";
      endWait();
      input.value = "";
      button.disabled = false;
      log.querySelectorAll("[data-failed], [data-unsent-edit]").forEach(controls => {
        if (controls !== reconnect?.controls) controls.remove();
      });
    }
    session.onReset(retire);
    form.addEventListener("reset", () => {
      reconnect = undefined;
      retire();
      log.replaceChildren();
      rendered = 0;
    });

    function failed(turn: HTMLElement, answer: HTMLElement, original: string, generation: number, step?: import("../turn.ts").Turn) {
      const controls = document.createElement("div");
      controls.dataset.failed = "";
      const { error, modelFailure, model } = session.view();
      const priority = error?.action === "priority";
      const outcome = priority ? "Which kinds of posts should I review first? Are there any limits to add or remove?" :
        "I couldn’t apply that request.";
      const status = priority ? "Your review order, limits and holds are unchanged." :
        "Your progress is unchanged. No site action was started by this message.";
      const cause = modelFailure ? (stage ? stage + " · " : "") + explainInChat(modelFailure) :
        priority ? outcome : error?.display === "INTAKE_FAILED" ? "Intake · Your AI replied, but the answer didn’t match the required format for understanding your message." :
        error?.display === "PLANNER_FAILED" ? "Planner · Your AI replied, but the proposed next step was incomplete or didn’t match the current choices." : outcome;
      const options = model?.ready ? (priority ? "Use Edit to clarify your original request. " :
        "You can edit your request or try again. ")+"I’ll only retry if you ask, and charges may apply." :
        "Reconnect your AI before sending a new message. Nothing will be retried automatically.";
      answer.textContent = cause + " " + status + "\n" + options;
      if (!model?.ready) {
        const settings = document.createElement("button");
        settings.type = "button";
        settings.textContent = "Review AI settings";
        settings.onclick = () => {
          if (!settings.isConnected || reconnect?.controls !== controls) return;
          element<HTMLDetailsElement>("#setup").open = true;
          element<HTMLSelectElement>("#provider-choice").focus();
        };
        reconnect = { controls, finish: () => {
          answer.textContent = cause + " Nothing was retried automatically.";
          controls.remove();
          reconnect = undefined;
        } };
        controls.append(settings);
        turn.append(controls);
        return;
      }
      const close = (reason: EndReason) => {
        const summary = cause;
        answer.textContent = summary + " " + outcomes[reason];
        // Only an accepted retry sent this edit. Never carry it across connections.
        if (reason !== "retry" && reason !== "connection" &&
            !editor.hidden && editor.value !== original && editor.value.trim()) {
          const saved = document.createElement("div");
          saved.dataset.unsentEdit = "";
          editor.readOnly = true;
          editor.setAttribute("aria-label", "Unsent edit");
          const discard = document.createElement("button");
          discard.type = "button";
          discard.textContent = "Discard edit";
          discard.onclick = () => saved.remove();
          saved.append("Your edit wasn’t sent. You can copy it below.", editor, discard);
          turn.append(saved);
        }
        controls.remove();
        recovery = undefined;
      };
      recovery = {current: () => !step || step.current(), close};
      const edit = document.createElement("button");
      const retry = document.createElement("button");
      edit.type = retry.type = "button";
      edit.textContent = "Edit";
      retry.textContent = "Retry message";
      const editor = document.createElement("textarea");
      editor.setAttribute("aria-label","Edit this message");
      editor.autocomplete = "off";
      editor.spellcheck = false;
      editor.value = original;
      editor.hidden = true;
      const valid = () => controls.isConnected && connection === generation && !button.disabled;
      edit.onclick = () => {
        if (!valid()) return;
        editor.hidden = !editor.hidden;
        edit.textContent = editor.hidden ? "Edit" : "Cancel edit";
        if (editor.hidden) editor.value = original;
        else editor.focus();
      };
      retry.onclick = () => {
        if (!valid() || !editor.value.trim() || !session.view().model?.ready || session.pendingChange()) return;
        if (step && !step.current()) {
          close("question");
          return;
        }
        const event = new SubmitEvent("submit", {cancelable:true, bubbles:true});
        retries.set(event, { message: editor.value, controls });
        form.dispatchEvent(event);
        retries.delete(event);
      };
      controls.append(editor,edit,retry);
      if (priority) {
        const keep = document.createElement("button");
        keep.type = "button";
        keep.textContent = "Keep current order";
        keep.onclick = () => {
          if (!valid()) return;
          close(step && !step.current() ? "question" : "keep");
          input.focus();
        };
        controls.append(keep);
      }
      turn.append(controls);
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled || session.pendingChange()) return;
      const range = outgoing.get(event);
      if (!range) return;
      outgoing.delete(event);
      const { message, remaining } = range;
      const retried = retries.get(event);
      const generation = connection;
      const step = question?.(event);
      const previousReview=session.reviewRequest?.();
      let proposal: Parameters<Suggest> | undefined;
      let slot: { turn: HTMLElement; answer: HTMLElement } | undefined;
      const sent = session.send(message, (types, search, questions, prompt, proposedName) => {
        proposal = [message, types, search, questions, prompt, proposedName];
      }, step, () => {
        button.disabled = true;
        step?.waiting?.(true);
        const turn = document.createElement("div");
        const line = document.createElement("p");
        line.className = "visitor";
        line.textContent = message;
        const answer = document.createElement("p");
        waitForReply(answer);
        slot = {turn,answer};
        turn.append(line,answer);
        log.append(turn);
        recovery?.close(retried ? "retry" : "another");
        if (!retried) input.value = remaining;
      }, role => {
        if (!slot || pending !== slot.answer) return;
        stage = role;
        const label = pending.querySelector(".reply-wait");
        if (label) label.textContent = role === "Planner" ? "Planner is preparing your next step…" : "Intake is reading your request…";
      });
      redraw();
      const taken = await sent;
      if (generation !== connection) return;
      button.disabled = false;
      step?.waiting?.(false);
      endWait();
      if (taken && step?.step==="matches" && previousReview!==session.reviewRequest?.())
        document.querySelector("#drafts")?.dispatchEvent?.(new Event("review-focus"));
      if (slot) {
        const {turn, answer} = slot;
        if (taken) {
          const replies = session.view().replies;
          rendered = replies.length;
          answer.textContent = replies.at(-1) ?? "";
          if (!step && proposal) suggest?.(...proposal);
        } else if (step && !step.current()) {
          answer.textContent = "The question changed. This reply was discarded.";
        } else {
          failed(turn, answer, message, generation, step);
        }
      }
      redraw();
      // Keep the original model reply in the session.
      if (taken && slot && proposal?.[4]) {
        const prompt = proposal[4] as {question?: unknown; reply?: unknown};
        const body = slot.answer.textContent ?? "";
        const current = document.querySelector<HTMLElement>("#local-question");
        if (typeof prompt.reply === "string" && current?.checkVisibility() && !current.dataset.failedStage &&
            (current.textContent?.endsWith(prompt.reply) ||
              (typeof prompt.question==="string" && ["subject","region","intimate"].includes(prompt.question) &&
                document.querySelector("main")?.dataset.task===prompt.question))) {
          const explanation = withoutRepeatedQuestion(body,prompt.reply);
          if (explanation) slot.answer.textContent = explanation;
          else slot.answer.hidden = true;
        }
      }
    });

    return view => {
      if (view.model?.ready && !session.pendingChange()) reconnect?.finish();
      if (pending) return;
      if (recovery && !recovery.current()) recovery.close("question");
      for (const reply of view.replies.slice(rendered)) {
        const line = document.createElement("p");
        line.textContent = reply;
        log.append(line);
      }
      rendered = view.replies.length;
    };
  };
}

export const chatPanel = consultation();

// Remove only a whole copy of the question. A caveat or instruction after
// it still belongs to the introductory reply.
export function withoutRepeatedQuestion(body:string, question:string) {
  const target=question.trim().toLowerCase();
  if (!target) return body;
  if (!target.endsWith("?")) return body.endsWith(question) ? body.slice(0,-question.length).trimEnd() : body;
  const parts = body.split(/(?<=[.!?])\s+/u);
  const kept = parts.filter(part => {
    const line=part.trim().toLowerCase();
    return line!==target && line.replace(/^first,\s+/u,"")!==target;
  });
  return kept.length===parts.length ? body : kept.join(" ");
}
