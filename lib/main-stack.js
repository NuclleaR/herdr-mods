import { layout, run } from "herdr";

export const STACK = "main-stack";
const TERMINALS = "main";
const BOARD = "board";

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export const hasBoard = () => Boolean(findNode(layout(), STACK));
export const boardShown = () => findNode(layout(), STACK)?.active === BOARD;

export function showBoard() {
  if (hasBoard()) run("layout.select", { stack: STACK, child: BOARD });
}

export function showTerminals() {
  if (boardShown()) run("layout.select", { stack: STACK, child: TERMINALS });
}

export function toggleBoard() {
  if (boardShown()) showTerminals();
  else showBoard();
}
