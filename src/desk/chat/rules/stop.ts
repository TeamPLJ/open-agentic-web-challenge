import type { Stop } from "./contract.ts";

export const STOP = (): Stop => ({ state: "STOP", calls: 0 });
