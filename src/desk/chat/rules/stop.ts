import type { Stop } from "../types.ts";

export const STOP = (): Stop => ({ state: "STOP", calls: 0 });
