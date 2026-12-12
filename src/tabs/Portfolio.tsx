import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Plot } from "../components/Plot";
import { Checkbox, Expander, FileButton, Info, MultiSelect, Note, NumberInput, Segmented, Table, Tabs } from "../components/ui";
import { clearRankings, hasUploadedRankings, uploadRankings } from "../lib/data";
import { useRanks } from "../lib/hooks";
import { BINS, N_COLS, N_ROWS, ROUNDS, SORT_FIELDS, POS_ORDER, assignIds, boardCells, completedOnly, enrich, filterTeams, loadAdp, loadHistory,
  nextSort, parseHistory, rosters, signed, slotCounts, sortTeams, teamSummary, teamsWith, type AdpPlayer, type Pick, type SortField } from "../lib/portfolio";
import { loadText, saveText, usePersisted } from "../lib/store";

// ----------------------------------------------------------------- draft history, kept in this browser only
const HIST_KEY = "draft_history_v1";
const histSubs = new Set<() => void>();
let histCache: string | null | undefined;
const getHist = () => (histCache === undefined ? (histCache = loadText(HIST_KEY)) : histCache);
function setHist(text: string | null): string | null {
  histCache = text;
  const err = saveText(HIST_KEY, text);
  histSubs.forEach((f) => f());
  return err;
}
const useHistText = () => useSyncExternalStore((cb) => { histSubs.add(cb); return () => histSubs.delete(cb); }, getHist);

const VIEWS = ["Exposure board", "Team lookup", "Draft slot analysis"] as const;

export function Portfolio() {
  const [view, setView] = usePersisted<(typeof VIEWS)[number]>("pf:view", "Exposure board");
  const text = useHistText();
  const { rows: rankRows, error: rankErr, uploaded } = useRanks();
  const [upErr, setUpErr] = useState<string | null>(null);
  const [storeErr, setStoreErr] = useState<string | null>(null);

  const data = useMemo(() => {
    if (!text || !rankRows) return null;
    try {
      const adp = loadAdp(rankRows);
      const every = loadHistory(text);
      const hist = assignIds(completedOnly(every), adp);
      const total = new Set(every.map((p) => p.entry)).size;
      return { adp, hist, skipped: total - new Set(hist.map((p) => p.entry)).size, error: null as string | null };
    } catch (e) { return { adp: [], hist: [], skipped: 0, error: (e as Error).message }; }
  }, [text, rankRows]);

  const onHistory = (t: string, name: string) => {
    try { setUpErr(null); setStoreErr(setHist(parseHistory(t))); } catch (e) { setUpErr(`Couldn't read ${name}: ${(e as Error).message}`); }
  };

  return <>
    <h2>Portfolio</h2>
    <Segmented options={[...VIEWS]} value={view} onChange={setView} />
    <Expander title="Draft history file" open={!text}>
      <div className="row">
        <FileButton label="Upload your Underdog draft history CSV" accept=".csv" onFile={onHistory} />
        {text && <button className="btn" onClick={() => { setHist(null); setStoreErr(null); }}>Remove saved drafts</button>}
      </div>
      <Note>Saved in this browser only (localStorage), so it is still here after a refresh. It is never uploaded anywhere. A new upload replaces it.</Note>
      <hr />
      <div className="row">
        <FileButton label="Replace ADP rankings CSV" accept=".csv" onFile={(t) => { try { setUpErr(null); const e = uploadRankings(t); if (e) setStoreErr(e); } catch (e) { setUpErr((e as Error).message); } }} />
        {(uploaded || hasUploadedRankings()) && <button className="btn" onClick={clearRankings}>Use bundled rankings</button>}
      </div>
      <Note>{uploaded ? "Using the rankings CSV you uploaded." : "Using the bundled Underdog rankings (ADP + position)."}</Note>
    </Expander>
    {upErr && <Info kind="error">{upErr}</Info>}
    {rankErr && <Info kind="error">{rankErr}</Info>}
    {storeErr && <Info kind="warn">The browser would not save the file ({storeErr}), so it will be gone after a refresh.</Info>}
    {!text ? <Info>Upload a draft history CSV to build the board.</Info>
      : !data ? <Info>Loading…</Info>
      : data.error ? <Info kind="error">Couldn't build the board: {data.error}</Info>
      : !data.hist.length ? <Info kind="warn">No completed {ROUNDS}-round teams in this file ({data.skipped} unfinished).</Info>
      : <>
        {view === "Exposure board" && <Exposure adp={data.adp} hist={data.hist} skipped={data.skipped} />}
        {view === "Team lookup" && <TeamLookup adp={data.adp} hist={data.hist} />}
        {view === "Draft slot analysis" && <SlotAnalysis hist={data.hist} />}
      </>}
  </>;
}

// ----------------------------------------------------------------- exposure board
function Exposure({ adp, hist, skipped }: { adp: AdpPlayer[]; hist: Pick[]; skipped: number }) {
  const [sel, setSel] = usePersisted<string[]>("pf:exp_sel", []);
  const names = useMemo(() => new Map(hist.map((p) => [p.pid, p.name])), [hist]);
  const total = useMemo(() => new Set(hist.map((p) => p.entry)).size, [hist]);
  const overall = useMemo(() => { const m = new Map<string, Set<string>>(); hist.forEach((p) => { if (!m.has(p.pid)) m.set(p.pid, new Set()); m.get(p.pid)!.add(p.entry); }); return m; }, [hist]);
  const options = useMemo(() => [...overall.keys()].sort((a, b) => overall.get(b)!.size - overall.get(a)!.size || names.get(a)!.localeCompare(names.get(b)!)), [overall, names]);
  const selected = sel.filter((p) => names.has(p));
  const entries = useMemo(() => teamsWith(hist, selected), [hist, selected]);
  const counts = useMemo(() => {
    const set = new Set(entries), m = new Map<string, Set<string>>();
    hist.forEach((p) => { if (set.has(p.entry)) { if (!m.has(p.pid)) m.set(p.pid, new Set()); m.get(p.pid)!.add(p.entry); } });
    return new Map([...m].map(([k, v]) => [k, v.size]));
  }, [hist, entries]);
  const cells = useMemo(() => boardCells(adp, counts, entries.length, selected), [adp, counts, entries, selected]);
  const lows = [0, ...BINS.slice(0, -1).map((b) => b[0])];
  const legend: [string, string][] = [["0%", "transparent"], ...BINS.map(([hi, fill], i): [string, string] => [`>${lows[i]}-${hi}%`, fill])];
  const onBoard = new Set(adp.slice(0, N_COLS * N_ROWS).map((a) => a.id));
  const off = [...counts].filter(([p]) => !onBoard.has(p)).sort((a, b) => b[1] - a[1]);
  const toggle = (id: string) => setSel(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const ros = useMemo(() => (entries.length ? rosters(hist, entries) : null), [hist, entries]);
  return <>
    <MultiSelect label="Only show teams that have all of these players (or click players on the board)" options={options} value={selected} onChange={setSel}
      format={(p) => names.get(p) ?? p} placeholder="All teams" />
    <p><b>{entries.length}</b> of {total} completed teams{skipped ? ` · ${skipped} unfinished left out` : ""}</p>
    {!entries.length && <Info kind="warn">No team has all of those players. Remove one to widen the filter.</Info>}
    <div className="legend"><span>Share of teams:</span>{legend.map(([l, c]) => <span key={l}><i className="sw" style={{ background: c }} />{l}</span>)}</div>
    <div className="gridwrap"><div className="board" style={{ gridTemplateColumns: `repeat(${N_COLS}, minmax(88px, 1fr))`, minWidth: 1080 }}>
      {cells.map((c) => {
        const clickable = c.n > 0 || c.sel;
        const style = { gridRow: c.row, gridColumn: c.col, background: c.fill || undefined, color: c.ink || undefined };
        const inner = <><div className="top"><span>{c.pick}</span><span>{c.n ? `${c.pct}%` : ""}</span></div><div className="name">{c.name}</div><div>{c.meta}</div></>;
        const title = `${c.name} (${c.meta})\nPick ${c.pick} · ADP ${c.adp}\nOn ${c.n} of ${c.of} teams (${c.pct}%)`;
        return clickable
          ? <button key={c.id} className={"cell" + (c.sel ? " sel" : "")} style={style} title={title} onClick={() => toggle(c.id)}>{inner}</button>
          : <div key={c.id} className="cell" style={style} title={title}>{inner}</div>;
      })}
    </div></div>
    {off.length > 0 && <Note>On your teams but below the board's ADP cutoff: {off.map(([p, n]) => `${names.get(p)} (${n})`).join(", ")}</Note>}
    {ros && <Expander title={`Rosters of these ${entries.length} teams`}>
      <div className="tablewrap" style={{ maxHeight: 740 }}><table className="dt"><thead><tr><th>Rd</th>{ros.cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{ros.rows.map((r, i) => <tr key={i}><td className="right">{i + 1}</td>{r.map((n, j) => <td key={j}>{n}</td>)}</tr>)}</tbody></table></div>
    </Expander>}
  </>;
}

// ----------------------------------------------------------------- team lookup
const TEAM_COLORS: Record<string, [string, string]> = {
  AZ: ["#a71930", "#fff"], ATH: ["#003831", "#efb21e"], ATL: ["#ce1141", "#fff"], BAL: ["#000000", "#df4601"], BOS: ["#bd3039", "#fff"],
  CHC: ["#0e3386", "#fff"], CWS: ["#27251f", "#fff"], CIN: ["#c6011f", "#fff"], CLE: ["#e31937", "#fff"], COL: ["#33006f", "#fff"],
  DET: ["#0c2340", "#fa4616"], HOU: ["#eb6e1f", "#fff"], KC: ["#004687", "#fff"], LAA: ["#ba0021", "#fff"], LAD: ["#005a9c", "#fff"],
  MIA: ["#000000", "#00a3e0"], MIL: ["#12284b", "#ffc52f"], MIN: ["#002b5c", "#fff"], NYM: ["#002d72", "#ff5910"], NYY: ["#0c2340", "#fff"],
  PHI: ["#e81828", "#fff"], PIT: ["#fdb827", "#000"], SD: ["#2f241d", "#ffc425"], SF: ["#fd5a1e", "#000"], SEA: ["#0c2c56", "#fff"],
  STL: ["#c41e3a", "#fff"], TB: ["#092c5c", "#8fbce6"], TEX: ["#003278", "#fff"], TOR: ["#134a8e", "#fff"], WSH: ["#ab0003", "#fff"],
};
const POS_COLOR: Record<string, string> = { P: "#d062b8", IF: "#4fae5d", OF: "#e98a2f" };

function TeamLookup({ adp, hist }: { adp: AdpPlayer[]; hist: Pick[] }) {
  const enriched = useMemo(() => enrich(hist, adp), [hist, adp]);
  const summary = useMemo(() => teamSummary(enriched), [enriched]);
  const names = useMemo(() => new Map(hist.map((p) => [p.pid, p.name])), [hist]);
  const players = useMemo(() => [...names.keys()].sort((a, b) => names.get(a)!.localeCompare(names.get(b)!) || a.localeCompare(b)), [names]);
  const sites = useMemo(() => [...new Set(summary.map((s) => s.site))].sort(), [summary]);
  const tours = useMemo(() => [...new Set(summary.map((s) => s.tournament).filter(Boolean))].sort(), [summary]);
  const slots = useMemo(() => [...new Set(summary.map((s) => s.slot))].sort((a, b) => a - b), [summary]);
  const hitterTeams = useMemo(() => [...new Set(enriched.filter((p) => p.pos !== "P" && p.team).map((p) => p.team))].sort(), [enriched]);
  const [site, setSite] = usePersisted<string[]>("tl:site", []);
  const [tour, setTour] = usePersisted<string[]>("tl:tour", []);
  const [slot, setSlot] = usePersisted<number[]>("tl:slot", []);
  const [inc, setInc] = usePersisted<string[]>("tl:inc", []);
  const [exc, setExc] = usePersisted<string[]>("tl:exc", []);
  const [stack, setStack] = usePersisted<string[]>("tl:stack", []);
  const [stackMin, setStackMin] = usePersisted("tl:stackmin", 2);
  const [sort, setSort] = usePersisted<{ field: SortField; asc: boolean } | null>("tl:sort", null);
  const [pick, setPick] = useState<string | null>(null);
  const keep = <T,>(xs: T[], valid: T[]) => xs.filter((x) => valid.includes(x));
  const f = { sites: keep(site, sites), tournaments: keep(tour, tours), slots: keep(slot, slots), include: keep(inc, players), exclude: keep(exc, players),
    stackTeams: keep(stack, hitterTeams), stackMin };
  const found = useMemo(() => {
    const r = filterTeams(enriched, summary, f);
    return sort ? sortTeams(r, sort.field, sort.asc) : sortTeams(r, "Date", false);
  }, [enriched, summary, site, tour, slot, inc, exc, stack, stackMin, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pick && !found.some((t) => t.entry === pick)) setPick(null); }, [found, pick]);
  const chosen = found.find((t) => t.entry === pick) ?? null;
  const rows = chosen ? enriched.filter((p) => p.entry === chosen.entry).map((p) => ({ ...p, pos: p.pos! })).sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || a.pick - b.pick) : [];
  return <div className="three">
    <div className="panel">
      <b>Filters</b>
      <MultiSelect label="Site" options={sites} value={f.sites} onChange={setSite} placeholder="All sites" />
      <MultiSelect label="Tournament" options={tours} value={f.tournaments} onChange={setTour} placeholder="All tournaments" />
      <MultiSelect label="Draft slot" options={slots} value={f.slots} onChange={setSlot} placeholder="All slots" />
      <MultiSelect label="Has all of these players" options={players} value={f.include} onChange={setInc} format={(p) => names.get(p) ?? p} placeholder="Any players" />
      <MultiSelect label="Has none of these players" options={players} value={f.exclude} onChange={setExc} format={(p) => names.get(p) ?? p} placeholder="No exclusions" />
      <div className="row"><div style={{ flex: 2 }}><MultiSelect label="Hitter stack of these teams" options={hitterTeams} value={f.stackTeams} onChange={setStack} placeholder="Any stacks" /></div>
        <div style={{ flex: 1 }}><NumberInput label="Min hitters" min={2} max={9} value={stackMin} onChange={setStackMin} /></div></div>
      <Note>{found.length} of {summary.length} teams match</Note>
    </div>
    <div className="panel">
      <b>Teams ({found.length})</b>
      <div className="sorts">{SORT_FIELDS.map((fl) => {
        const on = sort?.field === fl;
        return <span key={fl}><button className={"btn" + (on ? " primary" : "")} onClick={() => setSort(nextSort(sort, fl))}>{fl}{on ? (sort!.asc ? " ↑" : " ↓") : ""}</button>
          {on && <button className="btn flat" onClick={() => setSort(null)}>✕</button>}</span>;
      })}</div>
      {!found.length ? <Info>No teams match these filters.</Info> : <div className="teamlist">{found.map((t) =>
        <button key={t.entry} className={"teamitem" + (t.entry === pick ? " on" : "")} onClick={() => setPick(t.entry)}>
          <span><b>{t.date}</b> · Slot {t.slot} · ADP {signed(t.adpDiff)}</span>
          <span className="muted">{t.site} · {t.tournament || "Draft"}</span>
          <span className="muted">Start: {t.firstPicks}</span>
          {t.stackTxt && <span className="muted">Stacks: {t.stackTxt}</span>}
        </button>)}</div>}
    </div>
    <div className="panel">
      {!chosen ? <><b>Team</b><Note>Click a team in the list to see its roster.</Note></> : <>
        <b>{chosen.tournament || "Draft"}</b>
        <Note>{chosen.site} · {chosen.date} · slot {chosen.slot} · ADP +/- {signed(chosen.adpDiff)}</Note>
        {chosen.stackTxt && <Note>Hitter stacks: {chosen.stackTxt}</Note>}
        <table className="roster"><thead><tr><th>Player</th><th>Team</th><th>Pick</th><th>ADP</th><th>+/-</th></tr></thead><tbody>
          {rows.map((o, i) => {
            const [bg, fg] = TEAM_COLORS[o.team] ?? ["#666666", "#ffffff"];
            const d = o.diff;
            const rule = i > 0 && o.pos !== rows[i - 1].pos ? "rule" : "";
            return <tr key={o.pick} className={rule}>
              <td><b style={{ display: "inline-block", width: 28, color: POS_COLOR[o.pos] }}>{o.pos}</b>{o.name}</td>
              <td className="center"><span className="pill" style={{ background: bg, color: fg }}>{o.team || "?"}</span></td>
              <td className="center">{o.pick}</td><td className="center">{o.adp == null ? "-" : o.adp.toFixed(1)}</td>
              <td className="center" style={{ color: d == null || Math.abs(d) < 0.05 ? "inherit" : d > 0 ? "#3fb950" : "#f85149" }}>{d == null ? "" : signed(d)}</td></tr>;
          })}</tbody></table>
      </>}
    </div>
  </div>;
}

// ----------------------------------------------------------------- slot analysis
function SlotAnalysis({ hist }: { hist: Pick[] }) {
  const counts = useMemo(() => slotCounts(hist), [hist]);
  const total = counts.reduce((a, b) => a + b, 0), expected = total / counts.length, max = Math.max(...counts);
  return <Plot height={460} data={[{ type: "bar", x: counts.map((_, i) => i + 1), y: counts, marker: { color: "#256abf" }, text: counts.map(String), textposition: "outside",
    hovertemplate: "Slot %{x}<br>%{y} teams<extra></extra>", name: "Your teams" }]}
    layout={{ showlegend: false, bargap: 0.25, margin: { l: 10, r: 10, t: 30, b: 10 }, xaxis: { title: { text: "Draft slot" }, dtick: 1 },
      yaxis: { title: { text: "Teams drafted" }, range: [0, Math.max(max, expected) * 1.2 + 0.5], tickformat: "d", dtick: max <= 10 ? 1 : undefined },
      shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: expected, y1: expected, line: { dash: "dash", color: "#8a8a8a" } }],
      annotations: [{ xref: "paper", x: 0, y: expected, yanchor: "bottom", xanchor: "left", showarrow: false, text: `Expected ${expected.toFixed(1)} per slot` }] }} />;
}

