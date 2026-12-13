# UD Projections Explorer (React)

Static React + TypeScript + Vite port of the Streamlit app. Tabs: Portfolio (exposure board, team lookup, draft slot
analysis), ADP Board, Schedule, Batters and Pitchers. The Analysis tab is not included.

Everything runs in the browser, so it can be hosted free on any static host. Your Underdog draft history is parsed in the
browser and kept in `localStorage`; it is never uploaded anywhere.

## Develop
    npm install
    npm run dev        # http://localhost:5173
    npm test           # unit tests (parity test is skipped unless GOLDEN=<json from the Python app> is set)
    npm run build      # type-check + production build into dist/

## Refreshing the data
Projections, Savant percentiles and ADP are precomputed into `public/data/*.json` (committed). To refresh:

1. Save the FanGraphs OOPSY JSONs as `projections_hitters.json` / `projections_pitchers.json` and export
   `underdog_rankings.csv`, all into one folder (default `./data-src`, or set `UD_SRC`).
2. `npm run data` (downloads Savant percentiles / batted-ball data, falling back to `<UD_SRC>/data_cache`).
3. Commit `public/data` and push; the site redeploys.

Users can also upload a newer rankings CSV in the Portfolio tab ("Draft history file" panel); it is kept in their browser.

## Hosting (free): GitHub Pages
Push to GitHub, then Settings -> Pages -> Source: "GitHub Actions". `.github/workflows/deploy.yml` tests, builds and deploys
on every push to `main`. Asset paths are relative, so project sites (`user.github.io/repo/`) work. Cloudflare Pages / Netlify
also work: build command `npm run build`, output directory `dist`.

## Analysis tab data
The Analysis tab reads `public/data/analysis.json`, which is built from the full contest export. That CSV is ~800 MB, so it is
git-ignored (`the_dinger*.csv`) and only the small JSON summary is committed. Rebuild it locally (needs Python with pandas):

    python scripts/analysis/fetch_stats.py the_dinger_rd1.csv      # MLB ids + 2026 game logs -> analysis-cache/ (git-ignored)
    python scripts/analysis/build_analysis.py the_dinger_rd1.csv   # -> public/data/analysis.json

`build_analysis.py` reads 2025 Savant percentiles from `$UD_SRC/data_cache` (default `../underdog-fantasy-visualizer`).
