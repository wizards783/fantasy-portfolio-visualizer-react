export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Accent-, punctuation- and suffix-insensitive key for matching names across sources. */
export function matchKey(name: string): string {
  const n = String(name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "");
  return n.replace(/[^a-z0-9]/g, "");
}

/** pandas rank(method=...) for numbers; null/NaN stay null. */
export function rank(values: (number | null | undefined)[], opts: { desc?: boolean; method?: "min" | "average" } = {}): (number | null)[] {
  const { desc = false, method = "min" } = opts;
  const idx = values.map((v, i) => [v, i] as const).filter(([v]) => isNum(v)) as [number, number][];
  idx.sort((a, b) => (desc ? b[0] - a[0] : a[0] - b[0]));
  const out: (number | null)[] = values.map(() => null);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const r = method === "min" ? i + 1 : (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}

/** Percentile (0-100) like pandas rank(pct=True) * 100. */
export function pctRank(values: (number | null | undefined)[]): (number | null)[] {
  const n = values.filter(isNum).length;
  return rank(values, { method: "average" }).map((r) => (r == null ? null : (r / n) * 100));
}

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Least-squares polynomial fit y ~ sum c_k x^k (k = 0..deg); returns evaluator. */
export function polyFit(x: number[], y: number[], deg: number): (v: number) => number {
  const m = x.reduce((a, b) => a + b, 0) / x.length;
  const s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length) || 1;
  const z = x.map((v) => (v - m) / s); // centre / scale for a well-conditioned system
  const n = deg + 1;
  const A: number[][] = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) A[r][c] = z.reduce((a, v) => a + v ** (r + c), 0);
    A[r][n] = z.reduce((a, v, i) => a + y[i] * v ** r, 0);
  }
  for (let col = 0; col < n; col++) { // gaussian elimination with partial pivoting
    let p = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[p][col])) p = r;
    [A[col], A[p]] = [A[p], A[col]];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / (A[col][col] || 1e-12);
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  const coef = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = A[r][n];
    for (let c = r + 1; c < n; c++) v -= A[r][c] * coef[c];
    coef[r] = v / (A[r][r] || 1e-12);
  }
  return (v) => { const t = (v - m) / s; return coef.reduce((a, c, k) => a + c * t ** k, 0); };
}

/** Python difflib.SequenceMatcher(None, a, b).ratio() (no junk heuristics; strings here are short). */
export function seqRatio(a: string, b: string): number {
  const total = a.length + b.length;
  if (!total) return 1;
  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let bi = alo, bj = blo, bk = 0;
    let prev = new Array(bhi - blo + 1).fill(0);
    for (let i = alo; i < ahi; i++) {
      const cur = new Array(bhi - blo + 1).fill(0);
      for (let j = blo; j < bhi; j++) {
        if (a[i] === b[j]) {
          const k = prev[j - blo] + 1;
          cur[j - blo + 1] = k;
          if (k > bk) { bk = k; bi = i - k + 1; bj = j - k + 1; }
        }
      }
      prev = cur;
    }
    return [bi, bj, bk];
  };
  let matches = 0;
  const stack: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (stack.length) {
    const [alo, ahi, blo, bhi] = stack.pop()!;
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      matches += k;
      if (alo < i && blo < j) stack.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) stack.push([i + k, ahi, j + k, bhi]);
    }
  }
  return (2 * matches) / total;
}

/** difflib.get_close_matches(word, possibilities, n=1, cutoff). */
export function closeMatch(word: string, possibilities: string[], cutoff: number): string | null {
  let best: string | null = null, bestScore = -1;
  for (const x of possibilities) {
    const s = seqRatio(x, word);
    if (s >= cutoff && (s > bestScore || (s === bestScore && best != null && x > best))) { best = x; bestScore = s; }
  }
  return best;
}
