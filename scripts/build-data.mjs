// Builds the static data files in public/data from the raw sources. Run: npm run data
//
// Inputs (all optional except the two FanGraphs JSON files and the rankings CSV):
//   UD_SRC  folder holding projections_hitters.json, projections_pitchers.json, underdog_rankings.csv
//           (and, as an offline fallback, data_cache/savant_*.csv + battedball_*.csv). Default: ./data-src
//   Savant percentile and batted-ball CSVs are downloaded; if the download fails the cached copy is used.
// Output: public/data/{hitters,pitchers,rankings}.json  (small, committed, served as static files)
import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";

const SRC = path.resolve(process.env.UD_SRC || "data-src");
const OUT = path.resolve("public/data");
fs.mkdirSync(OUT, { recursive: true });

const today = new Date();
const YEAR = today.getMonth() >= 10 ? today.getFullYear() : today.getFullYear() - 1; // latest completed season
const SAVANT_URL = (kind) => `https://baseballsavant.mlb.com/leaderboard/percentile-rankings?type=${kind}&year=${YEAR}&position=&team=&csv=true`;
const BATTED_URL = `https://baseballsavant.mlb.com/leaderboard/batted-ball?type=batter&year=${YEAR}&min=1&csv=true`;

const HIT_COLS = ["G", "AB", "PA", "H", "1B", "2B", "3B", "HR", "R", "RBI", "BB", "IBB", "SO", "HBP", "SF", "SH", "SB", "CS"];
const PIT_COLS = ["G", "GS", "QS", "W", "L", "SV", "IP", "H", "R", "ER", "HR", "BB", "SO", "ERA", "WHIP", "K/9", "BB/9", "K/BB", "HR/9", "FIP"];

// Savant CSV column -> label shown on the charts (same order the original app used)
const SAVANT_LABELS = {
  xwoba: "xwOBA", xba: "xBA", xslg: "xSLG", xera: "xERA", exit_velocity: "Avg Exit Velocity", brl_percent: "Barrel %",
  hard_hit_percent: "Hard-Hit %", bat_speed: "Bat Speed", squared_up_rate: "Squared-Up %", chase_percent: "Chase %",
  whiff_percent: "Whiff %", k_percent: "K %", bb_percent: "BB %", fb_velocity: "Fastball Velo",
};
const HITTER_LABELS = ["xwOBA", "xBA", "xSLG", "Avg Exit Velocity", "Barrel %", "Hard-Hit %", "Bat Speed", "Squared-Up %",
  "Chase %", "Whiff %", "K %", "BB %"];
const PITCHER_LABELS = ["xERA", "xwOBA", "xBA", "Fastball Velo", "Avg Exit Velocity", "Chase %", "Whiff %", "K %", "BB %",
  "Hard-Hit %", "Barrel %"];

const readText = (p) => fs.readFileSync(p, "utf8").replace(/^﻿/, "");
const csv = (text) => Papa.parse(text, { header: true, skipEmptyLines: true }).data;
const num = (v) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace("%", "")); return Number.isFinite(n) ? n : null; };
const r2 = (v) => (v == null ? null : Math.round(v * 1e7) / 1e7); // near-full precision keeps rank ties identical
const strip = (v) => String(v ?? "").replace(/<[^>]+>/g, "").trim();
const key = (name) => String(name).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
const flip = (n) => { n = String(n); const i = n.indexOf(","); return i >= 0 ? `${n.slice(i + 1).trim()} ${n.slice(0, i).trim()}` : n.trim(); };

async function download(url, cacheName) {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "ud-projections-static-build/1.0" }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = (await res.text()).replace(/^﻿/, "");
    if (!/player_id|^"?id"?,/m.test(text.slice(0, 400))) throw new Error("unexpected response");
    console.log(`  downloaded ${cacheName}`);
    return text;
  } catch (e) {
    const p = path.join(SRC, "data_cache", cacheName);
    if (fs.existsSync(p)) { console.warn(`  ${cacheName}: download failed (${e.message}), using cached copy`); return readText(p); }
    console.warn(`  ${cacheName}: unavailable (${e.message}); Savant columns will be empty`);
    return null;
  }
}

function savantTable(text) {
  if (!text) return [];
  return csv(text).filter((r) => r.player_name).map((r) => {
    const sv = {};
    for (const [col, label] of Object.entries(SAVANT_LABELS)) { const v = num(r[col]); if (v != null) sv[label] = v; }
    return { mlbam: num(r.player_id), key: key(flip(r.player_name)), sv };
  }).filter((r) => r.mlbam !== 999999);
}

// batted-ball leaderboard -> Pull Air percentile rank (0-100) among batters with >= 50 BBE
function pullAirTable(text) {
  if (!text) return [];
  const rows = csv(text).map((r) => ({ mlbam: num(r.id), key: key(r.name ? flip(r.name) : ""), raw: num(r.pull_air_rate), bbe: num(r.bbe) }))
    .filter((r) => r.raw != null && (r.bbe == null || r.bbe >= 50));
  const sorted = [...rows].sort((a, b) => a.raw - b.raw);
  // average-rank percentile (pandas rank(pct=True) default)
  const pct = new Map();
  for (let i = 0; i < sorted.length;) {
    let j = i; while (j + 1 < sorted.length && sorted[j + 1].raw === sorted[i].raw) j++;
    pct.set(sorted[i].raw, (((i + 1 + j + 1) / 2) / sorted.length) * 100); i = j + 1;
  }
  return rows.map((r) => ({ mlbam: r.mlbam, key: r.key, sv: { "Pull Air Rate": pct.get(r.raw) } }));
}

function attach(rows, tables, labels) {
  const byId = new Map(), byKey = new Map();
  for (const t of tables) for (const r of t) {
    if (r.mlbam != null) byId.set(r.mlbam, { ...(byId.get(r.mlbam) || {}), ...r.sv });
    byKey.set(r.key, { ...(byKey.get(r.key) || {}), ...r.sv });
  }
  for (const row of rows) {
    const a = (row.mlbam != null && byId.get(row.mlbam)) || {}, b = byKey.get(key(row.name)) || {};
    row.sv = {};
    for (const l of labels) { const v = a[l] ?? b[l]; if (v != null) row.sv[l] = Math.round(v); }
  }
}

function base(r) {
  const team = strip(r.Team);
  return { name: strip(r.PlayerName ?? r.Name), team: team && team !== "nan" && team !== "None" ? team : "N/A",
    mlbam: num(r.xMLBAMID), war: r2(num(r.WAR)) };
}

function buildHitters(rows) {
  const out = [];
  for (const r of rows) {
    const o = base(r);
    for (const c of HIT_COLS) o[c] = r2(num(r[c]));
    if (o["1B"] == null) o["1B"] = r2(o.H - o["2B"] - o["3B"] - o.HR);
    for (const c of ["IBB", "HBP", "SF", "SH", "CS", "SO"]) o[c] = o[c] ?? 0;
    if (o.name && (o.PA ?? 0) > 0) out.push(o);
  }
  return out;
}
function buildPitchers(rows) {
  const out = [];
  for (const r of rows) {
    const o = base(r);
    for (const c of PIT_COLS) o[c] = r2(num(r[c]));
    if (o.name && (o.IP ?? 0) > 0) out.push(o);
  }
  return out;
}

const readJson = (f) => JSON.parse(readText(path.join(SRC, f)));
const need = (f) => { if (!fs.existsSync(path.join(SRC, f))) throw new Error(`Missing ${path.join(SRC, f)} (set UD_SRC to the folder holding it)`); };

console.log(`Source folder: ${SRC}  ·  Savant season: ${YEAR}`);
["projections_hitters.json", "projections_pitchers.json", "underdog_rankings.csv"].forEach(need);

const [svBat, svPit, battedText] = await Promise.all([
  download(SAVANT_URL("batter"), `savant_batter_${YEAR}.csv`),
  download(SAVANT_URL("pitcher"), `savant_pitcher_${YEAR}.csv`),
  download(BATTED_URL, `battedball_batter_${YEAR}.csv`),
]);

const hitters = buildHitters(readJson("projections_hitters.json"));
const pitchers = buildPitchers(readJson("projections_pitchers.json"));
attach(hitters, [savantTable(svBat), pullAirTable(battedText)], [...HITTER_LABELS, "Pull Air Rate"]);
attach(pitchers, [savantTable(svPit)], PITCHER_LABELS);

const rankings = csv(readText(path.join(SRC, "underdog_rankings.csv"))).map((r) => ({
  id: r.id, first: r.firstName ?? "", last: r.lastName ?? "", adp: num(r.adp), pos: (r.slotName ?? "").trim().toUpperCase(),
  team: r.teamName || null, pts: num(r.projectedPoints) ?? 0,
}));

const meta = { built: new Date().toISOString(), savantYear: YEAR };
const write = (f, data) => { fs.writeFileSync(path.join(OUT, f), JSON.stringify(data)); console.log(`  wrote ${f} (${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KB)`); };
write("hitters.json", { ...meta, rows: hitters });
write("pitchers.json", { ...meta, rows: pitchers });
write("rankings.json", { ...meta, rows: rankings });
console.log(`hitters ${hitters.length}, pitchers ${pitchers.length}, rankings ${rankings.length}`);
