import { useEffect, useState } from "react";

/** Shape of public/data/analysis.json, written by scripts/analysis/build_analysis.py */
export interface Bin { label: string; n: number; advRate: number; seasonTop2: number; seasonPts: number; rd1Pts: number; seasonRel: number }
export interface Feature { key: string; group: string; label: string; bins: Bin[] }
export interface PosBlock { pos: string; label: string; count: Bin[]; first: Bin[] }
export interface RoundPosCell { rounds: string; n: number; pts: number | null; share: number }
export interface APlayer {
  name: string; pos: string; team: string; n: number; adp: number; pick: number; pts: number; exp: number; value: number; total: number;
  advRate: number; age: number | null; wkMean: number; wkSd: number; wkP90: number;
  sp: Record<SpikeKey, (number | null)[]>; [stat: string]: unknown;
}
export interface SavantCorr { group: string; stat: string; n: number; rValue: number; rAdp: number; rPts: number }
export interface SavantBucket { group: string; stat: string; low: number; mid: number; high: number; n: number }
export interface AUser {
  user: string; entries: number; adv: number; advRate: number; advZ: number; topRate: number; topZ: number; seasonRel: number; rd1: number;
  nP: number; firstP: number; stack: number; reach: number; earlyP: number; surpEarly: number; surpMid: number; surpLate: number; surpP: number; surpH: number;
}
export interface PowerBin { label: string; powerShare: number; fieldShare: number; powerAdv: number; fieldAdv: number; powerPts: number; fieldPts: number }
export interface PowerOwn { name: string; pos: string; powerShare: number; fieldShare: number; value: number | null }
/** Lift = share of team-weeks (W) or of teams (T) in the top x%, divided by x. Index 0/1/2 = top 1% / 5% / 10%. */
/** W = weekly spikes, T = period total, R = extra spikes beyond what a team's total implies (reg / po = playoff all teams / pa = playoff advanced teams). */
export type SpikeKey = "regW" | "regT" | "regR" | "poW" | "poT" | "poR" | "paW" | "paT" | "paR";
export type SpikeBin = { label: string; n: number; nAdv: number } & Record<SpikeKey, (number | null)[]>;
export interface SpikeFeature { key: string; group: string; label: string; bins: SpikeBin[] }
export interface SpikePredict { level: string; n: number; wkToWk: number | null; totToWk: number | null; wkToTot: number | null; totToTot: number | null; advWkToWk: number | null; advTotToWk: number | null }
export interface Analysis {
  meta: { entries: number; drafts: number; users: number; base: number; advN: number; teams: number; avgSeason: number; avgRd1: number; seasonWeeks: number; round1Weeks: number; minUserEntries: number; advRateObserved: number };
  spike: { levels: number[]; features: SpikeFeature[]; predict: SpikePredict[]; playoffWeeks: number; regWeeks: number };
  features: Feature[]; builds?: Bin[]; positions: PosBlock[]; roundPos: { pos: string; cells: RoundPosCell[] }[]; players: APlayer[];
  savant: SavantCorr[]; savantBuckets: SavantBucket[]; users: AUser[];
  power: { cut: number; users: number; entries: number; advRate: number; fieldAdvRate: number; seasonRel: number; fieldSeasonRel: number;
    features: { key: string; label: string; bins: PowerBin[] }[]; surplus: Record<"early" | "mid" | "late", [number, number]>; over: PowerOwn[]; under: PowerOwn[] };
}

let cached: Promise<Analysis> | null = null;
export function useAnalysis() {
  const [state, set] = useState<{ data?: Analysis; error?: string }>({});
  useEffect(() => {
    cached ??= fetch(`${import.meta.env.BASE_URL}data/analysis.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load analysis.json (${r.status}). Run scripts/analysis/build_analysis.py first.`);
      return r.json();
    });
    cached.then((data) => set({ data }), (e) => { cached = null; set({ error: String(e.message ?? e) }); });
  }, []);
  return state;
}
