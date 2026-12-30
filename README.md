# Distributed Cache with Consistent Hashing

**Project ID:** PST_AD_157 · **Track:** Application Development (stretch)

This educational project shows how a cache assigns keys to servers and how ownership changes when a server joins or leaves. It includes an interactive browser demo and a Python simulation that can run either a synthetic Zipf workload or a documented Wikimedia Pageviews sample. It is not a production cache service.

## Project status

- [x] Interactive browser demo with ring view, node controls, key lookup, virtual nodes, distribution charts, and a cache simulation
- [x] Python model for key distribution, remapping, and a cache workload
- [x] Identify and document the Wikipedia Pageviews Request Sample Dataset and its permitted use (`docs/DATASET.md`)
- [x] Connect the documented dataset to the analysis (`--dataset`, bundled CC0 sample in `simulation/data/`)
- [x] Review reproducible results and assess the 90% hit-ratio target (`docs/RESULTS.md`)
- [x] Prepare the report (`docs/REPORT.md`), presentation (`frontend/presentation.html`), and GitHub Pages deployment (`.github/workflows/pages.yml`, `docs/DEPLOYMENT.md`)

The default run still uses synthetic keys and a synthetic popularity-skewed request workload so the browser and Python models stay fast and easy to compare. The measured numbers in `docs/RESULTS.md` come from recorded runs; do not quote a 90% hit-ratio claim without stating the workload, capacity, and window it applies to.

## Deliverables

| Deliverable | Location |
| --- | --- |
| Interactive browser demo | `frontend/index.html` |
| Slide presentation (12 slides, keyboard navigation, print-to-PDF) | `frontend/presentation.html` |
| Project overview / feature documentation | `frontend/project.html` |
| Full project report | `docs/REPORT.md` |
| Reproducible results & 90% target assessment | `docs/RESULTS.md` |
| Dataset provenance, license & preprocessing | `docs/DATASET.md` |
| GitHub Pages deployment guide | `docs/DEPLOYMENT.md` |
| Team workflow notes | `docs/TEAM_WORKFLOW.md` |

## Project layout

```text
frontend/                         Browser demo and its JavaScript modules
  assets/css/                     Demo and docs styles (charcoal / lime)
  assets/img/                     Theme icons
  js/                             Hash ring, browser logic, and cache simulation
  tests/                          JavaScript tests and shared hash vectors
  vendor/                         Local Bootstrap stylesheet
simulation/                       Python hash ring and cache analysis
  data/                           Documented CC0 pageviews sample
  results/                        Generated charts and CSVs (ignored by Git)
  tests/                          Python checks and shared hash vectors
docs/                             Report, dataset, results, deployment, workflow notes
.github/workflows/pages.yml       GitHub Pages deployment workflow
prototypes/expanded-dashboard/    Early preserved dashboard design
```

## Run the browser demo

Open `frontend/index.html` in a browser. To serve it locally from the project root:

```bash
npm start
```

Then visit `http://localhost:8000`. The project overview is at `frontend/project.html` and the slide presentation is at `frontend/presentation.html` (use ← / → or Space; Print → Save as PDF for a handout).

## Run the Python simulation

From the project root, create and activate the virtual environment, then install the packages:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -r simulation/requirements.txt
```

Run the analysis (synthetic default):

```bash
npm run simulation
# or: python simulation/cache_simulation.py
```

It writes charts, CSVs and `run_config.json` to `simulation/results/`. The default run uses 10,000 synthetic keys, four cache nodes before scale-out, a fifth node joining halfway through 60,000 requests, and a least-recently-used cache model. Use `python simulation/cache_simulation.py --help` to see all options.

To run on the documented CC0 Wikipedia Pageviews sample:

```bash
python simulation/cache_simulation.py \
  --dataset simulation/data/pageviews_sample.csv \
  --dataset-domain ar --capacity 50 \
  --output-dir simulation/results/dataset
```

Full dataset provenance, licensing and commands for a complete hourly Wikimedia dump are in `docs/DATASET.md`.

## Tests

With Node.js 18 or newer, run the browser model checks with `npm test`. Run `npm run test:python` for the Python checks (uses `.venv/bin/python` when present, otherwise `python3`). Both suites share `frontend/tests/vectors.json` to guarantee that the browser and Python hash rings agree.

## Model notes

- Keys and virtual-node positions use a deterministic 32-bit hash. The browser demo and Python ring use the same FNV-1a and finalizer steps over UTF-8 text.
- A key belongs to the first virtual-node position clockwise from its hash, wrapping to the start of the ring when needed.
- Consistent hashing reduces remapping when membership changes, but a finite sample does not guarantee exactly `1/N` movement. Measure each add/remove operation.
- The hit ratio depends on the request order, cache capacity, cache policy, warm-up, and rebalance behavior. Ownership movement alone does not prove a hit-ratio target.

## Collaborating with GitHub

1. Keep `main` stable. Pull the latest `main` before beginning a task.
2. Create a short branch for one change, such as `feature/dataset-input` or `docs/report-results`.
3. Commit a small, focused change and push that branch.
4. Open a pull request so the other teammate can review it before it is merged.
5. Avoid editing the same file at the same time. If Git reports a conflict, agree on the final content together before committing the resolution.

Never commit `.venv/`, private data, or generated result files. Add only data that the dataset terms permit you to share. The bundled `simulation/data/pageviews_sample.csv` is CC0.
