export const FIXED = { systemPrompt: 8900, systemTools: 26800, systemToolsDeferred: 25900, autocompact: 33000 };

const SMALL = 200_000;
const LARGE = 1_000_000;
const AUTO_COMPACT = 400_000;

function tokensSetting(value) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*([kKmM]?)\s*$/.exec(String(value ?? ""));
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "" ? 1 : /k/i.test(m[2]) ? 1000 : 1_000_000);
  return n >= 100_000 ? n : null;
}

export function windowOf(model, used, choice = "auto", autoCompact = null) {
  if (choice === "200k") return SMALL;
  if (choice === "1m") return LARGE;
  const family = /claude-[a-z]+-(\d+)/.exec(model ?? "");
  const full = /\[1m\]/i.test(model ?? "") || (family && Number(family[1]) >= 5) || used > SMALL ? LARGE : SMALL;
  const set = tokensSetting(autoCompact);
  if (set !== null) return Math.min(set, full);
  if (full === SMALL) return SMALL;
  return used > AUTO_COMPACT ? LARGE : AUTO_COMPACT;
}

export function breakdown({ used, window, memory, skills, mcpTools, mcpInstructions, agents }) {
  const known = FIXED.systemTools + memory + skills + FIXED.systemPrompt + (mcpTools ?? 0) + (mcpInstructions ?? 0) + agents;
  const share = (n) => (n === null ? null : n / window);
  const r = (key, label, tokens, colour, estimate = true, inWindow = true) => ({ key, label, tokens, share: inWindow ? share(tokens) : null, estimate, colour });
  return {
    percent: Math.round((used / window) * 100),
    rows: [
      r("messages", "Messages", Math.max(0, used - known), "blue"),
      r("systemTools", "System tools", FIXED.systemTools, "orange"),
      r("memory", "Memory files", memory, "green"),
      r("skills", "Skills", skills, "amber"),
      r("systemPrompt", "System prompt", FIXED.systemPrompt, "grey"),
      r("mcpTools", "MCP tools", mcpTools, "grey"),
      r("mcpInstructions", "MCP server instructions", mcpInstructions, "grey"),
      r("agents", "Custom agents", agents, "grey"),
      r("autocompact", "Autocompact buffer", FIXED.autocompact, "dark"),
      r("free", "Free space", Math.max(0, window - used - FIXED.autocompact), "dark", false),
      r("mcpToolsDeferred", "MCP tools (deferred)", null, "dark", true, false),
      r("systemToolsDeferred", "System tools (deferred)", FIXED.systemToolsDeferred, "dark", true, false),
    ],
  };
}

export function short(n) {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}K`;
  return `${n}`;
}
