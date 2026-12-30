# Reproducible results

All numbers below were produced by `simulation/cache_simulation.py` with the project virtual environment (`.venv`), default seed `42`, 150 virtual nodes per cache node, four nodes before scale-out and `cache-5` joining at request 30,000 of 60,000. Generated CSVs and PNGs are written to `simulation/results/` and are gitignored; `run_config.json` records every setting and the workload source.

## 1. Synthetic rank-popularity workload (default)

Command: `npm run simulation` (equivalent to `python simulation/cache_simulation.py`)

### Key distribution and uniformity (10,000 keys, 4 nodes)

| vnodes / node | CV (%) | max / mean | chi-square |
| ---: | ---: | ---: | ---: |
| 1 | 45.03 | 1.35 | 2027.54 |
| 10 | 36.21 | 1.63 | 1310.92 |
| 50 | 13.01 | 1.16 | 169.20 |
| 150 | 7.10 | 1.09 | 50.37 |

More virtual nodes steadily reduce the coefficient of variation, from 45.0% down to 7.1% at 150 vnodes. A finite sample does not guarantee exactly `1/N` per node, so each topology change is measured rather than assumed.

### Cache hit/miss through the scale-out (capacity 1,000 entries/node, Zipf 1.1)

| Strategy | Keys remapped | Steady state (10,000 req) | After scale-out (2,000 req) | Whole pre-scale-out | Whole post-scale-out |
| --- | ---: | ---: | ---: | ---: | ---: |
| Consistent hashing | 19.92% | 90.89% | 86.25% | 85.94% | 90.88% |
| Modulo hashing | 79.61% | 91.01% | 71.30% | 85.98% | 86.83% |

The 2,000-request "after scale-out" window captures the cold-miss dip immediately after `cache-5` joins. Consistent hashing remaps 19.92% of keys (close to the theoretical `1/5 = 20%`) versus 79.61% for `hash mod N`, and its immediate post-scale-out hit ratio is 15.0 percentage points higher.

### 90% hit-ratio target assessment (synthetic)

- Met in the warmed steady-state window before the change (90.89% consistent, 91.01% modulo) and over the whole post-scale-out period for consistent hashing (90.88%).
- **Not met** during the initial cold-cache warm-up (85.94%) or in the 2,000 requests immediately after the scale-out (86.25% consistent, 71.30% modulo).
- Modulo hashing stays below 90% over the whole post-scale-out period (86.83%).

This does **not** validate the target on real Wikipedia traffic; it only characterises the synthetic model.

## 2. Documented Wikipedia Pageviews sample

Command:

```bash
python simulation/cache_simulation.py \
  --dataset simulation/data/pageviews_sample.csv \
  --dataset-domain ar \
  --capacity 50 \
  --output-dir simulation/results/dataset
```

Source and licensing: `docs/DATASET.md`. This is a 300-article CC0 prefix sample from one hourly Arabic Wikipedia dump, **not** a representative global workload.

### Key distribution (300 keys, 4 nodes)

| vnodes / node | CV (%) | max / mean |
| ---: | ---: | ---: |
| 1 | 45.36 | 1.34 |
| 10 | 39.10 | 1.67 |
| 50 | 19.21 | 1.27 |
| 150 | 11.44 | 1.16 |

### Cache hit/miss (`--capacity 50`, so the caches actually evict)

| Strategy | Keys remapped | Steady state (10,000 req) | After scale-out (2,000 req) |
| --- | ---: | ---: | ---: |
| Consistent hashing | 15.38% | 76.11% | 83.20% |
| Modulo hashing | 79.60% | 76.57% | 81.30% |

With capacity pressure, the fifth node adds 50 total slots (200 → 250), so the post-scale-out hit ratio can rise above the pre-scale-out value; the comparison between strategies at the same moment is the meaningful result. On this sample the hit ratios are well below 90% because the 50-entry-per-node caches cannot hold the popular set — a reminder that ownership movement alone does not determine hit ratio.

## How to read the charts

- `key_distribution.png`: keys per node for each virtual-node setting; ideal line at the even split.
- `uniformity.csv`: CV, max/mean and chi-square statistics per setting.
- `hit_ratio_timeline.png`: hit ratio per 500-request window, with the scale-out marked and the lowest post-change point labelled for each strategy.
- `hit_miss_ratio.png`: hit vs. miss share in the steady-state and after-scale-out windows.
- `hit_miss_summary.csv`: the underlying counts, ratios and remapped-key percentages.
- `run_config.json`: workload source and full configuration for that run.
