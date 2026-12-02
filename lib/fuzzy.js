// Fuzzy matching for the pickers: quick-open's files and nr-branches' branches.
// Imports nothing from Herdr. Copied into each mod that uses it.

// Subsequence match: every query character in order. Runs of consecutive
// characters, starts of path segments and words, and hits in the last segment
// (the file name, or the part of a branch after its last /) score higher;
// shorter paths win ties. The best placement of the characters is searched for
// (dynamic programming), not just the leftmost one.
const NONE = -Infinity;
export function match(query, path) {
  const q = query.toLowerCase(), p = path.toLowerCase(), n = p.length, m = q.length;
  // Cheap reject first: most paths do not contain the query at all
  for (let i = 0, j = 0; j < m; i++) {
    if (i === n) return null;
    if (p[i] === q[j]) j++;
  }
  const base = p.lastIndexOf("/") + 1;
  const bonus = (i) => 1 + (i === 0 || "/-_. ".includes(p[i - 1]) ? 3 : 0) + (i >= base ? 2 : 0);
  // best[j][i]: best score with q[j] placed at p[i]; from[j][i]: where q[j-1] went
  const best = [], from = [];
  for (let j = 0; j < m; j++) {
    best.push(new Array(n).fill(NONE));
    from.push(new Array(n).fill(-1));
    let runMax = NONE, runAt = -1; // best of row j-1 over positions < i-1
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
