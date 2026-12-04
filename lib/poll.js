// Polling that follows a setting and the panel's visibility. A mod runs a
// short base timer (TICK) and asks on each tick whether its refresh is due, so
// a changed interval applies without restarting the timer.

export const TICK = 1000;

// True when `seconds` have passed since `last`. 0 seconds = never.
export function due(now, last, seconds) {
  return seconds > 0 && now - last >= seconds * 1000;
}

// Opening the panel (hidden → shown) refreshes at once, however recent the
// last refresh; from then on the open interval applies. While hidden the
// hidden interval applies (0 = no refresh).
export function pollDue({ now, last, shown, wasShown, open, hidden }) {
  if (shown && !wasShown) return true;
  return due(now, last, shown ? open : hidden);
}

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// Whether the user can see the panel with this id: the window is shown and,
// when the mod sits in the layout's side panel, the panel is open on it (the
// same test as sheet-tabs). A mod placed elsewhere counts as shown.
export function panelShown(root, id, win) {
  if (win?.visible === false) return false;
  const body = findNode(root, "panel-body");
  if (!body || !(body.children ?? []).some((c) => c?.id === id)) return true;
  const panel = findNode(root, "panel");
  return !!panel && !panel.hidden && body.active === id;
}
