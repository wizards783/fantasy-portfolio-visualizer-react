import { useMemo } from "react";
import { Plot } from "../components/Plot";
import { Checkbox, Expander, Info, MultiSelect, Note, NumberInput, Segmented, SingleSelect, Slider, Table, f0, f1, f2, f3, fSigned0, type Col } from "../components/ui";
import { CAP, MEASURES, PAR_BINS, POSITIONS, POS_COLORS, buildBoard, fitCurve, gridCells, replacementLevels, valueTable, type BoardRow, type ValueRow } from "../lib/board";
import { useProjections, useRanks } from "../lib/hooks";
import { usePersisted } from "../lib/store";

export function DraftBoard() {
  const { ranks } = useRanks();
  const h = useProjections("H"), p = useProjections("P");
  const [minPa, setMinPa] = usePersisted("d:minpa", 100);
  const [minIp, setMinIp] = usePersisted("d:minip", 30);
  const [posSel, setPosSel] = usePersisted<string[]>("d:pos", []);
  const [teams, setTeams] = usePersisted("d:teams", 12);
  const [view, setView] = usePersisted<"Board" | "Value" | "Positions">("d:view", "Board");
  const [k, setK] = usePersisted("d:k", 5);

  const board = useMemo(() => (ranks && h.rows && p.rows ? buildBoard(h.rows, p.rows, ranks, minPa, minIp) : []), [ranks, h.rows, p.rows, minPa, minIp]);
  const value = useMemo(() => valueTable(board, k), [board, k]);

  if (h.error || p.error) return <Info kind="error">{h.error ?? p.error}</Info>;
  if (!ranks || !h.rows || !p.rows) return <Info>Loading…</Info>;
  const nReal = board.filter((r) => r.adp < CAP).length;
  const nNoProj = board.filter((r) => r.match === "no projection").length;
  const nFuzzy = board.filter((r) => r.match === "fuzzy").length;
  const shown = posSel.length ? board.filter((r) => posSel.includes(r.pos)) : board;

  return <>
    <Note>Projected points are OOPSY. ADP and position come from the Underdog rankings file; players with no ADP are treated as ADP 240.</Note>
    <div className="row">
      <NumberInput label="Min PA (hitters without an ADP)" min={0} max={700} step={10} value={minPa} onChange={setMinPa} />
      <NumberInput label="Min IP (pitchers without an ADP)" min={0} max={250} step={5} value={minIp} onChange={setMinIp} />
      <MultiSelect label="Position" options={POSITIONS} value={posSel} onChange={setPosSel} placeholder="All positions" />
      <NumberInput label="Teams in the draft" min={2} max={20} value={teams} onChange={(v) => setTeams(Math.round(v))} help="Columns on the board; also used for draft rounds." />
    </div>
    {!board.length ? <Info kind="warn">Nothing to show.</Info> : <>
      <Note>{nReal} players have an ADP; {board.length - nReal} more projected players are undrafted (ADP 240). {nNoProj} ADP players have no OOPSY projection
        {nFuzzy ? `; ${nFuzzy} names matched by close spelling.` : "."}</Note>
      <Segmented options={["Board", "Value", "Positions"]} value={view} onChange={setView} />
      {view === "Board" && <BoardView board={board} shown={shown} value={value} k={k} setK={setK} teams={teams} posSel={posSel} />}
      {view === "Value" && <ValueView value={value} k={k} setK={setK} />}
      {view === "Positions" && <PositionsView board={board} k={k} setK={setK} teams={teams} />}
    </>}
  </>;
}

const KSlider = ({ k, setK }: { k: number; setK: (v: number) => void }) =>
  <Slider label="Replacement level = average of the top K undrafted players at the position" min={1} max={20} value={k} onChange={setK} />;

// ----------------------------------------------------------------- board
function BoardView({ board, shown, value, k, setK, teams, posSel }: { board: BoardRow[]; shown: BoardRow[]; value: ReturnType<typeof valueTable>;
  k: number; setK: (v: number) => void; teams: number; posSel: string[] }) {
  const [q, setQ] = usePersisted("d:q", "");
  const [onlyProj, setOnlyProj] = usePersisted("d:onlyproj", false);
  const par = useMemo(() => new Map(value.rows.map((r) => [r.id, r])), [value]);
  const t = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return shown.filter((r) => r.adp < CAP && (!ql || r.name.toLowerCase().includes(ql) || r.team.toLowerCase() === ql) && (!onlyProj || r.ud != null));
  }, [shown, q, onlyProj]);
  const drafted = useMemo(() => board.filter((r) => r.adp < CAP).map((r) => ({ ...r, par: par.get(r.id)?.par ?? null })), [board, par]);
  const cells = useMemo(() => gridCells(drafted, teams, new Set(t.map((r) => r.id))), [drafted, teams, t]);
  const rows = t.map((r) => ({ ...r, par: par.get(r.id)?.par ?? null, parGap: par.get(r.id)?.parGap ?? null }));
  const cols: Col<(typeof rows)[number]>[] = [
    { key: "adp", label: "ADP", get: (r) => r.adp, fmt: f1 }, { key: "name", label: "Player", get: (r) => r.name }, { key: "team", label: "Team", get: (r) => r.team },
    { key: "pos", label: "Pos", get: (r) => r.pos }, { key: "pr", label: "Pos rank (ADP)", get: (r) => r.posRank, sortable: false },
    { key: "ud", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
    { key: "pa", label: "UD Pts/PA", get: (r) => (r.kind === "Hitter" ? r.rate : null), fmt: f3 },
    { key: "g", label: "UD Pts/G", get: (r) => (r.kind === "Pitcher" ? r.rate : null), fmt: f2 },
    { key: "ppr", label: "Pos rank (proj)", get: (r) => r.projPosRank, fmt: f0 }, { key: "par", label: "Pts over repl.", get: (r) => r.par, fmt: f0 },
    { key: "pg", label: "Value (places)", get: (r) => r.parGap, fmt: fSigned0 },
  ];
  const und = shown.filter((r) => r.adp >= CAP && r.ud != null);
  const posList = posSel.length ? posSel : POSITIONS;
  return <>
    <div className="row">
      <div style={{ flex: 3 }}><label className="field"><span className="flabel">Search player or team</span>
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
      <div style={{ flex: 1, alignSelf: "end" }}><Checkbox label="Only with a projection" checked={onlyProj} onChange={setOnlyProj} /></div>
    </div>
    <KSlider k={k} setK={setK} />
    <div className="legend"><span>Points over replacement:</span>{PAR_BINS.map(([, fill, , label]) =>
      <span key={label}><i className="sw" style={{ background: fill }} />{label}</span>)}</div>
    <div className="gridwrap"><div className="board" style={{ gridTemplateColumns: `repeat(${teams}, minmax(94px, 1fr))`, minWidth: teams * 96 }}>
      {cells.map((c) => <div key={c.pick} className={"cell" + (c.dim ? " dim" : "")} style={{ gridRow: c.row, gridColumn: c.col, background: c.fill || undefined, color: c.ink || undefined }}
        title={[`${c.name} (${c.meta})`, `Pick ${c.pick} · ADP ${c.adp}`, `${c.pts} ${c.rate}`.trim(), c.par ? `${c.par} over replacement` : ""].filter(Boolean).join("\n")}>
        <div className="top"><span>{c.pick}</span><span>ADP {c.adp}</span></div>
        <div className="name">{c.name}</div><div>{c.meta}</div>
        <div className="stat"><span>{c.pts}</span><span>{c.rate}</span></div>
        {c.par && <div className="par">PAR {c.par}</div>}
      </div>)}
    </div></div>
    <Note>Snake order by ADP. Hitters show points per PA, pitchers points per game. Search, position and projection filters fade the other players so everyone keeps their slot.</Note>
    <Expander title={`Sortable table (${rows.length} players)`}>
      <Table rows={rows} cols={cols} maxHeight={620} rowKey={(r) => r.id} />
      <Note>Pos rank (ADP) counts players at that position in ADP order. Value is positive when the player's projected points over replacement rank ahead of where he is being drafted.</Note>
    </Expander>
    <p><b>Top 24 projected players per position with ADP 240+ (undrafted)</b></p>
    <div className="cols" style={{ gridTemplateColumns: `repeat(${posList.length}, 1fr)` }}>
      {posList.map((pos) => {
        const g = und.filter((r) => r.pos === pos).sort((a, b) => b.ud! - a.ud!).slice(0, 24);
        return <div key={pos}><i>{pos}</i><Table rows={g} maxHeight={560} rowKey={(r) => r.id} cols={[
          { key: "n", label: "Name", get: (r) => r.name }, { key: "t", label: "Team", get: (r) => r.team }, { key: "u", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
          { key: "r", label: pos === "P" ? "UD Pts/G" : "UD Pts/PA", get: (r) => r.rate, fmt: pos === "P" ? f2 : f3 }]} /></div>;
      })}
    </div>
  </>;
}

// ----------------------------------------------------------------- value
function ValueView({ value, k, setK }: { value: ReturnType<typeof valueTable>; k: number; setK: (v: number) => void }) {
  const [measure, setMeasure] = usePersisted("d:measure", Object.keys(MEASURES)[0]);
  const [topn, setTopn] = usePersisted("d:topn", 12);
  const { rows: vt } = value;
  const m = MEASURES[measure] ?? Object.values(MEASURES)[0];
  const col = m.key as "parGap";
  const val = (r: ValueRow) => (r[col] as number | null) ?? NaN;
  const groups = useMemo(() => POSITIONS.map((pos) => ({ pos, g: vt.filter((r) => r.pos === pos) })).filter((x) => x.g.length), [vt]);
  if (!vt.length) return <><KSlider k={k} setK={setK} /><Info kind="warn">Not enough drafted players with projections to analyze.</Info></>;
  const cmp = (a: ValueRow, b: ValueRow) => (Number.isNaN(val(b)) ? -1 : Number.isNaN(val(a)) ? 1 : val(b) - val(a));
  const best = [...vt].sort(cmp).slice(0, topn), worst = [...vt].sort((a, b) => -cmp(a, b)).filter((r) => !Number.isNaN(val(r))).slice(0, topn);
  const cols: Col<ValueRow>[] = [{ key: "n", label: "Name", get: (r) => r.name }, { key: "t", label: "Team", get: (r) => r.team }, { key: "p", label: "Pos", get: (r) => r.pos },
    { key: "a", label: "ADP", get: (r) => r.adp, fmt: f1 }, { key: "pr", label: "Pos rank", get: (r) => r.posRank, sortable: false }, { key: "u", label: "UD Pts", get: (r) => r.ud, fmt: f0 },
    { key: "par", label: "Pts over repl.", get: (r) => r.par, fmt: f0 }, { key: "v", label: "Value", get: (r) => val(r), fmt: fSigned0 }];
  const label = [...vt].sort(cmp).slice(0, 5).concat(worst.slice(0, 5));
  const traces = groups.flatMap(({ pos, g }) => {
    const base = { type: "scatter", mode: "markers", name: pos, x: g.map((r) => r.adp), y: g.map((r) => r.ud), marker: { size: 8, color: POS_COLORS[pos] },
      customdata: g.map((r) => [r.name, r.posRank, val(r)]),
      hovertemplate: "<b>%{customdata[0]}</b> (%{customdata[1]})<br>ADP %{x:.1f}<br>%{y:.0f} pts<br>value %{customdata[2]:+.1f}<extra></extra>" };
    if (g.length < 6) return [base];
    const f = fitCurve(g.map((r) => r.adp), g.map((r) => r.ud!));
    const lo = Math.min(...g.map((r) => r.adp)), hi = Math.max(...g.map((r) => r.adp));
    const xs = Array.from({ length: 60 }, (_, i) => lo + ((hi - lo) * i) / 59);
    return [base, { type: "scatter", mode: "lines", x: xs, y: xs.map(f), showlegend: false, hoverinfo: "skip", line: { color: POS_COLORS[pos], dash: "dot" } }];
  });
  traces.push({ type: "scatter", mode: "text", x: label.map((r) => r.adp), y: label.map((r) => r.ud), text: label.map((r) => r.name), textposition: "top center",
    hoverinfo: "skip", showlegend: false, textfont: { size: 11 } } as never);
  return <>
    <KSlider k={k} setK={setK} />
    <div className="row"><div style={{ flex: 3 }}><SingleSelect label="Value measure" options={Object.keys(MEASURES)} value={measure} onChange={(v) => v && setMeasure(v)} /></div>
      <div style={{ flex: 1 }}><Slider label="Players per list" min={5} max={25} value={topn} onChange={setTopn} /></div></div>
    <div className="two">
      <div><p><b>Most undervalued</b> ({m.unit}, higher = better value)</p><Table rows={best} cols={cols} rowKey={(r) => r.id} initialSort={{ key: "v", desc: true }} /></div>
      <div><p><b>Most overvalued</b></p><Table rows={worst} cols={cols} rowKey={(r) => r.id} initialSort={{ key: "v", desc: false }} /></div>
    </div>
    <Note>Undervalued = projects for more than the draft slot implies (positive); overvalued = projects for less. Points over replacement compares a player with what you could get
      from the undrafted pool at his position. The ADP-curve measures compare with the typical projection at that ADP. A big gap can also mean the market knows something OOPSY does not (role, injury, playing time).</Note>
    <Plot data={traces} height={560} layout={{ title: { text: "Projected points vs ADP (dotted = typical projection at that ADP, by position)" },
      xaxis: { title: { text: "ADP" } }, yaxis: { title: { text: "Projected UD points (OOPSY)" } } }} />
  </>;
}

// ----------------------------------------------------------------- positions
function PositionsView({ board, k, setK, teams }: { board: BoardRow[]; k: number; setK: (v: number) => void; teams: number }) {
  const repl = useMemo(() => replacementLevels(board, k), [board, k]);
  const proj = board.filter((r) => r.ud != null && POSITIONS.includes(r.pos));
  const traces = POSITIONS.flatMap((pos) => {
    const g = proj.filter((r) => r.pos === pos).sort((a, b) => b.ud! - a.ud!).slice(0, 80);
    if (!g.length) return [];
    return [{ type: "scatter", mode: "lines+markers", name: pos, x: g.map((_, i) => i + 1), y: g.map((r) => r.ud), line: { color: POS_COLORS[pos] }, marker: { size: 5 },
      customdata: g.map((r) => [r.name, r.adp]),
      hovertemplate: "<b>%{customdata[0]}</b><br>%{x}th at the position<br>%{y:.0f} pts<br>ADP %{customdata[1]:.1f}<extra></extra>" }];
  });
  const shapes = POSITIONS.filter((p) => p in repl).map((p) => ({ type: "line", xref: "paper", x0: 0, x1: 1, y0: repl[p], y1: repl[p],
    line: { color: POS_COLORS[p], dash: "dash", width: 1.5 }, opacity: 0.6 }));
  const annotations = POSITIONS.filter((p) => p in repl).map((p) => ({ xref: "paper", x: 1, y: repl[p], text: `${p} replacement ${repl[p].toFixed(0)}`, showarrow: false, xanchor: "left",
    font: { color: POS_COLORS[p] } }));
  const dr = board.filter((r) => r.adp < CAP);
  const rounds = [...new Set(dr.map((r) => Math.ceil(r.adp / teams)))].sort((a, b) => a - b);
  const bars = POSITIONS.map((pos) => ({ type: "bar", name: pos, x: rounds, y: rounds.map((rd) => dr.filter((r) => r.pos === pos && Math.ceil(r.adp / teams) === rd).length),
    marker: { color: POS_COLORS[pos] } }));
  const summary = POSITIONS.map((pos) => {
    const g = board.filter((r) => r.pos === pos && r.adp < CAP && r.ud != null);
    return { pos, drafted: board.filter((r) => r.pos === pos && r.adp < CAP).length, repl: repl[pos], best: g.length ? Math.max(...g.map((r) => r.ud!)) : NaN,
      avg: g.length ? g.reduce((a, r) => a + r.ud!, 0) / g.length : NaN };
  });
  return <>
    <KSlider k={k} setK={setK} />
    <Plot data={traces} height={480} layout={{ title: { text: "Projected points by positional projection rank" }, shapes, annotations, margin: { l: 10, r: 150, t: 40, b: 10 },
      xaxis: { title: { text: "Rank by projection within position" } }, yaxis: { title: { text: "Projected UD points (OOPSY)" } } }} />
    <Note>A steeper drop means a scarcer position: the gap between the top players and replacement is bigger there.</Note>
    <Plot data={bars} height={380} layout={{ barmode: "stack", title: { text: `Positions drafted by round (${teams}-team draft)` }, xaxis: { title: { text: "Round" } }, yaxis: { title: { text: "Players" } } }} />
    <Table rows={summary} rowKey={(r) => r.pos} cols={[{ key: "p", label: "Position", get: (r) => r.pos }, { key: "d", label: "Drafted (ADP < 240)", get: (r) => r.drafted },
      { key: "r", label: "Replacement pts", get: (r) => r.repl, fmt: f0 }, { key: "b", label: "Best projection", get: (r) => r.best, fmt: f0 },
      { key: "a", label: "Avg projection, drafted", get: (r) => r.avg, fmt: f0 }]} />
  </>;
}
