import { useMemo } from "react";
import { Plot } from "../components/Plot";
import { Expander, Info, Metric, MultiSelect, Note, NumberInput, Segmented, SingleSelect, Table, Tabs, f0, f1, f2, fSigned0, type Col } from "../components/ui";
import { useAnalysis, type AUser, type Analysis, type Bin, type SpikeKey } from "../lib/analysis";
import { usePersisted } from "../lib/store";

const SECTIONS = ["Advancing", "Spikes & playoffs", "Positions", "Players", "Savant signals", "High-volume users"] as const;
type Section = (typeof SECTIONS)[number];
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const signed1 = (v: number) => (v >= 0 ? "+" : "") + v.toFixed(1);
const POS_ORDER = ["P", "IF", "OF"];

export function AnalysisTab() {
  const { data, error } = useAnalysis();
  const [section, setSection] = usePersisted<Section>("a:section", "Advancing");
  if (error) return <Info kind="error">{error}</Info>;
  if (!data) return <Info>Loading…</Info>;
  const m = data.meta;
  return <>
    <div className="row">
      <Metric label="Entries" value={m.entries.toLocaleString()} sub={`${m.drafts.toLocaleString()} drafts`} />
      <Metric label="Users" value={m.users.toLocaleString()} />
      <Metric label="Avg season points" value={f0(m.avgSeason)} sub={`best-ball lineup, ${m.seasonWeeks} weeks`} />
      <Metric label="Advanced" value={pct(m.advRateObserved)} sub={`top ${m.advN} of ${m.teams} (expected ${pct(m.base)})`} />
    </div>
    <Expander title="How to read this">
      <Note>Data is every 2026 pick from last year's flagship contest (12-team, 20-round drafts). The weekly lineup is 3 P, 3 IF (1B 2B 3B SS C), 3 OF (LF CF RF DH) and the
        best remaining hitter as a flex, scored with the same UD points as the rest of this app from MLB game logs. <b>Round 1</b> is {m.round1Weeks} weeks (Mar 25 to Aug 2) and a team
        <b> advanced</b> if it finished in the top {m.advN} of its draft on Round 1 points. The contest file does not say who advanced, so this is recomputed from game logs.
        <b> Season points</b> add the {m.seasonWeeks - m.round1Weeks} weeks after Round 1 (through Sep 27) and are the better guide to what is repeatable, since advancing is partly luck.
        "vs draft avg" is a team's season points minus the average of the 12 teams in its draft.</Note>
    </Expander>
    <Tabs tabs={[...SECTIONS]} value={section} onChange={setSection} />
    {section === "Advancing" && <Advancing a={data} />}
    {section === "Spikes & playoffs" && <Spikes a={data} />}
    {section === "Positions" && <Positions a={data} />}
    {section === "Players" && <Players a={data} />}
    {section === "Savant signals" && <SavantSignals a={data} />}
    {section === "High-volume users" && <PowerUsers a={data} />}
  </>;
}

type Metric3 = "Advance rate" | "Season pts vs draft avg";
const METRICS: Metric3[] = ["Advance rate", "Season pts vs draft avg"];
function val(b: Bin, m: Metric3) { return m === "Advance rate" ? b.advRate : b.seasonRel; }

function BinChart({ bins, metric, base, title }: { bins: Bin[]; metric: Metric3; base: number; title: string }) {
  const rate = metric !== "Season pts vs draft avg";
  const y = bins.map((b) => val(b, metric));
  return <Plot height={380} data={[{ type: "bar", x: bins.map((b) => b.label), y: rate ? y.map((v) => v * 100) : y, marker: { color: "#4c78a8" },
      text: bins.map((b, i) => (rate ? `${(y[i] * 100).toFixed(1)}%` : fSigned0(y[i])) + `<br>n=${b.n.toLocaleString()}`), textposition: "outside", cliponaxis: false,
      hovertemplate: "%{x}<br>%{y:.1f}<extra></extra>" }]}
    layout={{ title: { text: title }, yaxis: { title: { text: rate ? "%" : "season points vs draft avg" }, rangemode: "tozero" }, xaxis: { type: "category" },
      shapes: rate ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: base * 100, y1: base * 100, line: { dash: "dot", color: "#9aa4b2" } }] : [] }} />;
}
const binCols = (): Col<Bin>[] => [
  { key: "label", label: "Bucket", get: (b) => b.label }, { key: "n", label: "Teams", get: (b) => b.n, fmt: (v) => v.toLocaleString() },
  { key: "adv", label: "Advanced %", get: (b) => b.advRate * 100, fmt: f1 },
  { key: "rel", label: "Season pts vs draft avg", get: (b) => b.seasonRel, fmt: fSigned0 }, { key: "pts", label: "Season pts", get: (b) => b.seasonPts, fmt: f0 },
  { key: "rd1", label: "Round 1 pts", get: (b) => b.rd1Pts, fmt: f0 },
];

function Advancing({ a }: { a: Analysis }) {
  const [key, setKey] = usePersisted("a:feat", "nP");
  const [metric, setMetric] = usePersisted<Metric3>("a:metric2", "Season pts vs draft avg");
  const f = a.features.find((x) => x.key === key) ?? a.features[0];
  return <>
    <Note>How each draft choice relates to results. The dotted line is the random rate, {pct(a.meta.base)}. Buckets under 150 teams are hidden.</Note>
    <div className="row">
      <SingleSelect label="Strategy" options={a.features.map((x) => x.key)} format={(k) => { const x = a.features.find((q) => q.key === k)!; return `${x.group}: ${x.label}`; }} value={f.key} onChange={(v) => v && setKey(v)} />
      <Segmented label="Measure" options={METRICS} value={metric} onChange={setMetric} />
    </div>
    <BinChart bins={f.bins} metric={metric} base={a.meta.base} title={f.label} />
    <Table rows={f.bins} cols={binCols()} rowKey={(b) => b.label} />
    {a.builds && a.builds.length > 0 && <>
      <h3>Most common roster builds</h3>
      <BinChart bins={a.builds.slice(0, 15)} metric={metric} base={a.meta.base} title="Top 15 builds (P/IF/OF)" />
      <Table rows={a.builds} cols={binCols()} rowKey={(b) => b.label} />
    </>}
  </>;
}

const LEVELS = ["Top 1%", "Top 5%", "Top 10%"] as const;
const PERIODS = ["Regular season", "Playoff weeks"] as const;
const POPS = ["All teams", "Advanced teams only"] as const;

function Spikes({ a }: { a: Analysis }) {
  const sp = a.spike;
  const [key, setKey] = usePersisted("a:sp:feat", "stack");
  const [lvl, setLvl] = usePersisted<(typeof LEVELS)[number]>("a:sp:lvl", "Top 5%");
  const [period, setPeriod] = usePersisted<(typeof PERIODS)[number]>("a:sp:period", "Regular season");
  const [pop, setPop] = usePersisted<(typeof POPS)[number]>("a:sp:pop", "All teams");
  const [posSel, setPosSel] = usePersisted<string[]>("a:sp:pos", []);
  const [minN, setMinN] = usePersisted("a:sp:min", 1500);
  const li = LEVELS.indexOf(lvl);
  const po = period === "Playoff weeks";
  const wKey: SpikeKey = !po ? "regW" : pop === "All teams" ? "poW" : "paW";
  const tKey: SpikeKey = !po ? "regT" : pop === "All teams" ? "poT" : "paT";
  const rKey: SpikeKey = !po ? "regR" : pop === "All teams" ? "poR" : "paR";
  const f = sp.features.find((x) => x.key === key) ?? sp.features[0];
  const bins = f.bins.filter((b) => b[wKey][li] != null && b[tKey][li] != null && b[rKey][li] != null);
  const lbl = bins.map((b) => b.label);
  const wv = bins.map((b) => b[wKey][li] as number), tv = bins.map((b) => b[tKey][li] as number), rv = bins.map((b) => b[rKey][li] as number);
  const pr = sp.predict[li];
  const players = useMemo(() => a.players.filter((p) => p.n >= minN && (!posSel.length || posSel.includes(p.pos))), [a, minN, posSel]);
  type P = (typeof players)[number];
  const W = (p: P) => p.sp[wKey][li], T = (p: P) => p.sp[tKey][li], R = (p: P) => p.sp[rKey][li];
  const prows = players.filter((p) => W(p) != null && T(p) != null && R(p) != null);
  const lf = (v: number) => v.toFixed(2);
  const diff = (v: number) => (v >= 0 ? "+" : "") + v.toFixed(2);
  type B = (typeof bins)[number];
  const bcols: Col<B>[] = [
    { key: "label", label: "Bucket", get: (b) => b.label }, { key: "n", label: "Teams", get: (b) => b.n, fmt: (v) => v.toLocaleString() },
    { key: "nAdv", label: "Advanced teams", get: (b) => b.nAdv, fmt: (v) => v.toLocaleString() },
    { key: "w", label: "Weekly spike lift", get: (b) => b[wKey][li], fmt: lf }, { key: "t", label: "Total-points lift", get: (b) => b[tKey][li], fmt: lf },
    { key: "d", label: "Extra spikes", get: (b) => b[rKey][li], fmt: diff },
  ];
  const pcols: Col<P>[] = [
    { key: "name", label: "Player", get: (p) => p.name }, { key: "pos", label: "Pos", get: (p) => p.pos }, { key: "n", label: "Drafted", get: (p) => p.n, fmt: (v) => v.toLocaleString() },
    { key: "adp", label: "Avg ADP", get: (p) => p.adp, fmt: f1 },
    { key: "w", label: "Weekly spike lift", get: (p) => W(p), fmt: lf }, { key: "t", label: "Total-points lift", get: (p) => T(p), fmt: lf },
    { key: "d", label: "Extra spikes", get: (p) => R(p), fmt: diff },
    { key: "value", label: "Over ADP (season)", get: (p) => p.value, fmt: fSigned0 },
    { key: "wm", label: "Weekly pts avg", get: (p) => p.wkMean, fmt: f1 }, { key: "ws", label: "Weekly pts sd", get: (p) => p.wkSd, fmt: f1 }, { key: "w90", label: "Weekly pts p90", get: (p) => p.wkP90, fmt: f0 },
  ];
  return <>
    <Note>Two ways to win. A <b>weekly spike</b> is a team scoring in the top x% of all teams in a single week; <b>total points</b> is finishing in the top x% over the whole period. Everything
      is a <b>lift</b>: how often it happens versus pure chance, so 1.0 is average and 2.0 is twice as often. Regular season is Round 1 ({sp.regWeeks} weeks). Playoff weeks are the {sp.playoffWeeks} weeks
      after Aug 2. For playoffs, "all teams" scores every team as if it had advanced (a much bigger sample); "advanced teams only" uses just the teams that really made it, with cut-offs set among them.</Note>
    <div className="row">
      <Segmented label="Cut-off" options={[...LEVELS]} value={lvl} onChange={setLvl} />
      <Segmented label="Period" options={[...PERIODS]} value={period} onChange={setPeriod} />
      {po && <Segmented label="Teams" options={[...POPS]} value={pop} onChange={setPop} />}
    </div>
    <h3>Which strategies create spikes, and which pile up points?</h3>
    <SingleSelect label="Strategy" options={sp.features.map((x) => x.key)} format={(k) => { const x = sp.features.find((q) => q.key === k)!; return `${x.group}: ${x.label}`; }} value={f.key} onChange={(v) => v && setKey(v)} />
    <Plot height={380} data={[{ type: "bar", name: `Weekly spike (${lvl.toLowerCase()} week)`, x: lbl, y: wv, marker: { color: "#f58518" }, text: wv.map((v) => v.toFixed(2)), textposition: "outside", cliponaxis: false },
      { type: "bar", name: `Total points (${lvl.toLowerCase()} of ${po ? "playoff weeks" : "season"})`, x: lbl, y: tv, marker: { color: "#4c78a8" }, text: tv.map((v) => v.toFixed(2)), textposition: "outside", cliponaxis: false }]}
      layout={{ title: { text: f.label }, barmode: "group", xaxis: { type: "category" }, yaxis: { title: { text: "lift (1.0 = chance)" }, rangemode: "tozero" }, legend: { orientation: "h", y: -0.2 },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 1, y1: 1, line: { dash: "dot", color: "#9aa4b2" } }] }} />
    <Plot height={320} data={[{ type: "bar", x: lbl, y: rv, marker: { color: rv.map((v) => (v >= 0 ? "#f58518" : "#4c78a8")) }, text: rv.map(diff), textposition: "outside", cliponaxis: false }]}
      layout={{ title: { text: "Extra spikes: more (or fewer) top-week hits than teams with the same total points" }, xaxis: { type: "category" }, yaxis: { title: { text: "lift vs similar-total teams" } } }} />
    <Table rows={bins} cols={bcols} rowKey={(b) => b.label} />
    <Note>The two lifts are not directly comparable: finishing top x% over a whole period is harder to reach than a top x% week, so strong builds always look steadier than weak ones. <b>Extra spikes</b> fixes that:
      it compares a build's top-week hits with other teams that scored the same total points, so a positive number means the build produces its points in bursts (suits a short playoff where one huge week can
      decide a round), and a negative number means steady production. Buckets under 150 teams (or under 100 advanced teams) are hidden.</Note>
    <h3>Do regular-season spikes predict the playoff weeks?</h3>
    <Note>Correlation across players ({pr.n} players drafted 300+ times) between how much a player lifts his teams in the regular season and in the playoff weeks. Closer to 1 means more repeatable.</Note>
    <Table rows={[
      { k: "Regular-season weekly spikes → playoff weekly spikes", all: pr.wkToWk, adv: pr.advWkToWk },
      { k: "Regular-season total points → playoff weekly spikes", all: pr.totToWk, adv: pr.advTotToWk },
      { k: "Regular-season weekly spikes → playoff total points", all: pr.wkToTot, adv: null },
      { k: "Regular-season total points → playoff total points", all: pr.totToTot, adv: null },
    ]} rowKey={(r) => r.k} cols={[{ key: "k", label: `At the ${lvl.toLowerCase()} cut-off`, get: (r) => r.k }, { key: "all", label: "Vs all teams' playoff weeks", get: (r) => r.all, fmt: f2 },
      { key: "adv", label: "Vs advanced teams only", get: (r) => r.adv, fmt: f2 }]} />
    <h3>Players: who creates spikes vs who just adds points</h3>
    <Note>Lifts are among the teams that drafted each player. They rise with ADP (good players help everything), so <b>Extra spikes</b> is the more telling column: positive means his teams
      have more huge weeks than other teams with the same total points. Weekly points avg / sd / p90 are his own regular-season weekly scores.</Note>
    <div className="row">
      <MultiSelect label="Position" options={POS_ORDER} value={posSel} onChange={setPosSel} placeholder="All positions" />
      <NumberInput label="Min times drafted" min={40} max={7811} step={250} value={minN} onChange={setMinN} />
    </div>
    <Plot height={460} data={POS_ORDER.map((q) => { const r = prows.filter((p) => p.pos === q); return { type: "scatter", mode: "markers", name: q, x: r.map((p) => T(p)), y: r.map((p) => R(p)),
        text: r.map((p) => `${p.name} (${p.pos})`), hovertemplate: "%{text}<br>total lift %{x:.2f}, extra spikes %{y:+.2f}<extra></extra>", marker: { size: 8 } }; })}
      layout={{ title: { text: "Extra spikes vs total-points lift (above zero = more bursty than steady)" }, xaxis: { title: { text: "Total-points lift" } }, yaxis: { title: { text: "Extra spikes (lift)" } },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 0, y1: 0, line: { dash: "dot", color: "#9aa4b2" } }] }} />
    <Table rows={prows} cols={pcols} rowKey={(p) => p.name + p.pos} maxHeight={700} initialSort={{ key: "d", desc: true }} />
  </>;
}

function Positions({ a }: { a: Analysis }) {
  const [pos, setPos] = usePersisted("a:pos", "IF");
  const [metric, setMetric] = usePersisted<Metric3>("a:pmetric2", "Season pts vs draft avg");
  const p = a.positions.find((x) => x.pos === pos) ?? a.positions[0];
  const rows = POS_ORDER.map((q) => a.roundPos.find((r) => r.pos === q)).filter((r): r is NonNullable<typeof r> => !!r);
  const rounds = rows[0].cells.map((c) => c.rounds);
  return <>
    <Note>Average points a pick contributed to its team's lineups over the season, by draft round and position group. Blank means too few picks.</Note>
    <Plot height={300} data={[{ type: "heatmap", x: rounds.map((r) => `R${r}`), y: rows.map((r) => r.pos), z: rows.map((r) => r.cells.map((c) => c.pts)),
      text: rows.map((r) => r.cells.map((c) => (c.pts == null ? "" : c.pts.toFixed(0)))), texttemplate: "%{text}", colorscale: "Viridis", xgap: 2, ygap: 2,
      hovertemplate: "%{y} in %{x}<br>%{z:.0f} lineup pts per pick<extra></extra>", colorbar: { title: { text: "pts" } } }]}
      layout={{ title: { text: "Lineup points per pick" }, yaxis: { autorange: "reversed", type: "category" }, xaxis: { type: "category" } }} />
    <div className="row">
      <SingleSelect label="Position" options={a.positions.map((x) => x.pos)} format={(k) => a.positions.find((q) => q.pos === k)!.label} value={p.pos} onChange={(v) => v && setPos(v)} />
      <Segmented label="Measure" options={METRICS} value={metric} onChange={setMetric} />
    </div>
    <div className="cols2">
      <div><BinChart bins={p.first} metric={metric} base={a.meta.base} title={`${p.label}: round of first pick`} /><Table rows={p.first} cols={binCols()} rowKey={(b) => b.label} /></div>
      <div><BinChart bins={p.count} metric={metric} base={a.meta.base} title={`${p.label}: how many drafted`} /><Table rows={p.count} cols={binCols()} rowKey={(b) => b.label} /></div>
    </div>
  </>;
}

function Players({ a }: { a: Analysis }) {
  const [posSel, setPosSel] = usePersisted<string[]>("a:pl:pos", []);
  const [minN, setMinN] = usePersisted("a:pl:min", 500);
  const rows = useMemo(() => a.players.filter((p) => p.n >= minN && (!posSel.length || posSel.includes(p.pos))), [a, minN, posSel]);
  const cols: Col<(typeof rows)[number]>[] = [
    { key: "name", label: "Player", get: (p) => p.name }, { key: "pos", label: "Pos", get: (p) => p.pos }, { key: "team", label: "Team", get: (p) => p.team },
    { key: "n", label: "Drafted", get: (p) => p.n, fmt: (v) => v.toLocaleString() }, { key: "adp", label: "Avg ADP", get: (p) => p.adp, fmt: f1 },
    { key: "pick", label: "Avg pick", get: (p) => p.pick, fmt: f1 },
    { key: "pts", label: "Lineup pts / team", get: (p) => p.pts, fmt: f0 }, { key: "exp", label: "Expected at ADP", get: (p) => p.exp, fmt: f0 },
    { key: "value", label: "Over ADP", get: (p) => p.value, fmt: fSigned0 }, { key: "total", label: "Season pts", get: (p) => p.total, fmt: f0 },
    { key: "adv", label: "Advance % when drafted", get: (p) => p.advRate * 100, fmt: f1 }, { key: "age", label: "Age", get: (p) => p.age, fmt: f1 },
  ];
  return <>
    <Note><b>Lineup pts / team</b> is the average points a player added to the lineups of teams that drafted him. <b>Over ADP</b> compares that with the typical player at his ADP
      (a curve fit separately for pitchers and hitters), so positive means he out-produced the price.</Note>
    <div className="row">
      <MultiSelect label="Position" options={POS_ORDER} value={posSel} onChange={setPosSel} placeholder="All positions" />
      <NumberInput label="Min times drafted" min={40} max={7811} step={100} value={minN} onChange={setMinN} />
    </div>
    <Plot height={460} data={POS_ORDER.map((q) => { const r = rows.filter((p) => p.pos === q); return { type: "scatter", mode: "markers", name: q, x: r.map((p) => p.adp), y: r.map((p) => p.pts),
      text: r.map((p) => `${p.name} (${p.pos})<br>${fSigned0(p.value)} vs expected`), hovertemplate: "%{text}<br>ADP %{x:.1f}, %{y:.0f} pts<extra></extra>", marker: { size: 7 } }; })}
      layout={{ title: { text: "Lineup points per team vs ADP" }, xaxis: { title: { text: "Average ADP" }, range: [0, 245] }, yaxis: { title: { text: "Lineup points per team" } } }} />
    <Table rows={rows} cols={cols} rowKey={(p) => p.name + p.pos} maxHeight={700} initialSort={{ key: "value", desc: true }} />
  </>;
}

function SavantSignals({ a }: { a: Analysis }) {
  const [group, setGroup] = usePersisted<"Hitters" | "Pitchers">("a:sv:g", "Hitters");
  const rows = a.savant.filter((s) => s.group === group);
  const bk = a.savantBuckets.filter((s) => s.group === group);
  return <>
    <Note>Savant percentiles are from <b>2025</b>, the season before this contest, so they are what a drafter could have known. "Over ADP" is how much a player out-produced his ADP in 2026.
      A correlation near zero means the stat was already priced in or does not carry over. Correlations are across players, so they are weak evidence at these sample sizes.</Note>
    <Segmented label="Group" options={["Hitters", "Pitchers"] as const} value={group} onChange={setGroup} />
    <Plot height={420} data={[{ type: "bar", orientation: "h", name: "Over ADP", y: rows.map((r) => r.stat), x: rows.map((r) => r.rValue), marker: { color: "#54a24b" } },
      { type: "bar", orientation: "h", name: "2026 lineup points", y: rows.map((r) => r.stat), x: rows.map((r) => r.rPts), marker: { color: "#4c78a8" } },
      { type: "bar", orientation: "h", name: "ADP (higher = drafted later)", y: rows.map((r) => r.stat), x: rows.map((r) => r.rAdp), marker: { color: "#bab0ac" } }]}
      layout={{ title: { text: "Correlation of 2025 percentile with…" }, barmode: "group", yaxis: { autorange: "reversed", type: "category" }, xaxis: { range: [-0.7, 0.7] }, legend: { orientation: "h", y: -0.15 } }} />
    <h3>Over-ADP value by percentile third</h3>
    <Table rows={bk} rowKey={(r) => r.stat} cols={[{ key: "stat", label: "Stat", get: (r) => r.stat }, { key: "n", label: "Players", get: (r) => r.n },
      { key: "low", label: "Bottom third", get: (r) => r.low, fmt: fSigned0 }, { key: "mid", label: "Middle third", get: (r) => r.mid, fmt: fSigned0 },
      { key: "high", label: "Top third", get: (r) => r.high, fmt: fSigned0 }]} />
    <Note>Values are lineup points per team versus the ADP curve. If the top third is higher than the bottom third, drafters under-weighted that stat.</Note>
  </>;
}

function PowerUsers({ a }: { a: Analysis }) {
  const P = a.power;
  const [key, setKey] = usePersisted("a:pw:feat", "firstP");
  const [minE, setMinE] = usePersisted("a:pw:min", 100);
  const f = P.features.find((x) => x.key === key) ?? P.features[0];
  const users = useMemo(() => a.users.filter((u) => u.entries >= minE), [a, minE]);
  const ucols: Col<AUser>[] = [
    { key: "user", label: "User", get: (u) => u.user }, { key: "entries", label: "Entries", get: (u) => u.entries },
    { key: "adv", label: "Advanced", get: (u) => u.adv }, { key: "advRate", label: "Adv %", get: (u) => u.advRate * 100, fmt: f1 }, { key: "advZ", label: "Adv z", get: (u) => u.advZ, fmt: f1 },
    { key: "rel", label: "Season pts vs draft avg", get: (u) => u.seasonRel, fmt: fSigned0 },
    { key: "se", label: "Early-pick surplus", get: (u) => u.surpEarly, fmt: fSigned0 }, { key: "sm", label: "Mid", get: (u) => u.surpMid, fmt: fSigned0 }, { key: "sl", label: "Late", get: (u) => u.surpLate, fmt: fSigned0 },
    { key: "sp", label: "Pitcher picks", get: (u) => u.surpP, fmt: fSigned0 }, { key: "sh", label: "Hitter picks", get: (u) => u.surpH, fmt: fSigned0 },
    { key: "nP", label: "Avg pitchers", get: (u) => u.nP, fmt: f2 }, { key: "fsp", label: "Avg 1st P rd", get: (u) => u.firstP, fmt: f1 }, { key: "st", label: "Avg stack", get: (u) => u.stack, fmt: f2 },
    { key: "rc", label: "Pick vs ADP", get: (u) => u.reach, fmt: signed1 },
  ];
  const ocols = (title: string): Col<(typeof P.over)[number]>[] => [
    { key: "name", label: title, get: (p) => p.name }, { key: "pos", label: "Pos", get: (p) => p.pos },
    { key: "ps", label: "Their share", get: (p) => p.powerShare * 100, fmt: f1 }, { key: "fs", label: "Field share", get: (p) => p.fieldShare * 100, fmt: f1 },
    { key: "v", label: "Over ADP", get: (p) => p.value, fmt: fSigned0 },
  ];
  const lbl = f.bins.map((b) => b.label);
  return <>
    <Note>"High-volume" = users with {P.cut}+ entries ({P.users} users, {P.entries.toLocaleString()} teams). Their teams advanced {pct(P.advRate)} of the time vs {pct(P.fieldAdvRate)} for everyone else,
      and their teams scored {fSigned0(P.seasonRel)} season points vs their draft average, against {fSigned0(P.fieldSeasonRel)} for everyone else.
      <b> Pick surplus</b> is the lineup points a user's picks added versus the average pick at that same overall slot, summed over the picks in each phase (early = rounds 1-6, mid = 7-14, late = 15-20).</Note>
    <div className="row">
      <Metric label="Early picks (rd 1-6)" value={`${fSigned0(P.surplus.early[0])} vs ${fSigned0(P.surplus.early[1])}`} sub="surplus per team: high-volume vs field" />
      <Metric label="Mid picks (rd 7-14)" value={`${fSigned0(P.surplus.mid[0])} vs ${fSigned0(P.surplus.mid[1])}`} />
      <Metric label="Late picks (rd 15-20)" value={`${fSigned0(P.surplus.late[0])} vs ${fSigned0(P.surplus.late[1])}`} />
    </div>
    <h3>How they draft vs the field</h3>
    <SingleSelect label="Strategy" options={P.features.map((x) => x.key)} format={(k) => P.features.find((q) => q.key === k)!.label} value={f.key} onChange={(v) => v && setKey(v)} />
    <div className="cols2">
      <Plot height={360} data={[{ type: "bar", name: `${P.cut}+ entries`, x: lbl, y: f.bins.map((b) => b.powerShare * 100) }, { type: "bar", name: "Everyone else", x: lbl, y: f.bins.map((b) => b.fieldShare * 100) }]}
        layout={{ title: { text: "Share of teams (%)" }, barmode: "group", xaxis: { type: "category" }, legend: { orientation: "h", y: -0.2 } }} />
      <Plot height={360} data={[{ type: "bar", name: `${P.cut}+ entries`, x: lbl, y: f.bins.map((b) => b.powerPts) }, { type: "bar", name: "Everyone else", x: lbl, y: f.bins.map((b) => b.fieldPts) }]}
        layout={{ title: { text: "Season pts vs draft avg, same strategy" }, barmode: "group", xaxis: { type: "category" }, legend: { orientation: "h", y: -0.2 } }} />
    </div>
    <Note>Right chart: how each group did when it used the same approach. A gap between the two bars means the high-volume users did better with the same build, so something else (player picks) is driving it.</Note>
    <div className="cols2">
      <div><p><b>Players they drafted more than the field</b></p><Table rows={P.over} cols={ocols("Player")} rowKey={(p) => p.name} maxHeight={520} /></div>
      <div><p><b>Players they drafted less than the field</b></p><Table rows={P.under} cols={ocols("Player")} rowKey={(p) => p.name} maxHeight={520} /></div>
    </div>
    <h3>All users</h3>
    <div className="row">
      <NumberInput label="Min entries" min={25} max={150} step={5} value={minE} onChange={setMinE} />
    </div>
    <Note>z scores say how far above or below luck a user is, given their entry count (random is 0; above ~3 is unlikely to be chance). "Adv" = top 2 in Round 1. Click a column header to sort.</Note>
    <Table rows={users} cols={ucols} rowKey={(u) => u.user} maxHeight={700} initialSort={{ key: "advZ", desc: true }} />
  </>;
}
