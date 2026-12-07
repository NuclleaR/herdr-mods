export const BOARD = "nr.board";

export const DEFAULT_COLUMNS = {
  columns: [
    { name: "Approved", color: "blue", when: { approved: true } },
    { name: "Open question", color: "orange", when: { label: "open question" }, move: { add: ["open question"], remove: ["Ready"] } },
    { name: "Ready", color: "green", when: { label: "Ready" }, move: { add: ["Ready"], remove: ["open question"] } },
    { name: "In work", color: "purple", when: {}, move: { remove: ["Ready", "open question"] } },
  ],
  order: ["In work", "Ready", "Open question", "Approved"],
};

export const COLORS = ["purple", "green", "orange", "blue", "red", "cyan", "grey"];

export const colorOf = (column) => (COLORS.includes(column?.color) ? column.color : "grey");

export function primaryTarget(targets, order, current) {
  if (!targets.length) return null;
  const at = order.indexOf(current);
  return targets.filter((c) => order.indexOf(c.name) > at).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))[0] ?? targets[0];
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export const boardRepo = (props, shared) => props?.repo ?? shared;

export const KINDS = ["all", "mrs", "worktrees"];

export function visible(card, { query = "", kind = "all" } = {}) {
  if (kind === "mrs" && !card.mr) return false;
  if (kind === "worktrees" && card.mr) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [card.title, card.branch].some((s) => typeof s === "string" && s.toLowerCase().includes(q));
}

export const TITLE = "Project board";

export const titleOf = (entry) => (typeof entry?.title === "string" && entry.title.trim() ? entry.title.trim() : TITLE);

export function columnsFor(store, key) {
  const entry = store && typeof store === "object" ? store[key] : undefined;
  if (!entry || !Array.isArray(entry.columns) || !Array.isArray(entry.order)) {
    return typeof entry?.title === "string" ? { ...DEFAULT_COLUMNS, title: entry.title } : DEFAULT_COLUMNS;
  }
  return entry;
}

export function matches(card, when = {}) {
  if ("approved" in when && Boolean(card.approved) !== when.approved) return false;
  if ("draft" in when && Boolean(card.draft) !== when.draft) return false;
  if ("mr" in when && Boolean(card.mr) !== when.mr) return false;
  if ("ci" in when && card.ci !== when.ci) return false;
  if ("label" in when && !card.labels.some((l) => same(l, when.label))) return false;
  return true;
}

export const columnOf = (card, columns) => columns.find((c) => matches(card, c.when)) ?? null;

export function applyMove(labels, move) {
  const kept = labels.filter((l) => !(move.remove ?? []).some((r) => same(r, l)));
  for (const a of move.add ?? []) if (!kept.some((l) => same(l, a))) kept.push(a);
  return kept;
}

export function labelChange(names, move) {
  const next = applyMove(names, move);
  return {
    add: next.filter((n) => !names.some((o) => same(o, n))),
    remove: names.filter((o) => !next.some((n) => same(o, n))),
  };
}

export function moveTargets(card, columns) {
  if (!card.mr) return [];
  const now = columnOf(card, columns);
  return columns.filter((c) => c.move && c !== now && columnOf({ ...card, labels: applyMove(card.labels, c.move) }, columns) === c);
}
