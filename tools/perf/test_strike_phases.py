import runpy
import unittest
from pathlib import Path

probe = runpy.run_path(str(Path(__file__).with_name("strike-phases.py")))
stages = probe["stages"]
parts = probe["PHASES"]


def line(kind, n=1, damage=len(parts)):
    fields = " ".join(f"{k}=1µs" for k in parts)
    return (f"stats: {kind} n={n} begin=1µs setup=3µs contact=4µs damage={damage}µs "
            f"tail=5µs max=10µs armour=2µs {fields}")


class PhaseTest(unittest.TestCase):
    def test_only_committed_strike_intervals_contribute(self):
        totals = stages([line("impact body=1 round=3"), line("pressure"), line("slow strike"),
                         line("fragments", 4), line("detonation"), line("fragments", 8)])
        self.assertEqual([values["n"] for values in totals.values()], [1, 12, 1])
        self.assertEqual(totals["fragments"]["Signal"], 2)
        self.assertEqual(totals["fragments"]["setup"], 6)

    def test_absent_or_overlapping_phases_fail(self):
        for bad in [line("impact").replace("Gear=", "bad="),
                    line("pressure", damage=len(parts) - 1),
                    line("fragments", damage=2 * len(parts))]:
            with self.assertRaises(ValueError):
                stages([bad])
        stages([line("pressure", damage=2 * len(parts) - 1)])
