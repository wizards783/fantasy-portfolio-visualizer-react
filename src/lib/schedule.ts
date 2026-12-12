// Fantasy playoffs = 3 rounds x 2 weeks (Mon-Sun) from the playoff start date (2027: Aug 2 - Sep 12).
// Schedule source: https://statsapi.mlb.com/api/v1/schedule (regular season games only; CORS-enabled, so it runs in the browser).
export const API = "https://statsapi.mlb.com/api/v1";
export const N_ROUNDS = 3, WEEKS_PER_ROUND = 2;
export const DEFAULT_START = "2027-08-02";
const SKIP = new Set(["Postponed", "Cancelled"]); // a postponed game shows up again on its makeup date

export interface TeamGame { date: string; gameNo: number; team: string; opp: string; home: boolean }

// dates are ISO strings 'YYYY-MM-DD'; arithmetic is done in UTC so DST never shifts a day
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * 86400000));
export const weekday = (s: string) => (toDate(s).getUTCDay() + 6) % 7; // Monday = 0
export const snapToMonday = (s: string) => addDays(s, -weekday(s));

export interface Week { round: number; week: number; mon: string; sun: string }
export function playoffWeeks(start: string): Week[] {
  return Array.from({ length: N_ROUNDS * WEEKS_PER_ROUND }, (_, i) => {
    const mon = addDays(start, 7 * i);
    return { round: Math.floor(i / WEEKS_PER_ROUND) + 1, week: (i % WEEKS_PER_ROUND) + 1, mon, sun: addDays(mon, 6) };
  });
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function span(a: string, b: string): string {
  const [da, db] = [toDate(a), toDate(b)];
  const A = `${MON[da.getUTCMonth()]} ${da.getUTCDate()}`;
  return da.getUTCMonth() === db.getUTCMonth() ? `${A}-${db.getUTCDate()}` : `${A}-${MON[db.getUTCMonth()]} ${db.getUTCDate()}`;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function teamGames(sched: any, abbr: Record<number, string>): TeamGame[] {
  const rows: TeamGame[] = [];
  for (const day of sched.dates ?? []) for (const g of day.games ?? []) {
    if (SKIP.has(g.status?.detailedState)) continue;
    const date = g.officialDate || day.date;
    const h = g.teams.home.team.id, a = g.teams.away.team.id, n = g.gameNumber ?? 1;
    rows.push({ date, gameNo: n, team: abbr[h] ?? String(h), opp: abbr[a] ?? String(a), home: true });
    rows.push({ date, gameNo: n, team: abbr[a] ?? String(a), opp: abbr[h] ?? String(h), home: false });
  }
  return rows;
}

/** One team's games -> ['@COLx3', 'SEAx4', ...]. A new series starts when the opponent or home/away changes. */
export function seriesList(games: TeamGame[]): string[] {
  const out: string[] = [];
  let key: { opp: string; home: boolean } | null = null, n = 0;
  const flush = () => { if (key) out.push(`${key.home ? "" : "@"}${key.opp}x${n}`); };
  for (const g of [...games].sort((a, b) => a.date.localeCompare(b.date) || a.gameNo - b.gameNo)) {
    if (key && (key.opp !== g.opp || key.home !== g.home)) { flush(); n = 0; }
    key = { opp: g.opp, home: g.home }; n++;
  }
  flush();
  return out;
}

export interface PlayoffRow { team: string; sched: string[]; weeks: string[]; rounds: number[]; wk: number[][]; total: number; home: number }
export function playoffTable(games: TeamGame[], start: string): PlayoffRow[] {
  const weeks = playoffWeeks(start);
  const teams = [...new Set(games.map((g) => g.team))].sort();
  return teams.map((team) => {
    const mine = games.filter((g) => g.team === team);
    const inWeek = (w: Week) => mine.filter((g) => g.date >= w.mon && g.date <= w.sun);
    const sched: string[] = [], wk: number[][] = [], rounds: number[] = [], wstr: string[] = [];
    for (let r = 1; r <= N_ROUNDS; r++) {
      const ws = weeks.filter((w) => w.round === r);
      const rg = ws.flatMap(inWeek);
      const counts = ws.map((w) => inWeek(w).length);
      sched.push(seriesList(rg).join(", ")); wstr.push(counts.join(", ")); rounds.push(rg.length); wk.push(counts);
    }
    const all = weeks.flatMap(inWeek);
    return { team, sched, weeks: wstr, rounds, wk, total: all.length, home: all.filter((g) => g.home).length };
  });
}

const cache = new Map<string, Promise<TeamGame[]>>();
export function fetchGames(start: string, end: string): Promise<TeamGame[]> {
  const key = `${start}:${end}`;
  if (!cache.has(key)) {
    const p = (async () => {
      const t = await fetch(`${API}/teams?sportId=1&season=${start.slice(0, 4)}`);
      if (!t.ok) throw new Error(`teams: HTTP ${t.status}`);
      const abbr: Record<number, string> = {};
      for (const x of (await t.json()).teams ?? []) abbr[x.id] = x.abbreviation;
      const r = await fetch(`${API}/schedule?sportId=1&gameType=R&startDate=${start}&endDate=${end}`);
      if (!r.ok) throw new Error(`schedule: HTTP ${r.status}`);
      return teamGames(await r.json(), abbr);
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key)!;
}
