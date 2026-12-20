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

    def test_four_builds_balance_positions_and_predecessors(self):
        import itertools
        builds = dict(a=3, b=4, c=7, d=5)
        out = io.StringIO()
        compare(builds, lambda value, _: [(("chain",), [], (value,))],
                "chain", 4, csv.writer(out))
        rows = list(csv.reader(io.StringIO(out.getvalue())))
        orders = [row[1].split("/") for row in rows]
        self.assertEqual(len(orders), 4)
        for position in zip(*orders, strict=True):
            self.assertCountEqual(position, builds.keys())
        self.assertCountEqual([pair for order in orders for pair in itertools.pairwise(order)],
                              itertools.permutations(builds, 2))
        for row in rows:
            self.assertEqual(row[3:], ["3", "4", "7", "5"])

    def test_custom_labels_preserve_directory_order(self):
        builds = {"base": 19, "reuse": 11, "both": 15}
        out = io.StringIO()
        compare(builds, lambda value, _: [(("nearby",), [], (value,))],
                "nearby", 6, csv.writer(out))
        rows = list(csv.reader(io.StringIO(out.getvalue())))
        self.assertEqual(rows[0][1], "base/reuse/both")
        self.assertEqual(len({r[1] for r in rows}), 6)
        for row in rows:
            self.assertEqual(row[3:], ["19", "11", "15"])

    def test_log_mismatch_aborts_before_timing_is_written(self):
        def run(value, case):
            return [((case,), [value], (1,))]

        with self.assertRaisesRegex(ValueError, "changed output"):
            compare(dict(reference="a", empty="a", unused="b"), run, "chain", 6, csv.writer(io.StringIO()))

class LiveTest(unittest.TestCase):
    def test_live_pattern_is_shared_inside_each_triplet(self):
        from unittest.mock import patch
        import volley
        live = runpy.run_path(str(Path(__file__).with_name("fold-feeds.py")))["live"]
        roots = {s: Path(s) for s in ("a", "b", "c")}
        out = io.StringIO()
        with patch.object(volley, "run", return_value={"valid": 1}) as run:
            live(roots, Path("seed"), 6, out, pattern_start=40, nearby_only=True)
        calls = run.call_args_list
        self.assertEqual([call.kwargs["pattern"] for call in calls], [40+i//3 for i in range(18)])
        self.assertTrue(all(call.kwargs["nearby"] and call.args[4] == "3,0,1040" for call in calls))

    def test_matching_openings_checks_each_build_and_all_observed_outputs(self):
        match = runpy.run_path(str(Path(__file__).with_name("volley-summary.py")))["matching_openings"]
        names = ("a", "b", "c")
        rows = [dict(build=b, pair="1", pattern="77", opening_blow_hash="hash",
                     opening_blow_count="9", pattern_items="7 9", first_bursts="4 4") for b in names]
        self.assertEqual(match(rows, names), {"1"})
        self.assertEqual(match(rows[:-1], names), set())
        self.assertEqual(match([dict(r, opening_blow_hash="") for r in rows], names), set())
        for key in ("pattern", "opening_blow_hash", "opening_blow_count", "pattern_items", "first_bursts"):
            self.assertEqual(match([*rows[:-1], dict(rows[-1], **{key: "different"})], names), set())
        with self.assertRaises(ValueError):
            match([*rows, rows[0]], names)

    def test_triplets_include_each_order_and_survive_failed_attempts(self):
        from unittest.mock import patch
        import volley
        live = runpy.run_path(str(Path(__file__).with_name("fold-feeds.py")))["live"]
        builds = {s: Path(s) for s in ("reference", "empty", "unused")}

        def attempt(name, trial, server, seed, case, close, cadence, nice, nearby):
            self.assertEqual(server, builds[name] / "duel")
            self.assertEqual((close, cadence, nice, nearby), (True, 90, None, case.startswith("3,")))
            row = dict(build=name, pair=trial, case=case, valid=int(trial != 3))
            if nearby:
                row["nearby"] = 1
            return row

        out = io.StringIO()
        with patch.object(volley, "run", side_effect=attempt):
            live(builds, Path("seed"), 6, out)
        rows = list(csv.DictReader(io.StringIO(out.getvalue())))
        self.assertEqual(len(rows), 54)
        self.assertEqual(sum(r["valid"] == "0" for r in rows), 9)
        for case in ("2,0,1040", "2,3,1040", "3,0,1040"):
            scenario = [r for r in rows if r["case"] == case]
            self.assertEqual(len({r["execution_order"] for r in scenario}), 6)
            for i in range(0, 18, 3):
                group = scenario[i:i + 3]
                self.assertEqual("/".join(r["build"] for r in group), group[0]["execution_order"])

    def test_matched_summary_requires_same_workload_in_every_selected_build(self):
        from contextlib import redirect_stdout
        from unittest.mock import patch

        summarize = runpy.run_path(str(Path(__file__).with_name("volley-summary.py")))["summarize"]
        src = io.StringIO()
        src.write("server_cpus,humans,bots,height,warmup_ms,valid,pair,build,fragments,completed_burst_hits,first_bursts\n")
        for pair in (1, 2):
            for b in ("reference", "empty", "unused"):
                hits = "60,60,60" if b == "unused" and pair == 2 else "120,120,60 60"
                src.write(f"0,2,0,1040,1800,1,{pair},{b},{hits}\n")
        for labels, used in [(("reference", "empty"), 2), (("reference", "empty", "unused"), 1)]:
            out = io.StringIO()
            src.seek(0)
            with patch.dict(summarize.__globals__, metrics=lambda rows: [len(rows)]), redirect_stdout(out):
                summarize(src, True, builds=labels)
            records = list(csv.DictReader(io.StringIO(out.getvalue())))
            double = [r for r in records if r["workload"] == "double"]
            self.assertEqual([r["build"] for r in double], list(labels))
            self.assertEqual([int(r["used"]) for r in double], [used] * len(labels))

    def test_disk_replay_requires_matching_ordered_logs_and_keeps_times(self):
        from unittest.mock import patch

        disk = runpy.run_path(str(Path(__file__).with_name("fold-feeds.py")))["disk"]
        key = ("nearby", "285", "order", "state")
        result = (key, ["hit one", "hit two"], ("101", "102", "4", "1", "4096"))
        with patch.object(disk.__globals__["checkpoint"], "run") as play:
            play.return_value = result
            records = disk(Path("root"), "nearby")
            self.assertEqual([r[0] for r in records], [("wal", *key), ("default", *key)])
            self.assertEqual([r[2] for r in records], [result[2][:3]] * 2)
            play.side_effect = [result, (key, result[1][::-1], result[2])]
            with self.assertRaisesRegex(ValueError, "changed after a checkpoint"):
                disk(Path("root"), "nearby")

    def test_store_allows_cache_changes_but_checks_write_volume(self):
        from unittest.mock import patch

        store = runpy.run_path(str(Path(__file__).with_name("fold-feeds.py")))["store"]
        key = ("nearby", "285", "order", "state")
        builds = dict(base=Path("a"), sample=Path("b"), run=Path("c"), cursor=Path("d"))

        def measurements(d, case, mode):
            cache = str(ord(d.parent.name))
            wal = "501" if mismatch and d.parent.name == "b" else "500"
            return key, ["log"], ("11", "12", "1", str(int(mode == "default")), "4096",
                                  "20", "100", cache, wal)

        with patch.object(store.__globals__["checkpoint"], "run", measurements):
            mismatch = False
            out = io.StringIO()
            compare(builds, store, "nearby", 4, csv.writer(out))
            rows = list(csv.reader(io.StringIO(out.getvalue())))
            self.assertEqual(len(rows), 8)
            self.assertEqual(rows[0][12::4], ["11"] * 4)
            self.assertEqual(rows[0][15::4], ["97", "98", "99", "100"])
            mismatch = True
            with self.assertRaisesRegex(ValueError, "changed output"):
                compare(builds, store, "nearby", 4, csv.writer(io.StringIO()))

    def test_live_pairs_do_not_mix_checkpointed_and_fresh_saves(self):
        from contextlib import redirect_stdout
        from unittest.mock import patch

        summarize = runpy.run_path(str(Path(__file__).with_name("volley-summary.py")))["summarize"]
        src = io.StringIO("server_cpus,humans,bots,height,warmup_ms,valid,pair,build,fragments,"
                          "completed_burst_hits,first_bursts,nearby,seed_checkpoint\n"
                          "0,3,0,1040,1800,1,1,before,120,120,60 60,1,0\n"
                          "0,3,0,1040,1800,1,1,after,120,120,60 60,1,1\n")
        out = io.StringIO()
        with patch.dict(summarize.__globals__, metrics=lambda rows: [len(rows)]), redirect_stdout(out):
            summarize(src, True)
        records = list(csv.DictReader(io.StringIO(out.getvalue())))
        self.assertEqual({r["seed_checkpoint"] for r in records}, {"0", "1"})
        self.assertTrue(all(r["used"] == "0" for r in records))
