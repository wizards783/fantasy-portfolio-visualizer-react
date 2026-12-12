import Papa from "papaparse";
import type { Ranking } from "./adp";
import { matchKey } from "./util";

export const N_COLS = 12, N_ROWS = 25;
export const ROUNDS = 20; // only teams with this many picks are counted
export const KEEP_COLS = ["Picked At", "Pick Number", "Appearance", "First Name", "Last Name", "Team", "Position",
  "Draft", "Draft Entry", "Tournament Title", "Site"];
export const REQUIRED = ["Picked At", "Pick Number", "Appearance", "First Name", "Last Name", "Draft Entry"];

/** rankings team names -> the abbreviations Underdog's draft export uses */
export const ABBR: Record<string, string> = {
  "Arizona Diamondbacks": "AZ", Athletics: "ATH", "Atlanta Braves": "ATL", "Baltimore Orioles": "BAL", "Boston Red Sox": "BOS",
  "Chicago Cubs": "CHC", "Chicago White Sox": "CWS", "Cincinnati Reds": "CIN", "Cleveland Guardians": "CLE", "Colorado Rockies": "COL",
  "Detroit Tigers": "DET", "Houston Astros": "HOU", "Kansas City Royals": "KC", "Los Angeles Angels": "LAA", "Los Angeles Dodgers": "LAD",
  "Miami Marlins": "MIA", "Milwaukee Brewers": "MIL", "Minnesota Twins": "MIN", "New York Mets": "NYM", "New York Yankees": "NYY",
  "Philadelphia Phillies": "PHI", "Pittsburgh Pirates": "PIT", "San Diego Padres": "SD", "San Francisco Giants": "SF",
  "Seattle Mariners": "SEA", "St. Louis Cardinals": "STL", "Tampa Bay Rays": "TB", "Texas Rangers": "TEX", "Toronto Blue Jays": "TOR",
  "Washington Nationals": "WSH",
};
/** (upper bound of exposure %, fill, text) - one hue, light -> dark */
export const BINS: [number, string, string][] = [[10, "#cde2fb", "#0b0b0b"], [20, "#9ec5f4", "#0b0b0b"], [35, "#5598e7", "#0b0b0b"],
  [55, "#256abf", "#ffffff"], [100, "#0d366b", "#ffffff"]];

export interface Pick {
  pickedAt: string; pick: number; appearance: string; name: string; team: string; position: string;
  entry: string; tournament: string; site: string; pid: string;
  // set by enrich
  pos?: string; adp?: number | null; diff?: number | null;
}
export interface AdpPlayer { id: string; name: string; pos: string; team: string; adp: number | null }

/** Underdog draft export -> the same CSV cut down to the columns used here (keeps browser storage small). */
export function parseHistory(text: string): string {
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
  const cols = res.meta.fields ?? [];
  const miss = REQUIRED.filter((c) => !cols.includes(c));
  if (miss.length) throw new Error(`not an Underdog draft export; missing columns ${miss.join(", ")}`);
  const keep = KEEP_COLS.filter((c) => cols.includes(c) || c === "Site");
  const rows: Record<string, string>[] = res.data.map((r) => ({ ...r, Site: "Underdog" }));
  return Papa.unparse({ fields: keep, data: rows.map((r) => keep.map((c) => r[c] ?? "")) });
}

export function loadHistory(text: string): Pick[] {
  const res = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  const seen = new Set<string>();
  const out: Pick[] = [];
  for (const r of res.data) {
    const pick = parseFloat(r["Pick Number"]);
    if (!Number.isFinite(pick) || !r.Appearance || !r["Draft Entry"]) continue;
    const k = `${r["Draft Entry"]}|${pick}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ pickedAt: r["Picked At"] ?? "", pick, appearance: r.Appearance, name: `${r["First Name"] ?? ""} ${r["Last Name"] ?? ""}`.trim(),
      team: r.Team ?? "", position: r.Position ?? "", entry: r["Draft Entry"], tournament: r["Tournament Title"] ?? "",
      site: r.Site || "Underdog", pid: r.Appearance });
  }
  return out;
}

export function completedOnly(h: Pick[]): Pick[] {
  const n = new Map<string, number>();
  h.forEach((p) => n.set(p.entry, (n.get(p.entry) ?? 0) + 1));
  return h.filter((p) => n.get(p.entry)! >= ROUNDS);
}

/** Rankings -> id, name, pos, team, adp in ADP order (players without an ADP keep file order, last). */
export function loadAdp(rows: Ranking[]): AdpPlayer[] {
  const out = rows.map((r) => ({ id: r.id, name: `${r.first} ${r.last}`.trim(), pos: r.pos, team: ABBR[r.team ?? ""] ?? "", adp: r.adp }));
  return out.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => (a.adp ?? 1e9) - (b.adp ?? 1e9) || i - j).map(([r]) => r);
}

/** Set each pick's pid to the rankings id (= 'Appearance'); fall back to a unique name match for ids not in the file. */
export function assignIds(hist: Pick[], adp: AdpPlayer[]): Pick[] {
  const ids = new Set(adp.map((a) => a.id));
  const count = new Map<string, number>();
  const keys = adp.map((a) => matchKey(a.name));
  keys.forEach((k) => count.set(k, (count.get(k) ?? 0) + 1));
  const byName = new Map<string, string>();
  adp.forEach((a, i) => { if (count.get(keys[i]) === 1) byName.set(keys[i], a.id); });
  return hist.map((p) => ({ ...p, pid: ids.has(p.appearance) ? p.appearance : byName.get(matchKey(p.name)) ?? p.appearance }));
}

export const entriesOf = (hist: Pick[]) => [...new Set(hist.map((p) => p.entry))];

export function entriesByPlayer(hist: Pick[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const p of hist) { if (!m.has(p.pid)) m.set(p.pid, new Set()); m.get(p.pid)!.add(p.entry); }
  return m;
}

/** Draft entries that have ALL selected players. */
export function teamsWith(hist: Pick[], selected: string[]): string[] {
  const by = entriesByPlayer(hist);
  let ents = new Set(entriesOf(hist));
  for (const pid of selected) { const s = by.get(pid) ?? new Set(); ents = new Set([...ents].filter((e) => s.has(e))); }
  return [...ents].sort();
}

export function snakePosition(i: number): [number, number] {
  const row = Math.floor(i / N_COLS), k = i % N_COLS;
  return [row, row % 2 === 0 ? k : N_COLS - 1 - k];
}

export interface ExposureCell { id: string; name: string; meta: string; adp: string; pick: string; row: number; col: number;
  n: number; of: number; pct: number; fill: string; ink: string; sel: boolean }

export function boardCells(adp: AdpPlayer[], counts: Map<string, number>, nTeams: number, selected: string[]): ExposureCell[] {
  return adp.slice(0, N_COLS * N_ROWS).map((p, i) => {
    const [row, col] = snakePosition(i);
    const n = counts.get(p.id) ?? 0;
    const pct = nTeams ? (100 * n) / nTeams : 0;
    let fill = "", ink = "";
    if (n) { const b = BINS.find(([hi]) => pct <= hi) ?? BINS[BINS.length - 1]; fill = b[1]; ink = b[2]; }
    return { id: p.id, name: p.name, meta: `${p.pos} ${p.team}`.trim(), adp: p.adp == null ? "-" : p.adp.toFixed(1),
      pick: `${row + 1}.${String((i % N_COLS) + 1).padStart(2, "0")}`, row: row + 1, col: col + 1, n, of: nTeams,
      pct: Math.round(pct), fill, ink, sel: selected.includes(p.id) };
  });
}

// ----------------------------------------------------------------- dates (browser time zone)
export const fmtDate = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "?");
export const fmtShort = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "?");
const minTime = (g: Pick[]): Date | null => {
  const t = g.map((p) => Date.parse(p.pickedAt)).filter(Number.isFinite);
  return t.length ? new Date(Math.min(...t)) : null;
};

/** One column per team (newest first), one row per round. */
export function rosters(hist: Pick[], entries: string[]): { cols: string[]; rows: string[][] } {
  const set = new Set(entries);
  const groups = new Map<string, Pick[]>();
  for (const p of hist) if (set.has(p.entry)) { if (!groups.has(p.entry)) groups.set(p.entry, []); groups.get(p.entry)!.push(p); }
  const list = [...groups.values()].map((g) => g.sort((a, b) => a.pick - b.pick));
  list.sort((a, b) => (minTime(b)?.getTime() ?? -Infinity) - (minTime(a)?.getTime() ?? -Infinity));
  const seen: Record<string, number> = {}, cols: string[] = [], data: string[][] = [];
  for (const g of list) {
    let label = `${fmtShort(minTime(g))} · slot ${g[0].pick}`;
    seen[label] = (seen[label] ?? 0) + 1;
    if (seen[label] > 1) label += ` (${seen[label]})`;
    cols.push(label); data.push(g.map((p) => p.name));
  }
  const n = Math.max(0, ...data.map((c) => c.length));
  return { cols, rows: Array.from({ length: n }, (_, r) => data.map((c) => c[r] ?? "")) };
}

// ----------------------------------------------------------------- team lookup
export const POS_ORDER = ["P", "IF", "OF"];
const FALLBACK_POS: Record<string, string> = { SP: "P", RP: "P", P: "P", LF: "OF", CF: "OF", RF: "OF", OF: "OF" };

/** Add per-pick pos (P / IF / OF), current adp and diff (pick minus ADP; positive = taken later than ADP). */
export function enrich(hist: Pick[], adp: AdpPlayer[]): Pick[] {
  const info = new Map<string, AdpPlayer>();
  adp.forEach((a) => { if (!info.has(a.id)) info.set(a.id, a); });
  return hist.map((p) => {
    const a = info.get(p.pid);
    const pos = a && POS_ORDER.includes(a.pos) ? a.pos : FALLBACK_POS[p.position] ?? "IF";
    const adpv = a?.adp ?? null;
    return { ...p, pos, adp: adpv, diff: adpv == null ? null : p.pick - adpv };
  });
}

/** {MLB team: hitters} for every team with 2+ hitters on this roster, biggest first. */
export function hitterStacks(picks: Pick[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const p of picks) if (p.pos !== "P" && p.team) counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
  return Object.fromEntries([...counts].filter(([, n]) => n >= 2).sort((a, b) => a[0].localeCompare(b[0])).sort((a, b) => b[1] - a[1]));
}
export const stackText = (s: Record<string, number>) => Object.entries(s).map(([t, n]) => `${t}\u00d7${n}`).join(", ");

export interface TeamSummary { entry: string; when: Date | null; site: string; tournament: string; slot: number; adpDiff: number;
  stacks: Record<string, number>; stackTxt: string; firstPicks: string; date: string }

/** One row per drafted team, newest first. */
export function teamSummary(enriched: Pick[]): TeamSummary[] {
  const groups = new Map<string, Pick[]>();
  for (const p of enriched) { if (!groups.has(p.entry)) groups.set(p.entry, []); groups.get(p.entry)!.push(p); }
  const rows = [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([entry, g0]) => {
    const g = [...g0].sort((a, b) => a.pick - b.pick);
    const stacks = hitterStacks(g);
    const when = minTime(g);
    return { entry, when, site: g[0].site, tournament: g.find((p) => p.tournament)?.tournament ?? "", slot: g[0].pick,
      adpDiff: g.reduce((a, p) => a + (p.diff ?? 0), 0), stacks, stackTxt: stackText(stacks),
      firstPicks: g.slice(0, 3).map((p) => p.name).join(", "), date: fmtDate(when) };
  });
  return rows.sort((a, b) => (b.when?.getTime() ?? -Infinity) - (a.when?.getTime() ?? -Infinity));
}

export interface TeamFilter { include: string[]; exclude: string[]; sites: string[]; tournaments: string[]; slots: number[];
  stackTeams: string[]; stackMin: number }

/** Teams with ALL `include` players, NONE of `exclude`, in the chosen sites / tournaments / slots, and a stack for EVERY stack team. */
export function filterTeams(enriched: Pick[], summary: TeamSummary[], f: TeamFilter): TeamSummary[] {
  const by = entriesByPlayer(enriched);
  return summary.filter((t) =>
    (!f.sites.length || f.sites.includes(t.site)) && (!f.tournaments.length || f.tournaments.includes(t.tournament)) &&
    (!f.slots.length || f.slots.includes(t.slot)) && f.stackTeams.every((x) => (t.stacks[x] ?? 0) >= f.stackMin) &&
    f.include.every((pid) => by.get(pid)?.has(t.entry)) && !f.exclude.some((pid) => by.get(pid)?.has(t.entry)));
}

export type SortField = "Date" | "ADP +/-" | "Draft slot";
export const SORT_FIELDS: SortField[] = ["Date", "ADP +/-", "Draft slot"];

export function sortTeams(found: TeamSummary[], by: SortField, asc: boolean): TeamSummary[] {
  const dir = asc ? 1 : -1;
  const val = (t: TeamSummary) => (by === "Date" ? t.when?.getTime() ?? -Infinity : by === "ADP +/-" ? t.adpDiff : t.slot);
  return [...found].sort((a, b) => (b.when?.getTime() ?? -Infinity) - (a.when?.getTime() ?? -Infinity)) // ties: newest first
    .sort((a, b) => (val(a) - val(b)) * dir);
}

/** Click on a sort box: off -> first direction -> other direction. Draft slot starts ascending, the others descending. */
export function nextSort(current: { field: SortField; asc: boolean } | null, field: SortField) {
  const first = field === "Draft slot";
  if (current?.field === field) return { field, asc: current.asc === first ? !first : first };
  return { field, asc: first };
}

export const signed = (x: number) => (Math.abs(x) >= 0.05 ? (x > 0 ? "+" : "") + x.toFixed(1).replace(".0", "") : "0");

export function slotCounts(hist: Pick[], nSlots = 12): number[] {
  const first = new Map<string, number>();
  for (const p of hist) first.set(p.entry, Math.min(first.get(p.entry) ?? Infinity, p.pick));
  const vals = [...first.values()];
  const n = vals.length ? Math.max(nSlots, ...vals) : nSlots;
  const out = new Array(n).fill(0);
  vals.forEach((v) => { if (v >= 1 && v <= n) out[v - 1]++; });
  return out;
}
