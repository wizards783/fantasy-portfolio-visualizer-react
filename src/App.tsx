import { useEffect, useState } from "react";
import { AnalysisTab } from "./tabs/Analysis";
import { DraftBoard } from "./tabs/DraftBoard";
import { PlayersTab } from "./tabs/PlayersTab";
import { Portfolio } from "./tabs/Portfolio";
import { Schedule } from "./tabs/Schedule";

const PAGES = ["Portfolio", "ADP Board", "Schedule", "Batters", "Pitchers", "Analysis"] as const;
type Page = (typeof PAGES)[number];
const slug = (p: Page) => p.toLowerCase().replace(" ", "-");
const fromHash = (): Page => PAGES.find((p) => `#/${slug(p)}` === location.hash) ?? "Portfolio"; // page shown on first load

export function App() {
  const [page, setPage] = useState<Page>(fromHash);
  useEffect(() => { const f = () => setPage(fromHash()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  return <div className="app">
    <h1>UD Projections Explorer</h1>
    <nav className="tabs" role="tablist">{PAGES.map((p) =>
      <a key={p} role="tab" aria-selected={p === page} className={p === page ? "on" : ""} href={`#/${slug(p)}`}>{p}</a>)}</nav>
    {page === "Batters" && <PlayersTab kind="Hitter" />}
    {page === "Pitchers" && <PlayersTab kind="Pitcher" />}
    {page === "Analysis" && <AnalysisTab />}
    {page === "ADP Board" && <DraftBoard />}
    {page === "Portfolio" && <Portfolio />}
    {page === "Schedule" && <Schedule />}
  </div>;
}
