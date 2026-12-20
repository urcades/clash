"""Checks for sweep.py that don't require a release build."""

import csv
import io
import unittest
from unittest.mock import patch

import sweep


def sample():
    lines = []
    for seed in range(16):
        lines.extend([
            "blow: shooter -> target",
            "blow: target -> shooter",
            "stats: replay cpu=43µs runnable=5µs",
            "stats: sweep us=50",
            f"seed={seed} bursts=1 hits=2 order=0123456789abcdef state=abcdeffedcba0123",
        ])
    return lines


class SweepTest(unittest.TestCase):
    def test_reverses_execution_order_and_retains_before_after_columns(self):
        def run(binary, flag):
            return sweep.parse(line.replace("us=50", "us=99") if binary == "old" else line
                               for line in sample())

        out = io.StringIO()
        with patch.object(sweep, "run", side_effect=run) as replay:
            sweep.compare("old", "new", 2, csv.writer(out))
        self.assertEqual([call.args[0] for call in replay.call_args_list],
                         ["old", "new", "new", "old", "old", "new"] * 2)
        rows = list(csv.DictReader(io.StringIO(out.getvalue())))
        self.assertEqual(len(rows), 64)
        self.assertEqual({(r["before_us"], r["after_us"]) for r in rows}, {("99", "50")})

    def test_requires_full_logs_distinct_seeds_and_timing(self):
        for index in (0, 2, 3, 4):
            lines = sample()
            del lines[index]
            with self.assertRaises(ValueError):
                sweep.parse(lines)
        lines = sample()
        lines[4] = lines[9]
        with self.assertRaises(ValueError):
            sweep.parse(lines)

    def test_rejects_different_blow_order_even_with_same_fingerprints(self):
        lines = sample()
        lines[0], lines[1] = lines[1], lines[0]
        with patch.object(sweep, "run", side_effect=[sweep.parse(sample()), sweep.parse(lines)]):
            with self.assertRaisesRegex(ValueError, "changed outcome or blow order"):
                sweep.compare("old", "new", 1, csv.writer(io.StringIO()))
