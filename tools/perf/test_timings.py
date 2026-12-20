"""Regression checks for the local performance tools. Run with unittest discover."""

import unittest

from detonations import extract
from volley import add_server_timings


class TimingTests(unittest.TestCase):
    def test_impact_join_and_older_builds(self):
        # A bot's impact and the timing of a different round must not leak in.
        log = """stats: impact body=1 round=3 strike=99 setup=800µs armour=700µs damage=3µs pieces=1
stats: impact body=5 round=3 strike=100 setup=900µs
stats: impact body=1 round=1 strike=101 setup=400µs removed=0"""
        shots = [dict(round=i) for i in range(1, 13)]
        row = {}
        add_server_timings(row, log, shots, True)
        self.assertEqual(row["impact1_setup_us"], 400)
        self.assertEqual(row["impact1_removed"], 0)
        self.assertEqual(row["impact2_setup_us"], "")
        self.assertEqual(row["impact3_setup_us"], 800)
        self.assertEqual(row["impact3_armour_us"], 700)
        self.assertEqual(row["impact3_pieces"], 1)
        self.assertEqual(row["shot3_pieces"], "")
        add_server_timings(row, log, [], False)
        self.assertEqual(row["impact1_setup_us"], "")

    def test_nested_and_repeated_bursts(self):
        log = [
            "stats: detonation item=2 parent=1 break_us=0 fragments_us=4 pressure_us=2 inclusive_us=7",
            "stats: detonation item=1 parent=0 break_us=1 fragments_us=3 pressure_us=1 inclusive_us=14",
            "case=nearby hits=285",
        ]
        rows = list(extract(log * 2))
        self.assertEqual([r["replay"] for r in rows], [1, 1, 2, 2])
        self.assertNotIn("pressure_cpu_us", rows[0])
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            list(extract([log[0], log[1].replace("fragments_us=3", "fragments_us=10"), log[2]]))
        with self.assertRaisesRegex(ValueError, "missing parent"):
            list(extract([log[0], log[2]]))
        with self.assertRaisesRegex(ValueError, "complete"):
            list(extract(log[:-1]))


if __name__ == "__main__":
    unittest.main()
