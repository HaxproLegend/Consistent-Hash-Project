"""Consistent hash ring matching the browser hash logic in frontend/js/hashring.js."""

from bisect import bisect_left

# Number of positions on the ring, and a 32-bit mask.
RING_SIZE = 2**32
_MASK = 0xFFFFFFFF


def hash32(text: str) -> int:
    """FNV-1a over the UTF-8 bytes, followed by the MurmurHash3 finalizer."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & _MASK
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & _MASK
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & _MASK
    h ^= h >> 16
    return h


class HashRing:
    """Sorted list of (hash, node) virtual nodes with binary-search lookup."""

    # Start with the given nodes on the ring.
    def __init__(self, nodes=(), vnodes: int = 1):
        if not isinstance(vnodes, int) or vnodes < 1:
            raise ValueError(f"vnodes must be a positive integer, got {vnodes!r}")
        self.vnodes = vnodes
        self.nodes = []
        self._ring = []
        self._hashes = []
        for node in nodes:
            self.add_node(node)

    # Place a node on the ring at `vnodes` positions.
    def add_node(self, node: str) -> None:
        if not isinstance(node, str) or not node:
            raise ValueError("node id must be a non-empty string")
        if node in self.nodes:
            return
        self.nodes.append(node)
        self._ring.extend((hash32(f"{node}#{i}"), node) for i in range(self.vnodes))
        self._reindex()

    # Take a node and all its virtual nodes off the ring.
    def remove_node(self, node: str) -> None:
        if node not in self.nodes:
            raise KeyError(f"unknown node {node!r}")
        self.nodes.remove(node)
        self._ring = [v for v in self._ring if v[1] != node]
        self._reindex()

    # Keep the ring sorted for binary search.
    def _reindex(self) -> None:
        self._ring.sort()
        self._hashes = [h for h, _ in self._ring]

    def lookup(self, key: str) -> str:
        """Owner of `key`: the first virtual node clockwise from its hash."""
        if not self._ring:
            raise LookupError("the ring has no nodes")
        index = bisect_left(self._hashes, hash32(key))
        if index == len(self._ring):
            index = 0
        return self._ring[index][1]

    def modulo_lookup(self, key: str) -> str:
        """The naive alternative: hash(key) mod N over the node list."""
        if not self.nodes:
            raise LookupError("the ring has no nodes")
        return self.nodes[hash32(key) % len(self.nodes)]
