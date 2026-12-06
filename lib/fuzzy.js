const NONE = -Infinity;
export function match(query, path) {
  const q = query.toLowerCase(), p = path.toLowerCase(), n = p.length, m = q.length;
  for (let i = 0, j = 0; j < m; i++) {
    if (i === n) return null;
    if (p[i] === q[j]) j++;
  }
  const base = p.lastIndexOf("/") + 1;
  const bonus = (i) => 1 + (i === 0 || "/-_. ".includes(p[i - 1]) ? 3 : 0) + (i >= base ? 2 : 0);
  const best = [], from = [];
  for (let j = 0; j < m; j++) {
    best.push(new Array(n).fill(NONE));
    from.push(new Array(n).fill(-1));
    let runMax = NONE, runAt = -1;
    for (let i = j; i < n; i++) {
      if (j > 0 && i >= 2 && best[j - 1][i - 2] > runMax) { runMax = best[j - 1][i - 2]; runAt = i - 2; }
      if (p[i] !== q[j]) continue;
      if (j === 0) { best[0][i] = bonus(i); continue; }
      const joined = best[j - 1][i - 1] === NONE ? NONE : best[j - 1][i - 1] + 5;
      if (joined === NONE && runMax === NONE) continue;
      if (joined >= runMax) { best[j][i] = joined + bonus(i); from[j][i] = i - 1; }
      else { best[j][i] = runMax + bonus(i); from[j][i] = runAt; }
    }
  }
  let end = -1;
  for (let i = 0; i < n; i++) if (best[m - 1][i] !== NONE && (end < 0 || best[m - 1][i] > best[m - 1][end])) end = i;
  if (end < 0) return null;
  const hits = [];
  for (let j = m - 1, i = end; j >= 0; i = from[j][i], j--) hits.unshift(i);
  return { path, hits, score: best[m - 1][end] - n / 100 };
}
