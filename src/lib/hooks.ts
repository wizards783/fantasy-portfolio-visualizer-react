import { useMemo } from "react";
import { attachAdp, loadRankings, type Rank } from "./adp";
import { useHitters, usePitchers, useRankings } from "./data";
import { H_DEFAULT_WEIGHTS, P_DEFAULT_WEIGHTS, scoreHitters, scorePitchers, topN, type Proj, type Weights } from "./projections";
import { usePersisted } from "./store";

export function useWeights(kind: "H" | "P") {
  return usePersisted<Weights>(`weights:${kind}`, kind === "H" ? H_DEFAULT_WEIGHTS : P_DEFAULT_WEIGHTS);
}

/** Deduplicated Underdog rankings (ADP + position), or null while loading / when unavailable. */
export function useRanks() {
  const r = useRankings();
  const ranks = useMemo<Rank[] | null>(() => (r.rows ? loadRankings(r.rows) : null), [r.rows]);
  return { ranks, rows: r.rows, error: r.error, uploaded: r.uploaded };
}

export interface ProjResult { rows: Proj[] | null; error?: string; built?: string; savantYear?: number; noQs?: boolean }

/** Projections with UD points from the current weights, optionally cut to the top N, with ADP / position attached. */
export function useProjections(kind: "H" | "P", opts: { topN?: number; rankBy?: "WAR" | "UD Pts"; withAdp?: boolean } = {}): ProjResult {
  const hit = useHitters(), pit = usePitchers();
  const src = kind === "H" ? hit : pit;
  const [weights] = useWeights(kind);
  const { ranks } = useRanks();
  const { topN: n = 100000, rankBy = "UD Pts", withAdp = true } = opts;
  return useMemo(() => {
    if (!src.data) return { rows: null, error: src.error };
    let rows: Proj[]; let noQs = false;
    if (kind === "H") rows = scoreHitters(src.data.rows, weights);
    else { const r = scorePitchers(src.data.rows, weights); rows = r.rows; noQs = r.noQs; }
    rows = topN(rows, n, rankBy);
    if (withAdp && ranks) rows = attachAdp(rows, ranks, kind === "H" ? "hitters" : "pitchers");
    return { rows, built: src.data.built, savantYear: src.data.savantYear, noQs };
  }, [src.data, src.error, weights, ranks, n, rankBy, withAdp, kind]);
}
