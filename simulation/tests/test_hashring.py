# Tests for the Python hash ring.
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "simulation"))

from hashring import RING_SIZE, HashRing, hash32  # noqa: E402

VECTORS = json.loads((ROOT / "simulation" / "tests" / "vectors.json").read_text(encoding="utf-8"))
NODES = ["cache-1", "cache-2", "cache-3", "cache-4"]
KEYS = [f"user:{i}" for i in range(2000)]


def owners(ring):
    return [ring.lookup(key) for key in KEYS]


class HashTest(unittest.TestCase):
    def test_matches_shared_vectors(self):
        for text, expected in VECTORS["hashes"].items():
            self.assertEqual(hash32(text), expected, text)

    def test_stays_inside_the_ring(self):
        for key in KEYS:
            self.assertTrue(0 <= hash32(key) < RING_SIZE)


class HashRingTest(unittest.TestCase):
    def test_lookups_match_shared_vectors(self):
        ring = HashRing(VECTORS["ring"]["nodes"], vnodes=VECTORS["ring"]["vnodes"])
        for key, node in VECTORS["ring"]["owners"].items():
            self.assertEqual(ring.lookup(key), node, key)
        for key, node in VECTORS["ring"]["modulo_owners"].items():
            self.assertEqual(ring.modulo_lookup(key), node, key)

    def test_adding_a_node_only_moves_keys_onto_it(self):
        ring = HashRing(NODES, vnodes=32)
        before = owners(ring)
        ring.add_node("cache-5")
        after = owners(ring)

        moved = [new for old, new in zip(before, after) if old != new]
        self.assertTrue(moved)
        self.assertEqual(set(moved), {"cache-5"})
        self.assertLess(len(moved) / len(KEYS), 0.4)

    def test_removing_a_node_only_moves_its_keys(self):
        ring = HashRing(NODES, vnodes=32)
        before = owners(ring)
        ring.remove_node("cache-2")
        for old, new in zip(before, owners(ring)):
            self.assertNotEqual(new, "cache-2")
            if old != "cache-2":
                self.assertEqual(new, old)

    def test_add_then_remove_restores_every_owner(self):
        ring = HashRing(NODES, vnodes=8)
        before = owners(ring)
        ring.add_node("cache-5")
        ring.remove_node("cache-5")
        self.assertEqual(owners(ring), before)

    def test_adding_an_existing_node_is_a_no_op(self):
        ring = HashRing(NODES, vnodes=4)
        ring.add_node("cache-1")
        self.assertEqual(ring.nodes, NODES)

    def test_invalid_arguments_are_rejected(self):
        with self.assertRaises(ValueError):
            HashRing(NODES, vnodes=0)
        with self.assertRaises(ValueError):
            HashRing([""])
        with self.assertRaises(KeyError):
            HashRing(NODES).remove_node("cache-9")
        with self.assertRaises(LookupError):
            HashRing().lookup("user:1")
        with self.assertRaises(LookupError):
            HashRing().modulo_lookup("user:1")


if __name__ == "__main__":
    unittest.main()
