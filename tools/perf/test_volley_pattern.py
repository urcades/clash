"""Check paired grenade patterns without starting a server."""

import csv
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
from subprocess import CompletedProcess
import sys
import tempfile
import unittest
from unittest.mock import patch

import volley


class PatternTest(unittest.TestCase):
    def test_nested_bursts_and_opening_log(self):
        log = """stats: pattern value=3
blow: first -> second
stats: pattern_item item=7 seed=4
blow: second -> third
stats: pattern_item item=9 seed=10
grenade: 9 burst at 1 2 3: 4 fragments struck in 0 ms
grenade: 7 burst at 4 5 6: 7 fragments struck in 1 ms
stats: shot body=1 round=4
blow: later
"""
        fields = volley.pattern_fields(log, 3)
        self.assertEqual(fields["pattern_items"], "7 9")
        self.assertEqual(fields["opening_blow_count"], 2)
        self.assertEqual(fields, volley.pattern_fields(log.replace("later", "other"), 3))
        self.assertNotEqual(fields, volley.pattern_fields(log.replace("third", "other"), 3))
        for incorrect in (log.replace("value=3", "value=4"), log.replace("seed=10", "seed=2"),
                          log.replace("9 burst", "7 burst"), log + log, log.split("grenade:")[0]):
            with self.assertRaises(ValueError):
                volley.pattern_fields(incorrect, 3)

    def test_zero_bursts_still_requires_the_server_marker(self):
        with self.assertRaises(ValueError):
            volley.pattern_fields("", 0)
        self.assertEqual(volley.pattern_fields("stats: pattern value=0", 0),
                         dict(pattern=0, pattern_items="", opening_blow_count="", opening_blow_hash=""))

    def test_command_alternates_order_keeps_pairs_and_reports_missing_marker(self):
        received = []
        with tempfile.TemporaryDirectory() as tmp:
            def launcher(cmd, env, **kwargs):
                pattern = env.get("CLASH_BENCH_PATTERN")
                received.append(pattern)
                # A complete volley with no bursts should still fail when
                # only one of the two server builds has the patch.
                marker = f"stats: pattern value={pattern}\n" if pattern and len(received) != 2 else ""
                log = marker + "".join(f"stats: shot body=1 round={n}\n" for n in range(12))
                (Path(tmp) / "server.log").write_text(log)
                result = dict(startPoses=[[1, 60281, 3000, 40278, 393], [2, 71106, 3000, 14144, 1963]],
                              changed=1, fired=[0]*12, shot=[1]*12, confirmation=[2]*12,
                              triggerGapMs={}, secondTriggerGapMs=90, botMs=[], wallMs=4000,
                              cpuPct=0, runQueue=dict(totalMs=0))
                return CompletedProcess(cmd, 0, json.dumps(result), f"Benchmark files in {tmp}\n")

            def invoke(*flags):
                out = io.StringIO()
                argv = ["volley.py", *([sys.executable] * 3), "--close", "--pairs", "2", *flags]
                with patch.object(sys, "argv", argv), patch.object(volley.subprocess, "run", launcher), \
                        redirect_stdout(out), redirect_stderr(io.StringIO()):
                    volley.main()
                return list(csv.DictReader(io.StringIO(out.getvalue())))

            with patch.dict(os.environ, {"CLASH_BENCH_PATTERN": "19"}):
                for pattern in (-1, 2**64-1):
                    with self.assertRaises(SystemExit):
                        invoke("--pattern-start", str(pattern))
                rows = invoke("--pattern-start", "0")
                self.assertEqual(received, ["0", "0", "1", "1"])
                self.assertEqual([r["build"] for r in rows], ["before", "after", "after", "before"])
                self.assertEqual([r["valid"] for r in rows], ["1", "0", "1", "1"])
                self.assertIn("fragment-pattern.patch", rows[1]["errors"])
                self.assertTrue(all("pattern" not in r for r in invoke()))
                self.assertEqual(received[4:], [None]*4)
