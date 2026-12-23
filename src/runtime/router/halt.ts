/** A stop of R04. `calls` is 0: no model answered and none is called next. */
export const halt = (state: "SETUP" | "STOP") => ({ state, calls: 0 as const });
