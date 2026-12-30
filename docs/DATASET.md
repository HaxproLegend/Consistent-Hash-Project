# Wikipedia Pageviews Request Sample Dataset

## Source and permitted use

- **Dataset:** Wikimedia Analytics **Pageviews** public hourly dumps
- **Landing page:** https://dumps.wikimedia.org/other/pageviews/
- **Technical documentation:** https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews
- **Exact file used for the bundled sample:** `https://dumps.wikimedia.org/other/pageviews/2026/2026-12/pageviews-20261201-120000.gz` (UTC hour ending 2026-12-01 12:00)
- **License:** All Wikimedia Analytics datasets are released under **CC0 1.0 Universal (public domain dedication)** — https://creativecommons.org/publicdomain/zero/1.0/. Copying, modifying, redistribution and use in reports and code are permitted without attribution; we credit Wikimedia nonetheless.

The public dump is an hourly aggregate of page requests across Wikimedia projects, with automated/bot traffic filtered by KAPOW. It contains no per-user identifiers or IP addresses, only per-article counts.

## File format

Each gzip-compressed file contains space-separated lines with four fields, sorted by `domain_code` then `page_title`:

```
domain_code page_title count_views total_response_size
```

| Field | Meaning |
| --- | --- |
| `domain_code` | Abbreviated domain: `en` = en.wikipedia.org, `ar` = ar.wikipedia.org, `en.m` = mobile English Wikipedia, `""` = non-project requests, etc. |
| `page_title` | Canonical DBkey of the article after `/wiki/` (underscores for spaces). |
| `count_views` | Number of views in that UTC hour. |
| `total_response_size` | Total response bytes (often `0` in current dumps). |

## Preprocessing

`simulation/cache_simulation.py::load_pageviews` performs:

1. Read a raw hourly `.gz` dump or a prepared CSV with a `domain_code,page_title,count_views` header.
2. Keep rows with `count_views > 0` from one `--dataset-domain` (default `en`, or `all` for every domain).
3. Exclude `Main_Page`, `-`, and namespace pages (`Special:`, `Category:`, `Talk:`, `File:`, localized Arabic equivalents, etc.).
4. Sort by descending `count_views` (ties broken by title) and keep the top `--dataset-limit` (default 10,000).
5. Form cache keys `f"{domain_code}:{page_title}"` and a normalised popularity vector from the observed `count_views`.
6. Draw `num_requests` independent requests from that observed distribution with `numpy.random.default_rng(seed).choice(...)`.

Because the request order is resampled with a fixed seed, runs are reproducible while reflecting the real *relative popularity* of the sampled articles. This is a cache workload model, not a replay of the original chronological request stream.

## Bundled sample

`simulation/data/pageviews_sample.csv` is a **small, documented CC0 sample** committed so the dataset mode runs offline:

- **Provenance:** first 200,000 bytes of `pageviews-20261201-120000.gz`, partially decompressed to 22,752 complete lines. Because the dump is sorted alphabetically by `domain_code`, this prefix covers `""`, `a*`, `af`, `als`, `ar`, and related codes — it does **not** contain `en`.
- **Selection:** 300 `ar` (Arabic Wikipedia) article rows with the highest `count_views`, after excluding namespaces and `Main_Page`.
- **Limitations:** this is a *prefix* of one hour and is not representative of global Wikipedia traffic or English Wikipedia. It exists to exercise and document the dataset pipeline. For a representative analysis, download a full hourly file and pass it directly to `--dataset` with `--dataset-domain en`.

## Reproduction

From the project root with the virtual environment activated:

```bash
# Bundled sample (Arabic Wikipedia prefix, 300 keys, capacity constrained)
python simulation/cache_simulation.py \
  --dataset simulation/data/pageviews_sample.csv \
  --dataset-domain ar \
  --capacity 50 \
  --output-dir simulation/results/dataset

# Full English Wikipedia hour (download first; ~40-55 MB compressed)
curl -O https://dumps.wikimedia.org/other/pageviews/2026/2026-12/pageviews-20261201-120000.gz
python simulation/cache_simulation.py \
  --dataset pageviews-20261201-120000.gz \
  --dataset-domain en \
  --dataset-limit 10000 \
  --output-dir simulation/results/wikipedia-en
```

When `--dataset` is used, `--keys` and `--zipf` are ignored; the keyspace and popularity come from the file. `run_config.json` in the output directory records the workload source, domain, key count and all simulation settings.

## Model limitations

- Aggregate hourly counts cannot reconstruct burstiness, temporal locality or client-side caching.
- A fixed-capacity LRU per node is a simplified cache model; there is no replication, consistency protocol, or network transfer cost.
- Keeping only the top N articles truncates the long tail, which can inflate hit ratios compared with the full keyspace.
