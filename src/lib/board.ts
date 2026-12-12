import { ADP_CAP, teamAbbr, unmatchedWithAdp, type Rank } from "./adp";
import type { Proj } from "./projections";
import { isNum, mean, polyFit, rank } from "./util";

export const CAP = ADP_CAP;
export const POS_COLORS: Record<string, string> = { OF: "#2e86de", IF: "#e67e22", P: "#27ae60" };
export const POSITIONS = ["OF", "IF", "P"];

export interface BoardRow {
  id: number;                 // index in the sorted board
  name: string; team: string; pos: string; adp: number;
  ud: number | null; rate: number | null;  // UD Pts/PA (hitter) or UD Pts/G (pitcher)
  vol: number | null; kind: "Hitter" | "Pitcher"; match: string;
  posNo: number; posRank: string; projPosRank: number | null;
}

function projRows(rows: Proj[], kind: "Hitter" | "Pitcher", minVol: number) {
  return rows.filter((d) => (d.adp < CAP || d.vol >= minVol) && (kind === "Pitcher" || d.pos === "IF" || d.pos === "OF"))
    .map((d) => ({ name: d.name, team: d.team, pos: d.pos, adp: d.adp, ud: d.ud as number | null, rate: (isNum(d.rate) ? d.rate : null) as number | null,
      vol: d.vol as number | null, kind, match: d.adpMatch }));
}

/** One row per player: everyone with a real ADP (projection blank if none) plus every projected player above the floor at ADP 240. */
export function buildBoard(h: Proj[] | null, p: Proj[] | null, ranks: Rank[] | null, minPa = 100, minIp = 30): BoardRow[] {
  const parts: Omit<BoardRow, "id" | "posNo" | "posRank" | "projPosRank">[] = [];
  if (h) parts.push(...projRows(h, "Hitter", minPa));
  if (p) parts.push(...projRows(p, "Pitcher", minIp));
  if (ranks?.length) {
    for (const u of unmatchedWithAdp(ranks, h ?? [], p ?? [])) {
      parts.push({ name: u.name, team: teamAbbr(u.teamFull), pos: u.pos, adp: Math.min(u.adp!, CAP), ud: null, rate: null, vol: null,
        kind: u.pos === "P" ? "Pitcher" : "Hitter", match: "no projection" });
    }
  }
  const sorted = [...parts].sort((a, b) => a.adp - b.adp || (a.ud == null ? 1 : b.ud == null ? -1 : b.ud - a.ud));
  const cnt: Record<string, number> = {};
  const posRanks = new Map<string, (number | null)[]>();
  for (const pos of POSITIONS) {
    const idxs = sorted.map((r, i) => (r.pos === pos ? i : -1)).filter((i) => i >= 0);
    const rk = rank(idxs.map((i) => sorted[i].ud), { desc: true });
    idxs.forEach((i, k) => posRanks.set(`${i}`, [rk[k]]));
  }
  return sorted.map((r, i) => {
    cnt[r.pos] = (cnt[r.pos] ?? 0) + 1;
    return { ...r, id: i, posNo: cnt[r.pos], posRank: `${r.pos}${cnt[r.pos]}`, projPosRank: posRanks.get(`${i}`)?.[0] ?? null };
  });
}

/** Replacement level per position = average projection of the top k undrafted (ADP 240+) players there. */
export function replacementLevels(board: BoardRow[], k = 5): Record<string, number> {
  const out: Record<string, number> = {};
  const und = board.filter((r) => r.adp >= CAP && r.ud != null);
  const drafted = board.filter((r) => r.adp < CAP && r.ud != null);
  for (const pos of POSITIONS) {
    const top = und.filter((r) => r.pos === pos).map((r) => r.ud!).sort((a, b) => b - a).slice(0, k);
    if (top.length) out[pos] = mean(top);
    else { const d = drafted.filter((r) => r.pos === pos); if (d.length) out[pos] = Math.min(...d.map((r) => r.ud!)); }
  }
  return out;
}

/** Expected points as a smooth function of ADP: polynomial in log(ADP), quadratic when there is enough data. */
export function fitCurve(x: number[], y: number[]): (a: number) => number {
  const f = polyFit(x.map(Math.log), y, x.length >= 15 ? 2 : 1);
  return (a) => f(Math.log(a));
}

export interface ValueRow extends BoardRow {
  par: number | null; rankGap: number; parGap: number | null; posGap: number; residAll: number; residPos: number;
}

export function valueTable(board: BoardRow[], k = 5): { rows: ValueRow[]; repl: Record<string, number> } {
  const d = board.filter((r) => r.adp < CAP && r.ud != null);
  if (d.length < 10) return { rows: [], repl: {} };
  const repl = replacementLevels(board, k);
  const par = d.map((r) => (repl[r.pos] == null ? null : r.ud! - repl[r.pos]));
  const adpRank = rank(d.map((r) => r.adp));
  const udRank = rank(d.map((r) => r.ud), { desc: true });
  const parRank = rank(par, { desc: true });
  const all = fitCurve(d.map((r) => r.adp), d.map((r) => r.ud!));
  const posGap: number[] = new Array(d.length), residPos: number[] = new Array(d.length);
  for (const pos of new Set(d.map((r) => r.pos))) {
    const idx = d.map((r, i) => (r.pos === pos ? i : -1)).filter((i) => i >= 0);
    const a = rank(idx.map((i) => d[i].adp)), u = rank(idx.map((i) => d[i].ud), { desc: true });
    const f = idx.length >= 6 ? fitCurve(idx.map((i) => d[i].adp), idx.map((i) => d[i].ud!)) : null;
    idx.forEach((i, j) => { posGap[i] = a[j]! - u[j]!; residPos[i] = d[i].ud! - (f ?? all)(d[i].adp); });
  }
  const rows = d.map((r, i) => ({ ...r, par: par[i], rankGap: adpRank[i]! - udRank[i]!, parGap: parRank[i] == null ? null : adpRank[i]! - parRank[i]!,
    posGap: posGap[i], residAll: r.ud! - all(r.adp), residPos: residPos[i] }));
  return { rows, repl };
}

export const MEASURES: Record<string, { key: keyof ValueRow; unit: string }> = {
  "Points over replacement vs ADP (rank gap)": { key: "parGap", unit: "places" },
  "Projection vs ADP curve, same position (points)": { key: "residPos", unit: "pts" },
  "Projection vs ADP curve, all positions (points)": { key: "residAll", unit: "pts" },
  "Overall projection rank vs ADP rank (places)": { key: "rankGap", unit: "places" },
  "Positional projection rank vs ADP rank (places)": { key: "posGap", unit: "places" },
};

// ----------------------------------------------------------------- grid
export const GRID_ROUNDS = 25;
/** points over replacement: (upper bound, fill, text, legend label) */
export const PAR_BINS: [number, string, string, string][] = [
  [-150, "#b3261e", "#ffffff", "below -150"], [-50, "#f2a7a0", "#0b0b0b", "-150 to -50"], [50, "#e4e3df", "#0b0b0b", "-50 to +50"],
  [150, "#9ec5f4", "#0b0b0b", "+50 to +150"], [300, "#256abf", "#ffffff", "+150 to +300"], [Infinity, "#0d366b", "#ffffff", "above +300"],
];

export interface GridCell { row: number; col: number; pick: string; adp: string; name: string; meta: string; pts: string; rate: string;
  par: string; fill: string; ink: string; dim: boolean }

export function gridCells(drafted: (BoardRow & { par: number | null })[], nCols: number, highlight: Set<number>): GridCell[] {
  return drafted.slice(0, nCols * GRID_ROUNDS).map((p, i) => {
    const row = Math.floor(i / nCols), k = i % nCols;
    let fill = "", ink = "";
    if (p.par != null) { const b = PAR_BINS.find(([hi]) => p.par! <= hi)!; fill = b[1]; ink = b[2]; }
    let pts: string, rate = "";
    if (p.ud == null) pts = "no projection";
    else {
      const pit = p.kind === "Pitcher";
      pts = `${p.ud.toFixed(0)} pts`;
      if (p.rate != null) rate = `${p.rate.toFixed(2)}/${pit ? "G" : "PA"}`;
    }
    return { row: row + 1, col: (row % 2 === 0 ? k : nCols - 1 - k) + 1, pick: `${row + 1}.${String(k + 1).padStart(2, "0")}`,
      adp: p.adp.toFixed(1), name: p.name, meta: `${p.posRank} · ${p.team}`, pts, rate,
      par: p.par == null ? "" : `${p.par >= 0 ? "+" : ""}${p.par.toFixed(0)}`, fill, ink, dim: !highlight.has(p.id) };
  });
}
