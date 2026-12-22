import type { ConfigureModel } from "../types.ts";

/** Stands in for R04 until it is connected. It only checks that nothing is missing. */
export const configureModel: ConfigureModel = ({ settings, readKey }) =>
  settings.mode === "BYOK" && !(settings.provider && settings.model && readKey())
    ? { route: "none", ready: false, state: "SETUP" }
    : { route: "demo", ready: true };
