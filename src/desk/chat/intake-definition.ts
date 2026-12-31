// Node entry point. The browser build embeds the same definition as a pin
// for the published front agent, independent of the runtime fetch.
import type { IntakeOperation } from "../executor/desk-operations.ts";
import { readFileSync } from "node:fs";
const desk = JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json", import.meta.url), "utf8"));
export const INTAKE_OPERATIONS: Readonly<Record<IntakeOperation,string>> = Object.freeze(desk.metadata.operations.Intake);
export const PROCEDURES: Record<string,string> = desk.metadata.procedures;
export const INTAKE_INSTRUCTIONS: string = desk.tools.find((t: {name:string}) => t.name === "Intake").instructions;
