"""Starter consistent-hashing simulation for PST_AD_157.

Run from the repository root: python simulation/run_simulation.py
The demo key list is synthetic and only checks the model. Replace it with a
well-documented dataset preprocessing step before reporting project results.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd

RING_SIZE = 2**32
ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / "results"
DEMO_KEYS = [f"pageview:{i:04d}" for i in range(1000)]


def hash32(value: str) -> int:
    """Map text deterministically to an unsigned 32-bit ring coordinate."""
    digest = hashlib.sha256(value.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % RING_SIZE


def build_ring(node_ids: list[str], virtual_nodes: int) -> list[tuple[int, str]]:
    if not node_ids:
        raise ValueError("At least one cache node is required")
    if virtual_nodes < 1:
        raise ValueError("virtual_nodes must be at least 1")
    ring = []
    for node_id in node_ids:
        for replica in range(virtual_nodes):
            position = hash32(f"{node_id}#vnode-{replica}")
            ring.append((position, node_id))
    return sorted(ring)


def owner_for(key: str, ring: list[tuple[int, str]]) -> str:
    position = hash32(key)
    for node_position, node_id in ring:
        if node_position >= position:
            return node_id
    return ring[0][1]  # clockwise wrap-around


def assignments(keys: list[str], node_ids: list[str], virtual_nodes: int) -> dict[str, str]:
    ring = build_ring(node_ids, virtual_nodes)
    return {key: owner_for(key, ring) for key in keys}


def movement(before: dict[str, str], after: dict[str, str]) -> tuple[int, int, float]:
    common = set(before) & set(after)
    if not common:
        return 0, 0, 0.0
    moved = sum(before[key] != after[key] for key in common)
    return moved, len(common), 100.0 * moved / len(common)


def main() -> None:
    RESULTS.mkdir(parents=True, exist_ok=True)
    keys = DEMO_KEYS
    base_nodes = ["cache-1", "cache-2", "cache-3", "cache-4"]
    settings = [1, 10, 50, 100]
    distribution_rows = []
    movement_rows = []

    for vnode_count in settings:
        before = assignments(keys, base_nodes, vnode_count)
        counts = pd.Series(list(before.values())).value_counts().reindex(base_nodes, fill_value=0)
        for node_id, count in counts.items():
            distribution_rows.append({"virtual_nodes_per_node": vnode_count,
                                      "node": node_id, "keys": int(count),
                                      "share_percent": 100 * int(count) / len(keys)})

        after_add = assignments(keys, base_nodes + ["cache-5"], vnode_count)
        moved, total, pct = movement(before, after_add)
        movement_rows.append({"virtual_nodes_per_node": vnode_count, "operation": "add cache-5",
                              "moved_keys": moved, "compared_keys": total,
                              "movement_percent": pct})
        after_remove = assignments(keys, base_nodes[:-1], vnode_count)
        moved, total, pct = movement(before, after_remove)
        movement_rows.append({"virtual_nodes_per_node": vnode_count, "operation": "remove cache-4",
                              "moved_keys": moved, "compared_keys": total,
                              "movement_percent": pct})

    distribution = pd.DataFrame(distribution_rows)
    movements = pd.DataFrame(movement_rows)
    distribution.to_csv(RESULTS / "key_distribution.csv", index=False)
    movements.to_csv(RESULTS / "key_movement.csv", index=False)

    ax = distribution.pivot(index="node", columns="virtual_nodes_per_node", values="keys").plot(
        kind="bar", figsize=(9, 5), title="Demo key distribution by cache node")
    ax.set_ylabel("Assigned keys")
    ax.set_xlabel("Cache node")
    plt.tight_layout()
    plt.savefig(RESULTS / "key_distribution.png", dpi=160)
    plt.close()

    ax = movements.pivot(index="virtual_nodes_per_node", columns="operation",
                         values="movement_percent").plot(kind="bar", figsize=(9, 5),
                                                           title="Demo key movement after node changes")
    ax.set_ylabel("Moved keys (%)")
    ax.set_xlabel("Virtual nodes per physical node")
    plt.tight_layout()
    plt.savefig(RESULTS / "key_movement.png", dpi=160)
    plt.close()

    print("Starter simulation complete. These outputs use synthetic demo keys, not the project dataset.")
    print(f"Outputs: {RESULTS}")
    print("Do not report these demo values as dataset results.")


if __name__ == "__main__":
    main()
