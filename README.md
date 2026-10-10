# Distributed Cache with Consistent Hashing

**Project ID:** PST_AD_157 · **Track:** Application Development (stretch) · **Team:** Aranya and Madhur

This repository is the shared starting point for the one-month OJT project. It contains a static browser visualizer and a separate Python simulation. The project demonstrates key placement; it is not a production cache server.

## Project status

- [x] Local Git repository initialized
- [x] Starter folders and implementation created
- [ ] Confirm dataset source, version, fields, and usage terms
- [ ] Run and review the first simulation
- [ ] Complete and evaluate the browser demo
- [ ] Publish the static frontend on GitHub Pages
- [ ] Add measured results, charts, and presentation

No experimental results are claimed yet. In particular, a hit ratio above 90% is a target to test, not an achieved result.

## Repository layout

```text
frontend/             Static HTML, CSS, and JavaScript demo
simulation/           Python model and analysis
simulation/data/      Put the documented dataset here (do not commit large/private files)
simulation/results/   Generated CSVs and charts (ignored by Git)
docs/                 Design notes, screenshots, and presentation assets
```

## Run the browser demo

Open `frontend/index.html` in a modern browser. It is static and can be hosted with GitHub Pages. GitHub Pages does not run Python; run the simulation separately.

## Run the simulation

Use Python 3. Install the listed packages in a virtual environment:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r simulation/requirements.txt
python simulation/run_simulation.py
```

The first run uses a small deterministic demonstration key set so the team can verify the model before connecting the Wikipedia Pageviews Request Sample Dataset. It writes output CSV files and two charts under `simulation/results/`.

## Model notes

- The ring uses a 32-bit unsigned coordinate space.
- Both node positions and keys use the same deterministic SHA-256-based mapping in the starter. This is a documented implementation choice, not a claim about Memcached, Redis Cluster, or Groupcache internals.
- A key is assigned to the first virtual-node position clockwise from its hash, wrapping at the end.
- Adding or removing a node does not guarantee exactly `1/N` movement in a finite key sample. Measure the moved keys for the selected operation and configuration.
- Cache hit ratio needs an ordered request workload, cache capacity, warm-up, eviction rule, and rebalance policy. It is not inferred from ownership movement alone.

## Working together

1. Both partners clone the same GitHub repository once a remote is created, then use `git pull` before starting work.
2. Create a short branch for each change, for example `feature/ring-visualizer` or `analysis/dataset-cleaning`.
3. Commit small, focused changes and push your branch.
4. Open a pull request and have the other partner review it before merging.
5. Avoid editing the same file simultaneously when possible; coordinate shared changes in the project chat.

This local repository has no remote yet. To collaborate across computers, create a GitHub repository, add Madhur as a collaborator, then set its URL as `origin` and push the initial branch. Do not share account passwords or access tokens.

## Next decisions

- Dataset URL/source, exact version/date range, key field(s), and preprocessing rules.
- Whether both programs must share identical key hashes or only the same ring behavior.
- Number of virtual nodes to compare.
- Cache workload and policy for the >90% hit-ratio test.
- GitHub repository URL and GitHub Pages deployment branch/settings.
