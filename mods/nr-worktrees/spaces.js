import { panes, run, spaces } from "herdr";

const inside = (at, dir) => at === dir || at.startsWith(`${dir}/`);

function within(at, path, all) {
  return inside(at, path) && !all.some((c) => c.path && c.path !== path && c.path.length > path.length && inside(at, c.path));
}

function place(space, all) {
  const tabs = new Set(space.tabs.map((t) => t.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || null;
}

const onMachine = (space, on) => (space.machine ?? null) === (on ?? null);

export function places(on) {
  const all = panes();
  return spaces().filter((space) => onMachine(space, on)).map((space) => ({ space, at: place(space, all) }));
}

export function spaceOf(path, all, on, where = places(on)) {
  return where.find(({ at }) => Boolean(at) && within(at, path, all))?.space;
}

export function othersIn(path, all, on, spaceId) {
  let count = 0;
  for (const space of spaces()) {
    if (!onMachine(space, on) || space.id === spaceId) continue;
    const tabs = new Set(space.tabs.map((t) => t.id));
    count += panes().filter((p) => tabs.has(p.tab) && p.terminal && p.cwd && within(p.cwd, path, all)).length;
  }
  return count;
}

export function openSpace(path, all, on) {
  const space = spaceOf(path, all, on);
  if (space) run("space.select", { id: space.id });
  else run("space.new", { folder: path, machine: on });
}
