# Distributed Cache with Consistent Hashing

**Project ID:** PST_AD_157 · **Track:** Application Development (stretch)

This project demonstrates how a cache assigns keys to servers and how ownership changes when a server joins or leaves. It includes a small browser demo and a Python simulation. It is an educational model, not a production cache service.

## Current status

- [x] Local repository and basic browser demo
- [x] Python model for key distribution, movement, and a synthetic cache workload
- [ ] Identify and document the Wikipedia Pageviews Request Sample Dataset and its permitted use
- [ ] Connect the documented dataset to the analysis
- [ ] Review reproducible results and assess the 90% hit-ratio target
- [ ] Finish and review the expanded dashboard prototype
- [ ] Prepare the report, presentation, and GitHub Pages deployment

The simulation currently generates synthetic keys and a synthetic popularity-skewed request workload. It does not yet use the Wikipedia dataset. A preview chart generated from the synthetic workload showed an 86.2% hit ratio in its post-scale-out window, below the 90% target. Re-run the analysis and record its settings before using any number in the final report.

## Project layout

```text
frontend/                         Runnable browser demo
simulation/                       Python hash ring and cache analysis
simulation/data/                  Dataset source and preprocessing notes
simulation/results/               Generated charts and CSVs (ignored by Git)
simulation/tests/                 Python checks and shared hash vectors
docs/                             Team workflow notes
prototypes/expanded-dashboard/    Preserved, unfinished dashboard design
```

The expanded dashboard is kept as a prototype because its HTML refers to JavaScript modules that were not included. The runnable demo is `frontend/index.html`.

## Run the browser demo

Open `frontend/index.html` in a browser. To serve it locally instead:

```bash
python3 -m http.server 8000 --directory frontend
```

Then visit `http://localhost:8000`.

## Run the Python simulation

From the repository root, create and activate a virtual environment, then install the packages:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -r simulation/requirements.txt
```

Run the analysis:

```bash
python simulation/cache_simulation.py
```

It writes charts and CSV files to `simulation/results/`. The default run uses 10,000 synthetic keys, four cache nodes before scale-out, a fifth node joining halfway through 60,000 requests, and a least-recently-used cache model. Use `python simulation/cache_simulation.py --help` to see options.

To run the included Python checks:

```bash
python -m unittest discover -s simulation/tests -v
```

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

Never commit `.venv/`, private data, or generated result files. Add only data that the dataset terms permit you to share.
