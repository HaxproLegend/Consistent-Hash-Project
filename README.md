# Distributed Cache with Consistent Hashing

**Project ID:** PST_AD_157 · **Track:** Application Development (stretch)

This educational project shows how a cache assigns keys to servers and how ownership changes when a server joins or leaves. It includes an interactive browser demo and a Python simulation. It is not a production cache service.

## Project status

- [x] Interactive browser demo with ring view, node controls, key lookup, virtual nodes, distribution charts, and a cache simulation
- [x] Python model for key distribution, remapping, and a synthetic cache workload
- [ ] Identify and document the Wikipedia Pageviews Request Sample Dataset and its permitted use
- [ ] Connect the documented dataset to the analysis
- [ ] Review reproducible results and assess the 90% hit-ratio target
- [ ] Prepare the report, presentation, and GitHub Pages deployment

The Python simulation currently uses synthetic keys and a synthetic popularity-skewed request workload. It does not yet use the Wikipedia dataset. Record the settings and re-run the analysis before using its numbers in the final report.

## Project layout

```text
frontend/                         Browser demo and its JavaScript modules
  assets/css/                     Demo styles
  assets/img/                     Theme icons
  js/                             Hash ring, browser logic, and cache simulation
  tests/                          JavaScript tests and shared hash vectors
  vendor/                         Local Bootstrap stylesheet
simulation/                       Python hash ring and cache analysis
  data/                           Dataset source and preprocessing notes
  results/                        Generated charts and CSVs (ignored by Git)
  tests/                          Python checks and shared hash vectors
docs/                             Team workflow notes
prototypes/expanded-dashboard/    Early preserved dashboard design
```

## Run the browser demo

Open `frontend/index.html` in a browser. To serve it locally from the project root:

```bash
npm start
```

Then visit `http://localhost:8000`. The project overview is at `frontend/project.html`.

## Run the Python simulation

From the project root, create and activate the virtual environment, then install the packages:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -r simulation/requirements.txt
```

Run the analysis:

```bash
python simulation/cache_simulation.py
```

It writes charts and CSV files to `simulation/results/`. The default run uses 10,000 synthetic keys, four cache nodes before scale-out, a fifth node joining halfway through 60,000 requests, and a least-recently-used cache model. Use `python simulation/cache_simulation.py --help` to see the options.

## Tests

With Node.js 18 or newer, run the browser model checks with `npm test`. With the Python environment activated, run `npm run test:python`.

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
