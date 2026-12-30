# Team workflow

## Split the work

- **Frontend owner:** improve the runnable browser demo and review the expanded dashboard prototype.
- **Analysis owner:** document the dataset, prepare permitted sample data, and improve the Python simulation and charts.
- **Together:** agree on the key format, hash behavior, workload assumptions, and interpretation of results. Both teammates should be able to explain the full model.

Swap review responsibilities regularly so each teammate understands both parts.

## GitHub routine

1. Start from an up-to-date `main` branch (`git switch main`, then `git pull`).
2. Create a focused branch for one task.
3. Make small changes and commit them with a clear summary.
4. Push the branch and open a pull request.
5. Have the other teammate review the changed files and run instructions before merging.
6. After merge, return to `main` and pull before starting the next task.

Coordinate before editing shared files such as the README. Do not share account passwords or access tokens.

## Before publishing results

- Record the dataset source, version/date range, relevant fields, usage terms, and preprocessing.
- Re-run the simulation from a clean environment and retain its configuration and CSV results.
- Keep synthetic previews distinct from dataset-based measurements.
- Do not claim the 90% hit-ratio target was met unless the measured result supports it.
- The completed report (`docs/REPORT.md`), results (`docs/RESULTS.md`), dataset documentation (`docs/DATASET.md`) and slide deck (`frontend/presentation.html`) are the publication baseline.
- GitHub Pages deploys `frontend/` automatically from `main` via `.github/workflows/pages.yml`; see `docs/DEPLOYMENT.md`. Run the Python analysis separately and, if publishing its charts, copy selected files into `frontend/assets/results/` first.
