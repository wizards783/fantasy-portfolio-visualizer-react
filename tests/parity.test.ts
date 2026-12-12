// Compares the TypeScript port with numbers produced by the original Python app (golden.json).
// Run: GOLDEN=path/to/golden.json npm test   (skipped when GOLDEN is not set)
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { attachAdp, loadRankings } from "../src/lib/adp";
import { buildBoard, valueTable, replacementLevels } from "../src/lib/board";
import { H_DEFAULT_WEIGHTS, P_DEFAULT_WEIGHTS, scoreHitters, scorePitchers, topN } from "../src/lib/projections";

const path = process.env.GOLDEN;
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
describe.skipIf(!path || !existsSync(path))("parity with the Python app", () => {
  const g = path ? read(path) : {};
  const hit = read("public/data/hitters.json").rows, pit = read("public/data/pitchers.json").rows;
  const ranks = loadRankings(read("public/data/rankings.json").rows);

  it("loads the same rankings", () => expect(ranks.length).toBe(g.ranks_n));

  it("hitter / pitcher UD points and top-N", () => {
    const h = topN(scoreHitters(hit, H_DEFAULT_WEIGHTS), 250, "WAR");
    expect(h.map((r) => r.name)).toEqual(g.h_top.map((r: [string, number]) => r[0]));
    h.forEach((r, i) => expect(r.ud).toBeCloseTo(g.h_top[i][1], 2));
    const p = topN(scorePitchers(pit, P_DEFAULT_WEIGHTS).rows, 200, "WAR");
    expect(p.map((r) => r.name)).toEqual(g.p_top.map((r: [string, number]) => r[0]));
    p.forEach((r, i) => expect(r.ud).toBeCloseTo(g.p_top[i][1], 2));
  });

  it("ADP attach (exact / team / fuzzy matches)", () => {
    const h = attachAdp(topN(scoreHitters(hit, H_DEFAULT_WEIGHTS), 250, "WAR"), ranks, "hitters");
    expect(h.map((r) => [r.name, r.adp, r.pos])).toEqual(g.h_adp2);
    expect(h.map((r) => r.adpMatch)).toEqual(g.h_match);
    const p = attachAdp(topN(scorePitchers(pit, P_DEFAULT_WEIGHTS).rows, 200, "WAR"), ranks, "pitchers");
    expect(p.map((r) => [r.name, r.adp])).toEqual(g.p_adp);
    expect(p.map((r) => r.adpMatch)).toEqual(g.p_match);
  });

  it("draft board, replacement levels and value table", () => {
    const h = attachAdp(scoreHitters(hit, H_DEFAULT_WEIGHTS), ranks, "hitters");
    const p = attachAdp(scorePitchers(pit, P_DEFAULT_WEIGHTS).rows, ranks, "pitchers");
    const board = buildBoard(h, p, ranks, 100, 30);
    expect(board.length).toBe(g.board_n);
    expect(board.slice(0, 300).map((r) => r.name)).toEqual(g.board_names);
    expect(board.slice(0, 300).map((r) => r.posRank)).toEqual(g.board_posrank);
    const repl = replacementLevels(board, 5);
    for (const k of Object.keys(g.repl)) expect(repl[k]).toBeCloseTo(g.repl[k], 3);
    const { rows } = valueTable(board, 5);
    expect(rows.map((r) => r.name)).toEqual(g.vt_names);
    const col = { PAR: "par", rank_gap: "rankGap", par_gap: "parGap", pos_gap: "posGap", resid_all: "residAll", resid_pos: "residPos" } as const;
    for (const [py, ts] of Object.entries(col)) rows.forEach((r, i) => {
      const want = g.vt[py][i], got = r[ts] as number | null;
      if (want == null) expect(got).toBeNull(); else expect(got as number).toBeCloseTo(want, 2);
    });
  });
});
