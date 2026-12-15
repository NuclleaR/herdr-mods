import { panes, setShared, shared } from "herdr";

const KEY = "nr.pane-folders";

export function publishFolder(pane, cwd, on) {
  const live = new Set(panes().map((p) => p.pane));
  const all = Object.fromEntries(Object.entries(shared(KEY) ?? {}).filter(([id]) => live.has(id)));
  const was = all[pane];
  if (was && was.cwd === cwd && was.on === on) return;
  setShared(KEY, { ...all, [pane]: { cwd, on } });
}

export function folderOf(pane) {
  return pane ? shared(KEY)?.[pane] ?? null : null;
}
