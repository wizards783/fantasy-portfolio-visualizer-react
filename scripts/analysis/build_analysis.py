"""Step 2: reduce the 800 MB contest CSV to a small JSON the Analysis tab can load.

    python scripts/analysis/fetch_stats.py the_dinger_rd1.csv        # once: MLB ids + 2026 game logs
    python scripts/analysis/build_analysis.py the_dinger_rd1.csv     # -> public/data/analysis.json

Lineup rule (verified against the CSV's pick_points): each Mon-Sun week the best 3 P, 3 IF (1B 2B 3B SS C),
3 OF (LF CF RF DH) and the best remaining hitter (flex) score. UD scoring is the same one the rest of the app uses.
Round 1 = weeks 1-18 (Mar 25 - Aug 2): week 1 is Wed Mar 25 - Sun Mar 29, weeks 2-16 are Mon-Sun, week 17 is the two-week
All-Star stretch Jul 13-26, week 18 is Jul 27 - Aug 2. "Advanced" = top 2 of 12 in the draft by Round 1 points computed here
(the CSV's made_playoffs column is empty and its roster_points is an early-season snapshot, about the first 9 days).
Season points = the same lineup rule over Round 1 plus the 8 weeks after it (through Sep 27).
"""
import json, sys, datetime as dt, os
from pathlib import Path
import numpy as np, pandas as pd

CACHE = Path("analysis-cache"); OUT = Path("public/data/analysis.json")
SAVANT_DIR = Path(os.environ.get("UD_SRC", "../underdog-fantasy-visualizer")) / "data_cache"
R1_WEEKS, NW = 18, 26                      # Round 1 = weeks 1-18 (to Aug 2); 8 more regular-season weeks follow (to Sep 27)
P_N, ADV_N, MIN_USER_ENTRIES = 12, 2, 25
BASE = ADV_N / P_N

def week(d):
    """Contest week index (0-based) for an ISO date, or -1 if outside the season."""
    d = dt.date.fromisoformat(d)
    if d < dt.date(2026, 3, 25): return -1
    if d <= dt.date(2026, 3, 29): return 0
    if dt.date(2026, 7, 13) <= d <= dt.date(2026, 7, 26): return 16
    w = 1 + (d - dt.date(2026, 3, 30)).days // 7
    return w if d < dt.date(2026, 7, 13) else w - 1

def fmt(x, d=1): return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else round(float(x), d)

# ---------- player table: ids, positions, weekly points, team ----------
pl = json.loads((CACHE / "players.json").read_text(encoding="utf-8")); logs = json.loads((CACHE / "gamelogs.json").read_text())
ids = pl["ids"]
POS3 = {"SP": "P", "RP": "P", "C": "IF", "1B": "IF", "2B": "IF", "3B": "IF", "SS": "IF", "LF": "OF", "CF": "OF", "RF": "OF", "DH": "OF"}
posmap = {n: POS3[p] for n, p in pl["pos"].items()}   # only P / IF / OF matter (C counts as IF, DH as OF)
names = sorted(posmap); ix = {n: i for i, n in enumerate(names)}
GROUP = np.array([{"P": 0, "IF": 1, "OF": 2}[posmap[n]] for n in names])
PW = np.zeros((len(names), NW)); team = {}
for n in names:
    rec = logs.get(str(ids.get(n)))
    if not rec: continue
    if GROUP[ix[n]] == 0:
        rows = sorted(rec["pit"], key=lambda g: g["date"])
        for g in rows:
            w = week(g["date"])
            if 0 <= w < NW:
                qs = 5 if g["GS"] > 0 and g["outs"] >= 18 and g["ER"] <= 3 else 0
                PW[ix[n], w] += g["outs"] + 3 * g["SO"] + qs + 5 * g["W"] - 3 * g["ER"]
    else:
        rows = sorted(rec["hit"], key=lambda g: g["date"])
        for g in rows:
            w = week(g["date"])
            if 0 <= w < NW:
                s = g["H"] - g["d2"] - g["d3"] - g["HR"]
                PW[ix[n], w] += (3 * s + 6 * g["d2"] + 8 * g["d3"] + 10 * g["HR"] + 2 * g["R"] + 2 * g["RBI"]
                                 + 3 * g["BB"] + 3 * g["HBP"] + 4 * g["SB"])
    if rows: team[n] = rows[0]["team"]          # team at the start of the season = the team he was drafted as

# ---------- picks ----------
cols = ["draft_id", "username", "draft_entry_id", "player_name", "position_name", "projection_adp", "source",
        "overall_pick_number", "team_pick_number"]
df = pd.read_csv(sys.argv[1], usecols=cols, dtype={"draft_entry_id": "category", "draft_id": "category", "username": "category"})
df = df[df.player_name.map(lambda n: n in ix)].copy()
df["pi"] = df.player_name.map(ix).astype(int)
df["adp"] = df.projection_adp.fillna(df.projection_adp.max())
df["rd"] = (df.team_pick_number)           # 1..20 (the user's own pick count == draft round)
df = df.sort_values(["draft_entry_id", "team_pick_number"], kind="stable")
ok = df.groupby("draft_entry_id", observed=True).size()
df = df[df.draft_entry_id.isin(ok[ok == 20].index)]
E_ids = df.draft_entry_id.cat.remove_unused_categories().cat.categories if hasattr(df.draft_entry_id, "cat") else df.draft_entry_id.unique()
ent = df.groupby("draft_entry_id", observed=True, sort=True)
order = ent.size().index
nE = len(order); print("entries", nE)
IDX = df.set_index("draft_entry_id").loc[order, "pi"].to_numpy().reshape(nE, 20)
ADP = df.set_index("draft_entry_id").loc[order, "adp"].to_numpy().reshape(nE, 20)
PICK = df.set_index("draft_entry_id").loc[order, "overall_pick_number"].to_numpy().reshape(nE, 20)
RD = df.set_index("draft_entry_id").loc[order, "rd"].to_numpy().reshape(nE, 20)
meta = df.drop_duplicates("draft_entry_id").set_index("draft_entry_id").loc[order, ["draft_id", "username"]]
GE = GROUP[IDX]

# ---------- weekly best-ball lineups -> per-pick contribution ----------
CONTRIB = np.zeros((nE, 20)); CR1 = np.zeros((nE, 20)); WK = np.zeros((nE, NW))
for lo in range(0, nE, 20000):
    sl = slice(lo, lo + 20000); idx, ge = IDX[sl], GE[sl]
    for w in range(NW):
        pts = PW[idx, w]; used = np.zeros(pts.shape, bool)
        for g in (0, 1, 2):
            m = np.where(ge == g, pts, -1e9); o = np.argsort(m, axis=1)[:, -3:]
            u = np.zeros(pts.shape, bool); np.put_along_axis(u, o, True, 1); used |= u & (ge == g)
        m = np.where((ge != 0) & ~used, pts, -1e9); o = np.argmax(m, axis=1)
        u = np.zeros(pts.shape, bool); u[np.arange(len(o)), o] = True; used |= u & (ge != 0)
        CONTRIB[sl] += np.where(used, pts, 0); WK[sl, w] = np.where(used, pts, 0).sum(1)
        if w < R1_WEEKS: CR1[sl] += np.where(used, pts, 0)
season = CONTRIB.sum(1); r1 = CR1.sum(1)
print("season pts mean", season.mean().round(1))

meta = meta.assign(season=season, r1=r1)
meta["rk_rd1"] = meta.groupby("draft_id", observed=True).r1.rank(ascending=False, method="min")
meta["rk_season"] = meta.groupby("draft_id", observed=True).season.rank(ascending=False, method="min")
adv = (meta.rk_rd1 <= ADV_N).to_numpy(); top_season = (meta.rk_season <= ADV_N).to_numpy()
print("advanced", adv.mean())
season_rel = (meta.season - meta.groupby("draft_id", observed=True).season.transform("mean")).to_numpy()

# ---------- per-entry strategy features ----------
isP = GE == 0; isH = ~isP
posarr = np.array([posmap[n] for n in names])[IDX]
def first_round(mask): r = np.where(mask, RD, 99); return r.min(1)
F = {}
F["nP"] = isP.sum(1)
F["pEarly"] = (isP & (RD <= 6)).sum(1)
F["firstP"] = first_round(isP)
F["lastP"] = np.where(isP, RD, 0).max(1)
F["nIF"] = (posarr == "IF").sum(1); F["nOF"] = (posarr == "OF").sum(1)
F["firstIF"] = first_round(posarr == "IF"); F["firstOF"] = first_round(posarr == "OF")
teams = np.array([team.get(n, "?") for n in names], dtype=object)[IDX]
stack = np.zeros(nE, int); stack2 = np.zeros(nE, int); stackAll = np.zeros(nE, int)
for i in range(nE):
    t = teams[i]
    h = pd.Series(t[isH[i]]).value_counts(); stack[i] = h.iloc[0] if len(h) else 0
    stack2[i] = h.iloc[1] if len(h) > 1 else 0
    stackAll[i] = pd.Series(t).value_counts().iloc[0]
F["stack"] = stack; F["stack2"] = stack2; F["stackAll"] = stackAll
reach = (PICK - ADP).mean(1); F["reach"] = reach
F["earlyReach"] = (PICK - ADP)[:, :8].mean(1)
SRC = df.set_index("draft_entry_id").loc[order, "source"].to_numpy().reshape(nE, 20)
F["autoShare"] = (SRC == "auto").mean(1)

def table(vals, labels, extra=None):
    out = []
    for lab, m in labels:
        mk = m(vals); n = int(mk.sum())
        if n < 150: continue
        out.append({"label": lab, "n": n, "advRate": fmt(adv[mk].mean(), 4), "seasonTop2": fmt(top_season[mk].mean(), 4),
                    "seasonPts": fmt(season[mk].mean()), "rd1Pts": fmt(r1[mk].mean()),
                    "seasonRel": fmt(season_rel[mk].mean())})
    return out
def exact(lo, hi, name=""):
    labs = [(str(v), (lambda v: lambda x: x == v)(v)) for v in range(lo + 1, hi)]
    return [(f"≤{lo}" if lo else "0", lambda x, lo=lo: x <= lo)] + labs + [(f"≥{hi}", lambda x, hi=hi: x >= hi)]
def rounds(buckets):
    return [(f"R{a}-{b}" if a != b else f"R{a}", (lambda a, b: lambda x: (x >= a) & (x <= b))(a, b)) for a, b in buckets] + [("none", lambda x: x == 99)]
def quant(x, k=5):
    qs = np.quantile(x, np.linspace(0, 1, k + 1)); out = []
    for i in range(k):
        lo, hi = qs[i], qs[i + 1]
        out.append((f"{lo:.0f} to {hi:.0f}", (lambda lo, hi, last: lambda v: (v >= lo) & ((v <= hi) if last else (v < hi)))(lo, hi, i == k - 1)))
    return out

# most common P/IF/OF builds (counts always sum to 20), most-drafted first
BUILD = np.char.add(np.char.add(np.char.add(F["nP"].astype(int).astype(str), "/"), np.char.add(F["nIF"].astype(int).astype(str), "/")), F["nOF"].astype(int).astype(str))
_bc = pd.Series(BUILD).value_counts()
builds = []
for lab in _bc.index[:30]:
    mk = BUILD == lab; n = int(mk.sum())
    if n < 150: break
    builds.append({"label": str(lab), "n": n, "advRate": fmt(adv[mk].mean(), 4), "seasonTop2": fmt(top_season[mk].mean(), 4),
                   "seasonPts": fmt(season[mk].mean()), "rd1Pts": fmt(r1[mk].mean()), "seasonRel": fmt(season_rel[mk].mean())})

features = [
  {"key": "nP", "group": "Roster build", "label": "Pitchers drafted (of 20)", "bins": table(F["nP"], exact(5, 11))},
  {"key": "pEarly", "group": "Roster build", "label": "Pitchers in rounds 1-6", "bins": table(F["pEarly"], exact(0, 5))},
  {"key": "firstP", "group": "Roster build", "label": "Round of first pitcher", "bins": table(F["firstP"], rounds([(1, 1), (2, 2), (3, 3), (4, 5), (6, 8), (9, 12), (13, 20)]))},
  {"key": "stack", "group": "Stacking", "label": "Largest same-team hitter stack", "bins": table(F["stack"], exact(1, 5))},
  {"key": "stack2", "group": "Stacking", "label": "Second-largest hitter stack", "bins": table(F["stack2"], exact(1, 4))},
  {"key": "stackAll", "group": "Stacking", "label": "Largest same-team stack incl. pitchers", "bins": table(F["stackAll"], exact(2, 6))},
  {"key": "reach", "group": "ADP", "label": "Average pick minus ADP (negative = took players later than ADP, i.e. value)", "bins": table(F["reach"], quant(F["reach"]))},
  {"key": "earlyReach", "group": "ADP", "label": "Same, rounds 1-8 only", "bins": table(F["earlyReach"], quant(F["earlyReach"]))},
]
positions = []
for p, lab, lo, hi in [("P", "Pitcher", 5, 11), ("IF", "Infield", 3, 10), ("OF", "Outfield", 3, 10)]:
    positions.append({"pos": p, "label": lab, "count": table(F["n" + p], exact(lo, hi)),
        "first": table(F["first" + p], rounds([(1, 3), (4, 6), (7, 10), (11, 14), (15, 20)]))})

# ---------- round x position: counted points per pick ----------
rp = []
rd_b = [(1, 2), (3, 4), (5, 6), (7, 8), (9, 10), (11, 12), (13, 14), (15, 16), (17, 18), (19, 20)]
for pos_lab, mk in [("P", posarr == "P"), ("IF", posarr == "IF"), ("OF", posarr == "OF")]:
    row = {"pos": pos_lab, "cells": []}
    for a, b in rd_b:
        m = mk & (RD >= a) & (RD <= b); n = int(m.sum())
        row["cells"].append({"rounds": f"{a}-{b}", "n": n, "pts": fmt(CONTRIB[m].mean()) if n >= 300 else None, "share": fmt(m.sum() / ((RD >= a) & (RD <= b)).sum(), 4)})
    rp.append(row)

# ---------- players ----------
flat = pd.DataFrame({"pi": IDX.ravel(), "adp": ADP.ravel(), "pick": PICK.ravel(), "contrib": CONTRIB.ravel(),
                     "adv": np.repeat(adv, 20), "top": np.repeat(top_season, 20), "rd": RD.ravel()})
pg = flat.groupby("pi").agg(n=("adp", "size"), adp=("adp", "mean"), pick=("pick", "mean"), pts=("contrib", "mean"),
                             adv=("adv", "mean"), top=("top", "mean")).reset_index()
pg["name"] = pg.pi.map(lambda i: names[i]); pg["pos"] = pg.pi.map(lambda i: posmap[names[i]])
pg["grp"] = pg.pi.map(lambda i: int(GROUP[i] == 0)); pg["total"] = pg.pi.map(lambda i: PW[i].sum())
pg["team"] = pg.name.map(lambda n: team.get(n, ""))
pg = pg[pg.n >= 40].copy()
# expected counted points at this ADP, from a quadratic fit in log(ADP) separately for pitchers and hitters
pg["exp"] = 0.0
for g in (0, 1):
    m = pg.grp == g
    c = np.polyfit(np.log(pg.loc[m, "adp"]), pg.loc[m, "pts"], 2, w=np.sqrt(pg.loc[m, "n"]))
    pg.loc[m, "exp"] = np.polyval(c, np.log(pg.loc[m, "adp"]))
pg["value"] = pg.pts - pg.exp
pg["advLift"] = pg.adv / BASE

# ---------- spikes: top-x% single weeks vs piling up points ----------
# Lift = (share of team-weeks, or of teams, that land in the top x%) / x, so 1.0 is average and 2.0 is twice as often as chance.
# Cut-offs are contest-wide (all 93k teams) for each week or for the period total. Playoff weeks are the 6 weeks after Round 1
# (Aug 3 - Sep 13). Every team is scored for them as if it had advanced ("all teams"); "advanced" uses only teams that really
# made it (top 2 of 12 in Round 1) with cut-offs set among those teams.
LEVELS = (0.01, 0.05, 0.10)
REG, PO = list(range(R1_WEEKS)), list(range(R1_WEEKS, R1_WEEKS + 6))
def wk_rate(mat, pop):
    """per-team share of weeks in the top x% (one array per level); NaN outside pop"""
    out = []
    for x in LEVELS:
        thr = np.quantile(mat[pop], 1 - x, axis=0)
        r = (mat >= thr).mean(1).astype(float); r[~pop] = np.nan; out.append(r)
    return out
def tot_flag(vec, pop):
    out = []
    for x in LEVELS:
        r = (vec >= np.quantile(vec[pop], 1 - x)).astype(float); r[~pop] = np.nan; out.append(r)
    return out
def extra_rate(rates, total_vec, pop):
    """spike rate minus the rate of other teams with a similar period total (40 total-points groups): extra spikiness, per level"""
    out = []
    grp = np.full(nE, -1)
    grp[pop] = pd.qcut(total_vec[pop], 40, labels=False, duplicates="drop")
    for r in rates:
        exp = pd.Series(r[pop]).groupby(grp[pop]).transform("mean").to_numpy()
        e = np.full(nE, np.nan); e[pop] = r[pop] - exp; out.append(e)
    return out
ALLP = np.ones(nE, bool)
TEAM_SP = {"regW": wk_rate(WK[:, REG], ALLP), "regT": tot_flag(WK[:, REG].sum(1), ALLP),
           "poW": wk_rate(WK[:, PO], ALLP), "poT": tot_flag(WK[:, PO].sum(1), ALLP),
           "paW": wk_rate(WK[:, PO], adv), "paT": tot_flag(WK[:, PO].sum(1), adv)}
TEAM_SP["regR"] = extra_rate(TEAM_SP["regW"], WK[:, REG].sum(1), ALLP)
TEAM_SP["poR"] = extra_rate(TEAM_SP["poW"], WK[:, PO].sum(1), ALLP)
TEAM_SP["paR"] = extra_rate(TEAM_SP["paW"], WK[:, PO].sum(1), adv)
def lifts(key, mk):
    out = []
    for i, x in enumerate(LEVELS):
        v = TEAM_SP[key][i][mk]; v = v[~np.isnan(v)]
        out.append(fmt(v.mean() / x, 3) if len(v) >= 100 else None)
    return out
def spike_table(vals, labels):
    out = []
    for lab, m in labels:
        mk = m(vals); n = int(mk.sum())
        if n < 150: continue
        out.append({"label": lab, "n": n, "nAdv": int((mk & adv).sum()), **{k: lifts(k, mk) for k in TEAM_SP}})
    return out
fr = lambda b: rounds(b)
SPIKE_SPECS = [
  ("nP", "Roster build", "Pitchers drafted (of 20)", exact(5, 11)),
  ("nIF", "Roster build", "Infielders drafted (1B 2B 3B SS C)", exact(3, 10)),
  ("nOF", "Roster build", "Outfielders drafted (LF CF RF DH)", exact(3, 10)),
  ("pEarly", "Roster build", "Pitchers in rounds 1-6", exact(0, 5)),
  ("firstP", "Roster build", "Round of first pitcher", fr([(1, 1), (2, 2), (3, 3), (4, 5), (6, 8), (9, 12), (13, 20)])),
  ("firstIF", "Roster build", "Round of first infielder", fr([(1, 1), (2, 2), (3, 4), (5, 8), (9, 20)])),
  ("firstOF", "Roster build", "Round of first outfielder", fr([(1, 1), (2, 2), (3, 4), (5, 8), (9, 20)])),
  ("stack", "Stacking", "Largest same-team hitter stack", exact(1, 5)),
  ("stack2", "Stacking", "Second-largest hitter stack", exact(1, 4)),
  ("stackAll", "Stacking", "Largest same-team stack incl. pitchers", exact(2, 6)),
  ("reach", "ADP", "Average pick minus ADP (negative = value)", quant(F["reach"])),
  ("earlyReach", "ADP", "Same, rounds 1-8 only", quant(F["earlyReach"])),
]
spike_features = [{"key": k, "group": g, "label": l, "bins": spike_table(F[k], labels)} for k, g, l, labels in SPIKE_SPECS]
# player level: the same lifts among teams that drafted him, plus how streaky his own weeks are
for key, arrs in TEAM_SP.items():
    for i, x in enumerate(LEVELS):
        flat[f"{key}{i}"] = np.repeat(arrs[i], 20)
sp_cols = [f"{k}{i}" for k in TEAM_SP for i in range(3)]
spg = flat.groupby("pi")[sp_cols].mean() / np.tile(np.array(LEVELS), len(TEAM_SP))
wkmean = PW[:, :R1_WEEKS].mean(1); wksd = PW[:, :R1_WEEKS].std(1); wkp90 = np.quantile(PW[:, :R1_WEEKS], 0.9, axis=1)
pg = pg.merge(spg, left_on="pi", right_index=True, how="left")
pg["wkMean"] = pg.pi.map(lambda i: wkmean[i]); pg["wkSd"] = pg.pi.map(lambda i: wksd[i]); pg["wkP90"] = pg.pi.map(lambda i: wkp90[i])
def corr(a, b):
    m = a.notna() & b.notna(); return fmt(np.corrcoef(a[m], b[m])[0, 1], 3) if m.sum() > 30 else None
big = pg[pg.n >= 300]
predict = [{"level": f"{int(x * 100)}%", "n": int(len(big)),
            "wkToWk": corr(big[f"regW{i}"], big[f"poW{i}"]), "totToWk": corr(big[f"regT{i}"], big[f"poW{i}"]),
            "wkToTot": corr(big[f"regW{i}"], big[f"poT{i}"]), "totToTot": corr(big[f"regT{i}"], big[f"poT{i}"]),
            "advWkToWk": corr(big[f"regW{i}"], big[f"paW{i}"]), "advTotToWk": corr(big[f"regT{i}"], big[f"paW{i}"])} for i, x in enumerate(LEVELS)]
# birth date -> age on Opening Day
info = {}
cache = CACHE / "birth.json"
if cache.exists(): info = json.loads(cache.read_text())
else:
    import urllib.request
    need = sorted({ids[n] for n in pg.name})
    for i in range(0, len(need), 100):
        u = "https://statsapi.mlb.com/api/v1/people?personIds=" + ",".join(map(str, need[i:i + 100])) + "&fields=people,id,birthDate"
        for p in json.load(urllib.request.urlopen(u, timeout=60))["people"]: info[str(p["id"])] = p.get("birthDate")
    cache.write_text(json.dumps(info))
opening = dt.date(2026, 3, 25)
def age(n):
    b = info.get(str(ids.get(n)));
    return None if not b else (opening - dt.date.fromisoformat(b)).days / 365.25
pg["age"] = pg.name.map(age)
# 2025 Savant percentiles (what was knowable at draft time)
sv = {}
for kind, f in (("hit", "savant_batter_2025.csv"), ("pit", "savant_pitcher_2025.csv")):
    s = pd.read_csv(SAVANT_DIR / f); s["player_id"] = s.player_id.astype(str); sv[kind] = s.set_index("player_id")
SV_H = {"xwoba": "xwOBA", "xba": "xBA", "xslg": "xSLG", "exit_velocity": "Avg Exit Velocity", "brl_percent": "Barrel %", "hard_hit_percent": "Hard-Hit %",
        "bat_speed": "Bat Speed", "squared_up_rate": "Squared-Up %", "chase_percent": "Chase %", "whiff_percent": "Whiff %",
        "k_percent": "K %", "bb_percent": "BB %", "sprint_speed": "Sprint Speed"}
SV_P = {"xera": "xERA", "xwoba": "xwOBA", "xba": "xBA", "fb_velocity": "Fastball Velo", "exit_velocity": "Avg Exit Velocity",
        "chase_percent": "Chase %", "whiff_percent": "Whiff %", "k_percent": "K %", "bb_percent": "BB %", "hard_hit_percent": "Hard-Hit %",
        "brl_percent": "Barrel %"}
def svrow(n, grp):
    t = sv["pit" if grp else "hit"]; r = t.loc[str(ids.get(n))] if str(ids.get(n)) in t.index else None
    return r
for g, mp in ((0, SV_H), (1, SV_P)):
    for c in mp: pg[f"sv_{g}_{c}"] = np.nan
for i, r in pg.iterrows():
    row = svrow(r["name"], r["grp"])
    if row is None: continue
    for c in (SV_P if r["grp"] else SV_H):
        if c in row.index and pd.notna(row[c]): pg.at[i, f"sv_{r['grp']}_{c}"] = float(row[c])
savant = []
for g, mp, lab in ((0, SV_H, "Hitters"), (1, SV_P, "Pitchers")):
    sub = pg[pg.grp == g]
    for c, label in mp.items():
        x = sub[f"sv_{g}_{c}"]; m = x.notna()
        if m.sum() < 30: continue
        savant.append({"group": lab, "stat": label, "n": int(m.sum()),
                       "rValue": fmt(np.corrcoef(x[m], sub.value[m])[0, 1], 3), "rAdp": fmt(np.corrcoef(x[m], sub.adp[m])[0, 1], 3),
                       "rPts": fmt(np.corrcoef(x[m], sub.pts[m])[0, 1], 3)})
    a = sub.age.notna()
    savant.append({"group": lab, "stat": "Age", "n": int(a.sum()), "rValue": fmt(np.corrcoef(sub.age[a], sub.value[a])[0, 1], 3),
                   "rAdp": fmt(np.corrcoef(sub.age[a], sub.adp[a])[0, 1], 3), "rPts": fmt(np.corrcoef(sub.age[a], sub.pts[a])[0, 1], 3)})
# the same signals by bucket: top-third vs bottom-third of a percentile, value over ADP
buckets = []
for g, mp, lab in ((0, SV_H, "Hitters"), (1, SV_P, "Pitchers")):
    sub = pg[pg.grp == g]
    for c, label in mp.items():
        x = sub[f"sv_{g}_{c}"]; m = x.notna()
        if m.sum() < 60: continue
        lo, hi = x[m].quantile([1 / 3, 2 / 3])
        buckets.append({"group": lab, "stat": label, "low": fmt(sub.value[m & (x <= lo)].mean()), "mid": fmt(sub.value[m & (x > lo) & (x < hi)].mean()),
                        "high": fmt(sub.value[m & (x >= hi)].mean()), "n": int(m.sum())})
players = [{"name": r["name"], "pos": r["pos"], "team": r["team"], "n": int(r["n"]), "adp": fmt(r["adp"]), "pick": fmt(r["pick"]),
            "pts": fmt(r["pts"]), "exp": fmt(r["exp"]), "value": fmt(r["value"]), "total": fmt(r["total"], 0), "wkMean": fmt(r["wkMean"]), "wkSd": fmt(r["wkSd"]), "wkP90": fmt(r["wkP90"]),
            "sp": {k: [fmt(r[f"{k}{i}"], 3) for i in range(3)] for k in TEAM_SP}, "advRate": fmt(r["adv"], 4),
            "age": fmt(r["age"]), **{k: (None if np.isnan(r[f"sv_{r['grp']}_{k}"]) else int(r[f"sv_{r['grp']}_{k}"])) for k in (SV_P if r["grp"] else SV_H)}}
           for _, r in pg.sort_values("adp").iterrows()]

# ---------- users ----------
# pick surplus = a pick's counted points minus the average at that overall pick (smoothed), summed per team by phase
slot = pd.Series(CONTRIB.ravel()).groupby(PICK.ravel()).mean().rolling(9, center=True, min_periods=1).mean()
surplus = CONTRIB - slot.reindex(PICK.ravel()).to_numpy().reshape(nE, 20)
u = meta.reset_index(drop=True).assign(adv=adv, top=top_season, rel=season_rel, nP=F["nP"], firstP=F["firstP"], stack=F["stack"],
    reach=reach, surpEarly=surplus[:, :6].sum(1), surpMid=surplus[:, 6:14].sum(1), surpLate=surplus[:, 14:].sum(1),
    surpP=np.where(isP, surplus, 0).sum(1), surpH=np.where(isH, surplus, 0).sum(1), fst=(F["firstP"] <= 3), rd1=r1)
gu = u.groupby("username", observed=True)
us = gu.agg(entries=("adv", "size"), adv=("adv", "sum"), top=("top", "sum"), season=("rel", "mean"), rd1=("rd1", "mean"), nP=("nP", "mean"),
            firstP=("firstP", "mean"), stack=("stack", "mean"), reach=("reach", "mean"), surpEarly=("surpEarly", "mean"), surpMid=("surpMid", "mean"),
            surpLate=("surpLate", "mean"), surpP=("surpP", "mean"), surpH=("surpH", "mean"), earlyP=("fst", "mean")).reset_index()
us = us[us.entries >= MIN_USER_ENTRIES].copy()
sd = np.sqrt(us.entries * BASE * (1 - BASE))
us["advZ"] = (us.adv - us.entries * BASE) / sd; us["topZ"] = (us.top - us.entries * BASE) / sd
users = [{"user": r.username, "entries": int(r.entries), "adv": int(r.adv), "advRate": fmt(r.adv / r.entries, 4), "advZ": fmt(r.advZ, 2),
          "topRate": fmt(r.top / r.entries, 4), "topZ": fmt(r.topZ, 2), "seasonRel": fmt(r.season), "rd1": fmt(r.rd1), "nP": fmt(r.nP, 2),
          "firstP": fmt(r.firstP, 2), "stack": fmt(r.stack, 2), "reach": fmt(r.reach, 1), "earlyP": fmt(r.earlyP, 3), "surpEarly": fmt(r.surpEarly),
          "surpMid": fmt(r.surpMid), "surpLate": fmt(r.surpLate), "surpP": fmt(r.surpP), "surpH": fmt(r.surpH)} for r in us.sort_values("entries", ascending=False).itertuples()]
# power users vs the field, bin by bin, on the same features
power_cut = 100
pu = set(us[us.entries >= power_cut].username); is_pu = u.username.isin(pu).to_numpy()
def cmp_table(vals, labels):
    out = []
    for lab, m in labels:
        mk = m(vals); a, b = mk & is_pu, mk & ~is_pu
        if a.sum() < 100 or b.sum() < 100: continue
        out.append({"label": lab, "powerShare": fmt(a.sum() / is_pu.sum(), 4), "fieldShare": fmt(b.sum() / (~is_pu).sum(), 4),
                    "powerAdv": fmt(adv[a].mean(), 4), "fieldAdv": fmt(adv[b].mean(), 4), "powerPts": fmt(season_rel[a].mean()), "fieldPts": fmt(season_rel[b].mean())})
    return out
power_feats = [{"key": f["key"], "label": f["label"], "bins": cmp_table(F[f["key"]], {"nP": exact(5, 11), "pEarly": exact(0, 5), "stack": exact(1, 5), "stack2": exact(1, 4),
                "firstP": rounds([(1, 1), (2, 2), (3, 3), (4, 5), (6, 8), (9, 12), (13, 20)]), "stackAll": exact(2, 6), "reach": quant(F["reach"]), "earlyReach": quant(F["earlyReach"])}[f["key"]])} for f in features]
# players power users over-/under-draft versus the field (share of their teams vs share of everyone else's)
own = flat.assign(pu=np.repeat(is_pu, 20)).groupby(["pi", "pu"]).size().unstack(fill_value=0)
own.columns = ["field", "power"]; own["pShare"] = own.power / is_pu.sum(); own["fShare"] = own.field / (~is_pu).sum()
own["diff"] = own.pShare - own.fShare; own = own[(own.power + own.field) >= 400]
pm = pg.set_index("pi")
def own_rows(d):
    return [{"name": names[i], "pos": posmap[names[i]], "powerShare": fmt(r.pShare, 4), "fieldShare": fmt(r.fShare, 4), "value": fmt(pm.value.get(i)) if i in pm.index else None} for i, r in d.iterrows()]
over = own.sort_values("diff", ascending=False).head(25); under = own.sort_values("diff").head(25)
power = {"cut": power_cut, "users": len(pu), "entries": int(is_pu.sum()), "advRate": fmt(adv[is_pu].mean(), 4), "fieldAdvRate": fmt(adv[~is_pu].mean(), 4),
         "seasonRel": fmt(season_rel[is_pu].mean()), "fieldSeasonRel": fmt(season_rel[~is_pu].mean()), "features": power_feats,
         "surplus": {"early": [fmt(surplus[is_pu][:, :6].sum(1).mean()), fmt(surplus[~is_pu][:, :6].sum(1).mean())],
                     "mid": [fmt(surplus[is_pu][:, 6:14].sum(1).mean()), fmt(surplus[~is_pu][:, 6:14].sum(1).mean())],
                     "late": [fmt(surplus[is_pu][:, 14:].sum(1).mean()), fmt(surplus[~is_pu][:, 14:].sum(1).mean())]},
         "over": own_rows(over), "under": own_rows(under)}

out = {"meta": {"entries": nE, "drafts": int(meta.draft_id.nunique()), "users": int(meta.username.nunique()), "base": BASE, "advN": ADV_N, "teams": P_N,
                "avgSeason": fmt(season.mean()), "avgRd1": fmt(r1.mean()), "seasonWeeks": NW, "round1Weeks": R1_WEEKS, "minUserEntries": MIN_USER_ENTRIES,
                "advRateObserved": fmt(adv.mean(), 4)},
       "features": features, "builds": builds, "spike": {"levels": [int(x * 100) for x in LEVELS], "features": spike_features, "predict": predict, "playoffWeeks": len(PO), "regWeeks": len(REG)}, "positions": positions, "roundPos": rp, "players": players, "savant": savant, "savantBuckets": buckets, "users": users, "power": power}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
print("wrote", OUT, round(OUT.stat().st_size / 1e6, 2), "MB")
