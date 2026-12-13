import Plotly from "plotly.js/lib/core";
import bar from "plotly.js/lib/bar";
import heatmap from "plotly.js/lib/heatmap";
import scatter from "plotly.js/lib/scatter";
import scatterpolar from "plotly.js/lib/scatterpolar";
import createPlotlyComponent from "react-plotly.js/factory";
/* eslint-disable @typescript-eslint/no-explicit-any */

Plotly.register([bar, heatmap, scatter, scatterpolar]);
const PlotlyPlot = createPlotlyComponent(Plotly);

export const PALETTE = ["#4c78a8", "#f58518", "#54a24b", "#e45756", "#72b7b2", "#eeca3b", "#b279a2", "#ff9da6", "#9d755d", "#bab0ac"];

/** Chart with theme-aware text / grid colors and a transparent background. */
export function Plot({ data, layout, height, onClick }: { data: any[]; layout?: Record<string, any>; height?: number;
  onClick?: (e: unknown) => void }) {
  const style = getComputedStyle(document.documentElement);
  const fg = style.getPropertyValue("--fg").trim() || "#222", grid = style.getPropertyValue("--grid").trim() || "#ddd";
  const l: Record<string, any> = {
    autosize: true, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: { color: fg, size: 13 },
    colorway: PALETTE, margin: { l: 10, r: 10, t: 40, b: 10 }, ...layout,
  };
  if (height) l.height = height;
  for (const ax of ["xaxis", "yaxis"]) {
    l[ax] = { gridcolor: grid, zerolinecolor: grid, automargin: true, ...(layout?.[ax] ?? {}) };
  }
  return <PlotlyPlot data={data as never} layout={l as never} config={{ displayModeBar: false, responsive: true }}
    useResizeHandler style={{ width: "100%", height: height ?? l.height }} onClick={onClick as never} />;
}
