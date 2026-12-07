export const MRS = "nr.mrs";

export const CACHE_REFRESH = { key: "refresh", store: "nr-mrs", kind: "number", default: 120, min: 0, max: 3600 };

export const repoKey = (repo) => `${repo?.host ?? ""}:${repo?.path ?? ""}`;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export function cachedList(store, repo, now, maxAgeMs) {
  const entry = obj(store)[repoKey(repo)];
  if (!entry || !Array.isArray(entry.items) || typeof entry.at !== "number") return null;
  if (maxAgeMs > 0 && now - entry.at >= maxAgeMs) return null;
  return { items: entry.items, at: entry.at };
}

export function storeList(store, repo, items, now) {
  return { ...obj(store), [repoKey(repo)]: { items, at: now } };
}
