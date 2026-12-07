import { layout, run } from "herdr";

export const STACK = "main-stack";
const TERMINALS = "main";

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

const stack = () => findNode(layout(), STACK);

export const hasView = (view) => Boolean(stack()?.children?.some((c) => c?.id === view));
export const viewShown = (view) => stack()?.active === view;

export function showView(view) {
  if (hasView(view)) run("layout.select", { stack: STACK, child: view });
}

export function showTerminals() {
  const s = stack();
  if (s && s.active !== TERMINALS) run("layout.select", { stack: STACK, child: TERMINALS });
}

export function toggleView(view) {
  if (viewShown(view)) showTerminals();
  else showView(view);
}
