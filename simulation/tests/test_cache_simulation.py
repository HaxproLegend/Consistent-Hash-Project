# Tests for the Python analysis script.
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "simulation"))

import cache_simulation as sim  # noqa: E402

SMALL = sim.Config(num_keys=500, vnode_settings=(1, 20), num_requests=4_000,
                   scale_out_at=2_000, node_capacity=60, window=200)
OUTPUTS = [
    "key_distribution.csv", "uniformity.csv", "hit_miss_summary.csv",
    "key_distribution.png", "hit_miss_ratio.png", "hit_ratio_timeline.png",
]


class LRUCacheTest(unittest.TestCase):
    def test_miss_then_hit(self):
        cache = sim.LRUCache(2)
        self.assertFalse(cache.get("a"))
        self.assertTrue(cache.get("a"))

    def test_evicts_the_least_recently_used_entry(self):
        cache = sim.LRUCache(2)
        cache.get("a")
        cache.get("b")
        cache.get("a")
        cache.get("c")
        self.assertTrue(cache.get("a"))
        self.assertFalse(cache.get("b"))


class ConfigTest(unittest.TestCase):
    def test_defaults_are_valid(self):
        sim.Config().validate()

    def test_rejects_bad_values(self):
        bad = [
            sim.Config(num_keys=0),
            sim.Config(node_capacity=0),
            sim.Config(zipf_exponent=-1),
            sim.Config(vnode_settings=()),
            sim.Config(num_requests=1_000, scale_out_at=1_000),
            sim.Config(num_requests=1_000, scale_out_at=0),
        ]
        for config in bad:
            with self.subTest(config=config), self.assertRaises(ValueError):
                config.validate()

    def test_cli_rejects_bad_values(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as raised:
            sim.parse_args(["--keys", "0"])
        self.assertEqual(raised.exception.code, 2)

    def test_cli_scales_out_half_way_by_default(self):
        config, _ = sim.parse_args(["--requests", "8000"])
        self.assertEqual(config.scale_out_at, 4_000)


class SimulationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "nested" / "output"
        cls.distribution, cls.stats, cls.summary = sim.run(SMALL, cls.out)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_writes_every_output(self):
        for name in OUTPUTS:
            path = self.out / name
            self.assertTrue(path.is_file() and path.stat().st_size > 0, name)

    def test_every_key_is_counted_once_per_setting(self):
        totals = self.distribution.groupby("vnodes")["keys"].sum()
        self.assertEqual(totals.tolist(), [SMALL.num_keys] * len(SMALL.vnode_settings))

    def test_uniformity_statistics(self):
        self.assertEqual(self.stats["vnodes"].tolist(), list(SMALL.vnode_settings))
        self.assertTrue((self.stats["mean"] == SMALL.num_keys / len(sim.NODES)).all())
        self.assertTrue((self.stats["cv_pct"] >= 0).all())
        self.assertTrue((self.stats["max_over_mean"] >= 1).all())

    def test_hits_and_misses_add_up(self):
        self.assertEqual(len(self.summary), 4)
        self.assertTrue((self.summary["hits"] + self.summary["misses"]
                         == self.summary["requests"]).all())
        self.assertTrue(((self.summary["hit_ratio"] + self.summary["miss_ratio"] - 1).abs()
                         < 1e-9).all())

    def test_consistent_hashing_remaps_fewer_keys_and_keeps_more_hits(self):
        after = self.summary[self.summary["phase"] == "After scale-out"].set_index("strategy")
        consistent, modulo = after.loc["Consistent hashing"], after.loc["Modulo hashing"]
        self.assertLess(consistent["keys_remapped_pct"], modulo["keys_remapped_pct"])
        self.assertGreater(consistent["hit_ratio"], modulo["hit_ratio"])

    def test_same_seed_gives_the_same_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, _, again = sim.run(SMALL, tmp)
        self.assertTrue(again.equals(self.summary))


class DatasetTest(unittest.TestCase):
    def test_loads_prepared_csv_and_normalises_popularity(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.csv"
            path.write_text(
                "domain_code,page_title,count_views,total_response_size\n"
                "en,Alpha,30,100\n"
                "en,Beta,10,100\n"
                "en,Main_Page,999,100\n"
                "en,Special:Search,500,100\n"
                "fr,Gamma,400,100\n"
            )
            keys, popularity = sim.load_pageviews(path, limit=10)
        self.assertEqual(keys, ["en:Alpha", "en:Beta"])
        self.assertAlmostEqual(popularity.sum(), 1.0)
        self.assertAlmostEqual(popularity[0], 0.75)

    def test_dataset_config_runs_end_to_end(self):
        path = ROOT / "simulation" / "data" / "pageviews_sample.csv"
        self.assertTrue(path.is_file(), "documented sample dataset is missing")
        config = sim.Config(
            num_requests=4_000, scale_out_at=2_000, node_capacity=60,
            window=200, dataset_path=path, dataset_domain="ar", dataset_limit=200,
        )
        with tempfile.TemporaryDirectory() as tmp:
            distribution, _, summary = sim.run(config, tmp)
            manifest = json.loads((Path(tmp) / "run_config.json").read_text())
        self.assertEqual(len(distribution["vnodes"].unique()), len(config.vnode_settings))
        self.assertEqual(manifest["workload"], "Wikipedia Pageviews (observed counts)")
        self.assertEqual(len(summary), 4)


if __name__ == "__main__":
    unittest.main()
