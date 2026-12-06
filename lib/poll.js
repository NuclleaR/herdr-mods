export const TICK = 1000;

export function due(now, last, seconds) {
  return seconds > 0 && now - last >= seconds * 1000;
}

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

export function panelShown(root, id, win) {
  if (win?.visible === false) return false;
  const body = findNode(root, "panel-body");
  if (!body || !(body.children ?? []).some((c) => c?.id === id)) return true;
  const panel = findNode(root, "panel");
  return !!panel && !panel.hidden && body.active === id;
}
