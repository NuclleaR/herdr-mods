import { setShared, shared, spaces } from "herdr";
import { KEY, isOn, readStore, withNew } from "./switches.js";
import { BUTTONS, PANELS, SWITCHES } from "./buttons.js";

let published;

export function panelOn(id) {
  const space = spaces().find((s) => s.active);
  return isOn(readStore(shared), space?.id ?? null, id);
}

export function nrWidths(labels) {
  return BUTTONS.filter((b) => !b.switch || panelOn(b.switch))
    .reduce((sum, b) => sum + (b.label === null ? 28 : labels ? 38 + 7 * b.label.length : 32), 0);
}

export function myPanels() {
  const value = JSON.stringify(SWITCHES);
  if (value !== published) {
    published = value;
    setShared("nr.switches", SWITCHES);
    const store = withNew(readStore(shared), SWITCHES.map((s) => s.id));
    if (store) setShared(KEY, store);
  }
  return PANELS.filter(panelOn);
}
