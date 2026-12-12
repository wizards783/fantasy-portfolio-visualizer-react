import { isNum, pctRank, rank } from "./util";

export type Kind = "Hitter" | "Pitcher";
export type Stats = Record<string, number | null>;

/** A raw projection row from public/data/{hitters,pitchers}.json */
export interface RawPlayer {
  name: string; team: string; mlbam: number | null; war: number | null;
  sv: Record<string, number>;
  [stat: string]: unknown;
}

export interface Weights { [stat: string]: number }

export const H_DEFAULT_WEIGHTS: Weights = {
  "1B": 3, "2B": 6, "3B": 8, HR: 10, R: 2, RBI: 2, BB: 3, IBB: 3, HBP: 3, SB: 4, SO: 0, SF: 0, SH: 0, CS: 0,
};
export const H_LABELS: Record<string, string> = {
  "1B": "Singles", "2B": "Doubles", "3B": "Triples", HR: "Home runs", R: "Runs", RBI: "RBI", BB: "Walks", HBP: "HBP",
  SB: "Steals", IBB: "IBB", SO: "Strikeouts", SF: "Sac flies", SH: "Sac bunts", CS: "Caught stealing",
};
export const P_DEFAULT_WEIGHTS: Weights = { Outs: 1, SO: 3, QS: 5, W: 5, ER: -3 };
export const P_LABELS: Record<string, string> = { Outs: "Outs", SO: "Strikeouts", QS: "Quality starts", W: "Wins", ER: "Earned runs" };

// Baseball Savant percentile order, matching a player's Savant page. Labels match the keys in `sv`.
export const H_SAVANT = ["xwOBA", "xBA", "xSLG", "Avg Exit Velocity", "Barrel %", "Hard-Hit %", "Bat Speed", "Squared-Up %",
  "Chase %", "Whiff %", "K %", "BB %", "Pull Air Rate"];
export const P_SAVANT = ["xERA", "xwOBA", "xBA", "Fastball Velo", "Avg Exit Velocity", "Chase %", "Whiff %", "K %", "BB %",
  "Hard-Hit %", "Barrel %"];

/** (column, higher is better) for the pitcher percentile chart / radar */
export const P_RATE_STATS: [string, boolean][] = [["K/9", true], ["BB/9", false], ["K/BB", true], ["HR/9", false],
  ["WHIP", false], ["ERA", false], ["FIP", false]];

/** A projected player with UD points computed from the current scoring weights. */
export interface Proj {
  kind: Kind;
  name: string; team: string; label: string; mlbam: number | null; war: number | null;
  s: Stats;                     // stat line (hitters: BB already net of IBB; pitchers: includes Outs)
  sv: Record<string, number>;
  ud: number;                   // UD Pts
  rate: number;                 // UD Pts/PA (hitters) or UD Pts/G (pitchers)
  vol: number;                  // PA or IP
  // set by attachAdp
  adp: number; pos: string; adpMatch: string;
}

const n = (v: unknown): number | null => (isNum(v) ? v : null);
const get = (r: RawPlayer, k: string) => n(r[k]);

export function scoreHitters(rows: RawPlayer[], w: Weights): Proj[] {
  return rows.map((r) => {
    const s: Stats = {};
    for (const k of Object.keys(H_LABELS)) s[k] = get(r, k);
    for (const k of ["G", "AB", "PA", "H"]) s[k] = get(r, k);
    // FanGraphs BB includes IBB, so BB is reduced by IBB before scoring and an intentional walk counts once.
    s.BB = Math.max((s.BB ?? 0) - (s.IBB ?? 0), 0);
    const ud = Object.entries(w).reduce((a, [k, wt]) => a + (wt ? (s[k] ?? 0) * wt : 0), 0);
    const pa = s.PA ?? 0;
    return { kind: "Hitter", name: r.name, team: r.team, label: `${r.name} (${r.team})`, mlbam: r.mlbam, war: r.war, s, sv: r.sv,
      ud, rate: ud / pa, vol: pa, adp: 240, pos: "?", adpMatch: "" };
  });
}

export function scorePitchers(rows: RawPlayer[], w: Weights): { rows: Proj[]; noQs: boolean } {
  const noQs = rows.every((r) => get(r, "QS") == null);
  const out = rows.map((r) => {
    const s: Stats = {};
    for (const k of ["G", "GS", "QS", "W", "L", "SV", "IP", "H", "R", "ER", "HR", "BB", "SO", "ERA", "WHIP", "K/9", "BB/9", "K/BB", "HR/9", "FIP"]) s[k] = get(r, k);
    s.Outs = Math.round((s.IP ?? 0) * 3);
    const ud = Object.entries(w).reduce((a, [k, wt]) => a + (wt ? (s[k] ?? 0) * wt : 0), 0);
    const g = s.G ?? 0;
    return { kind: "Pitcher" as const, name: r.name, team: r.team, label: `${r.name} (${r.team})`, mlbam: r.mlbam, war: r.war, s,
      sv: r.sv, ud, rate: g ? ud / g : NaN, vol: s.IP ?? 0, adp: 240, pos: "P", adpMatch: "" };
  });
  return { rows: out, noQs };
}

/** Top N by WAR (or UD Pts), as the original app's source tables did. */
export function topN<T extends Proj>(rows: T[], topn: number, rankBy: "WAR" | "UD Pts"): T[] {
  const useWar = rankBy === "WAR" && rows.some((r) => r.war != null);
  const key = (r: T) => (useWar ? r.war ?? -Infinity : r.ud);
  return [...rows].sort((a, b) => key(b) - key(a)).slice(0, topn);
}

/** Points per stat (and raw counts) for the breakdown charts. */
export function breakdown(p: Proj, w: Weights, labels: Record<string, string>) {
  const pts: Record<string, number> = {}, cnt: Record<string, number> = {};
  for (const [k, wt] of Object.entries(w)) {
    if (wt === 0 || !(k in labels)) continue;
    const c = p.s[k] ?? 0;
    pts[labels[k]] = c * wt; cnt[labels[k]] = c;
  }
  pts["Other / unexplained"] = p.ud - Object.values(pts).reduce((a, b) => a + b, 0);
  return { pts, cnt };
}

export interface Pool {
  rows: (Proj & { udPct: number; ratePct: number; udRank: number; rateRank: number })[];
}

/** Add percentile / rank columns over the pool (everyone above the PA / IP floor). */
export function withRanks(rows: Proj[]) {
  const ud = pctRank(rows.map((r) => r.ud)), rt = pctRank(rows.map((r) => r.rate));
  const udR = rank(rows.map((r) => r.ud), { desc: true }), rtR = rank(rows.map((r) => r.rate), { desc: true });
  return rows.map((r, i) => ({ ...r, udPct: ud[i] ?? NaN, ratePct: rt[i] ?? NaN, udRank: udR[i] ?? 0, rateRank: rtR[i] ?? 0 }));
}
export type Ranked = ReturnType<typeof withRanks>[number];

export function pitcherRatePercentiles(pool: Proj[]): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const [col, hi] of P_RATE_STATS) {
    if (pool.some((p) => p.s[col] != null)) out[col] = pctRank(pool.map((p) => (p.s[col] == null ? null : hi ? p.s[col]! : -p.s[col]!)));
  }
  return out;
}

/** Per-PA rate percentiles for the hitter radar / percentile chart. */
export function hitterRatePercentiles(pool: Proj[], stats: string[], invertK = false): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const st of stats) out[`${st}/PA`] = pctRank(pool.map((p) => (p.s[st] ?? 0) / (p.s.PA || 1)));
  if (invertK) out["K%"] = pctRank(pool.map((p) => 1 - (p.s.SO ?? 0) / (p.s.PA || 1)));
  return out;
}
