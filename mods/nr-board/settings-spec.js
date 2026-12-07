import { CACHE_REFRESH } from "./mr-cache.js";

export const MOD = "nr-board";
export const STALE = { key: "stale_days", kind: "number", default: 5, min: 0, max: 90 };
export const SETTINGS = [CACHE_REFRESH, STALE];
