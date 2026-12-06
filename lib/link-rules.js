export function hostOf(url) {
  const match = /^https?:\/\/(?:[^@/?#]*@)?([^:/?#]+)/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}

function matches(pattern, host) {
  return pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern;
}

export function browserFor(rules, url) {
  const host = hostOf(url);
  if (!host) return null;
  return rules.find((rule) => rule.hosts.some((pattern) => matches(pattern, host)))?.open ?? null;
}

const LAUNCH = 'command -v "$1" >/dev/null 2>&1 || exit 127; "$@" </dev/null >/dev/null 2>&1 &';

export function launchArgs(command, url) {
  return ["-c", LAUNCH, "sh", ...command, url];
}

const strings = (value) => Array.isArray(value) && value.every((v) => typeof v === "string" && v.trim());

export function parseRules(text) {
  if (text === null || !text.trim()) return { rules: [], error: null };
  let config;
  try {
    config = JSON.parse(text);
  } catch (error) {
    return { rules: [], error: `nr-links.json: ${error.message}` };
  }
  if (!config || !Array.isArray(config.rules)) return { rules: [], error: 'nr-links.json: expected { "rules": [ … ] }' };
  const rules = [], skipped = [];
  config.rules.forEach((rule, i) => {
    if (rule && strings(rule.hosts) && strings(rule.open) && rule.open.length) {
      rules.push({ hosts: rule.hosts.map((h) => h.trim().toLowerCase()), open: rule.open });
    } else {
      skipped.push(`rule ${i + 1}`);
    }
  });
  const error = skipped.length
    ? `nr-links.json: ${skipped.join(", ")} ignored, each needs "hosts" and "open" as lists of strings`
    : null;
  return { rules, error };
}
