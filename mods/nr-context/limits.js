export const LIMITS = 'f="${XDG_CACHE_HOME:-$HOME/.cache}/claude-hud/limits.json"; [ -f "$f" ] && cat "$f"; exit 0';

const WINDOWS = [["five_hour", "5 hours"], ["seven_day", "Week"]];

export function parseLimits(stdout, now) {
  let saved;
  try { saved = JSON.parse(stdout); } catch { return []; }
  if (!saved || typeof saved !== "object") return [];
  return WINDOWS.flatMap(([key, label]) => {
    const w = saved[key];
    if (typeof w?.used_percentage !== "number" || typeof w?.resets_at !== "number" || w.resets_at <= now) return [];
    return [{ label, percent: Math.round(w.used_percentage), resetsAt: w.resets_at }];
  });
}

export function hudWindow(stdout, transcript) {
  const id = (transcript ?? "").split("/").pop().replace(/\.jsonl$/, "");
  let saved;
  try { saved = JSON.parse(stdout); } catch { return null; }
  const w = saved?.sessions?.[id]?.window;
  return typeof w === "number" && w > 0 ? w : null;
}

export function left(at, now) {
  const s = at - now;
  if (s <= 0) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}
