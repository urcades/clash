"""Unit checks for the isolated Fold3 experiment."""

import csv
import io
from pathlib import Path
import runpy
import unittest

from fold3.count import counts
from fold3.stage import local_lock, SOURCE

compare = runpy.run_path(str(Path(__file__).with_name("fold-feeds.py")))["compare"]


class FeedsTest(unittest.TestCase):
    def test_ignores_initialization_and_reports_each_replay_separately(self):
        line = "feeds: total=68 opened=56 staged=4"
        lines = [line, "feeds: start", line, line, "feeds: end",
                 line, "feeds: start", line, "feeds: end", line]
        self.assertEqual(list(counts(lines)), [(2, 136, 112, 8), (1, 68, 56, 4)])

    def test_refuses_empty_partial_and_invalid_counts(self):
        for lines in (["feeds: start", "feeds: end"], ["feeds: end"], ["feeds: start"],
                      ["feeds: start", "feeds: total=1 opened=2 staged=1", "feeds: end"]):
            with self.assertRaises(ValueError):
                list(counts(lines))

    def test_local_lock_only_changes_the_pinned_engine(self):
        text = (Path(__file__).resolve().parents[2] / "Cargo.lock").read_text()
        self.assertEqual(text.count(SOURCE), 2)
        self.assertEqual(local_lock(text), text.replace(f'source = "{SOURCE}"\n', ""))
        with self.assertRaises(ValueError):
            local_lock(text.replace(SOURCE, "another-revision"))

    def test_order_rotates_but_columns_stay_fixed(self):
        builds = dict(reference=9, empty=3, unused=7)
        out = io.StringIO()
        calls = []

        def run(value, case):
            calls.append(value)
            return [((case,), ["event"], (value,))]

        compare(builds, run, "chain", 6, csv.writer(out))
        rows = list(csv.reader(io.StringIO(out.getvalue())))
        self.assertEqual(len(rows), 6)
        self.assertEqual(len({row[1] for row in rows}), 6)
        self.assertEqual(len(calls), 21)
        for row in rows:
            self.assertEqual(row[2:], ["chain", "9", "3", "7"])

    def test_log_mismatch_aborts_before_timing_is_written(self):
        def run(value, case):
            return [((case,), [value], (1,))]

        with self.assertRaisesRegex(ValueError, "changed output"):
            compare(dict(reference="a", empty="a", unused="b"), run, "chain", 6, csv.writer(io.StringIO()))
