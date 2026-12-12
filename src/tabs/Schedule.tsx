import { useEffect, useMemo, useState } from "react";
import { Expander, Field, Info, Note, Segmented, Table, type Col } from "../components/ui";
import { DEFAULT_START, N_ROUNDS, WEEKS_PER_ROUND, fetchGames, playoffTable, playoffWeeks, snapToMonday, span, type PlayoffRow, type TeamGame } from "../lib/schedule";
import { usePersisted } from "../lib/store";

export function Schedule() {
  const [start0, setStart] = usePersisted("sched:start", DEFAULT_START);
  const [view, setView] = usePersisted<"Full schedule" | "Games per week">("sched:view", "Full schedule");
  const [rnd, setRnd] = usePersisted("sched:round", "All rounds");
  const start = snapToMonday(start0 || DEFAULT_START);
  const weeks = useMemo(() => playoffWeeks(start), [start]);
  const end = weeks[weeks.length - 1].sun;
  const [state, setState] = useState<{ games?: TeamGame[]; error?: string }>({});
  useEffect(() => {
    setState({});
    let live = true;
    fetchGames(start, end).then((games) => live && setState({ games }), (e) => live && setState({ error: String(e.message ?? e) }));
    return () => { live = false; };
  }, [start, end]);
  const tbl = useMemo(() => (state.games?.length ? playoffTable(state.games, start) : []), [state.games, start]);

  const labels = Array.from({ length: N_ROUNDS }, (_, i) => {
    const r = i + 1, a = weeks[i * WEEKS_PER_ROUND], b = weeks[(r) * WEEKS_PER_ROUND - 1];
    return `R${r} (${span(a.mon, b.sun)})`;
  });
  const rounds = rnd === "All rounds" ? [0, 1, 2] : [Number(rnd.split(" ")[1]) - 1];
  const sortIdx = rnd === "All rounds" ? -1 : rounds[0];
  const maxTotal = Math.max(1, ...tbl.map((t) => t.total));
  const rows = useMemo(() => [...tbl].sort((a, b) => (sortIdx < 0 ? 0 : b.rounds[sortIdx] - a.rounds[sortIdx]) || b.total - a.total || a.team.localeCompare(b.team)), [tbl, sortIdx]);

  const cols: Col<PlayoffRow>[] = [{ key: "team", label: "Team", get: (r) => r.team }];
  for (const r of rounds) {
    cols.push(view === "Full schedule" ? { key: `s${r}`, label: labels[r], get: (x) => x.sched[r], sortable: false }
      : { key: `w${r}`, label: `${labels[r]} by week`, get: (x) => x.weeks[r], sortable: false });
    cols.push({ key: `g${r}`, label: `R${r + 1} G`, get: (x) => x.rounds[r], fmt: (v) => v.toFixed(0) });
  }
  cols.push({ key: "total", label: "Total G", get: (r) => r.total, fmt: (v) => v.toFixed(0) }, { key: "home", label: "Home G", get: (r) => r.home, fmt: (v) => v.toFixed(0) });
  const wkCols: Col<PlayoffRow>[] = [{ key: "team", label: "Team", get: (r) => r.team },
    ...weeks.map((w, i) => ({ key: `w${i}`, label: `R${w.round} W${w.week} (${span(w.mon, w.sun)})`, get: (r: PlayoffRow) => r.wk[w.round - 1][w.week - 1], fmt: (v: number) => v.toFixed(0) })),
    { key: "total", label: "Total", get: (r) => r.total, fmt: (v) => v.toFixed(0) }];

  return <>
    <h2>Fantasy playoff schedule</h2>
    <div className="row">
      <Field label="Playoffs start (a Monday)"><input type="date" value={start0} onChange={(e) => e.target.value && setStart(e.target.value)} /></Field>
      <Segmented label="View" options={["Full schedule", "Games per week"]} value={view} onChange={setView} />
      <Segmented label="Round" options={["All rounds", "Round 1", "Round 2", "Round 3"]} value={rnd} onChange={setRnd} />
    </div>
    {start !== start0 && <Note>Snapped to Monday {span(start, start)}.</Note>}
    {state.error ? <Info kind="error">Couldn't load the schedule from the MLB Stats API: {state.error}</Info>
      : !state.games ? <Info>Fetching MLB schedule…</Info>
      : !state.games.length ? <Info kind="warn">No regular-season games found between {start} and {end}. The schedule may not be out yet.</Info>
      : <>
        <Note>{labels.join(" · ")} · {span(start, end)}: {state.games.length / 2} games. Week counts are Mon-Sun; @ = away (no prefix = home), x = games in the series within that round.</Note>
        <Table rows={rows} cols={cols} rowKey={(r) => r.team} maxHeight={1100} />
        <Note>Total G is out of at most {maxTotal}.</Note>
        <Expander title="Games per week, all weeks">
          <Table rows={[...tbl].sort((a, b) => b.total - a.total || a.team.localeCompare(b.team))} cols={wkCols} rowKey={(r) => r.team} />
        </Expander>
      </>}
  </>;
}
