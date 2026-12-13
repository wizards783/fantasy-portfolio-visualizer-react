"""Step 1: map the contest's players to MLB ids and download their 2026 game logs.

    python scripts/analysis/fetch_stats.py the_dinger_rd1.csv

Writes analysis-cache/players.json (name -> mlbam) and analysis-cache/gamelogs.json
(mlbam -> {hit: [...], pit: [...]}). Both are git-ignored scratch files.
"""
import json, re, sys, unicodedata, urllib.parse, urllib.request
from pathlib import Path
import pandas as pd

API = "https://statsapi.mlb.com/api/v1"
SEASON = 2026
PREFER = {"Max Muncy": 571970, "Franklin Arias": 808265, "Thomas White": 806258, "Canaan SmithNjigba": 675986}
# the contest has no team column, so same-name players are pinned by hand (Max Muncy = the Dodgers one)
OUT = Path("analysis-cache"); OUT.mkdir(exist_ok=True)

def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)

def key(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s)
    return re.sub(r"[^a-z0-9]", "", s)

def main(csv):
    df = pd.read_csv(csv, usecols=["player_name", "position_name"])
    players = df.groupby("player_name").position_name.agg(lambda s: s.mode().iat[0]).to_dict()
    people, seen = [], set()
    for yr in (SEASON, SEASON - 1, SEASON - 2):          # players who were cut or demoted drop out of the 2026 list
        for p in get(f"{API}/sports/1/players?season={yr}")["people"]:
            if p["id"] not in seen: seen.add(p["id"]); people.append(p)
    # the export lost accented characters (they show up as U+FFFD), so match those names by pattern
    by_key = {}
    for p in people:
        by_key.setdefault(key(p["fullName"]), []).append(p)
    ids, missing = {}, []
    for name, pos in players.items():
        if "\ufffd" in name:
            pat = re.compile("^" + re.escape(name).replace("\ufffd", ".{1,2}") + "$")
            cands = [p for p in people if pat.match(p["fullName"])]
        else:
            cands = by_key.get(key(name), [])
        if not cands and "\ufffd" not in name:
            q = urllib.parse.quote(name)
            cands = [p for p in get(f"{API}/people/search?names={q}&sportIds=1,11,12,13,14,16")["people"]
                     if key(p["fullName"]) == key(name)] or get(f"{API}/people/search?names={q}")["people"]
        if name in PREFER:
            cands = [{"id": PREFER[name], "fullName": name, "primaryPosition": {"abbreviation": "P" if pos in ("SP", "RP") else "X"}}]
        if len(cands) > 1:
            want_pitch = pos in ("SP", "RP")
            narrowed = [p for p in cands if (p["primaryPosition"]["abbreviation"] == "P") == want_pitch]
            cands = narrowed or cands
        if len(cands) == 1:
            ids[name] = cands[0]["id"]
        else:
            missing.append((name, pos, [c["fullName"] for c in cands]))
    print(f"matched {len(ids)}/{len(players)}")
    for m in missing: print("  unmatched/ambiguous:", m)
    (OUT / "players.json").write_text(json.dumps({"ids": ids, "pos": players, "missing": missing}))

    logs, todo = {}, sorted(set(ids.values()))
    for i in range(0, len(todo), 40):
        batch = todo[i:i + 40]
        url = (f"{API}/people?personIds={','.join(map(str, batch))}"
               f"&hydrate=stats(group=%5Bhitting,pitching%5D,type=%5BgameLog%5D,season={SEASON})")
        for p in get(url)["people"]:
            rec = {"hit": [], "pit": []}
            for st in p.get("stats", []):
                grp = "hit" if st["group"]["displayName"] == "hitting" else "pit"
                for sp in st["splits"]:
                    s = sp["stat"]
                    row = {"date": sp["date"], "gp": sp.get("game", {}).get("gamePk"), "team": sp.get("team", {}).get("name")}
                    if grp == "hit":
                        row.update(PA=s["plateAppearances"], H=s["hits"], d2=s["doubles"], d3=s["triples"], HR=s["homeRuns"],
                                   R=s["runs"], RBI=s["rbi"], BB=s["baseOnBalls"], HBP=s["hitByPitch"], SB=s["stolenBases"],
                                   SO=s["strikeOuts"], AB=s["atBats"])
                    else:
                        row.update(outs=s.get("outs", 0), SO=s["strikeOuts"], ER=s["earnedRuns"], W=s["wins"],
                                   GS=s.get("gamesStarted", 0), IP=s["inningsPitched"])
                    rec[grp].append(row)
            logs[p["id"]] = rec
        print(f"  game logs {min(i + 40, len(todo))}/{len(todo)}", end="\r")
    (OUT / "gamelogs.json").write_text(json.dumps(logs))
    print("\nwrote", OUT)

if __name__ == "__main__":
    main(sys.argv[1])
