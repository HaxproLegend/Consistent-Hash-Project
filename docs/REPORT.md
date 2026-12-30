# Distributed Cache with Consistent Hashing — Project Report

**Project ID:** PST_AD_157 · **Track:** Application Development (stretch)
**Author:** Aranya Datta · **Last updated:** 2026-12-30

---

## 1. Abstract

A distributed cache spreads keys over several independent LRU cache nodes in front of a database. The naive routing rule `hash(key) mod N` works while `N` is fixed, but adding or removing one node changes the destination of almost every key, causing a cold-miss storm. This project implements and explains **consistent hashing**: keys and virtual-node positions share one 32-bit ring, and a key is owned by the first virtual node clockwise from its hash. We built (a) an interactive browser demo with ring visualisation, topology controls, key lookup, uniformity charts and a live cache simulation, and (b) a Python analysis with the same hash contract, supporting both a reproducible synthetic Zipf workload and a documented CC0 Wikimedia Pageviews sample. Measured on the default synthetic workload at 150 virtual nodes per node, adding a fifth node remaps **19.92%** of keys under consistent hashing versus **79.61%** under `mod N`, and the hit ratio in the first 2,000 requests after the change is **86.25%** versus **71.30%**. We assess the 90% hit-ratio target carefully against warm-up, capacity and workload source rather than reporting a single flattering number.

## 2. Problem statement and objectives

**Problem.** When a cache tier grows or shrinks, `hash(key) mod N` invalidates roughly `1 - 1/N_new` of the keyspace. For 4 → 5 nodes that is 80% of keys, so almost every request misses its new cache node and falls through to the database at once.

**Objectives.**
1. Implement a consistent hash ring with virtual nodes and compare it against `mod N`.
2. Make the browser and Python implementations agree exactly on hashes and ownership.
3. Visualise ownership, key movement, distribution evenness and cache hit ratio.
4. Connect the analysis to a real, permitted request-distribution dataset.
5. Produce reproducible results and an honest assessment of a 90% hit-ratio target.

## 3. Background and related work

Consistent hashing was introduced by Karger et al. (1997) for distributed caching, with the property that adding one node to a ring of `N` nodes moves only about `1/(N+1)` of keys. Virtual nodes (multiple ring positions per physical node) reduce variance in arc lengths, improving load balance; a practical treatment is found in the memcached client literature and in the original Chord DHT paper (Stoica et al., 2001).

The request distribution of web objects is heavy-tailed: a small number of popular pages account for most requests. Zipf's law (`P(rank = i) ∝ 1/i^s`) is the standard synthetic model; real observations are available from Wikimedia's public hourly Pageviews dumps, which we use as an optional input.

## 4. System design

### 4.1 Architecture

```text
frontend/                         Browser app (no build step)
  js/hashring.js                  Pure hash32 + HashRing (Node & browser)
  js/simulation.js                Pure LRU + Zipf workload + cache replay
  js/app.js                       Ring rendering, topology controls, lookup
  js/sim-view.js                  Timeline and hit/miss charts
  tests/vectors.json              Shared hash & ownership vectors
  index.html / project.html / presentation.html

simulation/                       Python analysis
  hashring.py                     Same hash32 + HashRing contract
  cache_simulation.py             Uniformity, LRU replay, dataset loader, charts
  data/pageviews_sample.csv       Small CC0 Wikimedia sample
  tests/                          Python unit tests

docs/                             REPORT, RESULTS, DATASET, TEAM_WORKFLOW, DEPLOYMENT
```

Both `hashring.js` and `simulation.js` are plain logic modules with dual export for Node and the browser, so the same code is unit-tested and rendered.

### 4.2 Hash contract

A single deterministic 32-bit hash is used for both keys and virtual-node positions:

1. Start with FNV-1a offset basis `0x811c9dc5`.
2. For each UTF-8 byte `b`: `h = (h XOR b) × 0x01000193 (mod 2^32)`.
3. Apply the MurmurHash3 32-bit finalizer (`h ^= h >> 16; h *= 0x85ebca6b; h ^= h >> 13; h *= 0xc2b2ae35; h ^= h >> 16`), masking to 32 bits.

In JavaScript, `Math.imul` produces the exact low 32 bits of each product as a signed int32, and the final `>>> 0` restores the unsigned value. In Python, `& 0xFFFFFFFF` performs the equivalent masking. Shared test vectors — including multi-byte UTF-8 keys `"héllo"`, `"键"` and `"🙂 emoji key"` — assert bit-for-bit equality between the two implementations.

### 4.3 Ring lookup and virtual nodes

A physical node `id` with virtual-node count `v` occupies positions `hash32(f"{id}#{r}")` for `r = 0..v-1`. Positions are sorted by hash, breaking ties by node id. A key is owned by the first position with `hash ≥ hash32(key)`, wrapping from the end of the ring back to index 0. Binary search (`successorIndex` in JS, `bisect_left` in Python) makes lookup `O(log(vN))`.

Increasing `v` reduces the variance of the arcs owned by each node. With only 10,000 keys and 4 nodes, the measured coefficient of variation falls from **45.03%** at `v = 1` to **7.10%** at `v = 150`.

### 4.4 Cache and workload model

Each node holds an independent LRU cache of fixed capacity (`OrderedDict` in Python, `Map` insertion order in JS). On a miss the key is inserted and the least recently used entry is evicted when capacity is exceeded. Both strategies see the *same* request sequence:

- **Synthetic (default):** 10,000 keys `user:0..user:9999`, popularity `∝ 1/rank^1.1`, 60,000 requests, seed 42.
- **Observed dataset (optional):** observed `count_views` from a Wikimedia Pageviews dump or the bundled CC0 sample, normalised into a probability vector.

`cache-5` joins at request 30,000. Before that, owner maps use 4 nodes; after that, 5 nodes. Both consistent hashing and `hash mod N` are replayed on identical LRU caches so the comparison isolates the routing strategy.

## 5. Implementation verification

- **Shared vectors:** `frontend/tests/vectors.json` pins 8 hash values and 40 ring + modulo owners; both test suites read it.
- **JavaScript:** 23 tests (`npm test`) covering vectors, binary search vs linear scan, wraparound, add/remove symmetry, setVnodes, LRU eviction, Zipf determinism and strategy comparison.
- **Python:** 22 tests (`npm run test:python`) covering vectors, config validation, LRU, uniformity, reproducibility, CLI and dataset loading/end-to-end execution.
- **Browser:** verified in dark and light themes at desktop and mobile widths, with topology changes, key lookup and replay; zero console errors.

## 6. Results

Full tables and charts are in `docs/RESULTS.md`; generated PNGs and CSVs are written to `simulation/results/` (gitignored).

### 6.1 Synthetic workload (10,000 keys, 4 → 5 nodes, capacity 1,000/node, 150 vnodes)

| Strategy | Keys remapped | Steady state (10,000 req) | First 2,000 req after scale-out | Whole post-scale-out |
| --- | ---: | ---: | ---: | ---: |
| Consistent hashing | 19.92% | 90.89% | 86.25% | 90.88% |
| `hash mod N` | 79.61% | 91.01% | 71.30% | 86.83% |

The theoretical movement when adding a node to a 4-node ring is `1/5 = 20%`; the measured 19.92% is close. For `mod N` the expected movement is `4/5 = 80%`, and 79.61% was measured. Both strategies warm up identically (85.94% and 85.98% over the full pre-scale-out run), so the divergence after request 30,000 is caused by the routing change alone. Consistent hashing's immediate post-scale-out hit ratio is **14.95 percentage points** higher.

### 6.2 Documented CC0 Wikipedia Pageviews sample

`simulation/data/pageviews_sample.csv` contains 300 real `ar` (Arabic Wikipedia) article rows from the first 200 KB of `pageviews-20261201-120000.gz`, under CC0 1.0. Run with `--dataset-domain ar --capacity 50`:

| Strategy | Keys remapped | Steady state (10,000 req) | First 2,000 req after scale-out |
| --- | ---: | ---: | ---: |
| Consistent hashing | 15.38% | 76.11% | 83.20% |
| `hash mod N` | 79.60% | 76.57% | 81.30% |

Two observations are worth highlighting. First, even with real observed popularity, `mod N` remaps ~80% of keys while consistent hashing remaps ~15–20%, confirming that the movement result is workload-independent. Second, with 50 entries per node the caches are capacity-constrained, so hit ratios sit around 76–83%; adding a fifth node increases total capacity from 200 to 250 entries, which can *raise* the hit ratio after the change. Hit ratio is therefore a joint function of routing, capacity, warm-up and popularity — ownership movement alone cannot prove a target.

## 7. Assessment of the 90% hit-ratio target

| Condition | Consistent | Modulo | Meets 90%? |
| --- | ---: | ---: | --- |
| Synthetic, warmed steady state | 90.89% | 91.01% | Yes (both) |
| Synthetic, initial cold warm-up (all 30,000 pre-change req) | 85.94% | 85.98% | No |
| Synthetic, first 2,000 req after scale-out | 86.25% | 71.30% | No |
| Synthetic, all 30,000 post-change req | 90.88% | 86.83% | Consistent only |
| CC0 sample, capacity 50, steady state | 76.11% | 76.57% | No |
| CC0 sample, capacity 50, first 2,000 req after scale-out | 83.20% | 81.30% | No |

**Conclusion.** The 90% target is met only for the warmed synthetic workload with generous cache capacity (1,000 entries/node for 10,000 keys, Zipf 1.1) — and for consistent hashing over the longer post-scale-out period. It is **not** met during warm-up or immediately after scale-out, nor on the capacity-constrained real-data sample. We therefore do not claim the target has been achieved in general. To make a defensible claim for a production setting one would need a full representative trace, a specified capacity/key ratio, a defined measurement window, and a stated policy for handling scale-out cold misses (for example, lazy warm-up, replica migration or a bounded request surge to the database).

## 8. Limitations and threats to validity

- **Request order:** the dataset mode resamples independent requests from observed hourly counts, so chronological bursts and temporal locality are not reproduced.
- **Truncated keyspace:** keeping only the top N articles removes the long tail, which tends to inflate hit ratios relative to the full keyspace.
- **Sample bias:** the bundled 300-row sample is an alphabetical prefix of one Arabic Wikipedia hour, not a representative global workload. It exists to exercise the pipeline offline.
- **Cache model:** independent LRU per node with no replication, no cache coordination, no network latency and no origin database model.
- **Browser vs Python request streams:** the two use different seeded PRNGs (`mulberry32` vs NumPy PCG64), so their timeline charts are structurally comparable but not numerically identical for the same seed. Their hash rings and owner maps are identical.

## 9. Ethical and licensing considerations

The Wikimedia Pageviews data contains aggregate per-article counts only — no user identifiers or IP addresses. All Wikimedia Analytics datasets are dedicated to the public domain under **CC0 1.0**, permitting copying, modification, redistribution and inclusion in reports. The bundled sample is small (~14 KB) and its source, hour and preprocessing are documented in `docs/DATASET.md`. Full hourly dumps (~40–55 MB compressed) are kept out of Git.

## 10. Conclusion and future work

Consistent hashing with virtual nodes delivers the expected behavioural benefit: adding a fifth node moves ~20% of keys instead of ~80%, and in the synthetic model preserves ~15 percentage points more hits immediately after the change. The implementation is verified by 45 automated tests plus shared cross-language vectors, and the same model is available both as an interactive browser demo and as a reproducible Python analysis connected to a real CC0 dataset.

Natural extensions: ingest a full multi-hour English Wikipedia dump to study diurnal effects; add replication and hot-key handling; model cache warm-up or ownership transfer during rebalancing; measure origin-database load and tail latency, not just hit ratio; and deploy the static demo and slide deck via GitHub Pages (see `docs/DEPLOYMENT.md`).

## 11. Reproducibility appendix

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r simulation/requirements.txt

npm test                 # 23 JavaScript tests
npm run test:python      # 22 Python tests
npm run simulation       # default synthetic run -> simulation/results/

python simulation/cache_simulation.py \
  --dataset simulation/data/pageviews_sample.csv \
  --dataset-domain ar --capacity 50 \
  --output-dir simulation/results/dataset
```

Every run writes `run_config.json` alongside `key_distribution.csv`, `uniformity.csv`, `hit_miss_summary.csv` and three PNG charts. The browser demo needs no installation: open `frontend/index.html`, or run `npm start` and visit `http://localhost:8000`.

## 12. References

1. D. Karger, E. Lehman, T. Leighton, R. Panigrahy, M. Levine, D. Lewin. *Consistent Hashing and Random Trees: Distributed Caching Protocols for Relieving Hot Spots on the World Wide Web.* STOC 1997.
2. I. Stoica, R. Morris, D. Karger, M. F. Kaashoek, H. Balakrishnan. *Chord: A Scalable Peer-to-peer Lookup Service for Internet Applications.* SIGCOMM 2001.
3. Wikimedia Foundation. *Analytics Datasets: Pageviews* — https://dumps.wikimedia.org/other/pageviews/ and https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews (CC0 1.0).
4. A. Appleby. *MurmurHash3* (32-bit finalizer) — https://github.com/aappleby/smhasher.
