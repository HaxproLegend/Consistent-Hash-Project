"""Key distribution and cache hit/miss analysis for a consistent hash ring."""

import argparse
import csv
import gzip
import json
import sys
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.ticker import FuncFormatter, PercentFormatter

from hashring import HashRing, hash32

# Where results go, and the nodes in the experiment.
DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parent / "results"

NODES = ["cache-1", "cache-2", "cache-3", "cache-4"]
NEW_NODE = "cache-5"


# Simulation settings.
@dataclass(frozen=True)
class Config:
    num_keys: int = 10_000
    vnode_settings: Tuple[int, ...] = (1, 10, 50, 150)
    num_requests: int = 60_000
    scale_out_at: int = 30_000
    node_capacity: int = 1_000
    zipf_exponent: float = 1.1
    ring_vnodes: int = 150
    window: int = 500
    seed: int = 42
    dataset_path: Optional[Path] = None
    dataset_domain: str = "en"
    dataset_limit: int = 10_000

    @property
    def steady_window(self) -> int:
        """Requests before the scale-out that count as steady state."""
        return min(10_000, self.scale_out_at)

    @property
    def after_window(self) -> int:
        """Requests after the scale-out that count as its aftermath."""
        return min(2_000, self.num_requests - self.scale_out_at)

    # Reject settings the simulation cannot run with.
    def validate(self) -> None:
        positive = {
            "keys": self.num_keys,
            "requests": self.num_requests,
            "capacity": self.node_capacity,
            "ring vnodes": self.ring_vnodes,
            "window": self.window,
        }
        for name, value in positive.items():
            if value < 1:
                raise ValueError(f"{name} must be at least 1, got {value}")
        if self.zipf_exponent < 0:
            raise ValueError(f"zipf exponent must not be negative, got {self.zipf_exponent}")
        if not self.vnode_settings or min(self.vnode_settings) < 1:
            raise ValueError("every virtual-node setting must be at least 1")
        # The timeline needs at least one full window on each side of the scale-out.
        if not self.window <= self.scale_out_at <= self.num_requests - self.window:
            raise ValueError(
                f"scale-out point must leave at least one {self.window}-request window on "
                f"each side: expected {self.window}..{self.num_requests - self.window}, "
                f"got {self.scale_out_at}"
            )
        if self.dataset_limit < 1:
            raise ValueError(f"dataset limit must be at least 1, got {self.dataset_limit}")
        if self.dataset_path is not None and not Path(self.dataset_path).is_file():
            raise ValueError(f"dataset file not found: {self.dataset_path}")


# Colours match the browser visualisation (same node -> same colour).
SURFACE = "#111111"
INK = "#f0f0f0"
INK_SECONDARY = "#a5a5a5"
MUTED = "#666666"
GRID = "#272727"
AXIS = "#3a3a3a"
NODE_COLORS = ["#e8ff00", "#ff4d00", "#4de0c0", "#7aa2ff"]
HIT_COLOR, MISS_COLOR = "#e8ff00", "#ff4d00"
STRATEGY_COLORS = {"Consistent hashing": "#4de0c0", "Modulo hashing": "#c792ff"}

# Shared matplotlib style.
CHART_STYLE = {
    "figure.facecolor": SURFACE,
    "axes.facecolor": SURFACE,
    "savefig.facecolor": SURFACE,
    "font.family": "sans-serif",
    "font.size": 10,
    "text.color": INK,
    "axes.labelcolor": INK_SECONDARY,
    "axes.edgecolor": AXIS,
    "axes.titlesize": 12,
    "axes.titleweight": "semibold",
    "axes.titlelocation": "left",
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.spines.left": False,
    "axes.grid": True,
    "axes.grid.axis": "y",
    "axes.axisbelow": True,
    "grid.color": GRID,
    "grid.linewidth": 1,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "xtick.labelcolor": INK_SECONDARY,
    "ytick.labelcolor": INK_SECONDARY,
    "ytick.left": False,
    "legend.frameon": False,
}

# Axis labels with thousands separators.
thousands = FuncFormatter(lambda value, _: f"{value:,.0f}")


# ---------------------------------------------------------------------------
# Part 1: key distribution uniformity
# ---------------------------------------------------------------------------

def key_distribution(keys, vnode_settings):
    """Count of keys per node for each virtual-node setting (long format)."""
    rows = []
    for vnodes in vnode_settings:
        ring = HashRing(NODES, vnodes=vnodes)
        owners = pd.Series([ring.lookup(key) for key in keys])
        counts = owners.value_counts().reindex(NODES, fill_value=0)
        rows.extend({"vnodes": vnodes, "node": node, "keys": int(count)}
                    for node, count in counts.items())
    return pd.DataFrame(rows)


def uniformity(distribution):
    """Per-setting spread statistics. A perfectly uniform ring has CV = 0."""
    grouped = distribution.groupby("vnodes")["keys"]
    stats = grouped.agg(mean="mean", std=lambda s: s.std(ddof=0), min="min", max="max")
    stats["cv_pct"] = stats["std"] / stats["mean"] * 100
    stats["max_over_mean"] = stats["max"] / stats["mean"]
    # Chi-square statistic against the uniform expectation (3 degrees of freedom).
    stats["chi_square"] = grouped.apply(lambda s: ((s - s.mean()) ** 2 / s.mean()).sum())
    return stats.reset_index()


# Grouped bar chart: keys per node for each virtual-node setting.
def plot_distribution(distribution, stats, path):
    pivot = distribution.pivot(index="vnodes", columns="node", values="keys")[NODES]
    total_keys = int(pivot.iloc[0].sum())
    ideal = total_keys / len(NODES)

    fig, ax = plt.subplots(figsize=(8, 4.5))
    x = np.arange(len(pivot))
    bar_width = 0.17
    step = 0.19
    for i, node in enumerate(NODES):
        offset = (i - (len(NODES) - 1) / 2) * step
        ax.bar(x + offset, pivot[node], bar_width, color=NODE_COLORS[i], label=node)

    ax.axhline(ideal, color=INK_SECONDARY, linewidth=1)
    ax.text(len(pivot) - 0.5, ideal, f" ideal {ideal:,.0f}", color=INK_SECONDARY,
            va="center", ha="left", fontsize=9)

    labels = [f"{row.vnodes} vnode{'s' if row.vnodes > 1 else ''} per node\nCV {row.cv_pct:.1f}%"
              for row in stats.itertuples()]
    ax.set_xticks(x, labels)
    ax.set_xlim(-0.5, len(pivot) - 0.5)
    ax.yaxis.set_major_formatter(thousands)
    ax.set_ylabel("Keys stored")
    ax.set_title(f"Keys per node: {total_keys:,} keys hashed across {len(NODES)} cache nodes", pad=34)
    ax.legend(ncol=len(NODES), loc="lower left", bbox_to_anchor=(0, 1.0),
              handlelength=1, handleheight=1, columnspacing=1.5, borderaxespad=0.3)
    fig.tight_layout()
    fig.savefig(path, dpi=160)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Part 2: cache hit vs. miss ratio through a scale-out
# ---------------------------------------------------------------------------

# Least-recently-used cache with a fixed capacity.
class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.entries = OrderedDict()

    def get(self, key):
        """True on a hit. On a miss the value is loaded from the database and cached."""
        if key in self.entries:
            self.entries.move_to_end(key)
            return True
        self.entries[key] = True
        if len(self.entries) > self.capacity:
            self.entries.popitem(last=False)
        return False


# ---------------------------------------------------------------------------
# Optional Wikimedia pageviews input
# ---------------------------------------------------------------------------

SKIP_PREFIXES = (
    "Special:", "Category:", "Talk:", "User:", "User_talk:", "File:",
    "Template:", "Help:", "Wikipedia:", "Portal:", "Draft:", "Module:",
    "MediaWiki:", "Category_talk:", "Template_talk:",
    # Localised namespace prefixes present in the Arabic Wikipedia sample.
    "خاص:", "ملف:", "تصنيف:", "نقاش:", "مستخدم:", "قالب:", "مساعدة:", "ويكيبيديا:",
)
SKIP_TITLES = {"Main_Page", "الصفحة_الرئيسة", "الصفحة_الرئيسية", "-"}


def load_pageviews(path, domain="en", limit=10_000):
    """Read observed article popularity from a Wikimedia pageviews dump or CSV.

    Accepts either a raw hourly `.gz` dump from
    https://dumps.wikimedia.org/other/pageviews/ (space-separated columns:
    domain_code, page_title, count_views, total_response_size) or a prepared
    CSV with a header containing those first three columns. Returns `(keys,
    popularity)` where keys are `domain:page_title` strings and `popularity`
    is a normalised probability vector in the same order.

    The top `limit` articles by `count_views` are kept so the keyspace and
    runtime stay bounded on small machines. Namespace pages (Special:,
    Category:, Talk:, ...) and `Main_Page` are excluded because they are not
    cacheable article content.
    """
    path = Path(path)
    rows = []
    if path.suffix == ".gz":
        opener = lambda: gzip.open(path, "rt", encoding="utf-8", errors="replace")
    else:
        opener = lambda: path.open("r", encoding="utf-8", errors="replace")

    with opener() as handle:
        first = handle.readline()
        handle.seek(0)
        is_csv = first.lstrip().lower().startswith(("domain_code", '"domain_code"'))
        if is_csv:
            reader = csv.DictReader(handle)
            for row in reader:
                rows.append((row["domain_code"], row["page_title"], int(row["count_views"])))
        else:
            for line in handle:
                parts = line.split()
                if len(parts) < 3:
                    continue
                try:
                    rows.append((parts[0], parts[1], int(parts[2])))
                except ValueError:
                    continue

    selected = [
        (code, title, views)
        for code, title, views in rows
        if (domain is None or domain == "all" or code == domain)
        and views > 0
        and title not in SKIP_TITLES
        and not title.startswith(SKIP_PREFIXES)
    ]
    selected.sort(key=lambda item: (-item[2], item[1]))
    selected = selected[:limit]
    if not selected:
        raise ValueError(f"no usable pageviews rows in {path} for domain {domain!r}")

    keys = [f"{code}:{title}" for code, title, _ in selected]
    counts = np.array([views for _, _, views in selected], dtype=float)
    popularity = counts / counts.sum()
    return keys, popularity


def owner_maps(keys, ring_vnodes):
    """key -> node before and after the scale-out, for each routing strategy."""
    ring = HashRing(NODES, vnodes=ring_vnodes)
    consistent_before = {key: ring.lookup(key) for key in keys}
    ring.add_node(NEW_NODE)
    consistent_after = {key: ring.lookup(key) for key in keys}

    before, after = NODES, NODES + [NEW_NODE]
    modulo_before = {key: before[hash32(key) % len(before)] for key in keys}
    modulo_after = {key: after[hash32(key) % len(after)] for key in keys}
    return {
        "Consistent hashing": (consistent_before, consistent_after),
        "Modulo hashing": (modulo_before, modulo_after),
    }


def replay(requests, before, after, config):
    """Replay the workload; return one hit/miss boolean per request."""
    caches = {node: LRUCache(config.node_capacity) for node in NODES + [NEW_NODE]}
    hits = np.empty(len(requests), dtype=bool)
    for i, key in enumerate(requests):
        owner = (before if i < config.scale_out_at else after)[key]
        hits[i] = caches[owner].get(key)
    return hits


# Replay one skewed workload under both routing strategies.
def simulate_cache(keys, config, popularity=None):
    rng = np.random.default_rng(config.seed)
    if popularity is None:
        popularity = 1 / np.arange(1, len(keys) + 1) ** config.zipf_exponent
        popularity /= popularity.sum()
    else:
        popularity = np.asarray(popularity, dtype=float)
        popularity = popularity / popularity.sum()
    requests = rng.choice(keys, size=config.num_requests, p=popularity)

    frames, remapped = [], {}
    for strategy, (before, after) in owner_maps(keys, config.ring_vnodes).items():
        remapped[strategy] = sum(before[key] != after[key] for key in keys) / len(keys)
        frames.append(pd.DataFrame({
            "request": np.arange(config.num_requests),
            "strategy": strategy,
            "hit": replay(requests, before, after, config),
        }))
    return pd.concat(frames, ignore_index=True), remapped


# Hits and misses before and after the scale-out, per strategy.
def hit_miss_summary(log, remapped, config):
    scale_out = config.scale_out_at
    phases = {
        "Steady state": (scale_out - config.steady_window, scale_out),
        "After scale-out": (scale_out, scale_out + config.after_window),
    }
    rows = []
    for phase, (start, end) in phases.items():
        window = log[(log["request"] >= start) & (log["request"] < end)]
        for strategy, hits in window.groupby("strategy")["hit"]:
            rows.append({
                "strategy": strategy,
                "phase": phase,
                "requests": len(hits),
                "hits": int(hits.sum()),
                "misses": int((~hits).sum()),
                "hit_ratio": hits.mean(),
                "miss_ratio": 1 - hits.mean(),
                "keys_remapped_pct": remapped[strategy] * 100,
            })
    return pd.DataFrame(rows).sort_values(["strategy", "phase"], ascending=[True, False],
                                          ignore_index=True)


# Stacked bar chart: hit vs. miss ratio.
def plot_hit_miss(summary, path):
    labels = [f"{row.strategy}\n{row.phase.lower()}" for row in summary.itertuples()]
    y = np.arange(len(summary))[::-1]

    fig, ax = plt.subplots(figsize=(8, 3.8))
    bars = [
        ("Hit", summary["hit_ratio"], np.zeros(len(summary)), HIT_COLOR),
        ("Miss", summary["miss_ratio"], summary["hit_ratio"], MISS_COLOR),
    ]
    for name, widths, lefts, color in bars:
        # The surface-coloured edge is the gap between stacked segments.
        ax.barh(y, widths, left=lefts, height=0.5, color=color, label=name,
                edgecolor=SURFACE, linewidth=2)
        for yi, width, left in zip(y, widths, lefts):
            if width >= 0.08:
                ax.text(left + width / 2, yi, f"{width:.1%}", ha="center", va="center",
                        color="white", fontsize=9, fontweight="semibold")

    ax.set_yticks(y, labels)
    ax.set_xlim(0, 1)
    ax.xaxis.set_major_formatter(PercentFormatter(1))
    ax.set_xlabel("Share of requests")
    ax.grid(False)
    ax.spines["bottom"].set_visible(False)
    ax.set_title("Cache hit vs. miss ratio when a 5th node joins", pad=30)
    ax.legend(ncol=2, loc="lower left", bbox_to_anchor=(0, 1.0),
              handlelength=1, handleheight=1, borderaxespad=0.3)
    fig.tight_layout()
    fig.savefig(path, dpi=160)
    plt.close(fig)


# Line chart: hit ratio over time.
def plot_timeline(log, config, path):
    window = config.window
    windowed = (log.assign(window=log["request"] // window)
                   .groupby(["strategy", "window"])["hit"].mean()
                   .unstack("strategy"))
    windowed.index = (windowed.index + 1) * window

    fig, ax = plt.subplots(figsize=(8, 4.2))
    for strategy, color in STRATEGY_COLORS.items():
        ax.plot(windowed.index, windowed[strategy], color=color, linewidth=2, label=strategy,
                solid_capstyle="round", solid_joinstyle="round")

    ax.vlines(config.scale_out_at, 0, 1, color=AXIS, linewidth=1)
    ax.text(config.scale_out_at, 1.03, f"{NEW_NODE} joins", color=INK_SECONDARY, fontsize=9,
            ha="center", va="bottom")

    # Label the lowest point of each line: the cost of the scale-out. The
    # labels sit on opposite sides of the marker so they stay clear of the lines.
    after = windowed[windowed.index > config.scale_out_at]
    label_side = {"Consistent hashing": ((-9, -7), "right"), "Modulo hashing": ((9, -2), "left")}
    for strategy, color in STRATEGY_COLORS.items():
        low_x, low_y = after[strategy].idxmin(), after[strategy].min()
        offset, align = label_side[strategy]
        ax.plot(low_x, low_y, "o", color=color, markersize=7,
                markeredgecolor=SURFACE, markeredgewidth=2)
        ax.annotate(f"{low_y:.0%}", (low_x, low_y), xytext=offset, textcoords="offset points",
                    color=INK, fontsize=9, va="center", ha=align)

    ax.set_ylim(0, 1.1)
    ax.set_yticks(np.arange(0, 1.01, 0.25))
    ax.yaxis.set_major_formatter(PercentFormatter(1))
    ax.xaxis.set_major_formatter(thousands)
    ax.set_xlim(0, config.num_requests)
    ax.set_xlabel("Requests served")
    ax.set_ylabel(f"Hit ratio (per {window:,} requests)")
    ax.set_title("Cache hit ratio over time", pad=30)
    ax.legend(ncol=2, loc="lower left", bbox_to_anchor=(0, 1.0), borderaxespad=0.3)
    fig.tight_layout()
    fig.savefig(path, dpi=160)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def run(config, output_dir):
    """Run both analyses and write every CSV and chart to `output_dir`."""
    config.validate()
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    if config.dataset_path is not None:
        keys, popularity = load_pageviews(
            config.dataset_path, domain=config.dataset_domain, limit=config.dataset_limit)
        source = str(config.dataset_path)
        workload = "Wikipedia Pageviews (observed counts)"
    else:
        keys = [f"user:{i}" for i in range(config.num_keys)]
        popularity = None
        source = "synthetic rank-popularity (Zipf)"
        workload = "synthetic Zipf"

    manifest = {
        "workload": workload,
        "source": source,
        "domain": config.dataset_domain if config.dataset_path else None,
        "num_keys": len(keys),
        "num_requests": config.num_requests,
        "scale_out_at": config.scale_out_at,
        "node_capacity": config.node_capacity,
        "ring_vnodes": config.ring_vnodes,
        "zipf_exponent": config.zipf_exponent if popularity is None else None,
        "vnode_settings": list(config.vnode_settings),
        "window": config.window,
        "seed": config.seed,
        "nodes": NODES + [NEW_NODE],
    }
    (output_dir / "run_config.json").write_text(json.dumps(manifest, indent=2) + "\n")

    with plt.rc_context(CHART_STYLE):
        distribution = key_distribution(keys, config.vnode_settings)
        stats = uniformity(distribution)
        distribution.to_csv(output_dir / "key_distribution.csv", index=False)
        stats.to_csv(output_dir / "uniformity.csv", index=False)
        plot_distribution(distribution, stats, output_dir / "key_distribution.png")

        log, remapped = simulate_cache(keys, config, popularity)
        summary = hit_miss_summary(log, remapped, config)
        summary.to_csv(output_dir / "hit_miss_summary.csv", index=False)
        plot_hit_miss(summary, output_dir / "hit_miss_ratio.png")
        plot_timeline(log, config, output_dir / "hit_ratio_timeline.png")

    return distribution, stats, summary


# Read and check the command-line options.
def parse_args(argv=None):
    defaults = Config()
    parser = argparse.ArgumentParser(
        description="Simulate key distribution and cache hit ratio on a consistent hash ring.")
    parser.add_argument("--keys", type=int, default=defaults.num_keys,
                        help="distinct keys in the keyspace (default: %(default)s)")
    parser.add_argument("--requests", type=int, default=defaults.num_requests,
                        help="read requests to replay (default: %(default)s)")
    parser.add_argument("--scale-out-at", type=int, default=None,
                        help="request index at which the 5th node joins (default: half way)")
    parser.add_argument("--capacity", type=int, default=defaults.node_capacity,
                        help="LRU entries per cache node (default: %(default)s)")
    parser.add_argument("--ring-vnodes", type=int, default=defaults.ring_vnodes,
                        help="virtual nodes per node in the cache simulation (default: %(default)s)")
    parser.add_argument("--zipf", type=float, default=defaults.zipf_exponent,
                        help="popularity skew of the workload (default: %(default)s)")
    parser.add_argument("--window", type=int, default=defaults.window,
                        help="requests per point on the timeline (default: %(default)s)")
    parser.add_argument("--seed", type=int, default=defaults.seed,
                        help="random seed for the workload (default: %(default)s)")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR,
                        help="where to write CSVs and charts (default: %(default)s)")
    parser.add_argument("--dataset", type=Path, default=None,
                        help="Wikimedia pageviews .gz dump or prepared CSV "
                             "(replaces synthetic keys and Zipf popularity)")
    parser.add_argument("--dataset-domain", default="en",
                        help="domain_code to keep from a pageviews dump, or 'all' "
                             "(default: %(default)s, i.e. en.wikipedia.org)")
    parser.add_argument("--dataset-limit", type=int, default=defaults.dataset_limit,
                        help="top articles by view count to keep (default: %(default)s)")
    args = parser.parse_args(argv)

    config = Config(
        num_keys=args.keys,
        num_requests=args.requests,
        scale_out_at=args.requests // 2 if args.scale_out_at is None else args.scale_out_at,
        node_capacity=args.capacity,
        zipf_exponent=args.zipf,
        ring_vnodes=args.ring_vnodes,
        window=args.window,
        seed=args.seed,
        dataset_path=args.dataset,
        dataset_domain=args.dataset_domain,
        dataset_limit=args.dataset_limit,
    )
    try:
        config.validate()
    except ValueError as error:
        parser.error(str(error))
    return config, args.output_dir


# Run the analysis and print the results.
def main(argv=None):
    config, output_dir = parse_args(argv)
    try:
        distribution, stats, summary = run(config, output_dir)
    except OSError as error:
        print(f"error: could not write to {output_dir}: {error}", file=sys.stderr)
        return 1

    source = str(config.dataset_path) if config.dataset_path else "synthetic Zipf workload"
    print(f"Workload: {source}")
    print(f"Key distribution across {len(NODES)} nodes")
    print(distribution.pivot(index="vnodes", columns="node", values="keys").to_string())
    print("\nUniformity")
    print(stats.round(2).to_string(index=False))
    print(f"\nCache simulation: {config.num_requests:,} requests, "
        f"{NEW_NODE} joins at {config.scale_out_at:,}")
    print(summary.round(4).to_string(index=False))
    print(f"\nWrote charts and CSVs to {output_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
