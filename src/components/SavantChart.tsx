import { isNum } from "../lib/util";
import { Plot } from "./Plot";

/** Baseball Savant-style blue -> gray -> red scale. */
export function pctColor(p: number): string {
  const stops: [number, [number, number, number]][] = [[0, [54, 97, 173]], [50, [150, 155, 170]], [100, [214, 34, 53]]];
  const v = Math.max(0, Math.min(100, p));
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i], [p1, c1] = stops[i + 1];
    if (v <= p1) { const t = (v - p0) / (p1 - p0); return `rgb(${c0.map((a, k) => Math.round(a + (c1[k] - a) * t)).join(",")})`; }
  }
  return "rgb(214,34,53)";
}

/** Percentile sliders: gray track, colored fill, numbered circle. Missing values show 'n/a' and no bar. */
export function SavantChart({ pcts, title, showLabels = true, rowH = 58, marker = 34 }: {
  pcts: Record<string, number | null | undefined>; title: string; showLabels?: boolean; rowH?: number; marker?: number;
}) {
  const names = Object.keys(pcts);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [];
  names.forEach((name, i) => {
    const raw = pcts[name];
    if (!isNum(raw)) {
      data.push({ type: "scatter", x: [50], y: [i], mode: "text", text: ["n/a"], hoverinfo: "skip", textfont: { color: "rgba(128,128,128,0.8)", size: 14 } });
      return;
    }
    const col = pctColor(raw);
    data.push({ type: "scatter", x: [0, 100], y: [i, i], mode: "lines", hoverinfo: "skip", line: { width: 9, color: "rgba(128,128,128,0.28)" }, cliponaxis: false });
    data.push({ type: "scatter", x: [0, raw], y: [i, i], mode: "lines", hoverinfo: "skip", line: { width: 9, color: col }, cliponaxis: false });
    data.push({ type: "scatter", x: [raw], y: [i], mode: "markers+text", text: [raw.toFixed(0)], cliponaxis: false,
      textfont: { color: "white", size: marker >= 30 ? 13 : 11, family: "Arial Black" },
      marker: { size: marker, color: col, line: { width: 2, color: "white" } },
      hovertemplate: `${name}: ${raw.toFixed(0)}th percentile<extra></extra>` });
  });
  return <Plot data={data} height={Math.max(300, rowH * names.length + 90)} layout={{
    title: { text: title }, showlegend: false, margin: { l: 10, r: 10, t: 60, b: 10 },
    shapes: [{ type: "line", x0: 50, x1: 50, y0: 0, y1: 1, yref: "paper", line: { dash: "dot", color: "rgba(128,128,128,0.5)", width: 1 } }],
    xaxis: { range: [-6, 106], visible: false, fixedrange: true },
    yaxis: { tickmode: "array", tickvals: names.map((_, i) => i), ticktext: showLabels ? names : names.map(() => ""), autorange: "reversed",
      showgrid: false, zeroline: false, fixedrange: true, automargin: true },
  }} />;
}
