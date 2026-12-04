// Text colours made from the theme's foreground and background, faded but
// never below the WCAG AA contrast for text (4.5:1). No Herdr import.

const AA = 4.5;

function rgb(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex ?? "");
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

// `a` moved toward `b` by k (0..1).
export function mix(a, b, k) {
  const x = rgb(a), y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * k));
}

function luminance(c) {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// The foreground faded toward the background by up to k, as far as 4.5:1
// still holds. A foreground already below 4.5:1, or a colour that is not
// #rgb / #rrggbb, comes back as it is.
export function readable(fg, bg, k) {
  if (!rgb(fg) || !rgb(bg) || contrast(fg, bg) < AA) return fg;
  for (let step = k; step > 0; step -= 0.01) {
    const c = mix(fg, bg, step);
    if (contrast(c, bg) >= AA) return c;
  }
  return fg;
}
