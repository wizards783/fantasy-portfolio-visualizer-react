import { useMemo } from "react";
import { Plot } from "../components/Plot";
import { SavantChart } from "../components/SavantChart";
import { Checkbox, Expander, Info, Metric, MultiSelect, NumberInput, Note, Segmented, SingleSelect, Slider, Table, f0, f1, f2, f3,
  type Col } from "../components/ui";
import { useProjections, useRanks, useWeights } from "../lib/hooks";
import { H_LABELS, H_SAVANT, P_LABELS, P_SAVANT, P_DEFAULT_WEIGHTS, H_DEFAULT_WEIGHTS, breakdown, hitterRatePercentiles,
  pitcherRatePercentiles, withRanks, type Kind, type Ranked, type Weights } from "../lib/projections";
import { usePersisted } from "../lib/store";
import { pctRank } from "../lib/util";

const TEAM_PALETTE = ["#4c78a8", "#f58518", "#54a24b", "#e45756", "#72b7b2", "#eeca3b", "#b279a2", "#ff9da6", "#9d755d", "#bab0ac"];

/** Batters / Pitchers page: sidebar filters + Leaderboard / Lookup / Compare (/ Teams for hitters). */
export function PlayersTab({ kind }: { kind: Kind }) {
  const H = kind === "Hitter";
  const k = H ? "h" : "p";
  const noun = H ? "hitters" : "pitchers", Noun = H ? "Hitters" : "Pitchers";
  const volName = H ? "PA" : "IP";
  const rateName = H ? "UD Pts/PA" : "UD Pts/G";
  const labels = H ? H_LABELS : P_LABELS;
  const defaults = H ? H_DEFAULT_WEIGHTS : P_DEFAULT_WEIGHTS;

  const [topn, setTopn] = usePersisted(`${k}:topn`, H ? 250 : 200);
  const [rankBy, setRankBy] = usePersisted<"WAR" | "UD Pts">(`${k}:rankby`, "UD Pts");
  const [minVol, setMinVol] = usePersisted(`${k}:minvol`, H ? 100 : 30);
  const [teamsSel, setTeamsSel] = usePersisted<string[]>(`${k}:teams`, []);
  const [posSel, setPosSel] = usePersisted<string[]>(`${k}:pos`, []);
  const [adpOnly, setAdpOnly] = usePersisted(`${k}:adponly`, false);
  const [weights, setWeights] = useWeights(H ? "H" : "P");
  const [tab, setTab] = usePersisted<string>(`${k}:tab`, "Leaderboard");

  const res = useProjections(H ? "H" : "P", { topN: topn, rankBy });
  const { ranks } = useRanks();
  const hasAdp = ranks != null;
  const all = res.rows;

  const pool = useMemo(() => withRanks((all ?? []).filter((r) => r.vol >= minVol)), [all, minVol]);
  const view = useMemo(() => pool.filter((r) => (!teamsSel.length || teamsSel.includes(r.team)) && (!posSel.length || posSel.includes(r.pos))
    && (!adpOnly || r.adp < 240)), [pool, teamsSel, posSel, adpOnly]);
  const allTeams = useMemo(() => [...new Set((all ?? []).map((r) => r.team))].sort(), [all]);
  const maxVol = Math.max(10, ...(all ?? []).map((r) => r.vol));

  // percentiles over the pool, aligned with pool rows
  const rates = useMemo(() => {
    if (H) {
      const radar = hitterRatePercentiles(pool, ["HR", "SB", "BB", "R", "RBI", "H", "2B", "3B"], true);
      const lookup: Record<string, (number | null)[]> = {};
      for (const st of ["HR", "R", "RBI", "SB", "BB"]) lookup[`${st} / PA`] = radar[`${st}/PA`];
      lookup.AVG = pctRank(pool.map((p) => (p.s.H ?? 0) / (p.s.AB || 1)));
      lookup["K%"] = radar["K%"];
      return { radar, lookup };
    }
    const r = pitcherRatePercentiles(pool);
    return { radar: r, lookup: r };
  }, [pool, H]);

  if (res.error) return <Info kind="error">{res.error}</Info>;
  if (!all) return <Info>Loading projections…</Info>;

  const sidebar = (
    <aside className="sidebar">
      <h3>{H ? "Projections" : "Pitcher projections"}</h3>
      <NumberInput label={`Top N ${noun}`} min={50} max={600} step={10} value={topn} onChange={setTopn} />
      <Segmented label="Rank by" options={["UD Pts", "WAR"]} value={rankBy} onChange={setRankBy} />
      <Note>FanGraphs OOPSY, top {all.length} by {rankBy === "WAR" ? "FanGraphs WAR" : "UD Pts"}.
        {res.savantYear ? ` Savant ${res.savantYear} percentiles.` : ""} Data refreshed {res.built?.slice(0, 10)}.
        {res.noQs ? " No QS column in the file, so QS points are not included." : ""}</Note>
      <Slider label={`Minimum ${volName}`} min={0} max={Math.floor(maxVol)} step={H ? 10 : 5} value={minVol} onChange={setMinVol} />
      <MultiSelect label="Teams (empty = all)" options={allTeams} value={teamsSel} onChange={setTeamsSel} placeholder="All teams" />
      {hasAdp && H && <MultiSelect label="Position (empty = all)" options={["OF", "IF"]} value={posSel} onChange={setPosSel} placeholder="All" />}
      {hasAdp && <Checkbox label={`Only ${noun} with an ADP`} checked={adpOnly} onChange={setAdpOnly} />}
      {!hasAdp && <Note>No ADP data loaded.</Note>}
      <Expander title="Scoring weights">
        {Object.keys(defaults).map((st) => <NumberInput key={st} label={labels[st]} step={0.5} value={weights[st] ?? 0}
          onChange={(v) => setWeights({ ...weights, [st]: v })} />)}
        <button className="btn" onClick={() => setWeights(defaults)}>Reset weights</button>
      </Expander>
    </aside>
  );

  const tabs = H ? ["Leaderboard", "Player lookup", "Compare", "Teams"] : ["Leaderboard", "Pitcher lookup", "Compare"];
  const cur = tabs.includes(tab) ? tab : tabs[0];

  return (
    <div className="layout">
      {sidebar}
      <main>
        <Note>{pool.length} {noun} with ≥ {minVol} {volName} · {view.length} after filters</Note>
        <div className="subtabs">{tabs.map((t) => <button key={t} className={t === cur ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
        {cur === "Leaderboard" && <Leaderboard view={view} H={H} hasAdp={hasAdp} k={k} rateName={rateName} volName={volName} />}
        {cur.endsWith("lookup") && <Lookup pool={pool} H={H} hasAdp={hasAdp} k={k} weights={weights} labels={labels} rates={rates.lookup}
          rateName={rateName} minVol={minVol} noun={noun} />}
        {cur === "Compare" && <Compare pool={pool} H={H} hasAdp={hasAdp} k={k} weights={weights} labels={labels} rates={rates.radar}
          rateName={rateName} volName={volName} noun={noun} />}
        {cur === "Teams" && <Teams view={view} />}
      </main>
    </div>
  );
}

// ----------------------------------------------------------------- leaderboard
function Leaderboard({ view, H, hasAdp, k, rateName, volName }: { view: Ranked[]; H: boolean; hasAdp: boolean; k: string; rateName: string; volName: string }) {
  const [metric, setMetric] = usePersisted<string>(`${k}:metric`, "UD Pts");
  const [topN, setTopN] = usePersisted(`${k}:lbtop`, 25);
  const [order, setOrder] = usePersisted<"Projection" | "ADP">(`${k}:order`, "Projection");
  const m = metric === "UD Pts" ? "ud" : "rate";
  const max = Math.min(100, Math.max(5, view.length));
  const n = Math.min(topN, max);
  const byAdp = hasAdp && order === "ADP";
  const top = useMemo(() => [...view].sort((a, b) => (byAdp ? a.adp - b.adp || b[m] - a[m] : b[m] - a[m])).slice(0, n), [view, byAdp, m, n]);
  const teams = [...new Set(top.map((t) => t.team))];
  const data = teams.map((tm, i) => {
    const rows = top.filter((t) => t.team === tm);
    return { type: "bar", orientation: "h", name: tm, x: rows.map((r) => r[m]), y: rows.map((r) => r.label), marker: { color: TEAM_PALETTE[i % 10] },
      customdata: rows.map((r) => [r.vol, r.ud, r.rate]),
      hovertemplate: `%{y}<br>${metric}: %{x:${m === "ud" ? ".0f" : H ? ".3f" : ".2f"}}<br>${volName}: %{customdata[0]:.0f}<extra>${tm}</extra>` };
  });
  const cols: Col<Ranked>[] = [
    { key: "name", label: "Name", get: (r) => r.name }, { key: "team", label: "Team", get: (r) => r.team },
    ...(hasAdp ? [{ key: "pos", label: "Pos", get: (r: Ranked) => r.pos }, { key: "adp", label: "ADP", get: (r: Ranked) => r.adp, fmt: f1 }] : []),
    { key: "vol", label: volName, get: (r) => r.vol, fmt: f0 }, { key: "ud", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
    { key: "rate", label: rateName, get: (r) => r.rate, fmt: H ? f3 : f2 },
    { key: "udRank", label: "UD Pts rank", get: (r) => r.udRank }, { key: "rateRank", label: `${rateName} rank`, get: (r) => r.rateRank },
  ];
  return <>
    <div className="row">
      <Segmented label="Metric" options={["UD Pts", rateName]} value={metric === "UD Pts" ? "UD Pts" : rateName} onChange={(v) => setMetric(v)} />
      <div style={{ flex: 1 }}><Slider label="Top N" min={5} max={max} value={n} onChange={setTopN} /></div>
      {hasAdp && <Segmented label="Order by" options={["Projection", "ADP"]} value={order} onChange={setOrder} />}
    </div>
    <Plot data={data} height={Math.max(350, 22 * top.length + 120)} layout={{ barmode: "stack", showlegend: true, legend: { title: { text: "Team" } },
      yaxis: { autorange: "reversed", categoryorder: "array", categoryarray: top.map((t) => t.label), title: { text: "" } },
      xaxis: { title: { text: metric === "UD Pts" ? "UD Pts" : rateName } } }} />
    <Table rows={top} cols={cols} rowKey={(r) => r.label} />
  </>;
}

// ----------------------------------------------------------------- lookup
function BreakdownChart({ p, weights, labels, height }: { p: Ranked; weights: Weights; labels: Record<string, string>; height: number }) {
  const { pts, cnt } = breakdown(p, weights, labels);
  const keys = Object.keys(pts).filter((x) => Math.abs(pts[x]) > 1e-9).sort((a, b) => pts[a] - pts[b]);
  const vals = keys.map((x) => pts[x]);
  const big = Math.max(...vals.map(Math.abs), 1);
  const lo = Math.min(...vals) < 0 ? Math.min(...vals) - 0.35 * big : 0, hi = Math.max(0, ...vals) + 0.3 * big;
  return <>
    <Plot height={height} data={[{ type: "bar", orientation: "h", x: vals, y: keys, cliponaxis: false,
      marker: { color: keys.map((x) => (x.startsWith("Other") ? "#c0392b" : "#2e86de")) },
      text: keys.map((x) => (x in cnt ? `${pts[x].toFixed(0)} (${cnt[x].toFixed(0)})` : pts[x].toFixed(0))), textposition: "outside",
      hovertext: keys.map((x) => (x in cnt ? `${x}: ${cnt[x].toFixed(0)}` : `${x}: ${pts[x].toFixed(0)} pts`)), hoverinfo: "text" }]}
      layout={{ title: { text: "Points breakdown — pts (count)" }, xaxis: { range: [lo, hi] }, margin: { l: 10, r: 40, t: 40, b: 10 } }} />
    {Math.abs(pts["Other / unexplained"]) > 1 && <Note>'Other / unexplained' is non-trivial: the scoring weights do not account for all of the UD Pts.</Note>}
  </>;
}

function Lookup({ pool, H, hasAdp, k, weights, labels, rates, rateName, minVol, noun }: {
  pool: Ranked[]; H: boolean; hasAdp: boolean; k: string; weights: Weights; labels: Record<string, string>;
  rates: Record<string, (number | null)[]>; rateName: string; minVol: number; noun: string;
}) {
  const [pick, setPick] = usePersisted<string | null>(`${k}:pick`, null);
  const opts = useMemo(() => pool.map((r) => r.label).sort(), [pool]);
  if (!pool.length) return <Info kind="warn">No {noun} match the current filter.</Info>;
  const idx = pick ? pool.findIndex((r) => r.label === pick) : -1;
  const p = idx >= 0 ? pool[idx] : null;
  const savant = H ? H_SAVANT : P_SAVANT;
  const pcts: Record<string, number | null> = {};
  if (p) {
    pcts["UD Pts"] = p.udPct; pcts[rateName] = p.ratePct;
    for (const [name, arr] of Object.entries(rates)) pcts[name] = arr[idx];
    for (const key of Object.keys(pcts)) if (pcts[key] == null || Number.isNaN(pcts[key])) delete pcts[key];
  }
  const sv: Record<string, number | null> = {};
  if (p) for (const l of savant) sv[l] = p.sv[l] ?? null;
  const full = p ? [["Name", p.name], ["Team", p.team], ["Pos", p.pos], ["ADP", p.adp < 240 ? p.adp.toFixed(1) : "none (240)"], ["WAR", p.war?.toFixed(1) ?? ""],
    ...Object.entries(p.s).filter(([, v]) => v != null).map(([key, v]) => [key, (v as number).toFixed(Math.abs(v as number) < 10 ? 3 : 1)]),
    ["UD Pts", p.ud.toFixed(1)], [rateName, p.rate.toFixed(3)], ["UD Pts pctile", p.udPct.toFixed(1)], [`${rateName} pctile`, p.ratePct.toFixed(1)]] : [];
  return <>
    <SingleSelect label={`Search ${H ? "player" : "pitcher"} (type to filter)`} options={opts} value={pick} onChange={setPick} placeholder="Start typing a name…" />
    {p && <>
      <div className="metrics">
        <Metric label="UD Pts" value={p.ud.toFixed(0)} sub={`#${p.udRank} of ${pool.length}`} />
        <Metric label={rateName} value={p.rate.toFixed(H ? 3 : 2)} sub={`#${p.rateRank} of ${pool.length}`} />
        <Metric label={H ? "PA" : "IP"} value={p.vol.toFixed(0)} />
        <Metric label={H ? "G" : "Starts"} value={(H ? p.s.G : p.s.GS) != null ? (H ? p.s.G! : p.s.GS!).toFixed(0) : "–"} />
        <Metric label="Team" value={p.team} />
        {hasAdp && <Metric label="ADP" value={p.adp < 240 ? p.adp.toFixed(1) : "none (240)"} />}
        {hasAdp && H && <Metric label="Position" value={p.pos} />}
      </div>
      <div className="two">
        <div><BreakdownChart p={p} weights={weights} labels={labels} height={H ? 460 : 360} /></div>
        <div><SavantChart pcts={pcts} title={`Percentile vs. ${pool.length} ${noun} (≥ ${minVol} ${H ? "PA" : "IP"})`} rowH={H ? 58 : 46} /></div>
      </div>
      <h3>Baseball Savant percentile rankings</h3>
      {Object.values(sv).every((v) => v == null) && <Note>No Savant data for this {H ? "player" : "pitcher"} (not qualified).</Note>}
      <SavantChart pcts={sv} title={H ? "Batting" : "Pitching"} rowH={46} />
      <Expander title="Full projection line">
        <Table rows={full} cols={[{ key: "k", label: "Stat", get: (r) => r[0], sortable: false }, { key: "v", label: "Value", get: (r) => r[1], sortable: false }]} />
      </Expander>
    </>}
  </>;
}

// ----------------------------------------------------------------- compare
function Compare({ pool, H, hasAdp, k, weights, labels, rates, rateName, volName, noun }: {
  pool: Ranked[]; H: boolean; hasAdp: boolean; k: string; weights: Weights; labels: Record<string, string>;
  rates: Record<string, (number | null)[]>; rateName: string; volName: string; noun: string;
}) {
  const [picks, setPicks] = usePersisted<string[]>(`${k}:picks`, []);
  const opts = useMemo(() => pool.map((r) => r.label).sort(), [pool]);
  const sel = picks.map((l) => pool.findIndex((r) => r.label === l)).filter((i) => i >= 0);
  const savant = H ? H_SAVANT : P_SAVANT;
  let body = <Info>Select at least two {noun} to compare.</Info>;
  if (sel.length >= 2) {
    const rows = sel.map((i) => pool[i]);
    const bds = rows.map((r) => breakdown(r, weights, labels));
    const comps = [...new Set(bds.flatMap((b) => Object.keys(b.pts)))].filter((c) => bds.some((b) => Math.abs(b.pts[c] ?? 0) > 1e-9));
    const bar = rows.map((r, j) => ({ type: "bar", name: r.label, x: comps, y: comps.map((c) => bds[j].pts[c] ?? 0),
      customdata: comps.map((c) => (c in bds[j].cnt ? bds[j].cnt[c].toFixed(0) : `${(bds[j].pts[c] ?? 0).toFixed(0)} pts`)),
      hovertemplate: "%{x}: %{customdata}<extra>%{fullData.name}</extra>" }));
    const cats = [...Object.keys(rates), rateName];
    const radar = rows.map((r, j) => {
      const vals = [...Object.values(rates).map((a) => a[sel[j]] ?? 0), r.ratePct];
      return { type: "scatterpolar", name: r.label, fill: "toself", opacity: 0.55, r: [...vals, vals[0]], theta: [...cats, cats[0]] };
    });
    const cols: Col<Ranked>[] = [{ key: "label", label: "Player", get: (r) => r.label },
      ...(hasAdp ? [...(H ? [{ key: "pos", label: "Pos", get: (r: Ranked) => r.pos }] : []), { key: "adp", label: "ADP", get: (r: Ranked) => r.adp, fmt: f1 }] : []),
      { key: "vol", label: volName, get: (r) => r.vol, fmt: f0 }, { key: "ud", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
      { key: "rate", label: rateName, get: (r) => r.rate, fmt: H ? f3 : f2 }, { key: "udRank", label: "UD Pts rank", get: (r) => r.udRank },
      { key: "rateRank", label: `${rateName} rank`, get: (r) => r.rateRank }];
    body = <>
      <Plot data={bar} height={420} layout={{ barmode: "group", title: { text: "Points breakdown" } }} />
      <Plot data={radar} height={500} layout={{ polar: { radialaxis: { range: [0, 100] } }, title: { text: H ? "Per-PA rate percentiles (vs. pool)" : "Rate percentiles (vs. pool)" } }} />
      <h3>Baseball Savant percentile rankings</h3>
      <div className="cols" style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}>
        {rows.map((r, i) => <div key={r.label}>
          <SavantChart pcts={Object.fromEntries(savant.map((l) => [l, r.sv[l] ?? null]))} title={r.name} showLabels={i === 0} rowH={46} marker={28} />
          {savant.every((l) => r.sv[l] == null) && <Note>No Savant data (not qualified).</Note>}
        </div>)}
      </div>
      <Table rows={rows} cols={cols} rowKey={(r) => r.label} />
    </>;
  }
  return <><MultiSelect label={`Pick 2–5 ${noun}`} options={opts} value={picks} onChange={setPicks} max={5} placeholder="Start typing a name…" />{body}</>;
}

// ----------------------------------------------------------------- teams (hitters)
function Teams({ view }: { view: Ranked[] }) {
  const [topK, setTopK] = usePersisted("h:topk", 9);
  const [teamPick, setTeamPick] = usePersisted<string | null>("h:teampick", null);
  const t = useMemo(() => {
    const sorted = view.filter((r) => r.team !== "N/A").sort((a, b) => b.ud - a.ud);
    const depth = new Map<string, number>();
    return sorted.map((r) => { const d = (depth.get(r.team) ?? 0) + 1; depth.set(r.team, d); return { ...r, depth: d }; }).filter((r) => r.depth <= topK);
  }, [view, topK]);
  const totals = useMemo(() => {
    const m = new Map<string, { pts: number; pa: number; n: number }>();
    for (const r of t) { const x = m.get(r.team) ?? { pts: 0, pa: 0, n: 0 }; x.pts += r.ud; x.pa += r.vol; x.n++; m.set(r.team, x); }
    return [...m].map(([team, x]) => ({ team, ...x })).sort((a, b) => b.pts - a.pts);
  }, [t]);
  const order = totals.map((x) => x.team);
  const data = Array.from({ length: topK }, (_, i) => {
    const rows = t.filter((r) => r.depth === i + 1);
    return { type: "bar", name: `Hitter ${i + 1}`, x: rows.map((r) => r.team), y: rows.map((r) => r.ud), text: rows.map((r) => r.name),
      hovertemplate: "%{text}<br>%{y:.0f} UD Pts<extra>Hitter " + (i + 1) + "</extra>" };
  });
  const detail = view.filter((r) => r.team === teamPick).sort((a, b) => b.ud - a.ud);
  return <>
    <Slider label="Count top K hitters per team" min={1} max={15} value={topK} onChange={setTopK} />
    <Plot data={data} height={520} layout={{ barmode: "stack", title: { text: `Total projected UD Pts — top ${topK} hitters per team` },
      xaxis: { categoryorder: "array", categoryarray: order }, legend: { title: { text: "Depth rank" } } }} />
    <Table rows={totals} rowKey={(r) => r.team} cols={[{ key: "team", label: "Team", get: (r) => r.team },
      { key: "pts", label: "Total UD Pts", get: (r) => r.pts, fmt: f0 }, { key: "pa", label: "Total PA", get: (r) => r.pa, fmt: f0 },
      { key: "r", label: "PA-wtd Pts/PA", get: (r) => r.pts / r.pa, fmt: f3 }, { key: "n", label: "Hitters", get: (r) => r.n }]} />
    <SingleSelect label="Team detail" options={order} value={teamPick} onChange={setTeamPick} placeholder="Pick a team…" />
    {teamPick && <Table rows={detail} rowKey={(r) => r.label} cols={[{ key: "name", label: "Name", get: (r) => r.name },
      { key: "pa", label: "PA", get: (r) => r.vol, fmt: f0 }, { key: "ud", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
      { key: "rate", label: "UD Pts/PA", get: (r) => r.rate, fmt: f3 }, { key: "rk", label: "UD Pts rank", get: (r) => r.udRank }]} />}
  </>;
}
