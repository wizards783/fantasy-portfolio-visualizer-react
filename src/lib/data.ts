import { useEffect, useState } from "react";
import type { Ranking } from "./adp";
import { parseRankingsCsv } from "./adp";
import type { RawPlayer } from "./projections";
import { loadText, saveText } from "./store";

export interface Dataset<T> { built: string; savantYear: number; rows: T[] }
const cache = new Map<string, Promise<unknown>>();

export function loadData<T>(name: string): Promise<Dataset<T>> {
  if (!cache.has(name)) {
    cache.set(name, fetch(`${import.meta.env.BASE_URL}data/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${name}.json (${r.status})`);
      return r.json();
    }));
  }
  return cache.get(name) as Promise<Dataset<T>>;
}

export function useData<T>(name: string) {
  const [state, set] = useState<{ data?: Dataset<T>; error?: string }>({});
  useEffect(() => { loadData<T>(name).then((data) => set({ data }), (e) => set({ error: String(e.message ?? e) })); }, [name]);
  return state;
}
export const useHitters = () => useData<RawPlayer>("hitters");
export const usePitchers = () => useData<RawPlayer>("pitchers");

// ---- rankings: bundled file, optionally replaced by an uploaded CSV that is kept in this browser
const RANK_KEY = "rankings_csv";
const listeners = new Set<() => void>();
export function uploadRankings(text: string) { parseRankingsCsv(text); const err = saveText(RANK_KEY, text); listeners.forEach((f) => f()); return err; }
export function clearRankings() { saveText(RANK_KEY, null); listeners.forEach((f) => f()); }
export const hasUploadedRankings = () => loadText(RANK_KEY) != null;

export function useRankings() {
  const [state, set] = useState<{ rows?: Ranking[]; error?: string; uploaded: boolean; built?: string }>({ uploaded: false });
  const [tick, setTick] = useState(0);
  useEffect(() => { const f = () => setTick((t) => t + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  useEffect(() => {
    const up = loadText(RANK_KEY);
    if (up) {
      try { set({ rows: parseRankingsCsv(up), uploaded: true }); return; } catch (e) { saveText(RANK_KEY, null); set({ uploaded: false, error: String((e as Error).message) }); }
    }
    loadData<Ranking>("rankings").then((d) => set({ rows: d.rows, uploaded: false, built: d.built }), (e) => set({ uploaded: false, error: String(e.message ?? e) }));
  }, [tick]);
  return state;
}
