import Papa from "papaparse";
import type { Proj } from "./projections";
import { closeMatch, isNum, matchKey } from "./util";

export const ADP_CAP = 240;

/** Underdog team names -> abbreviations used by FanGraphs (and common alternates), used to break name ties. */
export const TEAM_ABBRS: Record<string, string[]> = {
  "Arizona Diamondbacks": ["ARI", "AZ", "ARZ"], Athletics: ["ATH", "OAK"], "Atlanta Braves": ["ATL"], "Baltimore Orioles": ["BAL"],
  "Boston Red Sox": ["BOS"], "Chicago Cubs": ["CHC"], "Chicago White Sox": ["CHW", "CWS", "CHA"], "Cincinnati Reds": ["CIN"],
  "Cleveland Guardians": ["CLE"], "Colorado Rockies": ["COL"], "Detroit Tigers": ["DET"], "Houston Astros": ["HOU"],
  "Kansas City Royals": ["KCR", "KC", "KAN"], "Los Angeles Angels": ["LAA", "ANA"], "Los Angeles Dodgers": ["LAD", "LA"],
  "Miami Marlins": ["MIA", "FLA"], "Milwaukee Brewers": ["MIL"], "Minnesota Twins": ["MIN"], "New York Mets": ["NYM"],
  "New York Yankees": ["NYY"], "Philadelphia Phillies": ["PHI"], "Pittsburgh Pirates": ["PIT"], "San Diego Padres": ["SDP", "SD"],
  "San Francisco Giants": ["SFG", "SF"], "Seattle Mariners": ["SEA"], "St. Louis Cardinals": ["STL", "SLN"],
  "Tampa Bay Rays": ["TBR", "TB", "TAM"], "Texas Rangers": ["TEX"], "Toronto Blue Jays": ["TOR"],
  "Washington Nationals": ["WSN", "WAS", "WSH"],
};
const PREFERRED: Record<string, string> = { "Kansas City Royals": "KCR", "San Diego Padres": "SDP", "San Francisco Giants": "SFG",
  "Tampa Bay Rays": "TBR", "Washington Nationals": "WSN", "Chicago White Sox": "CHW", "Arizona Diamondbacks": "ARI", Athletics: "ATH" };

export function teamAbbr(full: string | null | undefined): string {
  if (!full) return "N/A";
  if (PREFERRED[full]) return PREFERRED[full];
  const s = TEAM_ABBRS[full];
  return s ? [...s].sort()[0] : full;
}

export interface Ranking { id: string; first: string; last: string; adp: number | null; pos: string; team: string | null; pts: number }
export interface Rank { name: string; pos: string; teamFull: string | null; adp: number | null }

/** Rankings JSON rows -> deduplicated players (Name, Pos IF/OF/P, TeamFull, ADP). */
export function loadRankings(rows: Ranking[]): Rank[] {
  type R = Rank & { hasAdp: boolean; hasTeam: boolean; ud: number };
  let out: R[] = rows.map((r) => ({ name: `${r.first} ${r.last}`.trim(), pos: r.pos, teamFull: r.team || null, adp: r.adp,
    hasAdp: r.adp != null, hasTeam: !!r.team, ud: r.pts || 0 }))
    .filter((r) => r.name && ["IF", "OF", "P"].includes(r.pos));
  // duplicate listings: keep the one with an ADP, else the one with a team / data
  out = out.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) =>
    (+b.hasAdp - +a.hasAdp) || (+b.hasTeam - +a.hasTeam) || (b.ud - a.ud) || (i - j)).map(([r]) => r);
  const seen = new Set<string>();
  out = out.filter((r) => { const k = `${r.name}|${r.pos}|${r.teamFull ?? ""}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const keepTeam = new Set(out.filter((r) => r.hasTeam).map((r) => `${r.name}|${r.pos}`));
  out = out.filter((r) => !(!r.hasTeam && !r.hasAdp && keepTeam.has(`${r.name}|${r.pos}`)));
  return out.map(({ name, pos, teamFull, adp }) => ({ name, pos, teamFull, adp }));
}

export interface Match { projIdx: number | null; how: string }

/** Match rankings rows to projection rows: unique name -> name + team -> close spelling (same team when known). */
export function matchRanks(ranks: Rank[], proj: { name: string; team: string }[], fuzzy = 0.88): Match[] {
  const res: Match[] = ranks.map(() => ({ projIdx: null, how: "" }));
  if (!proj.length || !ranks.length) return res;
  const pk = proj.map((p) => matchKey(p.name));
  const byKey = new Map<string, number[]>();
  pk.forEach((k, i) => byKey.set(k, [...(byKey.get(k) ?? []), i]));
  const rk = ranks.map((r) => matchKey(r.name));
  const count = new Map<string, number>();
  rk.forEach((k) => count.set(k, (count.get(k) ?? 0) + 1));
  const used = new Set<number>();
  const order = ranks.map((_, i) => i).sort((a, b) => (ranks[a].adp ?? 1e9) - (ranks[b].adp ?? 1e9) || a - b); // real-ADP players claim first
  for (const i of order) {
    const cands = (byKey.get(rk[i]) ?? []).filter((c) => !used.has(c));
    if (!cands.length) continue;
    const abbrs = TEAM_ABBRS[ranks[i].teamFull ?? ""] ?? [];
    let pick: number, how: string;
    if (cands.length === 1 && count.get(rk[i]) === 1) { pick = cands[0]; how = "exact"; }
    else {
      const byTeam = cands.filter((c) => abbrs.includes(proj[c].team));
      if (byTeam.length === 1) { pick = byTeam[0]; how = "team"; }
      else if (cands.length === 1 && !abbrs.length) { pick = cands[0]; how = "exact"; }
      else continue;
    }
    used.add(pick); res[i] = { projIdx: pick, how };
  }
  for (const i of order) { // close spellings, only for players that matter (have an ADP)
    if (res[i].projIdx != null || ranks[i].adp == null) continue;
    const abbrs = TEAM_ABBRS[ranks[i].teamFull ?? ""] ?? [];
    const pool = proj.map((_, c) => c).filter((c) => !used.has(c));
    const same = abbrs.length ? pool.filter((c) => abbrs.includes(proj[c].team)) : [];
    for (const group of [same, pool]) {
      const keys = new Map<string, number>();
      for (const c of group) keys.set(pk[c], c);
      const hit = closeMatch(rk[i], [...keys.keys()], fuzzy);
      if (hit != null) { const c = keys.get(hit)!; used.add(c); res[i] = { projIdx: c, how: "fuzzy" }; break; }
    }
  }
  return res;
}

const subFor = (ranks: Rank[], kind: "hitters" | "pitchers") => ranks.filter((r) => (kind === "pitchers" ? r.pos === "P" : r.pos === "IF" || r.pos === "OF"));

/** Returns copies of the projections with ADP (240 when none), Pos and match type filled in. */
export function attachAdp<T extends Proj>(proj: T[], ranks: Rank[] | null, kind: "hitters" | "pitchers"): T[] {
  const out = proj.map((p) => ({ ...p, adp: ADP_CAP, adpMatch: "", pos: kind === "pitchers" ? "P" : "?" }));
  if (!ranks?.length) return out;
  const sub = subFor(ranks, kind);
  const m = matchRanks(sub, out);
  m.forEach((mm, ri) => {
    if (mm.projIdx == null) return;
    const adp = sub[ri].adp;
    const row = out[mm.projIdx];
    row.adp = adp ?? ADP_CAP; row.adpMatch = mm.how;
    if (kind === "hitters") row.pos = sub[ri].pos;
  });
  out.forEach((r) => { r.adp = Math.min(r.adp, ADP_CAP); });
  return out;
}

/** Rankings rows that have a real ADP but no projection row. */
export function unmatchedWithAdp(ranks: Rank[], hitters: Proj[], pitchers: Proj[]): Rank[] {
  const out: Rank[] = [];
  for (const [kind, proj] of [["hitters", hitters], ["pitchers", pitchers]] as const) {
    const sub = subFor(ranks, kind);
    const m = matchRanks(sub, proj);
    sub.forEach((r, i) => { if (m[i].projIdx == null && isNum(r.adp)) out.push(r); });
  }
  return out;
}

/** Parse an Underdog rankings CSV upload into the same row shape as rankings.json. */
export function parseRankingsCsv(text: string): Ranking[] {
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
  const cols = res.meta.fields ?? [];
  const miss = ["firstName", "lastName", "adp", "slotName"].filter((c) => !cols.includes(c));
  if (miss.length) throw new Error(`Rankings CSV is missing columns ${miss.join(", ")}`);
  const num = (v: string | undefined) => { const x = parseFloat(v ?? ""); return Number.isFinite(x) ? x : null; };
  return res.data.map((r) => ({ id: r.id ?? "", first: r.firstName ?? "", last: r.lastName ?? "", adp: num(r.adp),
    pos: (r.slotName ?? "").trim().toUpperCase(), team: r.teamName || null, pts: num(r.projectedPoints) ?? 0 }));
}
