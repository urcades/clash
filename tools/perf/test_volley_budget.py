"""Tests for the optimistic cost of work ahead of the second hit."""

import runpy
import unittest
from pathlib import Path

budget = runpy.run_path(str(Path(__file__).with_name("volley-summary.py")))["second_shot_budget"]


def sample(gap, followup):
    return dict(second_trigger_gap_ms=str(gap), confirmation_1_ms="60", shot_1_ms="25",
                shot1_primary_cpu_us="18000", shot1_followup_cpu_us=str(1000 * followup),
                shot2_primary_cpu_us="2000")


class BudgetTest(unittest.TestCase):
    def test_reserves_flight_and_counts_both_primary_handlers(self):
        self.assertEqual(budget([sample(90, 130)]), [1, 105, 150, 1, 45, 30])

    def test_estimates_excess_before_taking_medians(self):
        rows = [sample(90, 85), sample(95, 180), sample(135, 95)]
        self.assertEqual(budget(rows), [3, 110, 115, 1, 0, 0])

    def test_skips_incomplete_rows_and_undefined_ratios(self):
        self.assertEqual(budget([{}, sample(90, 80) | {"shot1_primary_cpu_us": ""},
                                 sample(20, 50) | {"confirmation_1_ms": "95"}]),
                         [0, "-", "-", "-", "-", "-"])
